// Clip authoring + compilation + sampling. See docs/reports/anim.md for a worked example.
import { DEG, clamp, smooth } from './math.ts';
import { C, GROUPS, newPose, mix, applyKey, fixArc, fixQuat, type Key, type Pose } from './pose.ts';
import type { Move } from '../core/moves.ts';
import type { WeaponId } from './skeleton.ts';

/** a foot step: leaves the ground at t0, lands at t1 at [x, z] measured from where the ROOT WAS WHEN THE CLIP STARTED. Between steps the foot is nailed to the ground. */
export type Step = [t0: number, t1: number, x: number, z: number, yaw?: number, lift?: number, /** metres to his left that the boot goes out of its straight way, round the standing leg */ bow?: number];
// A trajectory owns the upper body and pelvis. Boots still use the
// movement curve shared with combat and the adaptive world contact pass.
interface Dense { mask: number[]; data: Int16Array; last: number }
export function unpack(mask: number[], encoded: string): Dense {
  const bytes = atob(encoded), data = new Int16Array(bytes.length / 2);
  for (let i = 0; i < data.length; i++) data[i] = bytes.charCodeAt(i*2) | bytes.charCodeAt(i*2+1) << 8;
  return { mask, data, last: data.length / mask.length - 1 };
}

export interface Link { start: number; change: number; curve: Dense }
export interface ClipDef {
  links?: Record<string, Link>;
  dense?: Dense;
  solved?: Dense;
  /** Fade between an offline weapon solve and hand-keyed acting in the same clip. */
  solveWeight?: (time: number) => number;
  /** start from the raised-guard pose of the stance instead of its idle */
  guard?: boolean;
  /** Degrees that the right thumb opens independently of the fingers. */
  thumbLift?: (time: number) => number;
  /** Couple authored hand positions to a moving prop after sampling. */
  follow?: (t: number, pose: Pose) => void;
  /** stance pose the clip starts from and settles to; groups never keyed keep its values */
  stance: string;
  keys: [t: number, k: Key][];
  feet?: { L?: Step[]; R?: Step[]; heelL?: [number, number][]; heelR?: [number, number][] };   // heel: [t, degrees] + = heel up, - = toes up
  /** feet at t = 0 [x, z, yaw]; default = stance feet */
  start?: { L?: [number, number, number]; R?: [number, number, number] };
  /** footL/footR keys apply until this time, then the feet are nailed where they are and `feet` steps take over (landing from a roll, getting up) */
  freeUntil?: number;
  /** how much earlier body parts arrive than the authored key time (which is the HANDS' time) */
  lead?: { hips?: number; torso?: number; head?: number; off?: number };
  /** add the stance pose as a key at t=0 / t=dur (default true, false) */
  from?: boolean; to?: boolean;
  /** legs and hips keep walking under this clip */
  upper?: boolean;
  /** default crossfade in seconds */
  fade?: number;
  /** weapon hand-overs: at time t weapon goes to hand R / L, stays where it is in the 'world', is 'hidden', or is planted at a root-space pose */
  hold?: [t: number, w: WeaponId, where: 'R' | 'L' | 'world' | 'hidden' | { at: [number, number, number]; tip: [number, number, number]; edge: [number, number, number] }][];
}
/** a clip, or a function of the worn stance ('none' | 'sns' | ...) when the choreography depends on what he carries (use stance: 'current') */
export type ClipBook = Record<string, ClipDef | ((stance: string) => ClipDef)>;

interface Track { at: number; n: number; t: Float64Array; v: Float64Array; m: Float64Array; k: number }
export interface Clip { heel0: number[]; lift0: number[]; name: string; def: ClipDef; move: Move; dur: number; loop: boolean; base: Pose; tracks: Track[]; steps: [Step[], Step[]]; start: [number, number, number][]; freeFeet: boolean[]; firstStep: [number, number][] }

/** Steffen's monotone tangents: never overshoots a key, zero velocity at extremes. Slow-in/out comes from key spacing. */
export function tangents(t: Float64Array, v: Float64Array, n: number, loop: boolean): Float64Array {
  const K = t.length, m = new Float64Array(v.length);
  for (let c = 0; c < n; c++) for (let i = 0; i < K; i++) {
    let a = i - 1, b = i + 1, h0: number, h1: number;
    if (i === 0) { if (!loop || K < 3) continue; a = K - 2; h0 = t[K - 1] - t[a]; } else h0 = t[i] - t[a];
    if (i === K - 1) { if (!loop || K < 3) continue; b = 1; h1 = t[1] - t[0]; } else h1 = t[b] - t[i];
    const s0 = (v[i * n + c] - v[a * n + c]) / h0, s1 = (v[b * n + c] - v[i * n + c]) / h1;
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    m[i * n + c] = (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p));
  }
  return m;
}
// A vector path can turn a corner even as one coordinate reverses.
// Preserve a small transverse tangent there, bounded by both neighbouring
// chords. Exact holds, scalar switches, foot contacts and root stay monotone.
function pathTangents(t: Float64Array, v: Float64Array, n: number, loop: boolean) {
  const m = tangents(t, v, n, loop);
  for (let i = 1; i + 1 < t.length; i++) {
    const h0 = t[i] - t[i-1], h1 = t[i+1] - t[i];
    const j = i * n;
    let la = 0, lb = 0, product = 0;
    for (let c = j; c < j + 3; c++) {
      const a = v[c]-v[c-n], b = v[c+n]-v[c];
      la += a*a; lb += b*b; product += a*b;
    }
    if (la * lb < 1e-16) continue;
    la = Math.sqrt(la); lb = Math.sqrt(lb);
    const speed = 0.36 * Math.min(la/h0, lb/h1) * smooth(-1, -0.45, product/(la*lb));
    for (let c = j; c < j + 3; c++) {
      if (!m[c]) m[c] = speed * ((v[c]-v[c-n])/la + (v[c+n]-v[c])/lb);
    }
  }
  return m;
}
export function hermite(o: Pose, tr: Track, time: number) {
  const { t, v, m, n } = tr, K = t.length; let i = tr.k;
  if (i > K - 2) i = 0;
  while (i > 0 && time < t[i]) i--; while (i < K - 2 && time >= t[i + 1]) i++;
  tr.k = i;
  if (K === 1) { for (let c = 0; c < n; c++) o[tr.at + c] = v[c]; return; }
  const h = t[i + 1] - t[i], s = clamp((time - t[i]) / h, 0, 1), s2 = s * s, s3 = s2 * s;
  const a = 2 * s3 - 3 * s2 + 1, b = (s3 - 2 * s2 + s) * h, c1 = -2 * s3 + 3 * s2, d = (s3 - s2) * h;
  for (let c = 0; c < n; c++) o[tr.at + c] = v[i * n + c] * a + m[i * n + c] * b + v[i * n + n + c] * c1 + m[i * n + n + c] * d;
}

export function compile(name: string, def: ClipDef, move: Move, stance: Pose, unit = 1): Clip {
  const dur = move.dur, loop = !!move.loop, L = { hips: 0.055, torso: 0.025, head: 0.07, off: 0, main: 0, foot: 0, ...def.lead };
  const base = stance.slice();
  // The wide guard is a choice of elbow pole at rest. Let a clip pick
  // its own swivel as soon as the weapon departs that guard.
  if (unit === 1 && !def.guard) { base[C.elbowR] = base[C.elbowL] = 0; }
  const cur = base.slice(), tr = new Map<string, { t: number; v: number[] }[]>();
  const shift = (t: number, l: number) => (l === 0 ? t : t - l * smooth(0, 4 * Math.abs(l), t) * smooth(0, 4 * Math.abs(l), dur - t));
  const keys = [...def.keys].sort((a, b) => a[0] - b[0]);
  for (const [t, k] of keys) {
    const touched = new Set<string>();
    applyKey(cur, k, touched);
    for (const g of GROUPS) if (touched.has(g.name)) {
      let a = tr.get(g.name); if (!a) tr.set(g.name, a = []);
      if (!a.length && t > 0 && def.from !== false) a.push({ t: 0, v: [...stance.subarray(g.at, g.at + g.n)] });
      const tt = shift(t, L[g.part]); if (a.length && tt - a[a.length - 1].t < 1e-4) a.pop();
      a.push({ t: tt, v: [...cur.subarray(g.at, g.at + g.n)] });
    }
  }
  const tracks: Track[] = [];
  for (const g of GROUPS) {
    const a = tr.get(g.name); if (!a) continue;
    if (loop && a[a.length - 1].t < dur - 1e-4) a.push({ t: dur, v: [...a[0].v] });
    else if (def.to && a[a.length - 1].t < dur - 0.02) a.push({ t: dur, v: g.at >= C.turn && g.at <= C.tumbleRoll ? [Math.round(a[a.length - 1].v[0] / (Math.PI * 2)) * Math.PI * 2] : [...stance.subarray(g.at, g.at + g.n)] }); // spins and rolls end on the nearest full turn
    if (g.rot) for (let i = 1; i < a.length; i++) { const p = a[i - 1].v, q = a[i].v; if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0) a[i].v = q.map(x => -x); }
    const t = Float64Array.from(a, x => x.t), v = Float64Array.from(a.flatMap(x => x.v));
    const curve = !g.rot && g.n >= 3 && g.part !== 'foot' ? pathTangents : tangents;
    tracks.push({ at: g.at, n: g.n, t, v, m: curve(t, v, g.n, loop), k: 0 });
  }
  for (const [side, at] of [['heelL', C.footL + 4], ['heelR', C.footR + 4]] as const) {
    const h = def.feet?.[side]; if (!h) continue;
    const t = Float64Array.from(h, x => x[0]), v = Float64Array.from(h, x => x[1] * DEG);
    tracks.push({ at, n: 1, t, v, m: tangents(t, v, 1, false), k: 0 });
  }
  const start = (['L', 'R'] as const).map((s, i) => { const a = i ? C.footR : C.footL, d = def.start?.[s]; return (d ? [d[0], d[1], d[2] * DEG] : [stance[a], stance[a + 1], stance[a + 3]]) as [number, number, number]; });
  const steps: [Step[], Step[]] = [def.feet?.L ?? [], def.feet?.R ?? []];
  const heel0 = [0, 0], lift0 = [0, 0];
  if (def.freeUntil !== undefined) { const p = stance.slice(), r = [0, 0], u = unit; for (const x of tracks) hermite(p, x, def.freeUntil); sampleRoot(move, def.freeUntil, r); for (let f = 0; f < 2; f++) { const a = f ? C.footR : C.footL; start[f] = [p[a] + r[1] / u, p[a + 1] + r[0] / u, p[a + 3]]; heel0[f] = p[a + 4]; lift0[f] = p[a + 2]; } }
  return { heel0, lift0, name, def, move, dur, loop, base, tracks, steps, start, freeFeet: [tr.has('footL'), tr.has('footR')], firstStep: steps.map(s => (s.length ? [s[0][0], s[0][1]] : [9, 9])) as [number, number][] };
}

/** Cumulative root motion of a move at time t (metres, [fwd, left]). THE curve: combat must use this one so planted feet do not slide. */
const rootCache = new WeakMap<Move, Track>();
const rm = new Float64Array(2);
export function sampleRoot(move: Move, t: number, out: { [i: number]: number }): void {
  if (!move.root) { out[0] = out[1] = 0; return; }
  let tr = rootCache.get(move);
  if (!tr) { const a = move.root, T = Float64Array.from(a, x => x[0]), v = Float64Array.from(a.flatMap(x => [x[1], x[2]])); tr = { at: 0, n: 2, t: T, v, m: tangents(T, v, 2, false), k: 0 }; rootCache.set(move, tr); }
  hermite(rm, tr, t); out[0] = rm[0]; out[1] = rm[1];
}
const rt = [0, 0], solvedPose = newPose();
export function sampleDense(dense: Dense, frame: number, o: Pose) {
  const { mask, data, last } = dense, n = mask.length;
  const f = clamp(frame, 0, last), i = Math.min(last - 1, Math.floor(f)), q = f - i;
  for (let j = 0, k = i*n; j < n; j++, k++) o[mask[j]] = (data[k] + q*(data[k+n] - data[k])) / 8192;
}
export function sample(clip: Clip, t: number, o: Pose, u: number) {
  o.set(clip.base);
  const dense = clip.def.dense;
  if (dense) sampleDense(dense, t * 60, o);
  for (const tr of clip.tracks) hermite(o, tr, t);
  fixQuat(o, C.mainQ); fixQuat(o, C.offQ); // Absolute hand targets have no shoulder-centred swing radius.
  if (!dense && !clip.def.follow && clip.name !== 'wake') { fixArc(o, C.main); fixArc(o, C.off); }
  if (clip.def.solved) {
    const w = clip.def.solveWeight?.(t) ?? 1;
    if (w > 0) {
      const p = w === 1 ? o : solvedPose;
      if (p !== o) p.set(o);
      sampleDense(clip.def.solved, t * 60, p);
      fixQuat(p, C.mainQ);
      if (p !== o) mix(o, o, p, w);
    }
  }
  clip.def.follow?.(t, o);
  sampleRoot(clip.move, t, rt);
  for (let f = 0; f < 2; f++) {
    const fu = clip.def.freeUntil; if (clip.freeFeet[f] && (fu === undefined || t < fu)) continue;
    const a = f ? C.footR : C.footL, st = clip.start[f];
    let x = st[0], z = st[1], yaw = st[2], lift = 0, pitch = 0;
    for (const s of clip.steps[f]) {
      if (t <= s[0]) break;
      const q = clamp((t - s[0]) / (s[1] - s[0]), 0, 1), e = q * q * (3 - 2 * q), h = s[5] ?? 0.07, y1 = s[4] === undefined ? yaw : s[4] * DEG;
      x += (s[2] - x) * e; z += (s[3] - z) * e; yaw += (y1 - yaw) * e;
      if (q < 1) { lift = h * Math.sin(Math.PI * Math.pow(q, 0.85)); pitch = (Math.sin(Math.PI * Math.min(1, q * 1.6)) * 26 - smooth(0.55, 0.8, q) * (1 - smooth(0.8, 1, q)) * 12) * DEG * Math.min(1, h / 0.07); }
    }
    o[a] = x - rt[1] / u; o[a + 1] = z - rt[0] / u; o[a + 2] = lift; o[a + 3] = yaw;
    if (!(f ? clip.def.feet?.heelR : clip.def.feet?.heelL)) o[a + 4] = pitch; else o[a + 4] += pitch;
    // Keep a keyed heel strike, but suppress the generic toe lift on
    // solved tracks. Otherwise a flat plant becomes a pivot on landing.
    if (dense || clip.def.solved) o[a + 4] = Math.max(Math.min(0, o[a + 4] - pitch), o[a + 4]);
    // A free ankle can still be airborne when the first authored step takes over.
    if (fu !== undefined && clip.lift0[f] > 0) o[a + 2] += clip.lift0[f] * (1 - smooth(fu, Math.max(fu + 0.05, Math.min(fu + 0.12, clip.firstStep[f][1])), t));
    if (fu !== undefined && clip.heel0[f]) {
      // A loaded heel stays raised until THIS foot swings, even if
      // the other foot steps first. Blend from its real pitch at lift-off.
      const [start, end] = clip.firstStep[f];
      const from = start === end ? fu : Math.max(fu, start), to = start === end ? clip.dur : end;
      const carry = 1 - smooth(from, Math.max(from + 0.05, to), t);
      o[a + 4] += (clip.heel0[f] - o[a + 4]) * carry;
    }
  }
}
