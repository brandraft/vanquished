// What stands in the marsh, and why.
// The king drew his host up company by company, each with the weapon it carried, files an arm apart, lanes between them wide enough
// for a wagon. They died in their places and the spears stayed. Then the water came down from the north-east (FLOW): it pushed every
// shaft the same way, laid whole companies flat where it hit first, tore the lanes open down to deep water and dropped its silt behind
// whatever still stood. The reed took the silt. So: ranks where men stood, reed in their lee, open water where the river ran.
import { fbm, mix, rng, sstep, vnoise } from './kit.ts';
import { pathSD, walkSD } from './collide.ts';

/** the way the flood went, and the way everything it touched still points */
export const FLOW: [number, number] = [-0.5, 0.866];
/** compass bearing (0 = the sun side, 90 = +x) to a direction */
const dir = (deg: number): [number, number] => { const a = deg / 180 * Math.PI; return [Math.sin(a), -Math.cos(a)]; };

export type Arm = 0 | 1 | 2 | 3 | 4 | 5 | 6; // pike, spear, halberd, bill, broken, pike with a rag, spear with a rag
export interface Company {
  /** bearing, metres from the middle to the foremost man, turned out of the ring by (deg) */ at: number; r: number; turn: number;
  files: number; ranks: number; arm: Arm; /** part of the men who left nothing standing */ gone: number;
  /** how far the flood leaned them, radians */ lean: number; /** laid flat, 0..1 */ down?: number; /** snapped off at the hip, 0..1 */ broke?: number; /** taller or shorter than the others */ s?: number; /** the current had hold of the far end of the files: lean added there, radians */ swept?: number;
}
export const COMPANIES: Company[] = [
  // the first line, as you turn from the sun by the right hand
  { at: 27, r: 30, turn: 14, files: 9, ranks: 5, arm: 1, gone: 0.42, lean: 0.14, broke: 0.16, s: 0.9 },
  { at: 46, r: 26.5, turn: -8, files: 11, ranks: 7, arm: 0, gone: 0.24, lean: 0.10 },
  { at: 67, r: 27, turn: 10, files: 11, ranks: 9, arm: 0, gone: 0.15, lean: 0.11, s: 1.16, swept: 0.30 },
  { at: 122, r: 27.5, turn: -4, files: 8, ranks: 6, arm: 0, gone: 0.30, lean: 0.16, swept: 1.0, broke: 0.18, s: 0.94 },
  { at: 133, r: 28, turn: 0, files: 8, ranks: 4, arm: 1, gone: 0.50, lean: 0.34, broke: 0.30, down: 0.75 },
  { at: 159, r: 27, turn: -6, files: 9, ranks: 6, arm: 2, gone: 0.34, lean: 0.14, s: 0.86, broke: 0.14 },
  { at: 240, r: 26, turn: 6, files: 12, ranks: 10, arm: 0, gone: 0.16, lean: 0.12, s: 1.18, swept: 0.45 },
  { at: 289, r: 29, turn: 14, files: 8, ranks: 5, arm: 2, gone: 0.42, lean: 0.24, broke: 0.34, s: 0.84 },
  { at: 300, r: 28.5, turn: 4, files: 8, ranks: 5, arm: 1, gone: 0.34, lean: 0.36, broke: 0.40 },
  // here the river came through: a company that lies where it stood
  { at: 334, r: 29, turn: 5, files: 14, ranks: 6, arm: 0, gone: 0.30, lean: 0.30, down: 0.90 },
  { at: 12, r: 41, turn: 0, files: 8, ranks: 4, arm: 1, gone: 0.52, lean: 0.26, down: 0.35 },
  // the second line stands in the gaps of the first
  { at: 38, r: 45, turn: -10, files: 13, ranks: 7, arm: 0, gone: 0.25, lean: 0.12 },
  { at: 119, r: 47, turn: -8, files: 11, ranks: 6, arm: 5, gone: 0.34, lean: 0.14 },
  { at: 163, r: 41, turn: 10, files: 8, ranks: 5, arm: 1, gone: 0.34, lean: 0.16 },
  { at: 233, r: 45, turn: 12, files: 12, ranks: 6, arm: 1, gone: 0.33, lean: 0.18 },
  { at: 249, r: 46, turn: -10, files: 10, ranks: 7, arm: 0, gone: 0.22, lean: 0.12, s: 1.06 },
  { at: 292, r: 49, turn: 8, files: 9, ranks: 5, arm: 1, gone: 0.45, lean: 0.20 },
  { at: 322, r: 47, turn: 0, files: 10, ranks: 4, arm: 1, gone: 0.58, lean: 0.26, down: 0.4 },
];
/** where the river still runs, in and out: you see through to the far water */
const river = (at: number) => { const a = (at + 360) % 360; return a > 303 && a < 330 || a > 128 && a < 152; };
/** The reaches: where the flood went through the host and left nothing but water. Four of them, each with one far thing at its end (far.ts):
 *  bearing, half width in degrees, how much it winds, how far out it goes (the fifth only broke the first line). In the fight you always have at least one before you. */
export const REACHES: [number, number, number, number][] = [[348, 15, 3, 999], [93, 14.5, 4, 999], [209, 15, 3, 999], [268, 13, 4, 999], [32, 5.5, 2, 37]];
/** 0 among the men .. 1 on open water. The banks are eaten in and out */
export function reach(x: number, z: number): number {
  const r = Math.hypot(x, z), at = Math.atan2(x, -z) / Math.PI * 180; let k = 0;
  for (let i = 0; i < REACHES.length; i++) { const [b, w, bend, to] = REACHES[i]; if (r > to) continue; let d = at - b - bend * Math.sin(r * 0.055 + i * 1.9); d -= Math.round(d / 360) * 360; d = Math.abs(d) / w; if (d < 1.7) k = Math.max(k, sstep(1.12, 0.80, d + 0.42 * vnoise(x * 0.12 + i * 9, z * 0.12) + 0.14 * vnoise(x * 0.45, z * 0.45 + i)) * sstep(to, to - 6, r)); } return k;
}
/** bearing, winding, seed, half width where it leaves the ring, how far out it goes: one out of every reach, and one that drains the ground where the tower sank */
const GUTTERS: [number, number, number, number, number][] = [...REACHES.slice(0, 4).map(([b, , bend], i) => [b, bend, i, 3.0, 99] as [number, number, number, number, number]), [147, 5, 6, 2.1, 31]];
/** What the ground still knows of both. Every reach drains into the king's pool through a gutter it cut in the shore; every company that held
 *  stands on the bank it had chosen and trod, higher than the water by a hand or two. Takes the height the marsh would have there, gives the new one.
 *  Nothing the fight walks on rises: inside the ring only the gutters are cut, no deeper than its pools already are. */
export function shore(x: number, z: number, h: number, out: number, water: number): number {
  const r = Math.hypot(x, z); if (r < 11 || r > 70) return h; const at = Math.atan2(x, -z) / Math.PI * 180;
  if (out > 0 && r < 40) { let up = 0, edge = 0; for (const b of banks()) { const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz > b.far) continue; const u = Math.abs(dx * b.tx + dz * b.tz) / b.a, v = Math.abs(dz * b.tx - dx * b.tz) / b.d, q = Math.sqrt(u * u + v * v) + 0.30 * vnoise(x * 0.37 + b.x, z * 0.37) + 0.14 * vnoise(x * 1.1, z * 1.1 + b.x); const k = sstep(1.16, 0.80, q); if (k * b.h > up) { up = k * b.h; edge = k; } }
    if (up > 0) h = Math.max(h, mix(h, water + up * (0.86 + 0.5 * vnoise(x * 0.5 + 3, z * 0.5)), edge * out)); }
  const open = reach(x, z); if (open > 0) h = mix(h, Math.min(h, -0.10 + 0.16 * vnoise(x * 0.21, z * 0.21 + 6) + 0.19 * sstep(0.18, 0.46, vnoise(x * 0.11 + 7, z * 0.17))), open * out);
  for (const [b, bend, i, wide, to] of GUTTERS) { if (r > to) continue; let d = at - b - bend * Math.sin(r * 0.055 + i * 1.9); d -= Math.round(d / 360) * 360; const m = Math.abs(d / 180 * Math.PI * r + 1.5 * Math.sin(r * 0.42 + i * 2.1) + 0.7 * vnoise(x * 0.5, z * 0.5 + i)), w = mix(0.8, wide, sstep(15, 25, r)) * sstep(to, to - 7, r) + 1e-3; if (m < w * 1.6) h = mix(h, Math.min(h, -0.042), sstep(1.5, 0.45, m / w) * sstep(11, 15, r)); }
  return h;
}
let own: { x: number; z: number; tx: number; tz: number; a: number; d: number; h: number; far: number }[] | null = null;
/** the bank under each company of the first line that still stands */
export const banks = () => own ??= COMPANIES.filter(c => c.r < 32 && (c.down ?? 0) < 0.6).map(c => { const u = dir(c.at), t = dir(c.at + 90 + c.turn), a = c.files * 0.47 + 1.3, d = c.ranks * 0.56 + 1.7, r = c.r + c.ranks * 0.46 - 0.4; return { x: u[0] * r, z: u[1] * r, tx: t[0], tz: t[1], a, d, h: 0.32 + 0.042 * c.ranks, far: (a + d) ** 2 * 2 }; });
/** the third line and what came after it: only the king could still count them. Larger, further apart, thinner in the mist */
{ const R = rng(311); for (let i = 0; i < 26; i++) { const at = i / 26 * 360 + (R() - 0.5) * 9, far = i % 2, sun = Math.abs(((at + 180) % 360) - 192) < 26; if (sun && R() < 0.6 || river(at) && R() < 0.75) continue;
  COMPANIES.push({ at, r: (far ? 82 : 62) + R() * 12, turn: (R() - 0.5) * 30, files: 12 + Math.floor(R() * 10), ranks: 4 + Math.floor(R() * 3), arm: R() < 0.62 ? 0 : 1, gone: 0.30 + 0.25 * R(), lean: 0.06 + 0.12 * R() }); } }

export interface Stand { x: number; z: number; arm: Arm; lean: number; /** compass angle it leans to: x = cos, z = sin */ dir: number; s: number; /** lies in the water */ flat: boolean }
/** every man who still marks his place */
export function ranks(): Stand[] {
  const R = rng(1207), out: Stand[] = []; const flow = Math.atan2(FLOW[1], FLOW[0]);
  COMPANIES.forEach((c, k) => {
    const u = dir(c.at), t = dir(c.at + 90 + c.turn), d = dir(c.at + c.turn), fx = 0.70 + 0.10 * R(), fz = 0.98 + 0.16 * R(), swing = (R() - 0.5) * 0.9, sag = (R() - 0.5) * 1.1, n = Math.round(c.files * 1.25);
    for (let j = 0; j < c.ranks; j++) for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * fx, b = j * fz + sag * (a / 7) ** 2, edge = Math.max(Math.abs(i / (n - 1) - 0.5) * 2, j / (c.ranks - 1)), e1 = R(), e2 = R(), e3 = R(), e4 = R(), e5 = R(), e6 = R();
      let x = u[0] * c.r + t[0] * a + d[0] * b, z = u[1] * c.r + t[1] * a + d[1] * b;
      const eaten = vnoise(x * 0.34 + k * 7, z * 0.34); // holes where a dozen went down together
      if (e1 < c.gone + 0.30 * sstep(0.6, 1, edge) * (0.5 + eaten) + 0.75 * sstep(0.28, 0.55, eaten)) continue;
      x += (e2 - 0.5) * 0.44 + 0.34 * vnoise(x * 0.5, z * 0.5 + 9); z += (e3 - 0.5) * 0.44 + 0.34 * vnoise(x * 0.5 + 31, z * 0.5);
      const push = c.lean * (0.25 + 1.55 * e4 * e4 + 0.35 * e3) * (1 + 0.6 * vnoise(x * 0.22, z * 0.22 + k)) + (c.swept ?? 0) * (i / (n - 1)) ** 1.6 * (0.7 + 0.45 * e2), broke = e5 < (c.broke ?? 0.07) + 0.10 * eaten, stray = e6 < 0.10; // a tenth lean on their own account
      const arm: Arm = broke ? 4 : c.arm === 0 && e6 > 0.955 ? 5 : c.arm === 1 && e6 > 0.94 ? 6 : c.arm === 2 && e6 > 0.7 ? 3 : e4 > 0.93 ? 1 : c.arm;
      const free = reach(x, z), knee = free > 0.05; if (knee && e4 > 0.10 * (1.4 - free)) continue; // of those who stood in its way a few stumps are left
      const flat = (c.down ?? 0) > 0 && e5 > 1 - (c.down ?? 0) * (0.75 + 0.5 * vnoise(x * 0.3 + 5, z * 0.3));
      out.push({ x, z, arm: knee ? 4 : arm, flat, lean: flat ? 1.36 + 0.16 * e2 : stray ? 0.25 + 0.55 * e2 : push, dir: stray && !flat ? e3 * 6.283 : flow + swing + (e3 - 0.5) * (flat ? 0.5 : 1.5), s: (0.82 + 0.32 * e2) * (knee ? 0.55 : broke && e2 > 0.5 ? 0.6 : c.s ?? 1) });
    }
  });
  // strays between the lines: whoever ran, whoever came back for someone
  for (let i = 0; i < 900; i++) { const a = R() * 6.283, r = 24.6 + Math.pow(R(), 1.2) * 60, x = Math.cos(a) * r, z = Math.sin(a) * r, q = R(), w = R(), e = R(); if (fbm(x * 0.10 + 4, z * 0.10, 3) < 0.10 + 0.25 * q || reach(x, z) > 0.1 && q > 0.12) continue; out.push({ x, z, arm: q < 0.4 ? 4 : q < 0.7 ? 1 : q < 0.8 ? 3 : q < 0.94 ? 0 : 6, flat: false, lean: 0.08 + w * w * 0.7, dir: flow + (e - 0.5) * 2.4, s: 0.86 + 0.2 * w }); }
  return out;
}
/** sheaves: a dozen shafts the water drove together against one that held. bearing, metres, way they lean, how far, how many */
/** the wagons that stuck where the first company still held (wreck.ts) */
export const JAM = { at: 311, r: 26.2 };
/** a siege tower the water dug out from under: foot, the way it fell, how far its axis still rises, roll (props.ts lays it) */
export const FALLEN = { at: 131.5, r: 41, to: 208, rise: -0.045, roll: 0.95, size: 13 };
/** the colours of the great houses at the edge of the king's ground. bearing, metres, height, way it leans, how far; broken off; yard: 1 whole, 2 half */
export const MASTS: { at: number; r: number; h: number; to: number; lean: number; broke?: boolean; yard?: number }[] = [
  { at: 332, r: 24.6, h: 7.7, to: 222, lean: 0.13, yard: 1 }, { at: 48.5, r: 24.5, h: 6.3, to: 196, lean: 0.23, broke: true }, { at: 53, r: 25.4, h: 8.1, to: 214, lean: 0.10, yard: 2 },
  { at: 73, r: 24.6, h: 7.6, to: 216, lean: 0.12, yard: 2 }, { at: 228, r: 24.4, h: 4.7, to: 236, lean: 0.36, broke: true, yard: 2 },
];
export const SHEAVES: [number, number, number, number, number][] = [[66, 25.6, 205, 0.62, 11], [123, 25.4, 214, 0.92, 14], [191, 30.2, 300, 0.5, 9], [238, 25.4, 160, 0.70, 12], [307.4, 24.9, 214, 0.70, 15], [304, 27.2, 205, 0.86, 9], [18, 26.5, 215, 0.95, 9]];

// ── the reed ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** one root. x, z, height of its stalks, spread of the clump, kind: 0 reed, 1 sedge, 2 young reed at the shore; seed */
export interface Root { x: number; z: number; h: number; w: number; kind: number; seed: number }
/** where the silt lay down: behind a company, along an old bank. bearing, metres, half length along the ring, half depth, height, thickness */
const BEDS: [number, number, number, number, number, number][] = [
  [14, 33, 6, 2.6, 1.7, 0.6], [36, 27.5, 4, 2.2, 2.2, 0.9], [64, 30, 6, 3.4, 2.7, 1.0], [71, 26.0, 2.4, 1.3, 1.9, 0.8], [122, 30, 4.4, 2.8, 2.2, 0.9], [129, 26.0, 2.4, 1.1, 1.2, 0.7],
  [153, 27, 3.4, 2.0, 2.1, 0.9], [170, 29, 3.5, 2.2, 2.5, 0.9], [186, 28, 3.0, 1.8, 2.2, 0.85], [232, 26.2, 3.0, 1.5, 1.8, 0.75], [240, 33, 7, 3, 2.8, 0.9], 
  [286, 32, 5, 2.8, 2.5, 0.9], [301, 27.6, 2.6, 1.2, 1.7, 0.8], [324, 29, 3.0, 1.4, 1.2, 0.5], [345, 36, 8, 2.4, 1.6, 0.5], [350, 26.2, 2.6, 1.1, 1.2, 0.55],
  [30, 52, 12, 4, 2.6, 0.7], [58, 55, 13, 5, 2.9, 0.8], [84, 40, 9, 4, 2.8, 0.8], [108, 52, 13, 5, 3.0, 0.8], [157, 50, 6, 4, 2.4, 0.7], [226, 54, 13, 5, 3.0, 0.8], [252, 40, 9, 3.6, 2.7, 0.8], [280, 56, 13, 5, 3.0, 0.8], [326, 57, 12, 4, 2.6, 0.6],
];
/** sedge on the king's own ground, wherever a bank stands a hand above the water: the only soft thing within reach of the pole */
export function tufts(groundH: (x: number, z: number) => number, water: number, share: number): Root[] {
  const R = rng(5117), out: Root[] = []; for (let c = 0; c < 400 && out.length < 230; c++) { const a = R() * 6.283, r = 4.5 + 18 * Math.sqrt(R()), cx = Math.cos(a) * r, cz = Math.sin(a) * r; if (vnoise(cx * 0.23 + 5, cz * 0.23) < 0.12 || groundH(cx, cz) < water + 0.012) continue;
    for (let i = 0, n = 3 + Math.floor(R() * 7); i < n; i++) { const b = R() * 6.283, q = 0.15 + 1.1 * R() * R(), x = cx + Math.cos(b) * q, z = cz + Math.sin(b) * q, h = 0.26 + 0.42 * R() * (1.1 - q * 0.6), w = 0.08 + 0.12 * R(), seed = R(); if (R() > share || Math.hypot(x, z) > 23 || groundH(x, z) < water - 0.004) continue; out.push({ x, z, h, w, kind: 1, seed }); } }
  return out;
}
export function roots(groundH: (x: number, z: number) => number, free: (x: number, z: number, r?: number) => boolean, water: number): Root[] {
  const R = rng(4021), out: Root[] = [];
  const put = (x: number, z: number, h: number, w: number, kind: number) => { const open = reach(x, z); if (open > 0.35 + 0.4 * R()) return; h *= 1 - 0.75 * open; if (walkSD(x, z) < (kind === 0 ? 0.35 : -30) || pathSD(x, z) < 0.35 || !free(x, z, 0.1) || z > 24 && z < 70 && Math.abs(x - 4.3 * z / 73.6) < 0.9 + 0.012 * z) return; out.push({ x, z, h, w, kind, seed: R() }); };
  for (const [at, r, along, deep, h, thick] of BEDS) { const u = dir(at), t = dir(at + 90), area = Math.PI * along * deep, n = Math.round(area * thick * (r > 36 ? 1.15 : 2.6)), wide = r > 36 ? 0.62 : 0.42;
    for (let i = 0; i < n; i++) { const a = R() * 6.283, q = Math.sqrt(R()), x = u[0] * r + t[0] * Math.cos(a) * q * along + u[0] * Math.sin(a) * q * deep, z = u[1] * r + t[1] * Math.cos(a) * q * along + u[1] * Math.sin(a) * q * deep, g = groundH(x, z), rag = vnoise(x * 0.55, z * 0.55) * 0.5 + vnoise(x * 1.7, z * 1.7) * 0.3;
      if (q > 0.62 + rag * 0.75 + 0.3 * R() || g < -0.30 || g > water + 0.16) continue; // it wants its feet wet and its roots in mud
      put(x, z, h * (0.62 + 0.42 * (1 - q * q) + 0.30 * rag) * (0.86 + 0.24 * R()), wide * (0.8 + 0.5 * R()), 0); } }
  // it creeps out from the beds along every shallow
  for (let i = 0; i < 5200 && out.length < 3900; i++) { const a = R() * 6.283, r = 24.8 + Math.pow(R(), 1.35) * 62, x = Math.cos(a) * r, z = Math.sin(a) * r, g = groundH(x, z), n = fbm(x * 0.085 + 13, z * 0.085 - 4, 3); if (g < -0.12 || g > water + 0.10 || n < (river(Math.atan2(x, -z) / Math.PI * 180) ? 0.42 : 0.12) + 0.25 * R()) continue; put(x, z, 1.1 + 1.5 * R() * (0.6 + n), 0.34 + 0.3 * R(), 0); }
  return out;
}
