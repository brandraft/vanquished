// Everything heavy that never changes, built once by `node tools/worldpack.mjs` and shipped as one file. Not part of the game bundle:
// the game reads the result through pack.ts. After an edit to poles, timber, places, arms, growth, contact or the sculptor, run it again.
import * as THREE from 'three';
import * as A from './arms.ts';
import { LAYOUT } from '../core/types.ts';
import { Geo, M, SURF, mix, openness, rng, sstep, type V3 } from './kit.ts';
import { clump, tree } from './growth.ts';
import { cartwheel, fieldstone } from './timber.ts';
import { ash, heart } from './poles.ts';
import * as P from './places.ts';
import * as Wk from './wreck.ts';
import { FALLEN, MASTS } from './field.ts';
import * as H from './horizon.ts';

export interface Raw { name: string; geo: Geo }
type Fig = (name: string, lod: number) => Geo;
const E = Math.PI;
/** [x, z, distance beyond the route] of the trees. Kept here because they are baked with their place in mind */
export const FIGURES = ['reacher', 'pinned', 'sitter', 'kneeler', 'curled', 'crawler', 'sunk', 'bowed'] as const;
/** welds everything inside a cell that faces the same way: the version for things a few pixels wide */
export function coarse(g: Geo, cell: number): Geo {
  const o = new Geo(), key = new Map<string, number>(), id: number[] = [], sum: number[][] = [], inv = 1 / cell;
  for (let i = 0; i < g.verts; i++) { const p = g.p.slice(i * 3, i * 3 + 3), n = g.n.slice(i * 3, i * 3 + 3), ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2, k = p.map(x => Math.round(x * inv)).join() + ax + (n[ax] > 0) + g.s[i * 4]; let v = key.get(k); if (v === undefined) { key.set(k, v = sum.length); sum.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); } const s = sum[v]; for (let j = 0; j < 3; j++) { s[j] += p[j]; s[3 + j] += n[j]; s[6 + j] += g.l[i * 3 + j]; } for (let j = 0; j < 4; j++) s[9 + j] += g.s[i * 4 + j]; s[13]++; id.push(v); }
  for (const s of sum) { const c = 1 / s[13], l = Math.hypot(s[3], s[4], s[5]) || 1; o.v(s[0] * c, s[1] * c, s[2] * c, s[3] / l, s[4] / l, s[5] / l, { mat: s[9] * c, ao: s[10] * c, wear: s[11] * c, flex: s[12] * c }, s[6] * c, s[7] * c, s[8] * c); }
  const seen = new Set<string>(); for (let k = 0; k < g.i.length; k += 3) { const a = id[g.i[k]], b = id[g.i[k + 1]], c = id[g.i[k + 2]]; if (a === b || b === c || a === c) continue; const q = [a, b, c], m = q.indexOf(Math.min(a, b, c)), t = q[m] + ',' + q[(m + 1) % 3] + ',' + q[(m + 2) % 3]; if (seen.has(t)) continue; seen.add(t); o.i.push(a, b, c); } return o;
}
export function build(fig: Fig): { geos: Raw[]; meta: unknown } {
  const geos: Raw[] = [], put = (name: string, geo: Geo) => { geos.push({ name, geo }); }, poles = A.poles();
  poles.forEach(p => { put(`pole/${p.name}/0`, p.hi); put(`pole/${p.name}/1`, p.lo); });
  // ── gear: near, middle, far
  const kit: Record<string, [Geo, Geo, Geo]> = {
    sallet: [A.sallet(0.0125), A.sallet(0.028, true), A.sallet(0.055, true)], great: [A.greathelm(0.0135), A.greathelm(0.03, true), A.greathelm(0.055, true)], kettle: [A.kettle(24), A.kettle(10), A.kettle(6)], round: [A.roundShield(), A.roundShield(false), A.roundShield(false)], heater: [A.heater(), A.heater(false), A.heater(false)], pavise: [A.pavise(3), A.pavise(3, false), A.pavise(3, false)], pavise2: [A.pavise(8), A.pavise(8, false), A.pavise(8, false)],
    cuirass: [A.cuirass(0.019), A.cuirass(0.045, true), A.cuirass(0.08, true)], fist: [A.gauntletGrip(0.0095), A.gauntletGrip(0.02), A.gauntletGrip(0.034)], hilt: [A.hilt(), A.hilt(), A.hilt()], drum: [A.drum(), A.drum(false), A.drum(false)], wheel: [cartwheel(0.62, true, 1.1), cartwheel(0.62, false, 1.1), cartwheel(0.62, false, 1.1)], stone: [fieldstone(3, 0.13), fieldstone(3, 0.13, false), fieldstone(3, 0.13, false)], stone2: [fieldstone(17, 0.17), fieldstone(17, 0.17, false), fieldstone(17, 0.17, false)],
    shaft: [poles[4].hi, poles[4].lo, poles[4].lo], head: [P.loose(5, true), P.loose(5, false), P.loose(5, false)] };
  for (const k in kit) if (!['fist', 'hilt', 'shaft', 'head', 'stone', 'stone2'].includes(k)) kit[k][2] = coarse(kit[k][1], k === 'pavise' || k === 'pavise2' ? 0.13 : k === 'wheel' ? 0.05 : 0.085);
  for (const k in kit) kit[k].forEach((g, l) => put(`gear/${k}/${l}`, g));
  // ── the fallen, with whatever killed or held them
  const along = (g: Geo, s: Geo, p: V3, d: V3, at: number, k = 1, roll = 0) => { const D = new THREE.Vector3(...d).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll)); g.add(s, new THREE.Matrix4().compose(new THREE.Vector3(...p).addScaledVector(D, -at * k), q, new THREE.Vector3(k, k, k))); };
  // These are survey coordinates, shared by all three levels. Recomputing them
  // from the new topology would change the mud and advance the layout RNG.
  const heaps: Record<typeof FIGURES[number], number[][]> = {
    reacher: [[0.621,0.624],[0.699,0.62],[0.636,0.668],[0.691,0.662],[-0.226,0.984],[-0.242,-0.003],[0.008,0.042],[-0.15,0.255],[-0.007,0.244],[0.014,0.497],[-0.275,-0.235],[-0.448,-0.263],[0.051,-0.236],[0.159,-0.235],[0.17,0.265],[0.155,0.004],[0.107,-0.509],[0.166,-0.793],[0.169,-0.538],[0.233,-0.956],[-0.491,-0.736],[-0.362,-0.527],[-0.427,-0.554],[-1.637,0.435],[-1.101,0.672],[-0.454,0.902],[0.235,1.148],[0.947,1.419],[1.647,1.65],[1.814,1.744],[1.701,1.635]],
    pinned: [[-0.203,0.204],[-0.052,0.191],[-0.192,-0.058],[-0.014,-0.055],[-0.186,-0.23],[-0.02,-0.277],[0.005,-0.48],[0.194,-0.239],[0.137,-0.449],[0.193,-0.056],[0.235,0.513],[-0.271,0.777],[-0.273,0.624],[-0.143,-0.478]],
    sitter: [[0.273,0.238],[0.427,0.264],[-0.166,0.011],[-0.007,0.034],[-0.001,-0.143],[0.039,0.184],[0.179,0.051],[0.232,0.483],[0.235,0.793],[0.261,0.928],[-0.211,0.52],[-0.236,0.682]],
    kneeler: [[0.122,-0.039],[0.121,-0.274],[0.195,-0.033],[0.111,-0.496],[0.179,-0.291],[0.186,-0.498],[-0.187,0.329],[-0.086,0.409],[-0.188,0.489],[-0.04,0.353]],
    curled: [[-0.298,0.414],[-0.421,0.297],[-0.307,0.26],[-0.419,0.409],[-0.227,-0.017],[0.171,0.027],[0.15,0.165],[-0.248,-0.253],[0.027,-0.302],[-0.019,0.025],[0.004,0.281],[-0.036,0.423],[-0.426,-0.198],[-0.237,-0.505],[-0.001,-0.512],[-0.24,-0.671],[0.177,-0.265],[0.169,-0.513],[0.081,-0.661],[-0.407,-0.562]],
    crawler: [[0.246,1.053],[0.29,0.853],[-0.346,0.792],[-0.423,0.754],[-0.454,0.625],[-0.175,-0.261],[-0.205,0.039],[-0.181,0.231],[-0.076,-0.191],[-0.049,0.047],[-0.02,0.207],[0,0.462],[0.265,-0.154],[0.199,0.044],[0.185,0.187],[0.466,-0.275],[0.532,-0.046],[0.453,-0.496],[0.379,-0.43],[0.456,-0.68],[-0.169,-0.802],[-0.179,-0.495],[-0.1,-0.791],[-0.072,-0.499],[-0.203,-1.051],[-0.174,0.436]],
    sunk: [[0.02,0.193],[0.017,-0.004],[0.247,0.059],[0.225,0.175],[0.436,0.545],[0.475,0.271],[0.366,0.534],[-0.164,0.036],[-0.153,0.202],[0.003,-0.163],[0.15,-0.152],[0.429,0.113]],
    bowed: [[-0.003,0.488],[0.018,0.359],[0.256,0.793],[-0.161,0.684],[-0.117,0.674],[-0.205,0.606],[-0.239,-0.016],[0.305,-0.032],[0.258,-0.246],[0.34,0.621],[0.053,-0.319],[0.183,-0.493],[0.092,-0.49],[-0.198,-0.256],[-0.193,-0.481],[0.336,0.224],[0.413,0.262],[0.415,-0.016],[0.414,-0.193]],
  };
  for (const n of FIGURES) for (const l of [0, 1, 2]) { const g = new Geo().add(fig(n, l)), F = l ? 'lo' : 'hi', stub = (seed: number, L: number) => ash({ L, y0: -0.12, seed, r: 0.0195, bow: 0.003, broken: 0.09, rust: false, sides: l ? 4 : 9, rings: l ? 4 : 8 });
    if (n === 'reacher') along(g, poles[1][F], [-0.24, 0.032, 0.98], [0.93, 0.015, 0.36], 1.15, 1, 0.7); if (n === 'pinned') along(g, poles[13][F], [0.055, 0.42, -0.30], [0.16, 1, 0.08], 0.52, 1.0); if (n === 'kneeler') along(g, poles[9][F], [0.035, 0.91, 0.44], [0.03, 1, 0.05], 0.98, 1); if (n === 'sunk') along(g, poles[5][F], [-0.25, 0.80, 0.33], [-0.10, 1, 0.12], 0.86, 0.82, 2); if (n === 'bowed') { along(g, stub(701, 0.42), [0.07, 0.42, 0.10], [0.25, 1, -0.32], 0); along(g, stub(702, 0.62), [-0.10, 0.40, 0.20], [-0.30, 1, -0.10], 0); along(g, stub(703, 0.30), [0.0, 0.42, -0.05], [0.05, 1, -0.55], 0); }
    put(`dead/${n}/${l}`, g);
  }
  // ── growth
  for (const k of [0, 1, 2] as const) { for (const s of [0, 1, 2]) put(`grass/${k}/0/${s}`, clump(k, 0, s)); put(`grass/${k}/1`, clump(k, 1, 4)); put(`grass/${k}/2`, clump(k, 2, 5)); }
  for (const [i, s, h, b] of [[0, 3, 8.5, 0.55], [1, 11, 9.5, -0.6], [2, 21, 7.5, 0.4], [3, 5, 10, -0.7], [4, 8, 9, 0.6]]) { const t = tree(s, h, b); put(`tree/${i}/0`, t); put(`tree/${i}/1`, tree(s, h, b, false)); /* far off and on a phone the last twigs are left out; melting them together made leaves of them */ const bare = tree(s, h, b, false, 4); put(`tree/${i}/2`, bare); put(`tree/${i}/3`, bare); /* what the ripples leave of it in the water */ put(`tree/${i}/4`, tree(s, h, b, false, 2)); }
  // ── places
  const marks: Record<string, P.Marks> = {}; const place = (n: string, f: (hi: boolean) => P.Place) => { const a = f(true), b = f(false); put(`place/${n}/0`, a.geo); put(`place/${n}/1`, b.geo); put(`place/${n}/s`, coarse(b.geo, n === 'gate' ? 0.10 : 0.05)); put(`place/${n}/m`, coarse(a.geo, n === 'gate' ? 0.07 : 0.026)); if (a.glow) { put(`place/${n}/glow0`, a.glow); put(`place/${n}/glow1`, b.glow!); } marks[n] = a.marks; };
  for (const i of [0, 1, 2, 3]) place('grave' + i, h => P.grave(i, poles, h)); place('fire', h => P.watchfire(poles, h)); place('gate', h => P.gate(poles, h));
  // two levels are enough for what stands behind the ring
  { const two = (n: string, f: (hi: boolean) => P.Place, cell = 0) => { const a = f(true), b = f(false); put(`place/${n}/0`, a.geo); const low = cell ? coarse(b.geo, cell) : b.geo; put(`place/${n}/1`, low); put(`place/${n}/s`, low); marks[n] = a.marks; }; /* the phone's pack drops every '1' and keeps the 's' (vite.release.ts) */ two('jam', Wk.jam, 0.10); MASTS.forEach((_, i) => two('mast' + i, h => Wk.mast(i, h))); }
  // ── the horizon, one mesh
  { const g = new Geo(), far = new Geo(), small = new Geo(); const both = (q: Geo, m: THREE.Matrix4, cell: number) => { g.add(q, m); far.add(coarse(q, cell), m); small.add(coarse(q, cell * 1.45), m); }; both(H.king(0.92), M([-61, -0.4, -128], [0, -0.05, 0]), 1.3);
    // the towers stand beyond the shadow maps: what one board keeps from the next is worked out here
    const tower = (seed: number, h: number, m: THREE.Matrix4) => { const a = openness(new Geo().add(H.siegeTower(seed, h), m), LAYOUT.lightDir), b = openness(new Geo().add(H.siegeTower(seed, h, false), m), LAYOUT.lightDir); g.add(a); far.add(b); small.add(b); };
    tower(3, 15, M([-46, -0.7, -44], [0.03, 0.7, 0.09], 1.05)); tower(8, 16, M([49, -1.0, -71], [-0.05, -0.5, -0.15], 1.1)); tower(5, 14, M([-36, -0.6, 33], [0, 1.9, -0.06], 0.95)); tower(12, FALLEN.size, Wk.fallenTower());
    ([[24, -88, 1.05], [33, -81, 1.2], [43, -95, 1], [16, -101, 0.95], [58, -52, 1.2], [66, -38, 1]] as const).forEach(([x, z, s], i) => both(H.pavilion(i + 2, 3.4, 5.8), M([x, -0.25, z], [0, i * 1.7, (i % 3 - 1) * 0.05], s), 0.5));
    ([[-12, -52, 0.16], [21, -58, -0.2], [-27, -39, 0.3], [35, -34, 0.12], [6, -90, -0.12], [-20, 44, 0.2], [18, 60, -0.15], [44, 14, 0.2]] as const).forEach(([x, z, l], i) => both(H.drownedStandard(i + 5, 6 + (i % 3)), M([x, -0.4, z], [l * 0.5, i * 0.7 - 0.4, l]), 0.12)); put('horizon/0', g); put('horizon/1', far); put('horizon/2', small); }
  void M; void SURF; void mix; void rng; void sstep; void E; return { geos, meta: { poles: poles.map(p => ({ name: p.name, len: p.len, kin: p.kin, heart: heart(p.hi) })), marks, heaps } };
}
