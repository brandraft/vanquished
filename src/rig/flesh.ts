// Pose space deformation. Each group shares a small dictionary of poses.
// The driver is local joint rotation, independent of clip, clock and root.
// Only the helper transforms interpolate. The GPU and contact inspector
// see the same ordinary skinned mesh, including during interrupted moves.
import { Bone, Matrix4, Object3D, Vector3 } from 'three';
import { heldGrip } from './heldGrip.ts'

export interface FleshGroup {
  grip?: boolean;
  drivers: number[];
  helpers: [number, number, number, number][]; // parent, model-space pivot in metres
  count: number;
  offset: number; // from the start of the UMSH payload
}

function prepare(group: FleshGroup, buf: ArrayBuffer, base: number, bones: Bone[], inverses: Matrix4[]) {
  if(group.grip)return heldGrip(bones,inverses);
  const { drivers, helpers, count, offset } = group;
  const keys = drivers.map(i => bones[i].quaternion);
  const width = keys.length * 4, size = helpers.length * 6;
  const rows = new Int16Array(buf, base + offset, (width + size) * count);
  const centres = new Float32Array(count * width);
  const values = new Int16Array(count * size);
  for (let i = 0, p = 0; i < count; i++) {
    for (let j = 0; j < width; j += 4) {
      const x = rows[p++], y = rows[p++], z = rows[p++], w = rows[p++];
      const k = 1 / Math.sqrt(x*x + y*y + z*z + w*w), at = i * width + j;
      centres[at] = x*k; centres[at+1] = y*k; centres[at+2] = z*k; centres[at+3] = w*k;
    }
    values.set(rows.subarray(p, p + size), i * size);
    p += size;
  }
  const rig = helpers.map(([parent, x, y, z]) => {
    const node = new Bone(), origin = new Vector3(x, y, z).applyMatrix4(inverses[parent]);
    node.name = bones[parent].name + '.surface' + bones.length;
    bones[parent].add(node);
    bones.push(node);
    inverses.push(new Matrix4().makeTranslation(-x, -y, -z));
    return { node, origin };
  });
  const distance = new Float64Array(count), delta = new Float64Array(size);
  const previous = new Float64Array(size), last = new Float64Array(width);
  let ready = false;
  // Blend every pose inside a smooth support window. Its width grows
  // off the sampled path. A near tie between sparse keys can no longer
  // collapse the support to a single sample. Squared dots identify q/-q.
  return () => {
    let changed = !ready;
    for (let j = 0, p = 0; j < keys.length; j++, p += 4) {
      const q = keys[j];
      changed ||= q.x !== last[p] || q.y !== last[p+1] || q.z !== last[p+2] || q.w !== last[p+3];
      last[p] = q.x; last[p+1] = q.y; last[p+2] = q.z; last[p+3] = q.w;
    }
    if (!changed) return; // shadow, reflection and colour passes share one pose
    let nearest = Infinity;
    for (let i = 0, p = 0; i < count; i++) {
      let dist = 0;
      for (let j = 0; j < width; j += 4) {
        const dot = last[j]*centres[p++] + last[j+1]*centres[p++] + last[j+2]*centres[p++] + last[j+3]*centres[p++];
        dist += Math.max(0, 1 - dot*dot);
      }
      distance[i] = dist;
      nearest = Math.min(nearest, dist);
    }
    const radius = .012 + Math.min(.24, nearest * .88);
    let total = 0;
    delta.fill(0);
    for (let i = 0; i < count; i++) {
      const t = (distance[i] - nearest) / radius;
      if (t >= 1) continue;
      const r = (1 - t) / (.00055 + distance[i]), weight = r*r*(1 + 2*t);
      total += weight;
      for (let p = i*size, k = 0; k < size; k++) delta[k] += weight * values[p++];
    }
    const scale = .0001 / total;
    // A hard transition can cross a large part of the dictionary in one
    // tick. Advance all points on a patch by the same fraction so it
    // stays sewn. The exponential map is non-expansive in angular distance.
    let ratio2 = 1;
    for (let k = 0; k < size; k += 6) {
      let d2 = 0, a2 = 0;
      for (let j = k; j < k+6; j++) {
        const diff = delta[j] = scale*delta[j] - previous[j];
        if (j < k+3) d2 += diff*diff;
        else a2 += diff*diff;
      }
      ratio2 = Math.max(ratio2, d2/(.079*.079), a2/(.43*.43));
    }
    const amount = ready ? 1 / Math.sqrt(ratio2) : 1;
    ready = true;
    for (let j = 0; j < size; j++) previous[j] += delta[j] * amount;
    for (let i = 0, p = 0; i < rig.length; i++) {
      const { node, origin } = rig[i];
      node.position.set(origin.x + previous[p++], origin.y + previous[p++], origin.z + previous[p++]);
      const x = previous[p++], y = previous[p++], z = previous[p++];
      const a = Math.sqrt(x*x + y*y + z*z), k = a < .00001 ? .5 : Math.sin(a*.5) / a;
      node.quaternion.set(k*x, k*y, k*z, Math.cos(a*.5));
    }
  };
}

export function addFlesh(groups: FleshGroup[], buf: ArrayBuffer, base: number, bones: Bone[], inverses: Matrix4[]) {
  const updates = groups.map(g => prepare(g, buf, base, bones, inverses));
  // Run before the first child bone propagates its world matrix. This also
  // works outside Actor.present, e.g. for a rest model in the fitting room.
  class SurfaceDriver extends Object3D {
    override updateMatrixWorld() {
      for (let i = 0; i < updates.length; i++) updates[i]();
    }
  }
  const root = bones[0], driver = new SurfaceDriver();
  root.add(driver);
  root.children.pop();
  root.children.unshift(driver);
}
