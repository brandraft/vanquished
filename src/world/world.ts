import { prepared } from './plan.ts';
// The marsh of the last muster. Builds everything at load and keeps it alive.
import * as THREE from 'three';
import { LAYOUT } from '../core/types.ts';
import type { Stage, Vec3, World } from '../core/types.ts';
import type { StageX } from '../render/stage.ts';
import { U } from '../render/shared.ts';
import { M, clamp, fbm, heartAt, mix, rng, sstep, vnoise } from './kit.ts';
import * as Pack from './pack.ts';
import { SPEAR, W, noiseTexture, worldMaterial } from './material.ts';
import { createGround, groundH, WATER } from './ground.ts';
import { GroundBake, closeUps } from './groundbake.ts';
import { collar, pool, snag } from './contact.ts';
import { traces } from './traces.ts';
import { circles, collide, pathSD, walkSD } from './collide.ts';
import { TUNING } from '../core/moves.ts';
import { Flock, Pair, View } from './flock.ts';
import * as At from './atmosphere.ts';
import { distantPikes, farShaft, sheen } from '../render/pikes.ts';
import { FarCountry } from './far.ts';
import { FALLEN, JAM, MASTS, SHEAVES, ranks, reach, roots, type Root } from './field.ts';
import { Reeds } from './reeds.ts';
import { initWind, stepWind } from './wind.ts';
import { Tread } from './tread.ts';
import { Fell, tops } from './fell.ts';
import { tufts } from './field.ts';
import { createHost } from './host.ts';

export interface WorldX extends World {
  readonly root: THREE.Group;
  /** where the game mounts the lootable weapon. Accepts a class id ('sns','gs','tb': group) or a weapon id ('sword','shield','greatsword','bladeR','bladeL') in WEAPON SPACE */
  weaponAnchor(id: string): THREE.Object3D;
  /** The ghost army. standing 0..1: how far out and how clearly the ranks can be seen (phase 2 uses 0.24, the finale 1).
   *  kneelRadius: metres from (x, z), default the middle of the ring; men inside it have knelt, the front is 9 m deep. 0 = all stand, 135 = all kneel.
   *  Takes effect at once, call it every frame while it moves. The next setPhase() takes control back. */
  setHost(standing: number, kneelRadius: number, x?: number, z?: number): void;
  /** the man of the first rank nearest to that heading: the centre to give setHost for the last wave */ hostMan(x: number, z: number, kind?: number): [number, number];
  /** 1 = the evening breeze, until the next setPhase */ setWind(w: number): void;
  /** what lies beyond the host, piece by piece: far.place('camp', { at: 300 }), far.reset() */ readonly far: FarCountry;
  /** instanced triangles in the last view */ tris(): number;
  stats: { buildMs: number; poles: number; log: string[]; /** planted things: x, z, lean direction, lean, surface height */ seats: number[][] };
}
const E = Math.PI;
const AR = TUNING.arenaRadius;
/** what a planted weapon looks like from across the ring, and its length there */
const SHAPES: [Parameters<typeof farShaft>[0], number][] = [['pike', 5.36], ['spear', 3.7], ['bill', 3.4], ['broken', 1.5], ['rag', 4.6]], KIN = (k: string) => k === 'pike' ? 0 : k === 'spear' || k === 'winged' ? 1 : k === 'broken' ? 3 : k.startsWith('rag') ? 4 : 2;

// The same seeded survey runs in development and in the offline packer.
// Rendering is deliberately separate. No material or GPU object is serialized.
export function survey(bake: GroundBake, LK: number) {
  const groundH = (x:number,z:number) => bake.at(x,z);
  const lips: THREE.Matrix4[][] = Array.from({ length: 8 }, () => []), pools: THREE.Matrix4[][] = [[], [], []], snags: THREE.Matrix4[][] = [[], [], [], []], seats: number[][] = [];
  /** set a shaft of the given girth into the marsh: marks the ground and dresses the wound. dir = compass angle it leans to, lean in radians */
  // (the y scale of a pool matrix carries the lean, so the water can show the wood going on below)
  const seat = (x: number, z: number, dir: number, lean: number, s = 1, force = false, gw = 1) => { const h = groundH(x, z); seats.push([x, z, dir, lean, h]); const k = Math.min(1, lean * 2.6), w = h - WATER; bake.heap(0, x, z, (0.17 + 0.12 * R()) * s, 0.2 * s, dir, (0.012 + 0.016 * R()) * s, k);
    if (!force && walkSD(x, z) > 7) return; if (w > 0.004) lips[Math.floor(R() * 8)].push(M([x, 0, z], [0, -dir, 0], s * (0.85 + 0.35 * R()))); if (w < 0.012) { const pm = M([x, 0, z], [0, -dir, 0], s * gw), e = 0.5 + Math.min(1.2, Math.tan(lean)); R(); pm.elements[4] *= e; pm.elements[5] *= e; pm.elements[6] *= e; pools[Math.floor(R() * 3)].push(pm); }
    if (R() < (w < 0.01 ? 0.62 : 0.16)) snags[Math.floor(R() * 4)].push(M([x, Math.max(h + 0.004, WATER), z], [0, -dir + (R() - 0.5), 0], s * (0.8 + 0.5 * R()))); };

  /** ground that people kept clear, or that something else stands on: x, z, radius */
  const clear: [number, number, number][] = [[LAYOUT.fire.x + 0.2, LAYOUT.fire.z - 0.1, 1.75]]; for (const w of LAYOUT.weapons) clear.push([w.x, w.z, 0.7], [w.x, w.z - 1.0, 0.95], [w.x, w.z - 1.8, 0.6]); const OPEN = { x: LAYOUT.weapons[2].x + 1.95, z: LAYOUT.weapons[2].z + 0.15 }; clear.push([OPEN.x, OPEN.z - 0.4, 0.8], [OPEN.x, OPEN.z - 1.5, 0.8], [OPEN.x + 0.95, OPEN.z - 1.0, 0.95]);
  const ring = (at: number, r: number): [number, number] => [Math.sin(at / 180 * E) * r, -Math.cos(at / 180 * E) * r]; clear.push([...ring(JAM.at, JAM.r), 1.75], [...ring(JAM.at + 4.6, JAM.r), 1.3]); for (const q of MASTS) clear.push([...ring(q.at, q.r), 0.6]); for (let i = 0; i < 5; i++) { const [x, z] = ring(FALLEN.at, FALLEN.r), t = FALLEN.to / 180 * E; clear.push([x + Math.sin(t) * i * 3.2, z - Math.cos(t) * i * 3.2, 3.4]); }
  const free = (x: number, z: number, r = 0) => { for (const c of clear) if ((x - c[0]) ** 2 + (z - c[1]) ** 2 < (c[2] + r) ** 2) return false; return true; }; traces(bake, free);
  // The fallen: few, each put where he tells something. name, x, z, yaw (his local +z), scale
  const DEAD: [string, number, number, number, number?][] = [
    // waking place to the graves: one who crawled back this way, one who sat down to wait
    ['reacher', 0.45, 67.2, 2.5], ['sitter', 7.3, 66.6, -1.9], ['sunk', -2.2, 65.2, 0.7],
    // the long bend: fewer to the left, a heap of them where the hedge closes
    ['bowed', -5.3, 60.6, 1.2], ['pinned', 1.95, 59.4, -2.1], ['curled', -6.6, 56.2, 0.4], ['kneeler', -6.4, 54.0, 1.35], ['crawler', 3.1, 54.5, 2.9],
    ['pinned', -2.9, 50.4, 0.8, 0.98], ['sunk', 5.2, 51.2, -1.2], ['reacher', 6.5, 48.6, -0.5, 1.02], ['bowed', -2.6, 45.9, 2.2, 1.02], ['curled', 6.7, 45.0, 2.0], ['kneeler', 5.9, 42.2, -2.2, 1.01], ['sitter', -4.0, 41.6, 1.2, 0.99],
    // round the fire nobody lies close: they were cold and did not come nearer
    ['crawler', -4.6, 37.2, 1.9], ['curled', 5.9, 37.4, -1.1, 0.97], ['bowed', -5.4, 32.0, 1.0], ['pinned', 5.7, 31.2, -1.0], ['reacher', -3.7, 28.6, 2.7], ['sunk', 4.4, 28.3, 0.2, 1.02],
    // the foot of the ring, all of them facing in
    ['kneeler', -21.6, 11.8, 2.07], ['sitter', -24.2, 3.4, 1.4], ['bowed', -22.4, -9.5, 1.1], ['pinned', -15.8, -18.6, 0.6], ['kneeler', -7.6, -23.7, 0.3, 1.02], ['reacher', 5.5, -24.7, -0.2], ['sitter', 14.4, -19.8, -0.6], ['curled', 21.9, -10.4, -1.1], ['sunk', 24.1, -1.6, -1.6], ['bowed', 23.0, 7.8, -1.9, 0.98], ['pinned', 17.7, 16.7, -2.4], ['crawler', 10.1, 22.8, -2.7], ['kneeler', -13.4, 20.2, 2.55],
  ];
  // ── the wall of spears ─────────────────────────────────────────────────────────────────────────────────────────
  const kinds = Pack.meta.poles;
  const R = rng(1207), lists: THREE.Matrix4[][] = kinds.map(() => []), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), grid = new Map<number, number>(); let count = 0;
  const FAMILY = [[0, 7, 8], [1, 9, 10], [2, 12], [3, 11], [4, 13, 14], [5, 15], [6, 16]]; const near: { m: THREE.Matrix4; k: number; x: number; z: number; r: number }[] = [];
  /** 1 in the torn part of the ring that lets the horizon through */
  const gap = (x: number, z: number) => { const a = Math.atan2(x, -z); return z < 8 ? sstep(-0.86, -0.62, a) * sstep(0.62, 0.40, a) : 0; };
  const plant = (x: number, z: number, k: number, lean: number, dir: number, s: number) => {
    if (z > 24 && z < 70 && Math.abs(x - 4.3 * z / 73.6) < 0.35 + 0.012 * z) return false; // the first look: a clean line from the waking place to the Standard
    for (const d of DEAD) { const dx = x - d[1], dz = z - d[2], l = Math.hypot(dx, dz), r = 0.72 + 0.16 * vnoise(x * 5, z * 5); if (l < r && l > 1e-3) { x = d[1] + dx / l * (r + l * 0.25); z = d[2] + dz / l * (r + l * 0.25); } } // the wall opens round a man
    { // no shaft leans into the space of the men: what rises over the ring or the road below head height stands straighter, or further off
      const c = Math.cos(dir), e = Math.sin(dir), d0 = Math.hypot(x, z); if (d0 > AR - 1 && d0 < AR + 0.5 && z < 23) { x *= (AR + 0.5) / d0; z *= (AR + 0.5) / d0; }
      const over = (l: number) => { for (let y = 0.4; y < 3.5; y += 0.5) { const t = Math.tan(l) * y, X = x + c * t, Z = z + e * t; if (Math.hypot(X, Z) < AR + 0.45 || y < 2.1 && pathSD(X, Z) < 0.15) return true; } return false; }; for (let i = 0; i < 7 && lean > 0.02 && over(lean); i++) lean *= i < 6 ? 0.68 : 0; }
    if (!free(x, z)) return false; const key = Math.round(x / 0.2) * 4096 + Math.round(z / 0.2); if (grid.has(key)) return false; grid.set(key, 1);
    seat(x, z, dir, lean, 1, false, (girth(x, z) + girth(z, x)) / 2); ax.set(Math.sin(dir), 0, -Math.cos(dir)); q.setFromAxisAngle(ax, lean); q2.setFromAxisAngle(Y, R() * E * 2); q.multiply(q2);
    k = FAMILY[k][Math.floor(R() * FAMILY[k].length)]; const by = Math.min(groundH(x, z), WATER) - 0.02 - (r0 => 0.10 * r0 + 0.38 * r0 * r0 * r0)(R()), off = (Math.max(groundH(x, z), WATER) - by) * Math.tan(lean); /* it must leave the mud where the mud was opened */ const m = new THREE.Matrix4().compose(new THREE.Vector3(x - Math.cos(dir) * off, by, z - Math.sin(dir) * off), q, new THREE.Vector3(s * girth(x, z), s, s * girth(z, x))); { const [hx, hz] = heartAt(kinds[k].heart, (Math.max(groundH(x, z), WATER) - by) / Math.cos(lean) / s), o = new THREE.Vector3(hx * s * girth(x, z), 0, hz * s * girth(z, x)).applyQuaternion(q); m.elements[12] -= o.x; m.elements[14] -= o.z; } /* and the wood is bent, so bring its heart, not its axis, over the hole */ lists[k].push(m); near.push({ m, k, x, z, r: Math.hypot(x, z) }); count++; return true; };
  /** no two billets were shaved to the same section */ const girth = (a: number, b: number) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5; return 0.86 + 0.32 * (h - Math.floor(h)); };
  const pick = (r: number) => { const t = R(); return r < 34 ? (t < 0.34 ? 0 : t < 0.55 ? 1 : t < 0.65 ? 2 : t < 0.74 ? 3 : t < 0.89 ? 4 : t < 0.935 ? 5 : 6) : (t < 0.42 ? 0 : t < 0.66 ? 1 : t < 0.74 ? 2 : t < 0.8 ? 3 : t < 0.91 ? 4 : t < 0.96 ? 5 : 6); };
  // the companies, where the king drew them up (field.ts)
  /** a shaft that lies where it fell, half under */ const lay = (x: number, z: number, k: number, lean: number, dir: number, s: number) => { if (walkSD(x, z) < 0.5 || !free(x, z)) return; k = FAMILY[k][Math.floor(R() * FAMILY[k].length)]; ax.set(Math.sin(dir), 0, -Math.cos(dir)); q.setFromAxisAngle(ax, Math.min(1.56, lean + 0.08)); q2.setFromAxisAngle(Y, R() * E * 2); q.multiply(q2); const g = girth(x, z); lists[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x, Math.max(groundH(x, z), WATER) + 0.004 + 0.02 * R(), z), q, new THREE.Vector3(s * g, s, s * g))); count++; };
  for (const m of ranks()) { const sd = walkSD(m.x, m.z); if (sd < 0.75 || pathSD(m.x, m.z) < 1.2 || Math.hypot(m.x - 4, m.z - 73.5) < 5.6) continue; if (m.flat) lay(m.x, m.z, m.arm, m.lean, m.dir, m.s); else plant(m.x, m.z, m.arm, Math.min(0.9, m.lean), m.dir, m.s); }
  for (const [at, r, to, lean, n] of SHEAVES) { const a = at / 180 * E, x0 = Math.sin(a) * r, z0 = -Math.cos(a) * r, d0 = to / 180 * E, d = Math.atan2(-Math.cos(d0), Math.sin(d0)); for (let i = 0; i < n; i++) { const u = R() * 6.283, w = 0.22 + 0.55 * Math.sqrt(R()); plant(x0 + Math.cos(u) * w, z0 + Math.sin(u) * w, i % 5 === 4 ? 1 : i % 7 === 6 ? 5 : 0, lean * (0.72 + 0.5 * R()), d + (R() - 0.5) * 0.7, 0.92 + 0.14 * R()); } }
  const drawn = count;
  // the march: hedges of pikes either side, leaning in over the road, thickest between the graves and the fire
  for (let i = 0; i < 5200 && count < drawn + 1300; i++) { const z = 27 + R() * 50, s = R() < 0.5 ? -1 : 1, x = s * (2 + R() * 12) + 1.5, sd = pathSD(x, z); if (sd < 0.4 || walkSD(x, z) < 0.5 || sd > 6.5 || R() < sd * 0.12 || Math.hypot(x - 4, z - 73.5) < 5.6 || sd > 1.6 && reach(x, z) > 0.3) continue; const tight = sstep(66, 52, z);
    const inward = Math.atan2(0, -s), lean = 0.04 + Math.pow(R(), 2) * mix(0.25, 0.36, tight); plant(x, z, pick(26), lean, R() < 0.68 ? inward + (R() - 0.5) * 1.1 : R() * 6.28, 0.84 + 0.3 * R()); }
  // a few inside the ring, sparse, leaning, always clear of the fight
  for (let i = 0; i < 26; i++) { const a = R() * E * 2, r = 20.6 + R() * 2.6, x = Math.cos(a) * r, z = Math.sin(a) * r; if (z > 17 && Math.abs(x) < 6 || gap(x, z) > 0.5 && R() < 0.6) continue; void x; plant(x * 1.13, z * 1.13, R() < 0.5 ? 4 : 1, 0.2 + R() * 0.35, R() * 6.28, 0.8 + R() * 0.2); }
  // ── the dead and what they carried ─────────────────────────────────────────────────────────────────────────────
  const put: Record<string, THREE.Matrix4[]> = {}; const place = (n: string, m: THREE.Matrix4) => (put[n] ??= []).push(m);
  const HEAP: Record<string, number> = { sallet: 0.16, great: 0.17, kettle: 0.19, round: 0.30, heater: 0.27, pavise: 0.34, cuirass: 0.24, stone: 0.17, stone2: 0.21, drum: 0.27, wheel: 0.5 };
  /** how high a thing reaches as it lies */ const crown = (n: string, m: THREE.Matrix4) => { const p = Pack.geo(`gear/${n}/1`).getAttribute('position'), e = m.elements; let t = -9; for (let i = 0; i < p.count; i++) t = Math.max(t, e[1] * p.getX(i) + e[5] * p.getY(i) + e[9] * p.getZ(i) + e[13]); return t; };
  // where men walk everything is trodden in: a foot goes over it, never through it. What must stand there is a solid of its own (collide.ts)
  const at = (n: string, x: number, z: number, y: number, r: Vec3, s = 1) => { const under = y < 0.3 && walkSD(x, z) < 0.35 && !circles.some(c => Math.hypot(x - c[0], z - c[1]) < c[2]); if (under && (n === 'hilt' || n === 'shaft')) { r = [1.56, r[1], 0]; y = 0.02; } const h = HEAP[n]; if (h && y < 0.25) bake.heap(1, x, z, h * (1.15 + 0.3 * R()), h * (1.0 + 0.3 * R()), r[1], 0.028 + 0.02 * R()); const m = M([x, Math.max(groundH(x, z), -0.03) + y, z], r, s, 'YXZ'); if (under) m.elements[13] -= Math.max(0, crown(n, m) - Math.max(groundH(x, z), WATER) - 0.045); place(n, m); };
  const cell = new Map<number, number[]>(), ck = (x: number, z: number) => Math.floor(x) * 4096 + Math.floor(z); for (const s of seats) { const t = Math.tan(s[3]) * 0.12, x = s[0] + Math.cos(s[2]) * t, z = s[1] + Math.sin(s[2]) * t, k = ck(x, z), c = cell.get(k); c ? c.push(x, z) : cell.set(k, [x, z]); }
  const open = (x: number, z: number, r: number) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const c = cell.get(ck(x + i, z + j)); if (c) for (let k = 0; k < c.length; k += 2) if ((c[k] - x) ** 2 + (c[k + 1] - z) ** 2 < r * r) return false; } return true; };
  const debris = (x: number, z: number, low: boolean) => { if (!free(x, z, 0.3)) return;
    { let ok = false; for (let k = 0; k < 9 && !ok; k++) { const a = k * 2.4, q = 0.16 * Math.sqrt(k), X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q; if (open(X, Z, 0.35)) { x = X; z = Z; ok = true; } } if (!ok) return; } // nothing lies through a standing shaft
    const t = R(), yaw = R() * 6.28, w = () => (R() - 0.5); 
    if (t < 0.13) at('sallet', x, z, 0.03, [w() * 1.2 - 0.3, yaw, w()], 1.05); else if (t < 0.24) at('great', x, z, 0.02, [w() * 1.4, yaw, w() * 1.4], 1.05); else if (t < 0.36) at('kettle', x, z, 0.02, [w() * 0.9, yaw, w() * 0.7 + (R() < 0.3 ? 2.7 : 0)], 1.05);
    else if (t < 0.48) at('round', x, z, low ? 0.03 : 0.08, [-1.25 + w() * 0.5, yaw, w()], 1.05); else if (t < 0.60) at('heater', x, z, low ? 0.02 : 0.1, [-1.2 + w() * 0.5, yaw, R() * 6], 1.05); else if (t < 0.70) at('cuirass', x, z, 0.03, [-1.45 + w() * 0.4, yaw, w() * 0.5], 1.05);
    else if (t < 0.80) at('shaft', x, z, 0.03, [1.5 + w() * 0.08, yaw, 0], 0.8 + 0.3 * R()); else if (t < 0.87) at('hilt', x, z, low ? -0.12 : 0.1, [w() * 0.7, yaw, w() * 0.7], 1.05); else if (t < 0.9) at(low ? 'kettle' : 'drum', x, z, -0.06, [0.4 + w(), yaw, w() * 0.8]); else if (t < 0.93) at('head', x, z, 0.012, [1.52, yaw, w() * 0.4]); else at(R() < 0.5 ? 'stone' : 'stone2', x, z, low ? -0.05 : -0.02, [w() * 0.6, yaw, w() * 0.6], low ? 0.8 : 0.9 + R() * 0.8); };
  // inside the arena: sparse and low
  for (let i = 0; i < 46; i++) { const a = R() * 6.28, r = 7.5 + Math.sqrt(R()) * 14.5; const x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) < 2.6 && z > 0) continue; debris(x, z, true); }
  // along the foot of the wall and the road
  for (let i = 0; i < 230; i++) { const a = R() * 6.28, r = 23.7 + Math.pow(R(), 1.7) * 7, x = Math.cos(a) * r, z = Math.sin(a) * r; if (pathSD(x, z) < 0.4) continue; debris(x, z, false); }
  for (let i = 0; i < 420; i++) { const z = 27 + R() * 48, x = (R() - 0.5) * 24 + 1.5, sd = pathSD(x, z); if (sd < -0.7 || sd > 5 || R() < sd * 0.13) continue; debris(x, z, sd < 0.3); }
  const lair: [number, number, number][] = [];
  for (const [n, x, z, yaw, k = 1] of DEAD) { const h = groundH(x, z), y = Math.max(h, WATER - 0.03) - 0.02, cs = Math.cos(yaw), sn = Math.sin(yaw); place('dead/' + n, M([x, y, z], [0, yaw, 0], k)); lair.push([x, z, 1.0]);
    for (const [a, b] of Pack.meta.heaps[n]) { const wx = x + (a * cs + b * sn) * k, wz = z + (-a * sn + b * cs) * k; bake.heap(1, wx, wz, 0.21 + 0.07 * R(), 0.17 + 0.07 * R(), R() * 6.28, 0.024 + 0.026 * R()); } }
  // composed by hand: first steps, the graves, the threshold
  at('sallet', 6.4, 65.5, 0.06, [-0.25, -0.6, 0.35], 1.05); at('hilt', 0.75, 65.1, 0.22, [0.15, 0.4, 0.22], 1.05); at('round', -2.6, 62, 0.2, [-0.75, 0.6, 0.5], 1.05); at('wheel', 7.0, 59.4, 0.30, [0.16, 1.1, 0.4], 1.05); at('drum', -4.9, 34.6, 0, [0.35, 0.4, 0.2], 1.05);
  // carried by the spears themselves
  { const v = new THREE.Matrix4(); let h = 0, s = 0, f = 0, c = 0; for (const p of near) { if (p.r > 40 && pathSD(p.x, p.z) > 4 || SPEAR.hash(p.x, p.z) < SPEAR.leaves + 0.01) continue; const t = R(), y = R() * 6.28;
      if (p.k === 4 && t < 0.55 && h++ < 70) place(['kettle', 'sallet', 'great'][h % 3], p.m.clone().multiply(v.compose(new THREE.Vector3(0.01, 1.93 + (h % 3 ? 0.04 : 0), 0), q.setFromEuler(new THREE.Euler((R() - 0.5) * 0.5, y, (R() - 0.5) * 0.5)), new THREE.Vector3(1.02, 1.02, 1.02))));
      else if (t < 0.045 && f++ < 60) { place('fist', p.m.clone().multiply(v.compose(new THREE.Vector3(0, 0.75 + R() * 0.8, 0), q.setFromAxisAngle(Y, y), new THREE.Vector3(1.05, 1.05, 1.05)))); }
      else if (t < 0.13 && s++ < 95) { const dx = (R() - 0.5) * 0.3, dir = Math.atan2(p.x, p.z) + E + (R() - 0.5) * 1.6; at(['heater', 'round', 'pavise'][s % 3], p.x + Math.sin(dir) * 0.22 + dx, p.z + Math.cos(dir) * 0.22, s % 3 === 2 ? -0.05 : 0.36, [-0.2 - R() * 0.25, dir, (R() - 0.5) * 0.5], 1.05); }
      else if (t < 0.15 && c++ < 22) { const u = 1.9 + R(), [hx, hz] = heartAt(kinds[p.k].heart, u); place('heater', p.m.clone().multiply(v.compose(new THREE.Vector3(hx + Math.sin(y) * 0.05, u, hz + Math.cos(y) * 0.05), q.setFromEuler(new THREE.Euler(0.1, y, (R() - 0.5) * 0.6)), new THREE.Vector3(1, 1, 1)))); } } }
  // ── grass and reeds ────────────────────────────────────────────────────────────────────────────────────────────
  const g: THREE.Matrix4[][] = [[], [], []]; const G = (k: number, x: number, z: number, s: number) => { if (!free(x, z, -0.2)) return; if (k === 1 && walkSD(x, z) > -0.3) bake.heap(2, x, z, 0.17 * s, 0.17 * s, 0, 0.050 * s); g[k].push(M([x, groundH(x, z) - 0.015, z], [0, k === 1 ? 5 * vnoise(x * 0.30, z * 0.30) + (R() - 0.5) * 1.5 : R() * 6.28, 0], [s, s * (0.85 + 0.3 * R()), s])); };
    /** plants come in families: a mother and what crept out from her */ const kin = (k: number, x: number, z: number, s: number, n: number, d: number) => { G(k, x, z, s); for (let i = 0; i < n; i++) { const a = R() * 6.28, q = d * (0.5 + R()); G(k, x + Math.cos(a) * q, z + Math.sin(a) * q, s * (0.45 + 0.45 * R())); } };
    for (let i = 0; i < 9000 && g[0].length < 1500; i++) { const inA = R() < 0.62, a = R() * 6.28, r = Math.sqrt(R()) * 24, x = inA ? Math.cos(a) * r : (R() - 0.5) * 12 + 1, z = inA ? Math.sin(a) * r : 26 + R() * 48, h = groundH(x, z); if (h < WATER + 0.004 || walkSD(x, z) > 0.4 || R() > sstep(-0.25, 0.35, vnoise(x * 0.55, z * 0.55))) continue; kin(0, x, z, 0.8 + R() * 0.6, R() * 5 | 0, 0.17); }
    // old turf hangs over the cut banks
    for (let i = 0, n = 0; i < 9000 && n < (LK < 0.5 ? 120 : 260); i++) { const x = (R() - 0.5) * 12 + 1, z = 26 + R() * 46, h = bake.at(x, z); if (h < WATER + 0.012 || h > WATER + 0.060 || bake.at(x + 0.16, z) > WATER && bake.at(x - 0.16, z) > WATER && bake.at(x, z + 0.16) > WATER && bake.at(x, z - 0.16) > WATER || !free(x, z, 0.2)) continue; n++; G(0, x, z, 0.55 + 0.4 * R()); }
    // stubble along every waterline, the ring's own shores too: it breaks the edge
    for (let i = 0, n = 0; i < 16000 && n < 460; i++) { const inA = R() < 0.6, a = R() * 6.28, r = 6 + Math.sqrt(R()) * 17.5, x = inA ? Math.cos(a) * r : (R() - 0.5) * 12 + 1, z = inA ? Math.sin(a) * r : 26 + R() * 46, h = bake.at(x, z); if (h < WATER - 0.022 || h > WATER + 0.010 || walkSD(x, z) > 0.3 || vnoise(x * 0.5 + 4, z * 0.5) < 0.02) continue; n++; G(R() < 0.7 ? 1 : 0, x, z, 0.30 + 0.32 * R()); }
    for (let i = 0; i < 22000 && g[1].length < 2900; i++) { const t = R(), a = R() * 6.28, r = t < 0.45 ? 23.2 + Math.pow(R(), 1.6) * 16 : 40 * R() + 24; const x = t < 0.7 ? Math.cos(a) * r : (R() - 0.5) * 30 + 1.5, z = t < 0.7 ? Math.sin(a) * r : 26 + R() * 52, sd = walkSD(x, z), h = groundH(x, z); if (sd < -0.55 || h < WATER - 0.035 || h < WATER && R() < 0.5 || R() > sstep(-0.15, 0.35, vnoise(x * 0.33 + 9, z * 0.33)) || sd < 0 && R() < 0.6) continue; kin(1, x, z, 0.75 + R() * 0.65, R() * 3.4 | 0, 0.24); }
  const reed = roots(groundH, free, WATER); // along the road too
    for (let i = 0, n = 0; i < 9000 && n < 420; i++) { const x = (R() - 0.5) * 34 + 1.5, z = 28 + R() * 50, sd = walkSD(x, z), h = groundH(x, z); if (sd < 0.9 || h > WATER + 0.03 || h < -0.24 || vnoise(x * 0.16 + 3, z * 0.16) < 0.04 || Math.abs(x - 4.3 * z / 73.6) < 0.9 + 0.012 * z || !free(x, z) || reach(x, z) > 0.3) continue; n++; reed.push({ x, z, h: 1.5 + 1.1 * R(), w: 0.3 + 0.25 * R(), kind: 0, seed: R() }); }
  const places: [string,number,number,number,number][] = [];
  const set = (n: string, x: number, z: number, d: number) => { const y = groundH(x, z), marks = Pack.meta.marks[n]; for (const h of marks.heaps) bake.heap(h[0] as any, x + h[1], z + h[2], h[3], h[4], h[5], h[6], h[7]); for (const q of marks.seats) seat(x + q[0], z + q[1], q[2], q[3], q[4], true); for (const q of marks.pits) bake.strip(Array.from({ length: 12 }, (_, i) => [x + mix(q[0], q[2], i / 11), z + mix(q[1], q[3], i / 11)] as [number, number]), 0.62, 3, q[5], 1);
    places.push([n,x,y,z,d]);
  };
  LAYOUT.weapons.forEach((w, i) => set('grave' + i, w.x, w.z, LK < 0.5 ? 3.6 : 11 * LK)); set('grave3', OPEN.x, OPEN.z, 11 * LK); set('fire', LAYOUT.fire.x, LAYOUT.fire.z, 12 * LK); set('gate', LAYOUT.gate.x, LAYOUT.gate.z, 9 * LK); set('jam', ...ring(JAM.at, JAM.r), 12 * LK); MASTS.forEach((q, i) => set('mast' + i, ...ring(q.at, q.r), 12 * LK));
  const T: [number, number, number, number, number, number][] = [[-9.5, 57.5, 8.5, 3, 0.55, 0.4], [14.5, 49, 9.5, 11, -0.6, 0.2], [-14, 33.5, 7.5, 21, 0.4, 2.0], [31, -19, 10, 5, -0.7, 0.4], [-31.5, -17.5, 9, 8, 0.6, 0]];
  const trees = T.map(([x,z,,,,yaw]) => [x,groundH(x,z),z,yaw]);
  return { lists, reed: Float32Array.from(reed.flatMap(r => [r.x, r.z, r.h, r.w, r.kind, r.seed])), put, g, lips, pools, snags, places, trees, seats, count };
}

export function createWorld(stage: Stage): WorldX {
  const steps=assembleWorld(stage);
  for (;;) {
    const result=steps.next();
    if (result.done) return result.value;
  }
}
export async function createWorldAsync(stage: Stage): Promise<WorldX> {
  const steps=assembleWorld(stage);
  let deadline=performance.now()+4;
  for (;;) {
    const result=steps.next();
    if (result.done) return result.value;
    if (performance.now()>=deadline) {
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      deadline=performance.now()+4;
    }
  }
}
function* assembleWorld(stageIn: Stage): Generator<void,WorldX> {
  const t0 = performance.now(), log: string[] = []; let tl = t0; const lap = (n: string) => { const t = performance.now(); log.push(`${n} ${(t - tl).toFixed(0)}`); tl = t; };
  const stage = stageIn as StageX, { scene, fx } = stage, root = new THREE.Group(); root.name = 'world'; scene.add(root);
  if (!W.uNoise.value) noiseTexture(prepared?.noise); lap('noise');
  const mat = worldMaterial(), pole = worldMaterial({ thin: true, glow: true }), grass = worldMaterial({ double: true, translucent: true }), proxy = new THREE.MeshLambertMaterial({ color: 0x0b0a09 }); // reflections are half size: keep every shaft at least a texel wide
  proxy.onBeforeCompile = s => { s.uniforms.uHost = W.uHost; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform vec4 uHost; ${SPEAR.glsl}`).replace('#include <project_vertex>', 'transformed.xz*=hostKeeps(instanceMatrix[3].xyz); vec4 wP=instanceMatrix*vec4(transformed,1.); wP.xyz+=normalize(mat3(instanceMatrix)*vec3(normal.x,0.,normal.z)+1e-5)*max(0.,distance(cameraPosition,wP.xyz)*.00115-.012)*hostKeeps(instanceMatrix[3].xyz); vec4 mvPosition=viewMatrix*wP; gl_Position=projectionMatrix*mvPosition;'); };
  /** detail distances shrink with the machine */ const LK = stage.quality === 'low' ? 0.45 : stage.quality === 'medium' ? 0.65 : 1, SPN = 6 * LK;
  const flocks: Flock[] = [], view = new View(), flock = (...a: ConstructorParameters<typeof Flock>) => { const f = new Flock(...a).addTo(root); flocks.push(f); return f; };

  const fine = stage.quality === 'high' || stage.quality === 'ultra', bake = new GroundBake(stage.renderer, fine ? 3072 : 1536, fine ? 2048 : 1024, prepared?.soil); lap('ground'); yield;
  const layout = prepared?.survey ?? survey(bake, LK);
  const {lists,reed:packed,put,g,lips,pools,snags,places,trees,count} = layout;
  const kinds = Pack.meta.poles, shapes = SHAPES.map(([k, l]) => farShaft(k, l));
  for (const [i,k] of kinds.entries()) {
    if (lists[i].length) flock(lists[i], [{ geo: Pack.geo(`pole/${k.name}/0`), mat: pole, to: SPN }], { radius: 2.6, keep: 0 });
    yield;
  }
  for (const kin of new Set(kinds.map(k => k.kin))) { yield; const l = kinds.flatMap((k, i) => k.kin === kin ? lists[i] : []); flock(l, [{ geo: Pack.geo(`pole/${kinds.find(k => k.kin === kin)!.name}/1`), mat: pole, from: SPN, to: LK < 0.5 ? 17 : 24 }], { radius: 2.6, keep: 0 }); }
  const far: THREE.Matrix4[][] = SHAPES.map(() => []), tall = new THREE.Vector3(); kinds.forEach((k, i) => { for (const m of lists[i]) far[KIN(k.kin)].push(m.clone().scale(tall.set(1, k.len, 1))); }); // far copies share one shape to a family, stretched to each length
  const reed: Root[] = []; for (let i = 0; i < packed.length; i += 6) reed.push({ x: packed[i], z: packed[i + 1], h: packed[i + 2], w: packed[i + 3], kind: packed[i + 4], seed: packed[i + 5] });
  // The cached sun of the phone never needs individual near/far ordering. Bind the planted transforms once.
  const mobile = stage.quality === 'low', pikes = distantPikes(SPEAR.glsl, W.uHost, W.uGhost), from = LK < 0.5 ? 17 : 24;
  far.forEach((l, i) => { if (!l.length) return;
    if (mobile) { const mesh = new THREE.InstancedMesh(shapes[i], proxy, l.length); l.forEach((m, k) => mesh.setMatrixAt(k, m)); mesh.layers.set(6); mesh.castShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; root.add(mesh); }
    const f = flock(l, [{ geo: shapes[i], mat: pikes, from, to: 1e9 }], { radius: 2.6, keep: mobile ? 0 : 46, proxy: mobile ? undefined : { geo: shapes[i], mat: proxy, to: 0 } }); f.proxy?.layers.set(0); });
  // the water holds the mass of the field, not its shafts
  { const S: number[] = []; let n = 0; const grid = new Map<string, number[]>(); far.forEach((l, i) => { for (const m of l) { const e = m.elements, up = e[5], h = Math.max(0.3, up), k = Math.round(e[12] / 1.5) + ',' + Math.round(e[14] / 1.5) + ',' + (i === 3 ? 1 : 0); let c = grid.get(k); if (!c) grid.set(k, c = [0, 0, 0, 0, 0, 0]); c[0] += e[12]; c[1] += e[14]; c[2] += h; c[3]++; c[4] += e[4]; c[5] = Math.max(c[5], h); } });
    for (const c of grid.values()) { const q = 1 / c[3]; S.push(c[0] * q, c[1] * q, c[2] * q * 0.55 + c[5] * 0.45, 0.22 * Math.min(4, c[3]) - 0.04, Math.min(0.85, 0.32 + 0.15 * c[3]), 0, n++ % 7 / 7, c[4] * q); }
    for (const r of reed) if (r.seed < 0.62) S.push(r.x, r.z, r.h * 1.05, 0.55 + r.w, 0.78, 1, r.seed, r.h * 0.12);
    root.add(sheen(new Float32Array(S), W.uHost)); }
  const spearCount = flocks.length, fell = new Fell(flocks, tops(lists, k => kinds[k].len)); lap('spears'); yield;

  // Separate instanced draws from the uninstanced horizon and landmarks.
  // Sharing a material between them rebuilds Three's program key every frame.
  const scatterMaterial = worldMaterial();
  for (const n in put) { yield; const small = n === 'fist' || n === 'hilt', body = n.startsWith('dead/'), k = body ? n : 'gear/' + n, shadow = !small && !n.startsWith('stone') && n !== 'shaft' && n !== 'head', end = (small ? 26 : body ? 90 : 62) * (LK < 0.5 ? 0.66 : 1), g = [LK < 0.5 && !small ? 1 : 0, 1, 2].map(l => Pack.geo(`${k}/${l}`)), d = body ? [5.5 * LK, 15 * Math.max(LK, 0.5)] : [4.2 * LK, 13 * LK];
    const l = [{ geo: g[0], mat: scatterMaterial, to: d[0], shadow }, { geo: g[1], mat: scatterMaterial, to: d[1], shadow }, { geo: g[2], mat: scatterMaterial, to: end, shadow: body }].filter((q, i) => i === 2 || q.geo.index!.count !== g[i + 1].index!.count || (void (i || 0), false)); flock(put[n], l, { radius: body ? 1.2 : 0.8, keep: 8 }); }
  log.push('put ' + Object.entries(put).map(([k, v]) => k + v.length).join(' ')); lap('scatter'); yield;

  {
    for(const [k,l] of g.entries()) { yield; if (!l.length) continue; const V: THREE.Matrix4[][] = [[], [], []]; l.forEach((m, i) => V[i % 3].push(m)); const near = [4, 4.5, 7][k] * (LK < 0.5 ? 0.33 : LK), mid = [10, 12, 18][k] * LK, end = [24, 40, 78][k] * (LK < 1 ? 0.7 : 1), kd = k as 0 | 1 | 2, r = [0.3, 0.5, 0.7][k];
      V.forEach((v, i) => flock(v, [{ geo: Pack.geo(`grass/${kd}/0/${i}`), mat: grass, to: near }], { radius: r, keep: 0 })); flock(l, [{ geo: Pack.geo(`grass/${kd}/1`), mat: grass, from: near, to: mid }, { geo: Pack.geo(`grass/${kd}/2`), mat: grass, to: end }], { radius: r, keep: 0 }); } }
  initWind(); const reeds = new Reeds(reed, (x, z) => Math.max(groundH(x, z), -0.35), false, 9 * Math.sqrt(LK), 27 * Math.sqrt(LK), 130, { uWind: W.uWind, uGhost: W.uGhost, uHost: W.uHost }, LK >= 0.65); for (const m of reeds.meshes) root.add(m);
  const sedge = new Reeds(tufts(groundH, WATER, LK < 0.5 ? 0.6 : 1), groundH, true, 6 * Math.sqrt(LK), 15 * Math.sqrt(LK), 48, { uWind: W.uWind, uGhost: W.uGhost, uHost: W.uHost }); for (const m of sedge.meshes) { m.name = 'sedge'; root.add(m); }
  const tread = new Tread(stage.renderer, stage.scene, fine ? 2048 : 1024, [reeds, sedge], fell);
  lap('grass'); yield;

  // ── places ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const pairs: Pair[] = [];
  for (const [n,x,y,z,d] of places) {
      const G = (l: string) => Pack.geo(`place/${n}/${Pack.has(`place/${n}/${l}`) ? l : l === 'm' && LK >= 0.5 ? '0' : Pack.has(`place/${n}/s`) ? 's' : '1'}`);
      const p = new Pair(G(LK < 1 ? 'm' : '0'), G(LK < 0.5 ? 's' : '1'), mat, x, y, z, d); pairs.push(p); root.add(p.group); if (Pack.has(`place/${n}/glow0`)) { const c = new Pair(G('glow0'), G('glow1'), mat, x, y, z, d, { shadow: false }); pairs.push(c); root.add(c.group); } }
  lap('places');

  // ── the ground closes round everything that was put into it ────────────────────────────────────────────────────
  yield; bake.finish(); yield;
  const ground = createGround(bake, closeUps(stage.renderer, fine ? 2048 : 1024), prepared?.horizon); root.add(ground.mesh); yield;
  lips.forEach((l, i) => flock(l, [{ geo: collar(i), mat: ground.collarMat, to: 2.4 * LK }, { geo: collar(i, 1), mat: ground.collarMat, to: 8 * LK }], { radius: 0.3, keep: 0 })); pools.forEach((l, i) => flock(l, [{ geo: pool(i), mat: ground.discMat, to: 6.5 * LK }], { radius: 0.3, keep: 0 })); snags.forEach((l, i) => flock(l, [{ geo: snag(i).build(), mat: grass, to: 8 * LK }], { radius: 0.3, keep: 0 })); lap('bake'); yield;

  // ── trees ──────────────────────────────────────────────────────────────────────────────────────────────────────
  trees.forEach(([x,y,z,yaw], i) => { const t = new Pair(Pack.geo(`tree/${i}/${LK < 1 ? 1 : 0}`), Pack.geo(`tree/${i}/${LK < 0.5 ? 3 : LK < 1 ? 2 : 1}`), mat, x, y, z, 15 * LK, { yaw }); pairs.push(t); root.add(t.group);
    // The water is drawn with fewer pixels than the air. It shows the limbs; twigs thinner than its pixels would only leave a pattern of dots.
    if (LK > 0.5) { t.far.layers.disable(1); const m = new THREE.Mesh(Pack.geo(`tree/${i}/4`), mat); m.name = 'tree-in-water'; m.position.copy(t.far.position); m.rotation.copy(t.far.rotation); m.updateMatrix(); m.matrixAutoUpdate = false; m.layers.set(1); root.add(m); } }); lap('trees'); yield;

  // The flame's radiance centroid is half a metre above the peat. Keep the
  // origin still so only the moving cast can invalidate its depth cube.
  const lamp = new THREE.PointLight(new THREE.Color(1, .42, .13), 0, 7.5, 2);
  lamp.position.set(LAYOUT.fire.x, .50, LAYOUT.fire.z); lamp.layers.enable(1); root.add(lamp);
  const cube = lamp.shadow, res = 192;
  lamp.castShadow = true; cube.autoUpdate = false; cube.needsUpdate = true;
  cube.mapSize.set(res,res); cube.camera.near = .11; cube.camera.far = lamp.distance;
  cube.camera.updateProjectionMatrix(); cube.normalBias = .006; cube.bias = -.00035; cube.radius = res * .014;
  // Layer 4 contains the men. Layer 8 holds only things near enough to
  // intercept the fire. Keep camera LOD and culling out of the cube.
  cube.camera.layers.set(4); cube.camera.layers.enable(8);
  for (const p of pairs) if (p.far.position.distanceToSquared(lamp.position) < 12*12) p.far.layers.enable(8);
  const local = (geometry: THREE.BufferGeometry, list: THREE.Matrix4[]) => {
    const close = list.filter(m => (m.elements[12]-lamp.position.x)**2 + (m.elements[14]-lamp.position.z)**2 < 7.5*7.5);
    if (!close.length) return;
    const m = new THREE.InstancedMesh(geometry,proxy,close.length);
    for (let i=0;i<close.length;i++) m.setMatrixAt(i,close[i]);
    m.layers.set(8); m.castShadow = true; m.matrixAutoUpdate = false; root.add(m);
  };
  far.forEach((list,i) => local(shapes[i],list));
  for (const n in put) if (n.startsWith('dead/')) local(Pack.geo(n+'/2'),put[n]);
  let burn=0, fireNear=false;

  // ── the horizon ────────────────────────────────────────────────────────────────────────────────────────────────
  { const m = new THREE.Mesh(Pack.geo(LK < 0.5 ? 'horizon/2' : LK < 1 ? 'horizon/1' : 'horizon/0'), mat); m.receiveShadow = true; m.layers.enable(1); m.matrixAutoUpdate = false; m.name = 'horizon'; m.frustumCulled = false; root.add(m); } 
  const country = new FarCountry(LK >= 0.65); root.add(country.root); fx.add(country.haze); lap('horizon'); yield;

  // ── air ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const host = createHost(() => stage.quality === 'low', prepared?.ranks); lap('host'); yield; const fog = { uFog: { value: 0 }, uOpen: { value: 0 } }, gateFog = At.fogGate(fog), marks = At.messages(), fl = At.flame(); fx.add(At.mist(), At.motes(), gateFog, marks, fl); root.add(At.crows(), host.group); lap('air');

  // ── weapon anchors ─────────────────────────────────────────────────────────────────────────────────────────────
  const anchors: Record<string, THREE.Object3D> = {}; { const mk = (cls: string, x: number, z: number, parts: [string, Vec3, Vec3][]) => { const g = anchors[cls] = new THREE.Group(); g.name = 'anchor-' + cls; g.position.set(x, 0, z); for (const [id, p, r] of parts) { const o = anchors[id] = new THREE.Object3D(); o.name = 'anchor-' + id; o.position.set(...p); o.rotation.set(r[0], r[1], r[2], 'YXZ'); g.add(o); } root.add(g); };
    const [a, b, c] = LAYOUT.weapons;
    mk('sns', a.x, a.z, [['sword', [0.3, 0.86, 0.02], [E - 0.1, 0.5, 0.1]], ['shield', [0.02, 0.42, 0.17], [-0.32, 0.1, 0.06]]]);
    mk('gs', b.x, b.z, [['greatsword', [-0.08, 1.42, 0.05], [E + 0.07, 0.35, -0.09]]]); mk('tb', c.x, c.z, [['bladeR', [0.24, 0.72, 0.18], [E - 0.12, 0.3, 0.42]], ['bladeL', [-0.2, 0.72, 0.2], [E - 0.1, -0.2, -0.4]]]); }

  // ── state ──────────────────────────────────────────────────────────────────────────────────────────────────────
  let frames = 0, fireT = 0, fogT = 0, openT = 0, ghostT = 0, hostT = 0, windT = 1, kick = 0, taken: string | null = null; void taken;
  function easeUniform(u: { value: number }, target: number, rate: number, dt: number) {
    u.value += (target - u.value) * (1 - Math.exp(-dt * rate));
    if (Math.abs(u.value - target) < 1e-3) u.value = target;
  }
  const s: WorldX = {
    root, far: country, stats: { buildMs: 0, poles: count, log, get seats(){return layout.seats;} },
    update(dt, time, _player) {
      view.update(stage.camera, stage.focus); ground.update(stage.camera); fell.update(time);
      // Spear transitions must agree in the same frame. Reeds and scatter
      // share a padded cone, with one extra frame to publish half the bins.
      for (let i = 0; i < flocks.length; i++) {
        if (mobile && frames >= 4 && i >= spearCount && !view.cut && ((frames + i) & 1)) continue;
        flocks[i].update(view);
      }
      for (const p of pairs) p.update(view); reeds.update(view, Math.sqrt(view.lens)); sedge.update(view, Math.sqrt(view.lens)); stepWind(dt, time, W.uWind.value); tread.update(dt, time);
      kick = Math.max(0, kick - dt * .55);
      burn += (fireT - burn) * (1 - Math.exp(-dt * 2.2));
      const flicker = .94 + .11 * Math.sin(time*11.3) * Math.sin(time*7.1+1.3) + .065 * Math.sin(time*23.7);
      W.uFire.value = burn < .002 ? 0 : burn * (1 + kick*1.9) * flicker;
      lamp.intensity = W.uFire.value * 36;
      const near = (_player[0]-lamp.position.x)**2 + (_player[2]-lamp.position.z)**2 < 9*9;
      if (lamp.intensity && (near !== fireNear || near && frames % (mobile ? 3 : 2) === 0)) cube.needsUpdate=true;
      fireNear = near && lamp.intensity>0;
      easeUniform(W.uWind, windT, 0.7, dt); easeUniform(W.uGhost, ghostT, 0.55, dt); easeUniform(fog.uFog, fogT, 2.4, dt); if (openT) fog.uOpen.value = Math.min(1, fog.uOpen.value + dt * 0.55);
      const warm = frames++ < 4; // drawn once while loading so nothing compiles mid-fight
      { const h = host.u.value, d = hostT - h.x; h.x = Math.abs(d) < 1e-3 ? hostT : h.x + d * (1 - Math.exp(-dt * 0.6)); if (h.x === 0) h.y = 0; host.update(view); if (warm) { host.group.visible = true; host.warm(true); } else if (frames === 5) host.warm(false); }
      gateFog.visible = warm || fog.uFog.value > 0.002 && fog.uOpen.value < 1; fl.visible = warm || W.uFire.value > 0.002;
    },
    tris: () => { let t = 0; for (const f of flocks) for (const m of f.meshes) if (m.layers.mask & 1) t += m.count * m.geometry.index!.count / 3; t += reeds.tris; for (const p of pairs) t += p.tris; return Math.round(t); },
    collide, setFire(lit) { if (lit && !fireT) kick = 1; fireT = lit ? 1 : 0; },
    setGate(g) { if (g === 'fog') { fogT = 1; openT = 0; fog.uOpen.value = 0; } else if (g === 'open') openT = 1; else { fogT = 0; openT = 0; } },
    setWeaponTaken(id) { taken = id; for (const w of LAYOUT.weapons) anchors[w.id].visible = w.id !== id; },
    setPhase(p) { if (!p) { tread.clear(); fell.regrow(); reeds.regrow(); sedge.regrow(); } stage.setMood(p === 2 ? 1 : 0); ghostT = p === 2 ? 1 : 0; hostT = p === 2 ? 0.24 : 0; windT = p === 2 ? 2.1 : p === 1 ? 1.25 : 1; },
    setHost(standing, kneelRadius, x = 0, z = 0) { hostT = standing; host.u.value.set(standing, kneelRadius, x, z); },
    hostMan: (x, z, kind) => host.man(x, z, kind), setWind(w) { windT = w; },
    weaponAnchor(id) { return anchors[id] ?? (anchors[id] = root.add(new THREE.Object3D()).children.at(-1)!); },
  };
  s.stats.buildMs = performance.now() - t0; return s;
}
