// Walkable space as a signed distance field (negative = inside). Used for collision, for placing spears and for the ground.
import { LAYOUT } from '../core/types.ts';
import { TUNING } from '../core/moves.ts';
import { clamp, mix, sstep } from './kit.ts';

const P = LAYOUT.path, G = LAYOUT.gate, AR = TUNING.arenaRadius;
/** corridor half-width by depth: full at the start, opening at the fire, pinched by the wagons */
const halfW = (z: number) => {
  const open = sstep(41, 37.5, z) * (6 - LAYOUT.pathWidth);
  return mix(G.halfWidth - 0.05, LAYOUT.pathWidth + open, sstep(26.6, 31.5, z));
};
export function pathSD(x: number, z: number) {
  let d = 1e9;
  for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], ax = a[0], az = a[1], ex = b[0] - ax, ez = b[1] - az; const h = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1); d = Math.min(d, Math.hypot(x - ax - ex * h, z - az - ez * h)); }
  return d - halfW(z);
}
export const arenaSD = (x: number, z: number) => Math.hypot(x, z) - AR;
/** visual walkable distance, ignoring obstacles and the fog */
export const walkSD = (x: number, z: number) => Math.min(pathSD(x, z), arenaSD(x, z));

export const circles: [x: number, z: number, r: number][] = [
  [LAYOUT.fire.x, LAYOUT.fire.z, 0.62], [LAYOUT.fire.x + 1.0, LAYOUT.fire.z + 0.25, 0.42], [LAYOUT.fire.x + 0.3, LAYOUT.fire.z - 0.85, 0.42],
  [LAYOUT.weapons[0].x, LAYOUT.weapons[0].z, 0.5], [LAYOUT.weapons[1].x, LAYOUT.weapons[1].z, 0.48], [LAYOUT.weapons[2].x, LAYOUT.weapons[2].z, 0.5],
  ...LAYOUT.weapons.flatMap(w => [[w.x, w.z - 0.75, 0.42], [w.x, w.z - 1.4, 0.42]] as [number, number, number][]),
  [3.45, 33.95, 0.30], [-2.6, 62, 0.42], [0.72, 65.16, 0.13], [-4.8, 34.65, 0.36], // wood for the fire; a shield, a sword, a drum
];
/** the dead on the road: x0, z0, x1, z1, radius. One capsule each, so that he slides past them. Fitted to the meshes between ankle and head
 *  height; a man who is moved in world.ts must be moved here too */
export const bodies: [number, number, number, number, number][] = [
  [0.72, 66.8, 0.19, 67.71, 0.3], // reacher: beside the straight way from the waking place to the graves, not in it
  [-3.7, 28.58, -3.7, 28.58, 0.74], // reacher
  [7, 66.52, 6.99, 66.52, 0.43], // sitter
  [-2.13, 65.34, -2.11, 65.43, 0.24], // sunk
  [5.01, 51.21, 5.01, 51.21, 0.25], // sunk
  [-5.33, 60.6, -5.16, 60.73, 0.37], // bowed
  [-2.44, 45.85, -2.61, 45.91, 0.4], // bowed
  [-5.29, 31.99, -5.29, 32, 0.48], // bowed
  [1.63, 59.24, 2.27, 59.78, 0.31], // pinned
  [-3.15, 49.99, -2.64, 50.62, 0.3], // pinned
  [5.98, 30.96, 5.46, 31.39, 0.38], // pinned
  [-6.83, 56.33, -6.84, 56.34, 0.43], // curled
  [5.72, 37.19, 5.74, 37.2, 0.41], // curled
  [3.43, 54.02, 2.89, 54.94, 0.32], // crawler
  [-4.09, 37.13, -6.2, 37.17, 0.41], // crawler
];
const ROUND = new Float64Array([...circles.flatMap(c => [c[0], c[1], c[0], c[1], c[2]]), ...bodies.flat()]), ROAD = Math.min(...circles.map(c => c[1]), ...bodies.map(b => Math.min(b[1], b[3]))) - 2;
const GATE_STOP = G.z + 0.55;

/** push p to the inside of an SDF by `r`, following the gradient; tangential motion is untouched so walls slide */
function inside(p: { x: number; z: number }, r: number, f: (x: number, z: number) => number) {
  for (let i = 0; i < 4; i++) {
    const d = f(p.x, p.z) + r; if (d <= 1e-4) return;
    const e = 0.02; let gx = f(p.x + e, p.z) - f(p.x - e, p.z), gz = f(p.x, p.z + e) - f(p.x, p.z - e); const l = Math.hypot(gx, gz);
    if (l < 1e-6) { p.x += (0 - p.x) * 0.01; continue; } p.x -= gx / l * d; p.z -= gz / l * d;
  }
}
// Smooth union keeps the mouth of the gate free of a snagging corner.
const openField = (x: number, z: number) => { const a = Math.min(pathSD(x, z), Math.hypot(x, Math.max(0, 19 - z, z - 26)) - G.halfWidth + 0.05), b = arenaSD(x, z), k = 0.7, h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** the man who holds the pole in phase two, and the pole itself: one circle round both. Solid for both men while `on` is true.
 *  Whoever stands inside when it begins is led out at a walk, never thrown. The giant comes in fast, so his way is bent before he touches */
export const bearer = { on: false, /** for the giant too; not when he walks back to stand beside him */ giant: true, x: 1.112, z: -0.1504, r: 0.46 };
const OUT = 0.9 / 60;
interface Track { x: number; z: number; have: number; side: number }
const man: Track = { x: 0, z: 0, have: -1, side: 1 }, giant: Track = { x: 0, z: 0, have: -1, side: 1 };
function passBy(p: { x: number; z: number }, r: number) {
  const w = r > 0.5 ? giant : man, full = bearer.r + r + (w === giant ? 0.3 : 0); /* his arms and knees reach further than his circle */ let nx = w.x - bearer.x, nz = w.z - bearer.z, d = Math.hypot(nx, nz);
  if (w.have < 0) { w.x = p.x; w.z = p.z; w.have = Math.min(full, Math.hypot(p.x - bearer.x, p.z - bearer.z)); return; }
  const vx = p.x - w.x, vz = p.z - w.z, v = Math.hypot(vx, vz), bend = 1 + v * 9;
  if (w === giant && v > 1e-6 && v < 0.6 && d > 1e-3 && d < full + bend) {
    nx /= d; nz /= d; const into = -(vx * nx + vz * nz);
    if (into > 0) { // turn the step towards the tangent, all of it at the circle, none of it at arm's length; its length stays
      const across = vz * nx - vx * nz; if (Math.abs(across) > 0.12 * v) w.side = Math.sign(across);
      const k = 1 - sstep(full, full + bend, d), a = across + w.side * into * k, b = -into * (1 - k), q = v / (Math.hypot(a, b) || 1);
      p.x = w.x + (nx * b - nz * a) * q; p.z = w.z + (nz * b + nx * a) * q;
    }
  }
  w.have = Math.min(full, w.have + OUT);
  nx = p.x - bearer.x; nz = p.z - bearer.z; d = Math.hypot(nx, nz);
  if (d < w.have) { if (d < 1e-4) { nx = 1; nz = 0; d = 1; } p.x = bearer.x + nx / d * w.have; p.z = bearer.z + nz / d * w.have; }
  w.x = p.x; w.z = p.z;
}

export function collide(p: { x: number; z: number }, r: number, s: { gateOpen: boolean; inArena: boolean }) {
  if (!bearer.on) man.have = giant.have = -1; else if (s.inArena) { if (r <= 0.5 || bearer.giant) passBy(p, r); else giant.have = -1; }
  if (s.inArena && !s.gateOpen) { const d = Math.hypot(p.x, p.z), m = AR - r; if (d > m) { p.x *= m / d; p.z *= m / d; } return; }
  for (let k = 0; k < 2; k++) {
    if (p.z > ROAD) for (let i = 0; i < ROUND.length; i += 5) {
      const ax = ROUND[i], az = ROUND[i + 1], ex = ROUND[i + 2] - ax, ez = ROUND[i + 3] - az, R = ROUND[i + 4] + r; if (Math.abs(p.z - az) > R + Math.abs(ez)) continue;
      const t = ex || ez ? clamp(((p.x - ax) * ex + (p.z - az) * ez) / (ex * ex + ez * ez), 0, 1) : 0, cx = ax + ex * t, cz = az + ez * t, dx = p.x - cx, dz = p.z - cz, q = dx * dx + dz * dz; if (q >= R * R) continue; const d = Math.sqrt(q); if (d < 1e-5) p.z = cz + R; else { p.x = cx + dx / d * R; p.z = cz + dz / d * R; }
    }
    if (s.gateOpen) inside(p, r, openField);
    else { inside(p, r, pathSD); if (p.z < GATE_STOP + r) p.z = GATE_STOP + r; }
  }
}
