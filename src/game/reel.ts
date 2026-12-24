// The camera of the scenes. A reel is a few long takes; inside a take the eye follows one curve whose speed and acceleration never jump. The first take grows
// out of the live play camera and the last one dissolves back into it: there is no cut into a scene and none out of it. World coordinates: everything happens at his post.
import { Quaternion, Vector3, Matrix4, type PerspectiveCamera } from 'three';
import { clamp } from './sim/math.ts';
import type { Vec3 } from '../core/types.ts';
/** e = eye, l = what it looks at, f = lens (upright angle on a wide screen), d = softness of the background, k = focus in metres (missing: what it looks at), w = the picture needs this much width */
export interface ReelKey { t: number; e: Vec3; l: Vec3; f: number; d?: number; k?: number; w?: number }
export interface Reel { /** a cut lies between two takes */ takes: ReelKey[][]; /** seconds in which the first take takes over from the live camera; round = it walks round this point instead of through it */ inn: number; round?: [number, number]; /** from..to: seconds in which it becomes the live camera again; missing: the reel holds its last picture */ out?: [number, number] }
const CH = 10, quint = (x: number) => { x = clamp(x, 0, 1); return x * x * x * x * (35 - 84 * x + 70 * x * x - 20 * x * x * x); };
const TAN = Math.PI / 360;
export class ReelCam {
  on = false; t = 0; dof = 0; focus = 5; /** 0 = the reel, 1 = the play camera */ w = 0; /** the picture has just been cut */ cut = false; take = 0;
  private reel: Reel = { takes: [], inn: 0 }; private y: Float64Array[] = []; private m: Float64Array[] = []; private v = new Float64Array(CH);
  private lens = 52; private wrote = -1;
  private e = new Vector3(); private at = new Vector3(); private up = new Vector3(0, 1, 0); private mat = new Matrix4(); private q = new Quaternion();
  // where the last picture was, for a reel that starts before the old one has ended
  private p0 = new Vector3(); private q0 = new Quaternion(); private f0 = 52; private frozen = false; private side = 0;
  /** still = the live camera has been moved away in the meantime (a mark behind a cut): leave from the picture on the screen */
  begin(reel: Reel, cam: PerspectiveCamera, still = false) {
    this.p0.copy(cam.position); this.q0.copy(cam.quaternion); this.f0 = cam.fov; this.frozen = still || this.on; this.lens = this.on ? this.lens : cam.fov;
    this.held = false; this.on = true; this.t = 0; this.w = 1; this.wrote = -1; this.take = 0; this.cut = false; this.reel = reel; this.side = 0;
    this.y = []; this.m = [];
    for (const K of reel.takes) {
      const n = K.length, Y = new Float64Array(n * CH), M = new Float64Array(n * CH), a = new Float64Array(n), b = new Float64Array(n), h = (i: number) => K[i + 1].t - K[i].t;
      K.forEach((k, i) => Y.set([...k.e, ...k.l, k.f, k.d ?? 0, k.k ?? Math.hypot(k.e[0] - k.l[0], k.e[1] - k.l[1], k.e[2] - k.l[2]), k.w ?? 1.1], i * CH));
      for (let c = 0; c < CH; c++) { const y = (i: number) => Y[i * CH + c], s = (i: number) => (y(i + 1) - y(i)) / h(i);
        for (let i = 0; i < n; i++) { const l = i ? h(i - 1) : 0, r = i < n - 1 ? h(i) : 0, rhs = 6 * ((i < n - 1 ? s(i) : 0) - (i ? s(i - 1) : 0)), p = 2 * (l + r) - (i ? l * a[i - 1] : 0) || 1; a[i] = r / p; b[i] = (rhs - (i ? l * b[i - 1] : 0)) / p; }
        for (let i = n - 1; i >= 0; i--) M[i * CH + c] = b[i] - (i < n - 1 ? a[i] * M[(i + 1) * CH + c] : 0); }
      this.y.push(Y); this.m.push(M);
    }
  }
  /** dissolve into the live camera from now on */
  leave(sec: number) { if (!this.on) return; if (this.reel.out && this.t >= this.reel.out[0]) return; this.reel = { ...this.reel, out: [this.t, this.t + Math.max(.01, sec)] }; }
  end() { this.on = false; this.dof = 0; }
  private home = new Vector3(); private held = false;
  /** call before the live camera moves: it goes on from its own last place, not from ours */
  restore(cam: PerspectiveCamera) { if (this.on && this.held) cam.position.copy(this.home); }
  /** call after the live camera has been placed */
  update(dt: number, cam: PerspectiveCamera) {
    this.home.copy(cam.position); this.held = true;
    this.t += dt; const R = this.reel, T = this.t; this.cut = false;
    let n = 0; while (n + 1 < R.takes.length && T >= R.takes[n + 1][0].t) n++; if (n !== this.take) { this.take = n; this.cut = true; }
    const K = R.takes[n], Y = this.y[n], M = this.m[n], v = this.v; let i = 0; while (i < K.length - 2 && T >= K[i + 1].t) i++;
    if (K.length < 2) for (let c = 0; c < CH; c++) v[c] = Y[c];
    else { const h = K[i + 1].t - K[i].t, b = clamp((T - K[i].t) / h, 0, 1), a = 1 - b, p = (a * a * a - a) * h * h / 6, q = (b * b * b - b) * h * h / 6;
      for (let c = 0; c < CH; c++) v[c] = a * Y[i * CH + c] + b * Y[(i + 1) * CH + c] + p * M[i * CH + c] + q * M[(i + 1) * CH + c]; }
    const e = this.e.set(v[0], v[1], v[2]); this.at.set(v[3], v[4], v[5]);
    // somebody holds it: a breath, no tremble
    e.x += .006 * Math.sin(T * .83) + .003 * Math.sin(T * 1.9 + 1); e.y += .005 * Math.sin(T * 1.13 + 2);
    this.q.setFromRotationMatrix(this.mat.lookAt(e, this.at, this.up));
    const asp = cam.aspect, fov = asp >= v[9] ? v[6] : Math.min(76, Math.atan(Math.tan(v[6] * TAN) * Math.min(2.2, v[9] / asp)) / TAN);
    if (cam.fov !== this.wrote) this.lens = cam.fov;   // the play camera leaves a lens alone that is nearly right
    const w0 = n === 0 && R.inn > 0 ? 1 - quint(T / R.inn) : 0, w1 = R.out ? quint((T - R.out[0]) / (R.out[1] - R.out[0])) : 0;
    let w = w0;
    if (w1 > 0 || !this.frozen) { w = 1 - (1 - w0) * (1 - w1); this.w = w; if (w1 >= 1) { this.end(); if (cam.fov !== this.lens) { cam.fov = this.lens; cam.updateProjectionMatrix(); } return; } }
    const live = !this.frozen || w1 > 0, P = live ? cam.position : this.p0, Q = live ? cam.quaternion : this.q0, F = live ? this.lens : this.f0; this.w = w;
    if (R.round && w0 > 0 && w0 < 1 && w1 === 0) { // round him, never through him
      const [ox, oz] = R.round, a0 = Math.atan2(P.x - ox, P.z - oz), a1 = Math.atan2(e.x - ox, e.z - oz), r0 = Math.hypot(P.x - ox, P.z - oz), r1 = Math.hypot(e.x - ox, e.z - oz); let d = a0 - a1; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
      // once a side has been chosen it is kept
      if (!this.side) this.side = Math.sign(d) || 1; if (Math.abs(d) > 2.4 && Math.sign(d) !== this.side) d += this.side * Math.PI * 2;
      const an = a1 + d * w, r = r1 + (r0 - r1) * w; e.set(ox + Math.sin(an) * r, e.y + (P.y - e.y) * w, oz + Math.cos(an) * r);
      // while it walks it keeps looking at its subject, not along a chord of the turn
      this.v0.set(0, 0, -1).applyQuaternion(Q); const far = Math.max(2, r0); this.v0.multiplyScalar(far).add(P); this.at.lerp(this.v0, w); this.q.setFromRotationMatrix(this.mat.lookAt(e, this.at, this.up));
      const s = quint((w - .6) / .4); if (s > 0) this.q.slerp(Q, s); cam.position.copy(e); cam.quaternion.copy(this.q);
    } else { e.lerp(P, w); this.q.slerp(Q, w); cam.position.copy(e); cam.quaternion.copy(this.q); }
    this.wrote = fov + (F - fov) * w; if (this.wrote !== cam.fov) { cam.fov = this.wrote; cam.updateProjectionMatrix(); }
    this.dof = v[7] * (1 - w); this.focus = v[8];
  }
  private v0 = new Vector3();
}
