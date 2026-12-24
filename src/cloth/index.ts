// Cloth for the characters and the standard. See docs/reports/cloth.md.
import * as THREE from 'three';
import type { Actor, Vec3 } from '../core/types.ts';
import { BOSS_SKELETON, PLAYER_SKELETON } from '../rig/skeleton.ts';
import { qaxis, qmul, qrot, quat, set3, vec, type F } from '../rig/math.ts';
import type { RigActor } from '../rig/actor.ts';
import { ClothSim, type Frames } from './sim.ts';
import { compileCloth } from './kernel.ts';
import { createWind, type Wind } from './wind.ts';
import { BANNER_H, TIES, YARD_Y, bannerPanel, cloakPanel, mantlePanel, tabardPanel, tieX, type Panel } from './panels.ts';
import { buildGeometry, clothMaterial, type ClothMaterial } from './surface.ts';
export { createWind, type Wind } from './wind.ts';

export type ClothKind = 'banner' | 'tabard' | 'mantle' | 'cloak';
const kernel = await compileCloth();
type StageLike = { quality?: string; camera?: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer; scene: THREE.Scene };
export interface Cloth {
  /** in the scene already; positions are world space, keep its transform at identity */
  readonly mesh: THREE.Group; readonly sims: ClothSim[];
  /** after actor.fixedUpdate(dt) of the same step */
  fixedUpdate(dt: number, wind: Wind): void;
  /** after actor.present(alpha) */
  present(alpha: number): void;
  /** after teleports the cloth notices by itself; call this to force a fresh, settled drape on the next step */
  reset(): void;
  setVisible(on: boolean): void;
  /** 0..1 burns away from the bottom with a gold edge */
  dissolve(f: number): void;
  dispose(): void;
}
export interface PlantedBanner extends Cloth {
  /** weapon space of the standing standard: hang the sculpted pole here */ readonly pole: THREE.Group;
  /** ground point, heading (0: painted side faces +Z), lean in radians toward the heading, depth of the spike in the ground */
  place(x: number, z: number, yaw: number, lean?: number, depth?: number): void;
  /** stand exactly where a held or dropped standard is now, cloth motion included */ takeFrom(c: Cloth, o: THREE.Object3D): void;
}

class Piece {
  sim: ClothSim; mesh: THREE.Mesh; mat: ClothMaterial; private tex: THREE.DataTexture; private buf: Float32Array; private geo: THREE.BufferGeometry;
  constructor(r: THREE.WebGLRenderer, p: Panel, src: Frames) {
    const s = this.sim = new ClothSim(p.def, src, kernel); this.buf = new Float32Array(s.n * 4); const t = this.tex = new THREE.DataTexture(this.buf, s.nx, s.ny, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
    const g = this.geo = buildGeometry(p), m = clothMaterial(r, p, t); this.mat = m.mat; const o = this.mesh = new THREE.Mesh(g, m.mat); o.customDepthMaterial = m.depth; o.customDistanceMaterial = m.distance; o.castShadow = o.receiveShadow = true; o.layers.enable(1); o.matrixAutoUpdate = false;
  }
  present(al: number) {
    const { x, shown, n, alive } = this.sim, b = this.buf; let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let k = 0, i = 0, j = 0; k < n; k++, i += 3, j += 4) { if (!alive[k]) continue; const X = b[j] = shown[i] + (x[i] - shown[i]) * al, Y = b[j + 1] = shown[i + 1] + (x[i + 1] - shown[i + 1]) * al, Z = b[j + 2] = shown[i + 2] + (x[i + 2] - shown[i + 2]) * al; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z; }
    const s = this.geo.boundingSphere!; s.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); s.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 0.1; this.tex.needsUpdate = true;
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.mesh.customDepthMaterial?.dispose(); this.mesh.customDistanceMaterial?.dispose(); this.tex.dispose(); }
}

function make(stage: StageLike, panels: Panel[], src: Frames, name: string, cadence: () => number): Cloth {
  // The cut is in metres, the solver budget in particles. Lengthening a
  // hem must not grow the fixed-step work. Keep columns for every ribbon
  // and attachment, and resample the rows in the original pattern space.
  const low = stage.quality === 'low';
  const budget = name === 'cloak' ? (low ? 306 : 414) : name === 'tabard' ? 187 :
    name === 'mantle' ? 108 : low ? 552 : 864;
  for (const p of panels) {
    const d = p.def;
    if (low) { p.look.sub = [2, 2]; d.sub = 2; }
    const rows = Math.max(3, Math.floor(budget / d.nx));
    if (rows >= d.ny || !stage.quality) continue;
    const ratio = (d.ny - 1) / (rows - 1), pin = d.pin.bind(d);
    const row = (j: number) => Math.round(j / ratio);
    d.ends = d.ends.map(row); d.tears = d.tears.map(([i, j]) => [i, row(j)]);
    d.pin = (i, j) => pin(i, j * ratio);
    d.ny = rows;
  }
  const mesh = new THREE.Group(); mesh.name = 'cloth-' + name; mesh.matrixAutoUpdate = false; const pieces = panels.map(p => new Piece(stage.renderer, p, src)); for (const p of pieces) { p.sim.incremental = !!stage.quality; mesh.add(p.mesh); } stage.scene.add(mesh);
  let on = true, was = false, fresh = true, skipped = false, half = false;
  // When standing still, solve the surcoat on the opposite tick to the
  // standard. The renderer interpolates both at the current display rate.
  let stagger = false;
  return { mesh, sims: pieces.map(p => p.sim),
    fixedUpdate(dt, wind) {
      const rate = on ? cadence() : 0;
      if (!rate) { was = skipped = false; return; }
      const reset = !was || fresh;
      was = true; fresh = false;
      // Change pace only between two steps. A half step not yet shown to its
      // end is finished first; the first slow step starts from what is on screen.
      const slow = half; half = rate === 2 || (slow && !skipped && !reset);
      if (half && slow && !reset && !skipped && !stagger) { skipped = true; return; }
      stagger = reset && half && name !== 'banner';
      for (let i = 0; i < pieces.length; i++) {
        const s = pieces[i].sim;
        if (reset) s.reset(wind);
        else s.step(skipped ? dt * 2 : dt, wind);
      }
      skipped = false;
    },
    present(al) {
      mesh.visible = was && on;
      if (mesh.visible) for (let i = 0; i < pieces.length; i++) {
        pieces[i].present(half ? (al + Number(skipped)) * .5 : al);
      }
    },
    reset() { fresh = true; was = half = skipped = stagger = false; }, setVisible(v) { on = v; if (!v) mesh.visible = false; }, dissolve(f) { for (const p of pieces) { p.mat.u.ckDis.value = f; p.mesh.castShadow = f < 0.6; } },
    dispose() { mesh.removeFromParent(); for (const p of pieces) p.dispose(); } };
}

/** short cords that tie the banner to the yard, in weapon space */
function ties() {
  const g = new THREE.TorusGeometry(0.041, 0.0052, 5, 14), m = new THREE.MeshStandardMaterial({ color: 0x2a2017, roughness: 0.95 }), o = new THREE.InstancedMesh(g, m, TIES.length * 2), d = new THREE.Object3D(); let k = 0;
  for (const i of TIES) for (const s of [0, 1]) { d.position.set(tieX(i) + (s - 0.5) * 0.012, YARD_Y - 0.012, 0.008); d.rotation.set(0.25 * (s - 0.5), Math.PI / 2 + (s - 0.5) * 0.5 + Math.sin(i * 7) * 0.15, 0); d.scale.set(0.95, 1.05, 1); d.updateMatrix(); o.setMatrixAt(k++, d.matrix); }
  o.castShadow = o.receiveShadow = true; o.layers.enable(1); o.name = 'ties'; return o;
}

const A: Vec3 = [0, 0, 0], ZERO = [0, 0, 0] as const;
export function createCloth(kind: ClothKind, actor: Actor, stage: StageLike): Cloth {
  const def = actor.kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON, rest = new Map(def.bones.map(b => [b.name, b.rest])), out = { p: [0, 0, 0] as Vec3, q: [0, 0, 0, 1] as [number, number, number, number] };
  const S = (actor as RigActor).solver, obj = kind === 'banner' ? actor.weaponObject('standard') : null, yq = quat(), UP = vec(0, 1, 0), tp = vec(), m = new THREE.Vector3(), mq = new THREE.Quaternion(), ms = new THREE.Vector3();
  const held = () => actor.segment('standard', A, A, A, A);
  const src: Frames = {
    get(n, p, q) {
      if (n !== '@') { actor.bone(n, out); set3(p, out.p[0], out.p[1], out.p[2]); for (let i = 0; i < 4; i++) q[i] = out.q[i]; return; }
      if (held()) { qaxis(yq, UP, actor.yaw); qrot(tp, yq, S.gripP[1]); set3(p, tp[0] + actor.x, tp[1] + actor.y, tp[2] + actor.z); qmul(q, yq, S.gripQ[1]); return; }
      if ((actor as RigActor).movingPole?.(p,q)) return;
      // let go: it stands still in the world. Until the rig has drawn it there once, keep the last grip
      if (obj!.parent === actor.root) { obj!.updateWorldMatrix(true, false); obj!.matrixWorld.decompose(m, mq, ms); set3(p, m.x, m.y, m.z); q[0] = mq.x; q[1] = mq.y; q[2] = mq.z; q[3] = mq.w; }
    }, origin: n => n === '@' ? ZERO : rest.get(n)! };
  const panels = kind === 'banner' ? [bannerPanel(actor.kind)] : kind === 'tabard' ? [tabardPanel(1), tabardPanel(-1)] : kind === 'mantle' ? [mantlePanel()] : [cloakPanel()];
  const camera = stage.quality === 'low' ? stage.camera : undefined;
  let distant = false;
  const cadence = () => {
    // Detached standards can still be on screen when their owner is gone.
    if (obj && !held()) return obj.visible ? (camera ? 2 : 1) : 0;
    if (!camera) return 1;
    if (!actor.root.visible) return 0;
    const e = camera.matrixWorld.elements, x = actor.x - e[12], z = actor.z - e[14];
    const d2 = x*x + z*z;
    const still = actor.clip === 'vigil';
    if (d2 < 100) { distant = false; return still ? 2 : 1; }
    // Include the pole, shadows and the reflection in the margin.
    const depth = -x*e[8] - z*e[10], side = Math.abs(x*e[0] + z*e[2]);
    if (Math.abs(e[9]) < .65 && (depth < -7 || side > depth / camera.projectionMatrix.elements[0] + 8)) return 0;
    distant = d2 > (distant ? 14*14 : 17*17);
    // At half pace the cloth is shown a tick late. In a blow the yard covers
    // most of a metre in that tick, and the banner would come off it.
    if (obj && actor.clip && /^p\d\./.test(actor.clip)) return 1;
    return distant || still ? 2 : 1;
  };
  const c = make(stage, panels, src, kind, cadence);
  const reset = c.reset;
  c.reset = () => { distant = false; reset(); };
  if (obj) { const t = ties(); obj.add(t); const d = c.dispose; c.dispose = () => { t.removeFromParent(); t.geometry.dispose(); d(); }; } return c;
}

/** The standard standing on its own in the ground (phase two, and the ending). Add the sculpted pole to `pole`. */
export function createPlantedBanner(stage: StageLike, o: { x?: number; z?: number; yaw?: number; lean?: number } = {}): PlantedBanner {
  const P: F = vec(), Q: F = quat(), pole = new THREE.Group(), e = new THREE.Euler(0, 0, 0, 'YXZ'); pole.name = 'planted-standard'; pole.add(ties()); stage.scene.add(pole);
  const src: Frames = { get(_n, p, q) { p.set(P); q.set(Q); }, origin: () => ZERO }, c = make(stage, [bannerPanel(null)], src, 'planted', () => 1), set = c.setVisible;
  const sync = () => { set3(P, pole.position.x, pole.position.y, pole.position.z); Q[0] = pole.quaternion.x; Q[1] = pole.quaternion.y; Q[2] = pole.quaternion.z; Q[3] = pole.quaternion.w; };
  const b: PlantedBanner = Object.assign(c, { pole,
    setVisible(v: boolean) { set(v); pole.visible = v; },
    place(x: number, z: number, yaw: number, lean = 0.035, depth = 0.22) { e.set(lean, yaw, lean * 0.4); pole.quaternion.setFromEuler(e); pole.position.set(0, 1.35, 0).applyQuaternion(pole.quaternion); pole.position.x += x; pole.position.y -= depth; pole.position.z += z; sync(); c.reset(); },
    takeFrom(from: Cloth, obj: THREE.Object3D) { obj.updateWorldMatrix(true, false); obj.matrixWorld.decompose(pole.position, pole.quaternion, new THREE.Vector3()); sync(); c.fixedUpdate(0, createWind()); c.sims[0].adopt(from.sims[0]); } });
  b.place(o.x ?? 0, o.z ?? 0, o.yaw ?? 0, o.lean); return b;
}
void BANNER_H;
