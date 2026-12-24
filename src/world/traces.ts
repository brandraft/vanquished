// Who passed here: the column that marched in, the two wagons it dragged to the gate, one horse that went back, and
// every claimant who circled the bearer since. Written into the ground before anything else is planted.
import * as THREE from 'three';
import { LAYOUT } from '../core/types.ts';
import { rng, vnoise } from './kit.ts';
import { FALLEN, FLOW, JAM, banks } from './field.ts';
import type { GroundBake } from './groundbake.ts';

const E = Math.PI, polar = (at: number, r: number): [number, number] => [Math.sin(at / 180 * E) * r, -Math.cos(at / 180 * E) * r];
export function traces(real: GroundBake, free: (x: number, z: number) => boolean) {
  // nobody drove over the graves or the fire: marks stop short of them
  const b = { print: (...a: Parameters<GroundBake['print']>) => { if (free(a[1], a[2])) real.print(...a); }, strip: (pts: [number, number][], ...r: [number, number, number, number]) => { let run: [number, number][] = []; for (const p of pts) if (free(p[0], p[1])) run.push(p); else { if (run.length > 5) real.strip(run, ...r); run = []; } if (run.length > 5) real.strip(run, ...r); } };
  const R = rng(4401), C = new THREE.CatmullRomCurve3([[4.6, 78], ...LAYOUT.path, [0, 18], [0.4, 12]].map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'), L = C.getLength(), P = new THREE.Vector3(), T = new THREE.Vector3();
  /** point `o` metres right of the road at distance s, and the way on */
  const on = (s: number, o: number): [number, number, number, number] => { const u = Math.min(1, Math.max(0, s / L)); C.getPointAt(u, P); C.getTangentAt(u, T); return [P.x - T.z * o, P.z + T.x * o, T.x, T.z]; };
  const yaw = (dx: number, dz: number) => Math.atan2(-dx, dz); // local +y of a print to world
  // wagons: iron tyres 1.34 m apart. The second one swung wide of the graves and bogged before the fire
  for (const [o0, s0, s1, sd, dp] of [[-0.9, 0, 51.5, 1, 1], [1.5, 4, 40, 5, 0.85], [0.2, 20, 52, 9, 0.6]] as const) for (const g of [-0.67, 0.67]) { const pts: [number, number][] = []; for (let s = s0 as number; s < s1; s += 0.3) { const o = o0 + 0.75 * vnoise(s * 0.11, sd) + 0.16 * vnoise(s * 0.5, sd + 3) + g; const [x, z] = on(s, o); pts.push([x, z]); } b.strip(pts, 0.36, 0, dp, sd + g); }
  for (const [o0, s0, s1, h, sd] of [[0.3, 0, 66, 0.9, 1], [-2.2, 6, 34, 0.45, 2], [2.4, 14, 47, 0.5, 3]] as const) { const pts: [number, number][] = []; for (let s = s0 as number; s < s1; s += 0.6) { const [x, z] = on(s, o0 + vnoise(s * 0.13, sd + 20) * 0.9); pts.push([x, z]); } b.strip(pts, h, 1, 0.8, sd + 40); }
  // water finds its own way across the road
  for (const [s0, o0, a] of [[9, -4.5, 0.5], [17.5, 4.4, 2.8], [24, -4, 0.2], [31, 4.6, 3.3], [37, -5, 0.4], [44, 5, 2.7]] as const) { let [x, z] = on(s0, o0), d = a as number; const pts: [number, number][] = []; for (let i = 0; i < 26; i++) { pts.push([x, z]); d += vnoise(i * 0.4, s0) * 0.35; x += Math.cos(d) * 0.22; z += Math.sin(d) * 0.22; } b.strip(pts, 0.2, 2, 0.9, s0); }
  const walk = (at: (s: number) => [number, number, number, number], s0: number, s1: number, step: number, wide: number, dep: number, sc: number, kind: 0 | 1 = 0) => { const age = 0.10 + 0.90 * Math.pow(R(), 1.9); let f = 1; for (let s = s0; s < s1; s += step * (0.86 + 0.28 * R())) { f = -f; const [x, z, dx, dz] = at(s), w = wide * f + (R() - 0.5) * 0.05; if (R() < 0.05 + 0.22 * (0.5 + 0.5 * vnoise(x * 0.9, z * 0.9))) continue; /* the ground did not take every step */ b.print(kind, x - dz * w, z + dx * w, yaw(dx, dz) - f * 0.13 + (R() - 0.5) * 0.22, dep * age * (0.30 + 0.95 * R()), sc * (0.95 + 0.1 * R()), f); } };
  for (let i = 0; i < 24; i++) { const o = (R() - 0.5) * 6.4, s0 = R() * 26, s1 = Math.min(L - 2, s0 + 14 + R() * 44), k = R() * 9, back = R() < 0.12; const o2 = Math.abs(o) > 1.7 ? o * 0.55 : o; walk(s => { const q = back ? s1 + s0 - s : s; const [x, z, dx, dz] = on(q, (q > 40 ? o2 : o) + 0.35 * vnoise(q * 0.2, k)); return back ? [x, z, -dx, -dz] : [x, z, dx, dz]; }, s0, s1, 0.70 + 0.1 * R(), 0.09, 0.021, 1); }
  // four beats of a horse, at a walk, away from the field
  for (const [off, w, ph] of [[0, 0.12, 0], [0.12, 0.13, 0.4]] as const) walk(s => { const [x, z, dx, dz] = on(58 - s + off, 1.9 - 0.4 * Math.sin(s * 0.2)); return [x, z, -dx, -dz]; }, 4 + ph, 52, 0.82, w, 0.030, 1, 1);
  // the ring: arcs of careful feet round one man, scuffles where it was decided, and his own great prints where he always returns
  for (let i = 0; i < 34; i++) { const r = 3.4 + R() * 9.5, a0 = R() * 2 * E, sg = R() < 0.5 ? 1 : -1, l = 2 + R() * 7, k = R() * 9; walk(s => { const a = a0 + sg * s / r, q = r + 0.8 * vnoise(s * 0.4, k); return [Math.cos(a) * q, Math.sin(a) * q, -Math.sin(a) * sg, Math.cos(a) * sg]; }, 0, l, 0.55, 0.12, 0.019, 1); }
  for (let i = 0; i < 14; i++) { const a = R() * 2 * E, r = 3 + R() * 10, cx = Math.cos(a) * r, cz = Math.sin(a) * r; for (let k = 0; k < 9; k++) { const x = cx + (R() - 0.5) * 1.5, z = cz + (R() - 0.5) * 1.5; b.print(R() < 0.25 ? 2 : 0, x, z, R() * 6.28, 0.014 + 0.012 * R(), 1, R() < 0.5 ? 1 : -1); } }
  for (let i = 0; i < 22; i++) { const a0 = R() * 2 * E, r = 1.2 + R() * 6, sg = R() < 0.5 ? 1 : -1; walk(s => { const a = a0 + sg * s / r; return [Math.cos(a) * r, Math.sin(a) * r, -Math.sin(a) * sg, Math.cos(a) * sg]; }, 0, 2 + R() * 5, 1.15, 0.2, 0.034, 1.85); }
  // What was dragged to its place across this ground still shows how it came. The two wagons were let in at the gate and pushed over the long bank
  // to where they stuck; the tower was rolled out by the other side, until its own bank gave way under it. Where a wheel cut below the water it stands full
  const drag = (way: [number, number][], gauge: number, half: number, depth: number, seed: number, wander: number) => { const c = new THREE.CatmullRomCurve3(way.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'), l = c.getLength(), n = Math.ceil(l / 0.3);
    for (const g of [-gauge / 2, gauge / 2]) { const pts: [number, number][] = []; for (let i = 0; i <= n; i++) { c.getPointAt(i / n, P); c.getTangentAt(i / n, T); const o = g + wander * vnoise(i * 0.045, seed) + 0.08 * vnoise(i * 0.3, seed + 5); pts.push([P.x - T.z * o, P.z + T.x * o]); } b.strip(pts, half, 4, depth, seed + g); } };
  const jam = polar(JAM.at, JAM.r), foot = polar(FALLEN.at, 27.5);
  drag([[0.2, 21], [1.6, 12], [0.6, 3.2], [-4, -3.0], [-9.5, -4.3], [-15.5, -5.2], [-18.9, -10.2], [jam[0] + 1.2, jam[1] + 2.4]], 1.34, 0.62, 1.25, 12, 0.5); drag([[1.0, 22], [-1.2, 13], [-2.2, 4.4], [-7, -1.6], [-12.4, -3.0], [-18.2, -4.6], [-20.6, -10.8], [jam[0] - 0.8, jam[1] + 2.8]], 1.34, 0.62, 1.05, 17, 0.6);
  drag([[2.0, 22], [3.4, 14.0], [8.4, 9.0], [14.2, 8.8], [18.6, 12.6], foot], 3.1, 0.62, 1.35, 23, 0.4);
  // every bank was held: a way trodden up to it from the ring, the front edge stamped to mud by men who stood there for hours, and rills that have run off it since
  for (const [k, q] of banks().entries()) { const l = Math.hypot(q.x, q.z), ux = q.x / l, uz = q.z / l, foot = l - q.d - 0.3;
    for (const o of [-0.45, 0.3]) { const pts: [number, number][] = [], g = q.a * o + (R() - 0.5) * 2; for (let i = 0; i <= 22; i++) { const m = foot - 7 + i * 0.5, w = g * (0.35 + 0.65 * i / 22) + 0.9 * vnoise(i * 0.16, k * 3 + o); pts.push([ux * m + q.tx * w, uz * m + q.tz * w]); } b.strip(pts, 0.95, 1, 1.5, k * 2 + o + 70); }
    { const pts: [number, number][] = []; for (let i = 0; i <= 24; i++) { const w = (i / 12 - 1) * q.a * 0.95, m = foot + 0.6 * vnoise(i * 0.3, k); pts.push([ux * m + q.tx * w, uz * m + q.tz * w]); } b.strip(pts, 1.0, 1, 1.6, k + 90); }
    for (let i = 0; i < 9; i++) { const w = (i / 4 - 1) * q.a + R() - 0.5; if (free(ux * foot + q.tx * w, uz * foot + q.tz * w)) real.heap(3, ux * (foot + 0.8 * R()) + q.tx * w, uz * (foot + 0.8 * R()) + q.tz * w, 1.0 + 1.1 * R(), 0.8 + 0.7 * R(), R() * 6.28, 0.02 + 0.03 * R()); }
    for (let i = 0; i < 46; i++) { const w = (R() - 0.5) * 2 * q.a, m = foot + (R() - 0.35) * 2.4; b.print(R() < 0.12 ? 2 : 0, ux * m + q.tx * w, uz * m + q.tz * w, yaw(ux, uz) + (R() < 0.7 ? E : 0) + (R() - 0.5) * 1.3, 0.020 + 0.016 * R(), 1, R() < 0.5 ? 1 : -1); }
    for (let i = 0; i < 4; i++) { let w = (R() - 0.5) * 1.7 * q.a, m = foot + 1.6; const pts: [number, number][] = []; for (let j = 0; j < 20; j++) { pts.push([ux * m + q.tx * w, uz * m + q.tz * w]); m -= 0.24; w += 0.20 * vnoise(j * 0.35, k * 5 + i) + 0.04 * (FLOW[0] * q.tx + FLOW[1] * q.tz); } b.strip(pts, 0.2, 2, 1.1, k * 4 + i + 110); } }
  for (const [x, z, y] of [[-0.24, 0.05, -0.2], [0.26, -0.02, 0.22]]) b.print(0, x, z, E + y, 0.045, 1.9, x > 0 ? 1 : -1);
  // one pair of feet stood a while before each grave
  for (const w of LAYOUT.weapons) for (const f of [-1, 1]) real.print(0, w.x + 0.1 + f * 0.11, w.z + 0.86 + 0.05 * f, -f * 0.16, 0.017, 1, f);
}
