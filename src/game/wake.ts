// The opening take. One unbroken path from the mud to the play camera: the eye lies in the water beside him, rises because he rises, comes round his
// shoulder, and has become the live game camera by the time it stops. The play pose is read from the lens each frame, never copied.
import { Quaternion, Vector3, Matrix4, type PerspectiveCamera } from 'three';
import { clamp } from './sim/math.ts';
import type { Vec3 } from '../core/types.ts';
/** e = eye, l = what it looks at: [left, up, forward] of where he lies. f = lens, r = roll in degrees, d = softness of the background, k = focus in metres */
export interface TakeKey { t: number; e: Vec3; l: Vec3; f: number; r?: number; d?: number; k?: number }
/** from..to = seconds in which the path dissolves into the live camera */
export interface Take { keys: TakeKey[]; from: number; to: number }
const CH = 10, quint = (x: number) => { x = clamp(x, 0, 1); return x * x * x * x * (35 - 84 * x + 70 * x * x - 20 * x * x * x); };
export class WakeTake {
  on = false; t = 0; dof = 0; focus = 5; /** 0 = the path, 1 = the play camera */ w = 0;
  private take: Take = { keys: [], from: 0, to: 1 }; private y = new Float64Array(0); private m = new Float64Array(0); private v = new Float64Array(CH);
  private c = 1; private s = 0; private lens = 52; private wrote = -1;
  private eye = new Vector3(); private at = new Vector3(); private up = new Vector3(0, 1, 0); private mat = new Matrix4(); private q = new Quaternion(); private roll = new Quaternion(); private axis = new Vector3(0, 0, 1);
  begin(take: Take, yaw: number) {
    this.on = true; this.t = 0; this.w = 0; this.wrote = -1; this.take = take; this.c = Math.cos(yaw); this.s = Math.sin(yaw);
    const K = take.keys, n = K.length; this.y = new Float64Array(n * CH); this.m = new Float64Array(n * CH);
    K.forEach((k, i) => this.y.set([...k.e, ...k.l, k.f, k.r ?? 0, k.d ?? 0, k.k ?? 3], i * CH));
    // cubic spline with continuous acceleration through every key and none at the ends
    const a = new Float64Array(n), b = new Float64Array(n), h = (i: number) => K[i + 1].t - K[i].t;
    for (let c = 0; c < CH; c++) { const y = (i: number) => this.y[i * CH + c], s = (i: number) => (y(i + 1) - y(i)) / h(i);
      for (let i = 0; i < n; i++) { const l = i ? h(i - 1) : 0, r = i < n - 1 ? h(i) : 0, rhs = 6 * ((i < n - 1 ? s(i) : 0) - (i ? s(i - 1) : 0)), p = 2 * (l + r) - (i ? l * a[i - 1] : 0); a[i] = r / p; b[i] = (rhs - (i ? l * b[i - 1] : 0)) / p; }
      for (let i = n - 1; i >= 0; i--) this.m[i * CH + c] = b[i] - (i < n - 1 ? a[i] * this.m[(i + 1) * CH + c] : 0); }
  }
  end() { this.on = false; this.dof = 0; }
  /** the live camera has just been placed; carry it back along the path. px, pz: the point it follows. If he already walks, the path walks with him */
  update(dt: number, cam: PerspectiveCamera, px: number, pz: number) {
    this.t += dt; const { keys: K, from, to } = this.take, T = this.t, w = this.w = quint((T - from) / (to - from)); if (w >= 1) { this.end(); return; }
    let i = 0; while (i < K.length - 2 && T >= K[i + 1].t) i++;
    const h = K[i + 1].t - K[i].t, b = clamp((T - K[i].t) / h, 0, 1), a = 1 - b, v = this.v, p = (a * a * a - a) * h * h / 6, q = (b * b * b - b) * h * h / 6;
    for (let c = 0; c < CH; c++) v[c] = a * this.y[i * CH + c] + b * this.y[(i + 1) * CH + c] + p * this.m[i * CH + c] + q * this.m[(i + 1) * CH + c];
    // it floats: the eye lies on the water, then somebody carries it
    const near = 1 - clamp(v[1] / 0.9, 0, 1), lap = near * near * 0.004;
    const e = this.eye.set(px + v[0] * this.c + v[2] * this.s, v[1] + lap * Math.sin(T * 1.7) + lap * 0.5 * Math.sin(T * 2.9 + 1), pz - v[0] * this.s + v[2] * this.c);
    this.at.set(px + v[3] * this.c + v[5] * this.s, v[4], pz - v[3] * this.s + v[5] * this.c);
    this.q.setFromRotationMatrix(this.mat.lookAt(e, this.at, this.up)); this.roll.setFromAxisAngle(this.axis, (v[7] + near * 0.5 * Math.sin(T * 1.3 + 0.6)) * Math.PI / 180); this.q.multiply(this.roll);
    cam.position.lerp(e, 1 - w); cam.quaternion.slerp(this.q, 1 - w); if (cam.fov !== this.wrote) this.lens = cam.fov; /* the play camera leaves a lens alone that is nearly right */ this.wrote = v[6] + (this.lens - v[6]) * w; if (this.wrote !== cam.fov) { cam.fov = this.wrote; cam.updateProjectionMatrix(); }
    this.dof = v[8] * (1 - w); this.focus = v[9];
  }
}
