// What stands round the ring besides the host. Two things only, and each has its reason.
// The masts: each great house of the host set up its colours at the edge of the king's ground, on a whole young ash, propped with three
// stakes against the wind. The cloth went first. The flood leaned them, and broke two.
// The jam: two baggage wagons came down with the water and ran into the first company that still held. The first reared up against the men,
// the second rode under it and turned over. Everything that floated after them stopped there too.
// Like places.ts: every builder works round its own foot, y = 0 at the ground, and lists what it presses into the marsh.
import * as THREE from 'three';
import { Geo, M, SURF, type V3, rng } from './kit.ts';
import { drum, tatter } from './arms.ts';
import { wagon, type Marks, type Place } from './places.ts';
import { hang } from './poles.ts';
import { cartwheel, coil, rope, timber } from './timber.ts';
import { FALLEN, JAM, MASTS } from './field.ts';

const E = Math.PI, rad = (deg: number) => deg / 180 * E;
const blank = (): Marks => ({ heaps: [], seats: [], pits: [] });

/** the tower that fell: it lies on its side, its boarding bridge in the air. In world coordinates, y = 0 at sea level */
export function fallenTower(): THREE.Matrix4 {
  const a = rad(FALLEN.at), t = rad(FALLEN.to), y = new THREE.Vector3(Math.sin(t), FALLEN.rise, -Math.cos(t)).normalize(), z = new THREE.Vector3(0, 1, 0).addScaledVector(y, -y.y).normalize().applyAxisAngle(y, FALLEN.roll), x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(Math.sin(a) * FALLEN.r, 0.55, -Math.cos(a) * FALLEN.r);
}
export function mast(i: number, hi = true): Place {
  const c = MASTS[i], g = new Geo(), m = blank(), R = rng(530 + i * 7), a = rad(c.to), L = c.h + 0.7, t = Math.tan(c.lean);
  const at = (y: number): V3 => [Math.sin(a) * t * y, y, -Math.cos(a) * t * y]; // the line of the shaft, leaning the way the water went
  g.add(timber(at(-0.7), at(c.h), 0.175, 0.168, { seed: 41 + i, hi, wane: 0.95, taper: c.broke ? 0.22 : 0.46, sag: 0.07 + 0.08 * R(), to: [Math.cos(a), 0, Math.sin(a)], twist: 0.2, tornB: c.broke ? 0.42 : 0, mat: SURF.bark, ao: 0.9 })); m.seats.push([0, 0, Math.atan2(-Math.cos(a), Math.sin(a)), c.lean, 2.6]); m.heaps.push([1, 0, 0, 0.42, 0.36, R() * 6, 0.07, 0.2]);
  // three stakes hold it, one has let go
  for (let k = 0; k < 3; k++) { const q = a + 0.5 + k * 2.09 + (R() - 0.5) * 0.4, d = 1.05 + 0.35 * R(), y = k === 1 ? 0.55 : 1.35 + 0.35 * R(), p = at(y), x = Math.sin(q) * d, z = -Math.cos(q) * d, f = k === 1 ? 0.45 : 1.04; g.add(timber([x * 1.18, -0.30, z * 1.18], [x + (p[0] - x) * f, y, z + (p[2] - z) * f], 0.092, 0.086, { seed: 60 + i * 5 + k, hi, wane: 0.85, taper: 0.2, tornB: k === 1 ? 0.16 : 0, mat: SURF.bark })); m.seats.push([x, z, Math.atan2(-z, -x), 0.65, 1.6]); if (k !== 1 && hi) g.add(coil(at(y - 0.04), [0, 1, 0], [1, 0, 0], 0.115, 0.10, 3, 0.012, i * 3 + k, false)); }
  if (c.yard) { const y = c.h * 0.87, w = 1.05 + 0.3 * R(), tilt = (R() - 0.35) * 0.5, u = rad(c.at + 90), p = at(y), U: V3 = [Math.sin(u), 0, -Math.cos(u)], end = (s: number): V3 => [p[0] + U[0] * w * s, y + tilt * s, p[2] + U[2] * w * s], l = end(-1), r = end(c.yard < 2 ? 1 : 0.35); // the yard hangs by what is left of its lashing
    g.add(timber(l, r, 0.078, 0.074, { seed: 80 + i, hi, wane: 0.9, taper: 0.1, sag: 0.03, tornB: c.yard < 2 ? 0 : 0.2, mat: SURF.bark })); g.add(coil(p, [U[0], 0.5, U[2]], [0, 1, 0], 0.12, 0.10, 4, 0.013, i + 2, false));
    g.add(tatter(w * (c.yard < 2 ? 1.8 : 1.1), 1.9 + 0.8 * R(), 31 + i * 3, hi ? 16 : 9, hi ? 14 : 9, { mat: SURF.rag, strips: 6 }), new THREE.Matrix4().makeRotationY(-u + E / 2).setPosition(l[0], l[1] - 0.03, l[2]));
    g.add(rope([r, [r[0] * 0.98, r[1] - 0.7, r[2] * 0.98], [r[0] * 0.97 + 0.03, r[1] - 1.5 - R(), r[2] * 0.97]], 0.011, { hi, seed: 4 + i })); }
  return { geo: g, marks: m };
}

/** seen from the ring: the water came from the right */
export function jam(hi = true): Place {
  const g = new Geo(), m = blank(), yaw = -rad(JAM.at), turn = new THREE.Matrix4().makeRotationY(yaw), c = Math.cos(yaw), s = Math.sin(yaw), l = new Geo();
  const set = (p: V3, ...r: [V3, number][]) => { const q = new THREE.Quaternion(); for (const [x, a] of r) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...x), a)); return new THREE.Matrix4().compose(new THREE.Vector3(...p), q, new THREE.Vector3(1.06, 1.06, 1.06)); }, X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
  const heap = (k: number, x: number, z: number, rx: number, rz: number, r: number, h: number, lean = 0.2) => m.heaps.push([k, x * c + z * s, -x * s + z * c, rx, rz, r + yaw, h, lean]);
  l.add(wagon(6, false), set([-0.75, 1.28, -0.25], [Z, 0.40], [Y, 0.62], [X, -E / 2 + 0.10])); // reared up against the company
  l.add(wagon(13, false), set([1.55, 0.40, 0.25], [Y, 1.22], [X, 0.16], [Z, 1.95])); // turned over in front of it, wheels to the sky
  // the poles they were drawn by: one still points where it was going, the other is split and drinks
  l.add(timber([-1.30, 2.55, -0.10], [-2.55, 5.35, 0.25], 0.115, 0.11, { seed: 71, hi, wane: 0.75, taper: 0.3, sag: 0.06 })); l.add(timber([2.85, 0.75, 0.35], [5.0, -0.10, 0.95], 0.11, 0.11, { seed: 72, hi, wane: 0.75, taper: 0.2, sag: 0.05, tornB: 0.36 }));
  // drift: beams of a bridge nobody will need again
  for (const [a, b, w, k] of [[[-2.9, -0.15, 0.95], [1.1, 1.25, 0.72], 0.15, 73], [[-0.4, -0.12, 1.25], [3.4, 0.55, 0.9], 0.13, 74], [[-2.2, -0.2, -0.9], [-1.5, 3.1, 0.3], 0.10, 75], [[0.5, -0.2, 1.5], [0.15, 2.5, -0.1], 0.085, 76]] as [V3, V3, number, number][]) l.add(timber(a, b, w, w * 0.92, { seed: k, hi, wane: 0.8, taper: 0.15, sag: 0.04, tornB: k % 2 ? 0.25 : 0, mat: k % 2 ? SURF.wood : SURF.bark }));
  l.add(cartwheel(0.6, hi, 1.1, 7), M([3.05, 0.22, 1.05], [-1.05, 0.5, 0.3])); l.add(drum(hi), M([-1.95, 0.02, 1.45], [0.5, 0.4, 0.9]));
  l.add(hang(1.35, 1.9, 94, hi ? 20 : 8, hi ? 24 : 8, { mat: SURF.canvas, spread: 1.25, rips: 6, sag: 0.14 }), M([-1.75, 2.70, 0.50], [0.05, 0.35, 0.16]));
  g.add(l, turn);
  heap(1, -0.7, 0.1, 1.5, 1.0, 0.2, 0.13); heap(1, 1.7, 0.4, 1.7, 0.9, -0.1, 0.10); heap(1, -3.2, 0.3, 2.4, 0.9, 0.05, 0.15); heap(2, 0.4, 1.3, 1.6, 0.4, 0.1, 0.05); heap(2, 3.0, 1.0, 0.7, 0.4, 0.3, 0.05); // the silt lies in its lee
  return { geo: g, marks: m };
}
