// Instanced sets with CPU culling and distance LOD. Buffers are rewritten only when the view has moved enough.
import * as THREE from 'three';
import type { Geo } from './kit.ts';

export interface Lod { geo: THREE.BufferGeometry; mat: THREE.Material; to: number; /** first metre at which this one is used (its neighbours live in another flock) */ from?: number; shadow?: boolean }
export class View { // conservative horizontal cone test, shared by all flocks
  cut = false;
  x = 0; z = 0; y = 0; private dx = 0; private dz = -1; private s = 1; private c = 0; fx = 0; fz = 0; ver = 0; private lx = 1e9; private lz = 0; private ldx = 0; private ldz = 0; private ls = 0; all = false; /** squared: how much nearer a long lens brings things (1 at the playing lens) */ lens = 1;
  update(cam: THREE.PerspectiveCamera, focus: THREE.Vector3) {
    const e = cam.matrixWorld.elements; let dx = -e[8], dz = -e[10]; const l = Math.hypot(dx, dz), pitch = Math.abs(e[9]); this.x = e[12]; this.y = e[13]; this.z = e[14]; this.fx = focus.x; this.fz = focus.z;
    const all = l < 0.55 || e[13] > 9;
    const moved = Math.hypot(this.x - this.lx, this.z - this.lz);
    const turned = (dx * this.ldx + dz * this.ldz) / (l || 1);
    this.cut = all !== this.all || moved > 2 || turned < .987;
    this.all = all; if (l > 1e-4) { dx /= l; dz /= l; }
    const hv = Math.tan(cam.fov * Math.PI / 360); this.lens = Math.min(1, (hv / 0.42) ** 2); const half = Math.atan(hv * cam.aspect * (1 + pitch * 0.6)) + 0.13;
    if (this.cut || moved > 0.7 || turned < 0.9982 || Math.abs(half - this.ls) > 0.03) { this.ver++; this.lx = this.x; this.lz = this.z; this.ldx = dx; this.ldz = dz; this.ls = half; this.dx = dx; this.dz = dz; this.s = Math.sin(half); this.c = Math.cos(half); }
  }
  sees(x: number, z: number, r: number) { if (this.all) return true; const a = x - this.x, b = z - this.z, f = a * this.dx + b * this.dz, s = Math.abs(a * this.dz - b * this.dx); return s * this.c - f * this.s < r + 1.2; }
}
export class Flock {
  readonly meshes: THREE.InstancedMesh[] = []; private m: Float32Array; private n: number; private ver = -1; private lods: Lod[]; private r: number;
  private counts: Uint32Array;
  private cells: { x: number; z: number; start: number; end: number; data: Float32Array }[] = [];
  private ranges: { start: number; count: number }[];
  /** shadow/mirror stand-in, sorted so that the first \`nearCount\` are close to the focus */
  proxy: THREE.InstancedMesh | null = null; private near = 0; private keep: number;
  constructor(mats: THREE.Matrix4[], lods: Lod[], o: { radius: number; proxy?: Lod; keep?: number; cap?: number } ) {
    this.n = mats.length; this.m = new Float32Array(this.n * 16); this.counts = new Uint32Array(lods.length);
    this.ranges = Array.from({ length: lods.length + 1 }, () => ({ start: 0, count: 0 }));
    // Pack static transforms by 8 m cell once. A whole cell can miss
    // both the camera cone and the shadow neighbourhood.
    if (this.n >= 120) {
      const bins = new Map<number, THREE.Matrix4[]>();
      for (const mat of mats) {
        const key = Math.floor(mat.elements[12] / 8) * 4096 + Math.floor(mat.elements[14] / 8);
        let bin = bins.get(key); if (!bin) bins.set(key, bin = []); bin.push(mat);
      }
      let j = 0;
      for (const bin of bins.values()) {
        const e = bin[0].elements, x = Math.floor(e[12] / 8) * 8 + 4, z = Math.floor(e[14] / 8) * 8 + 4;
        this.cells.push({ x, z, start: j, end: j + bin.length, data: this.m.subarray(j * 16, (j + bin.length) * 16) });
        for (const mat of bin) mat.toArray(this.m, j++ * 16);
      }
    } else mats.forEach((q, i) => q.toArray(this.m, i * 16));
    this.lods = lods; this.r = o.radius; this.keep = o.keep ?? 20;
    const make = (l: Lod) => { const k = new THREE.InstancedMesh(l.geo, l.mat, Math.max(1, this.n)); k.instanceMatrix.setUsage(THREE.DynamicDrawUsage); k.frustumCulled = false; k.castShadow = !!l.shadow; k.receiveShadow = true; k.count = 0; return k; };
    for (const l of lods) this.meshes.push(make(l));
    if (o.proxy) {
      const p = this.proxy = make({ ...o.proxy, shadow: true }); p.receiveShadow = false; p.layers.enable(1); let total = 0; (p as any).setTotal = (t: number) => { total = t; p.count = Math.max(1, t); };
      p.onBeforeRender = (_r, _s, c) => { p.count = c.layers.isEnabled(0) ? 0 : total; }; p.onAfterRender = () => { p.count = Math.max(1, total); };
      p.onBeforeShadow = (_r, _o, _c, sc) => { p.count = (sc as THREE.OrthographicCamera).right < 25 ? this.near : total; }; p.onAfterShadow = () => { p.count = Math.max(1, total); };
    }
  }
  addTo(s: THREE.Object3D) { for (const m of this.meshes) s.add(m); if (this.proxy) s.add(this.proxy); return this; }
  get size() { return this.n; }
  /** the matrix that is drawn for i. Whoever writes to it calls stale() */
  at(i: number) { return this.m.subarray(i * 16, i * 16 + 16); }
  stale() { this.ver = -1; }
  update(v: View) {
    if (v.ver === this.ver) return; this.ver = v.ver; const m = this.m, L = this.lods, cnt = this.counts.fill(0), px = this.proxy, k2 = this.keep * this.keep; let a = 0, b = this.n; const pa = px?.instanceMatrix.array as Float32Array | undefined;
    const bulk = !px && L.length === 1 && L[0].to >= 1e8;
    const start2 = ((L[0].from ?? 0) + 5.66) ** 2;
    const end2 = (L[L.length - 1].to + 5.66) ** 2;
    for (let c = 0; c < (this.cells.length || 1); ++c) {
      const cell = this.cells[c];
      if (cell) {
        const d2 = (cell.x - v.x) ** 2 + (cell.z - v.z) ** 2;
        // Copy fully visible cells with one native typed-array operation.
        if (bulk && d2 > start2 && v.sees(cell.x, cell.z, this.r - 5.66)) {
          (this.meshes[0].instanceMatrix.array as Float32Array).set(cell.data, cnt[0] * 16);
          cnt[0] += cell.end - cell.start; continue;
        }
        if (!px && d2 > end2 || d2 > (this.keep + 5.66) ** 2 && !v.sees(cell.x, cell.z, this.r + 5.66)) continue;
      }
      for (let i = cell?.start ?? 0, end = cell?.end ?? this.n; i < end; i++) {
      const o = i * 16, x = m[o + 12], z = m[o + 14], dx = x - v.x, dz = z - v.z, d2 = dx * dx + dz * dz; const vis = v.sees(x, z, this.r); if (!vis && d2 > k2) continue;
      if (vis || d2 < 9) { const d = Math.sqrt(d2 + v.y * v.y * 0.5); for (let l = 0; l < L.length; l++) if (d < L[l].to) { if (d < (L[l].from ?? 0)) break; const t = this.meshes[l].instanceMatrix.array as Float32Array, q = cnt[l]++ * 16; for (let j = 0; j < 16; j++) t[q + j] = m[o + j]; break; } }
      if (pa) { const fx = x - v.fx, fz = z - v.fz, q = (fx * fx + fz * fz < 24 * 24 ? a++ : --b) * 16; for (let j = 0; j < 16; j++) pa[q + j] = m[o + j]; }
    }
    }
    for (let l = 0; l < this.meshes.length; l++) {
      const k = this.meshes[l]; k.count = cnt[l]; k.visible = cnt[l] > 0;
      if (k.visible) this.upload(k.instanceMatrix, l, k.count);
    }
    if (px && pa) {
      const tail = this.n - b; pa.copyWithin(a * 16, b * 16, this.n * 16);
      this.near = a; (px as any).setTotal(a + tail); this.upload(px.instanceMatrix, cnt.length, a + tail);
    }
  }
  private upload(at: THREE.InstancedBufferAttribute, index: number, count: number) {
    if (!count) return;
    at.clearUpdateRanges();
    if (count < at.count) {
      const range = this.ranges[index];
      range.count = count * 16;
      at.updateRanges.push(range);
    }
    at.needsUpdate = true;
  }
}
export const one = (g: Geo, mat: THREE.Material, o: { mirror?: boolean; shadow?: boolean } = {}) => { const m = new THREE.Mesh(g.build(), mat); m.castShadow = o.shadow ?? true; m.receiveShadow = true; if (o.mirror ?? true) m.layers.enable(1); m.matrixAutoUpdate = false; return m; };
/** a one-off thing with a near and a far mesh. The far one also stands in for it in the water */
export class Pair {
  readonly group = new THREE.Group(); near: THREE.Mesh; far: THREE.Mesh; private x: number; private z: number; private on = -1; private d: number;
  private r: number; private seen = true;
  constructor(hi: THREE.BufferGeometry, lo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, d: number, o: { shadow?: boolean; mirror?: boolean; yaw?: number } = {}) {
    this.d = d; this.x = x; this.z = z; this.near = new THREE.Mesh(hi, mat); this.far = new THREE.Mesh(lo, mat); for (const m of [this.near, this.far]) { m.position.set(x, y, z); m.rotation.y = o.yaw ?? 0; m.updateMatrix(); m.matrixAutoUpdate = false; m.receiveShadow = true; this.group.add(m); } if (o.mirror ?? true) this.far.layers.enable(1); hi.computeBoundingSphere(); this.r = hi.boundingSphere!.radius + hi.boundingSphere!.center.length();
    // the light only ever sees the simple one. In the eye's own pass it draws nothing while the fine one stands there
    const f = this.far; f.castShadow = o.shadow ?? true; f.onBeforeRender = (_r, _s, c) => { if (this.on && c.layers.isEnabled(0)) lo.setDrawRange(0, 0); }; f.onAfterRender = () => { lo.setDrawRange(0, Infinity); }; }
  get tris() { return this.seen ? (this.on ? this.near : this.far).geometry.index!.count / 3 : 0; }
  update(v: View) { const e = Math.hypot(v.x - this.x, v.z - this.z); this.seen = v.sees(this.x, this.z, this.r); const n = e < this.d ? 1 : 0; if (n === this.on) return; this.on = n; n ? this.near.layers.enable(0) : this.near.layers.disable(0); }
}
