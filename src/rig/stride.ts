// How the player stands, walks and steps. Three layers that never mix:
//  feet   live in WORLD space. The ball of a loaded foot is a nail: nothing moves it until the boot swings. A swing is a minimum-jerk path to the place where
//         the body will be, replanned every tick from its present position, speed and acceleration, so a change of mind bends the path and never breaks it.
//  body   is a blend of gait cycles solved offline (tools/motion-player), read by phase, speed and direction. The same functions below laid out the feet there.
//  mass   answers what the solved cycles cannot know: starts, stops and turns throw the pelvis, then the ribs, then the weapon.
import { DEG, clamp, damp, hypot2, hypot3, lerp, qmul, qrot, quat, qypr, set3, smooth, vec, wrap } from './math.ts';
import { C, EXT, fixQuat, mix, newPose, type Pose } from './pose.ts';
import { sampleRoot, type Clip } from './clip.ts';
import { PLAYER_SKELETON } from './skeleton.ts';
import type { Solver } from './solver.ts';
import type { CompiledStance } from './stances.ts';
import type { Body } from './loco.ts';
import { RATE, REST } from './clips/player/stand.ts';
import { TUNING } from '../core/moves.ts';

// ── the pattern of the feet, shared with the offline solver ───────────────────────────────────────────────
/** ball of the foot in front of the ankle */ export const BALL = 0.145, BALLX = 0.006;
const curve = (rows: number[][]) => (x: number) => { let i = 0; const n = rows.length; while (i < n - 2 && x >= rows[i + 1][0]) i++; const a = rows[i], b = rows[i + 1]; return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1); };
const cadence = curve([[0, 1.42], [0.8, 1.30], [1.3, 1.13], [1.9, 0.94], [2.5, 0.80], [3.7, 0.685], [4.3, 0.652], [6.6, 0.585]]);
const loaded = curve([[0, 0.68], [1.2, 0.60], [1.9, 0.52], [2.5, 0.42], [3.7, 0.33], [4.3, 0.305], [6.6, 0.21]]);
/** seconds of a full cycle. cos = travel along (+1) or against (-1) the way he faces */
export const period = (v: number, cos: number) => cadence(v) * (cos < 0 ? 1 + 0.13 * cos : 1) * (1 - 0.28 * (1 - cos * cos)); // to the side a man takes short quick steps (CMU 69_42..45: three quarters of the time)
export const dutyOf = (v: number, cos: number) => loaded(v) + (cos < 0 ? -0.03 * cos : 0);
/** two bodies stand no closer, middle to middle */ const APART = TUNING.player.radius + TUNING.boss.radius * 0.8;
const N = 65;
// Rows: share of the stance or swing, ball height in metres, pitch in degrees (+ = on the ball, - = on the heel).
type Rows = [number, number, number][];
function table(rows: Rows) { // monotone cubic through the rows
  const o = new Float64Array(N * 2), n = rows.length;
  for (let c = 0; c < 2; c++) { const m = rows.map((r, i) => { if (!i || i === n - 1) { const j = i ? i : 1; return (rows[j][c + 1] - rows[j - 1][c + 1]) / (rows[j][0] - rows[j - 1][0]); } const h0 = r[0] - rows[i - 1][0], h1 = rows[i + 1][0] - r[0], s0 = (r[c + 1] - rows[i - 1][c + 1]) / h0, s1 = (rows[i + 1][c + 1] - r[c + 1]) / h1, p = (s0 * h1 + s1 * h0) / (h0 + h1); return (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)); });
    for (let k = 0; k < N; k++) { const x = k / (N - 1); let i = 0; while (i < n - 2 && x >= rows[i + 1][0]) i++; const h = rows[i + 1][0] - rows[i][0], s = clamp((x - rows[i][0]) / h, 0, 1), s2 = s * s, s3 = s2 * s; o[k * 2 + c] = (2 * s3 - 3 * s2 + 1) * rows[i][c + 1] + (s3 - 2 * s2 + s) * h * m[i] + (3 * s2 - 2 * s3) * rows[i + 1][c + 1] + (s3 - s2) * h * m[i + 1]; } }
  return o;
}
/** what the boots of recorded people do (tools/people/motion/tables.mjs): 27 strides of a walk at 1.2 m/s, 5 of a run at 4.1, 20 backwards at 0.8 */
const FOOT = {
  walk: [table([[0, 0, -22.3], [0.05, 0, -14.8], [0.1, 0, -7.3], [0.15, 0, -2.7], [0.2, 0, -0.4], [0.3, 0, 1.8], [0.45, 0, 3.1], [0.6, 0, 4.6], [0.7, 0, 6.4], [0.775, 0, 9.2], [0.85, 0, 15.3], [0.925, 0, 27.6], [1, 0, 49]]), table([[0, 0, 49], [0.05, 0.049, 58.6], [0.1, 0.063, 65.5], [0.15, 0.076, 68.1], [0.2, 0.085, 66.8], [0.25, 0.09, 62.8], [0.3, 0.091, 57.4], [0.35, 0.084, 51.4], [0.4, 0.073, 45], [0.45, 0.06, 38], [0.5, 0.049, 30.4], [0.55, 0.041, 22.7], [0.6, 0.036, 15.4], [0.65, 0.032, 8.7], [0.7, 0.035, 2.2], [0.75, 0.023, -4.7], [0.8, 0.012, -11.9], [0.85, 0.008, -18.5], [0.9, 0.008, -23], [0.95, 0.006, -24.3], [1, 0, -22.3]])],
  run: [table([[0, 0, -1.8], [0.05, 0, 0.2], [0.1, 0, 1.8], [0.15, 0, 3.1], [0.2, 0, 4.2], [0.3, 0, 6], [0.45, 0, 8.3], [0.6, 0, 12.1], [0.7, 0, 16.6], [0.775, 0, 21.7], [0.85, 0, 29.1], [0.925, 0, 38.6], [1, 0, 49.4]]), table([[0, 0, 49.4], [0.05, 0.04, 65.1], [0.1, 0.091, 75.2], [0.15, 0.148, 93.6], [0.2, 0.205, 99.8], [0.25, 0.256, 105.1], [0.3, 0.292, 108.7], [0.35, 0.31, 109.5], [0.4, 0.311, 106.7], [0.45, 0.291, 100.3], [0.5, 0.258, 90.1], [0.55, 0.216, 77.2], [0.6, 0.172, 62.6], [0.65, 0.133, 46.9], [0.7, 0.105, 31.2], [0.75, 0.091, 16.3], [0.8, 0.089, 3.6], [0.85, 0.07, -5], [0.9, 0.048, -8.4], [0.95, 0.031, -6.5], [1, 0, -1.8]])],
  sprint: [table([[0, 0, -1.8], [0.05, 0, 0.2], [0.1, 0, 1.8], [0.15, 0, 3.1], [0.2, 0, 4.2], [0.3, 0, 6], [0.45, 0, 8.3], [0.6, 0, 12.1], [0.7, 0, 16.6], [0.775, 0, 21.7], [0.85, 0, 29.1], [0.925, 0, 38.6], [1, 0, 49.4]]), table([[0, 0, 49.4], [0.05, 0.042, 65.1], [0.1, 0.096, 75.2], [0.15, 0.157, 93.6], [0.2, 0.217, 99.8], [0.25, 0.271, 105.1], [0.3, 0.31, 108.7], [0.35, 0.329, 109.5], [0.4, 0.33, 106.7], [0.45, 0.308, 100.3], [0.5, 0.273, 90.1], [0.55, 0.229, 77.2], [0.6, 0.182, 62.6], [0.65, 0.141, 46.9], [0.7, 0.111, 31.2], [0.75, 0.096, 16.3], [0.8, 0.094, 3.6], [0.85, 0.074, -5], [0.9, 0.051, -8.4], [0.95, 0.033, -6.5], [1, 0, -1.8]])],
  back: [table([[0, 0, 31.5], [0.05, 0, 23.4], [0.1, 0, 17.7], [0.15, 0, 14.1], [0.2, 0, 11.7], [0.3, 0, 9.8], [0.45, 0, 9.1], [0.6, 0, 7.2], [0.7, 0, 5.6], [0.775, 0, 4.4], [0.85, 0, 4.2], [0.925, 0, 2.4], [1, 0, -3.7]]), table([[0, 0, -3.7], [0.05, 0.01, -6], [0.1, 0.015, -6.8], [0.15, 0.025, -5.3], [0.2, 0.042, -2.1], [0.25, 0.052, 2], [0.3, 0.052, 6.7], [0.35, 0.054, 11.6], [0.4, 0.057, 16.8], [0.45, 0.061, 22.1], [0.5, 0.066, 27.4], [0.55, 0.069, 32.2], [0.6, 0.071, 36.3], [0.65, 0.071, 39.9], [0.7, 0.067, 42.8], [0.75, 0.062, 45], [0.8, 0.056, 46.1], [0.85, 0.049, 45.2], [0.9, 0.04, 42.1], [0.95, 0.03, 37.3], [1, 0, 31.5]])],
  fled: [table([[0, 0, 36.7], [0.05, 0, 32.7], [0.1, 0, 28.4], [0.15, 0, 24.1], [0.2, 0, 20.2], [0.3, 0, 13.7], [0.45, 0, 7.4], [0.6, 0, 3.4], [0.7, 0, 2.2], [0.775, 0, 1.8], [0.85, 0, 1.2], [0.925, 0, 0.2], [1, 0, -0.1]]), table([[0, 0, -0.1], [0.05, 0.038, 1.4], [0.1, 0.033, 5.4], [0.15, 0.03, 11.8], [0.2, 0.031, 20.2], [0.25, 0.04, 29.6], [0.3, 0.057, 39.3], [0.35, 0.078, 48.9], [0.4, 0.099, 58], [0.45, 0.119, 66], [0.5, 0.134, 71.6], [0.55, 0.143, 74.2], [0.6, 0.143, 73.5], [0.65, 0.137, 70.5], [0.7, 0.125, 66.2], [0.75, 0.109, 61.1], [0.8, 0.091, 55.5], [0.85, 0.073, 50.4], [0.9, 0.054, 46.1], [0.95, 0.037, 42], [1, 0, 36.7]])], // running backwards, 13 strides at 2.8 m/s
};
const at = (t: Float64Array, x: number, c: number) => { const f = clamp(x, 0, 1) * (N - 1), i = Math.min(N - 2, f | 0), a = t[i * 2 + c]; return a + (t[i * 2 + 2 + c] - a) * (f - i); };
/** weights of the five patterns: speed v, sprint share, cos = travel along the FOOT */
export const patterns = (w: Float64Array, v: number, spr: number, cos: number) => { const run = smooth(1.9, 3.4, v), f = clamp(0.5 + 0.75 * cos, 0, 1), k = Math.max(0.35, Math.abs(cos)); w[0] = (1 - run) * f; w[1] = run * (1 - spr) * f; w[2] = run * spr * f; w[3] = (1 - f) * (1 - run); w[4] = lerp(k, 1, 0.3); w[5] = (1 - f) * run; return w; };
/** swing = 1 or stance = 0, x = share of it, channel 0 = height of the ball, 1 = pitch (radians) */
export const shape = (w: Float64Array, swing: number, x: number, c: number) => { const v = w[0] * at(FOOT.walk[swing], x, c) + w[1] * at(FOOT.run[swing], x, c) + w[2] * at(FOOT.sprint[swing], x, c) + w[3] * at(FOOT.back[swing], x, c) + w[5] * at(FOOT.fled[swing], x, c); return c ? v * w[4] * DEG : v; };
/** distance covered by a swing: minimum jerk, still at both ends */
export const glide = (q: number, w = STILL) => { const v0 = w[0], a0 = w[1], v1 = w[2], a1 = w[3]; return q * (v0 + q * (a0 / 2 + q * ((20 - 8 * v1 - 12 * v0 - 3 * a0 + a1) / 2 + q * ((-30 + 14 * v1 + 16 * v0 + 3 * a0 - 2 * a1) / 2 + q * (12 - 6 * v1 - 6 * v0 - a0 + a1) / 2)))); };
const STILL = [0, 0, 0, 0];
/** How a recorded boot leaves and lands: speed and acceleration at both ends of the swing, as shares of it. Steps in place and to the side start and end at rest */
const WALKS = [-0.03, 7.87, 0.02, -8.86], RUNS = [-0.16, 5.14, -0.17, -13.29], FLEES = [0.76, 7.71, 0.19, 1.99];
export const way = (o: number[] | Float64Array, v: number, cos: number, k = 1) => { const f = smooth(0.2, 0.9, Math.abs(cos)) * smooth(0.3, 1.2, v) * k, r = smooth(1.9, 3.4, v), R = cos > 0 ? RUNS : FLEES; for (let i = 0; i < 4; i++) o[i] = f * lerp(WALKS[i], R[i], r); return o; };
/** where a foot passes under him: [left, forward] of the root for travel along th (radians, + = to his left) at speed v; pel = yaw of the pelvis */
export const under = (o: Float64Array, side: number, v: number, pel: number, th: number) => { const w = (side ? -1 : 1) * lerp(0.064, 0.056, smooth(1.5, 3.7, v)), ball = 0.076, back = 0.106 * smooth(1.5, 4, v) * (0.65 + 0.35 * Math.cos(th)); /* the ankle passes under the hip, the ball of the boot in front of it; a runner is ahead of his foot */ o[0] = w * Math.cos(pel) + ball * Math.sin(pel) - back * Math.sin(th); o[1] = -w * Math.sin(pel) + ball * Math.cos(pel) - back * Math.cos(th); return o; };
/** yaw of the pelvis for travel along th: hips run where he runs, up to a point; backwards they lead the other way */
export const pelvisYaw = (th: number) => { const a = Math.abs(th) / DEG, y = a < 90 ? a * 0.56 : a < 135 ? lerp(50, -30, (a - 90) / 45) : lerp(-30, 0, (a - 135) / 45); return Math.sign(th) * y * DEG; };
export const toeOut = (side: number, v: number) => (side ? -1 : 1) * lerp(8, 7, smooth(1.5, 3.7, v)) * DEG;

// ── solved cycles ─────────────────────────────────────────────────────────────────────────────────────────
/** 8 directions of walking (1.3 m/s), 8 of running (3.7 m/s), one sprint. rows = samples per cycle, then channels. Signed Q13 */
export interface Gaits { mask: number[]; n: number; walk: Int16Array[]; run: Int16Array[]; sprint: Int16Array }
const EIGHTH = Math.PI / 4;
export const readGait = (o: Pose, g: Gaits, d: Int16Array, ph: number, w: number, lead: Pose) => {
  const m = g.mask, k = m.length, f = ph * g.n, i = Math.floor(f) % g.n, q = f - Math.floor(f), a = i * k, b = ((i + 1) % g.n) * k; w /= 8192;
  for (let j = 0; j < k; j++) {
    const c = m[j];
    if (c === C.mainQ || c === C.offQ) { let s = 0; for (let e = 0; e < 4; e++) s += lead[c + e] * d[a + j + e]; s = s < 0 ? -w : w; for (let e = 0; e < 4; e++, j++) o[c + e] += (d[a + j] + (d[b + j] - d[a + j]) * q) * s; j--; }
    else o[c] += (d[a + j] + (d[b + j] - d[a + j]) * q) * w;
  }
};

interface Foot { /** ball */ x: number; z: number; vx: number; vz: number; ax: number; az: number; yaw: number; lift: number; pitch: number; down: boolean; /** seconds: since lift-off, and to the landing */ t: number; left: number; /** height and pitch it left with */ l0: number; p0: number; tx: number; tz: number; step: number; since: number; /** landed before its beat: do not lift again until the beat has passed */ early: boolean; /** share of its distance an airborne boot is drawn in, so that the leg can carry it */ cut: number; /** ball, seen from the body, one tick ago */ ox: number; oz: number; /** knee, radians from straight */ bend: number; /** ball as drawn one tick ago, in the world */ sx: number; sz: number; /** metres ahead of him where this boot catches a run that was stopped */ brake: number; /** metres a loaded boot is out of reach although the knees gave: the leg must go */ over: number; /** 0..1, how far this closing step goes */ reach: number }
const foot = (): Foot => ({ x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0, yaw: 0, lift: 0, pitch: 0, down: true, t: 0, left: 0, l0: 0, p0: 0, tx: 0, tz: 0, step: -1, since: 9, early: false, cut: 0, ox: 0, oz: 0, bend: 0, sx: 0, sz: 0, brake: 0, over: 0, reach: 0 });
type S2 = [number, number];
/** critically damped, exact for any step: s = [offset, speed], pulled to `to` */
const settle = (s: S2, w: number, dt: number, to = 0) => { const x = s[0] - to, v = s[1], e = Math.exp(-w * dt), j = (v + w * x) * dt; s[0] = to + (x + j) * e; s[1] = (v - w * j) * e; };
/** a spring that swings past (z < 1) */
const swingTo = (s: S2, w: number, z: number, dt: number, to = 0) => { s[1] += (-w * w * (s[0] - to) - 2 * z * w * s[1]) * dt; s[0] += s[1] * dt; };
const soft = (x: number, m: number) => m * Math.tanh(x / m);
/** how high a boot that travels stays: toes up, only the heel is near the ground, and it may come close */
const clear = (pitch: number) => lerp(0.034, 0.012, smooth(4 * DEG, 15 * DEG, -pitch));
/** his boots stand closer than theirs did */ const SWAY = 0.6;
/** what a standing man does beside his mean at time t, looped, smooth between the samples */
const rest = (o: Pose, t: number) => {
  const m = REST.mask, k = m.length, n = REST.last + 1, x = ((t * RATE) % n + n) % n, i = Math.floor(x), q = x - i, q2 = q * q, q3 = q2 * q, d = REST.data, a = ((i + n - 1) % n) * k, b = i * k, c = ((i + 1) % n) * k, e = ((i + 2) % n) * k;
  const w0 = (-q3 + 2 * q2 - q) / 16384, w1 = (3 * q3 - 5 * q2 + 2) / 16384, w2 = (-3 * q3 + 4 * q2 + q) / 16384, w3 = (q3 - q2) / 16384; for (let j = 0; j < k; j++) o[m[j]] = d[a + j] * w0 + d[b + j] * w1 + d[c + j] * w2 + d[e + j] * w3;
};
/** in, a little faster than out, and a rest at the bottom; -1 .. 1 */
const breath = (t: number) => { const p = t * 1.75, s = Math.sin(p + 0.35 * Math.sin(p)); return s > 0 ? s : 0.75 * s; };
/** the simulation nears its goal by this share of the rest per tick: 1 - e^(-rate/60) for rate 19 (going) and 17 (stopping) */
const GO = 1 / (1 - Math.exp(-19 / 60)) - 1, HALT = 1 / (1 - Math.exp(-17 / 60)) - 1;

const bone = (n: string) => PLAYER_SKELETON.bones.find(b => b.name === n)!.rest, span = (a: string, b: string) => { const p = bone(a), q = bone(b); return hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
/** radians a knee opens in one tick at most */
const KNEE = 29 * DEG;
const STAND = bone('hips')[1], HIPX = bone('thighL')[0], HIPY = bone('thighL')[1] - STAND, HIPZ = bone('thighL')[2] - bone('hips')[2], ANKLE = bone('footL')[1], LEG = span('thighL', 'shinL') + span('shinL', 'footL');

/** how much further a sprinter hangs into his speed */ const LEAN = 9 * DEG;
/** s a boot takes to join a dive */ const FREED = 0.15;
export class Stride {
  feet = [foot(), foot()]; phase = 0; /** phase the body reads: follows without a jump when the feet are re-timed */ beat = 0;
  vf = 0; vl = 0; amp = 0; run = 0; walk = 0; block = 0; time = 0; settle = 0; sprint = 0; lastPlant = 0; dirYaw = 0; tired = 0; /** the player wants something of him: read by the end of a blow */ wish = false; aim = 0; kickF = 0; kickL = 0;
  gaits: Gaits | null = null;
  private readonly marks: Body['footfalls'] = [{ foot: 'L', power: 0 }, { foot: 'R', power: 0 }];
  private wx = 0; private wz = 0; private seen = false; private go = false; private yaw = 0; private lag = 0; private turn = 0; private rate = 1; private still = 0; private pace = 1; /** direction of the gait the body shows, and how much of it a tick ago */ private course = 0; private wasAmp = 0;
  private px: S2 = [0, 0]; private pz: S2 = [0, 0]; private lf: S2 = [0, 0]; private ll: S2 = [0, 0]; private tw: S2 = [0, 0]; private dip: S2 = [0, 0]; private sw: S2 = [0, 0]; private sh: S2 = [0, 0]; private hy: S2 = [0, 0]; private br: S2 = [0, 0]; /** the pelvis over the leg that stands: metres left, metres ahead */ private wl: S2 = [0, 0]; private wa: S2 = [0, 0]; private wt: S2 = [0, 0];
  private all = [this.px, this.pz, this.lf, this.ll, this.tw, this.dip, this.sw, this.sh, this.hy, this.br, this.wl, this.wa, this.wt];
  private w = new Float64Array(6); private at2 = new Float64Array(2); private A = newPose(); private G = newPose(); private q1 = quat(); private q2 = quat(); private q3 = quat(); private rt = [0, 0]; private r1 = [0, 0];
  private clip: Clip | null = null; private clipT = 0; private nudge = 0; private wy = new Float64Array(4); private nudgeAt = 9; private last = newPose();
  readonly u = 1;
  land(b: Body, i: number, power: number) { const f = this.feet[i], m = this.marks[i]; f.down = true; f.vx = f.vz = f.ax = f.az = 0; f.lift = 0; f.since = 0; f.t = 0; this.lastPlant = this.time; m.power = power; b.footfalls.push(m); }
  /** take the feet of any pose; where a leg was too short to reach the place a clip had named (S), the boot is where it was drawn */
  adopt(b: { x: number; z: number; yaw: number }, p: Pose, S?: Solver) {
    const yaw = b.yaw + p[C.turn], c = Math.cos(yaw), s = Math.sin(yaw);
    if (S && Math.abs(p[C.tumble]) + Math.abs(p[C.tumbleRoll]) < 0.02) for (let i = 0; i < 2; i++) { const a = i ? C.footR : C.footL, P = S.P[i ? S.I.footR : S.I.footL], ct = Math.cos(p[C.turn]), st = Math.sin(p[C.turn]); this.kx = this.ky = this.kz = 0; this.span(p, a, p[a + 4]); const x = P[0] * ct - P[2] * st - this.dx, y = P[1] + this.dy, z = P[0] * st + P[2] * ct - this.dz; if (hypot3(x, y, z) > 0.02) { p[a] += x; p[a + 1] += z; p[a + 2] = Math.max(0, p[a + 2] + y); } }
    for (let i = 0; i < 2; i++) { const f = this.feet[i], a = i ? C.footR : C.footL, y = p[a + 3], k = i ? -1 : 1, bx = p[a] + k * BALLX * Math.cos(y) + BALL * Math.sin(y), bz = p[a + 1] - k * BALLX * Math.sin(y) + BALL * Math.cos(y);
      const x = b.x + bx * c + bz * s, z = b.z - bx * s + bz * c; if (hypot2(x - f.x, z - f.z) > 0.01) { f.vx = f.vz = f.ax = f.az = 0; } f.x = f.sx = x; f.z = f.sz = z; f.yaw = yaw + y; f.lift = Math.max(0, p[a + 2]); f.pitch = p[a + 4]; const down = f.lift < 0.012; if (!down) { f.t = 0.05; f.left = 0.14; f.l0 = f.lift; f.p0 = f.pitch; f.tx = x; f.tz = z; } f.down = down; f.step = -1; f.since = 1; f.early = false; f.cut = 0; if (S) { const h = S.P[i ? S.I.thighR : S.I.thighL], q = S.P[i ? S.I.footR : S.I.footL]; f.bend = 2 * Math.acos(Math.min(1, hypot3(h[0] - q[0], h[1] - q[1], h[2] - q[2]) / LEG)); } else f.bend = 0; }
    this.yaw = b.yaw; this.lag = p[C.turn]; this.clip = null; this.sink = 0; this.mark(b, yaw);
  }
  // Preserve the Stride object referenced by Player and the class's
  // gait table. All springs, support intervals and plant history start cold.
  reset() {
    const gaits = this.gaits;
    Object.assign(this, new Stride());
    this.gaits = gaits;
  }
  move(b: Body, p: Pose) { this.adopt(b, p); this.lag = 0; this.clear(); }
  clear() { this.vf = this.vl = this.turn = this.kickF = this.kickL = this.lag = 0; for (const s of this.all) s[0] = s[1] = 0; this.seen = this.go = false; this.sprint = 0; this.rate = 1; for (const f of this.feet) { f.vx = f.vz = f.ax = f.az = 0; f.since = 9; f.step = -1; } this.nudge = 0; this.nudgeAt = this.time + 9; this.still = 0; this.clip = null; }
  /** world velocity of the root and the kick it gives the masses */
  private feel(b: Body, dt: number, mass: number) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), wx = b.loco.left * c + b.loco.fwd * s, wz = -b.loco.left * s + b.loco.fwd * c; if (!this.seen) { this.wx = wx; this.wz = wz; this.seen = true; }
    const dx = clamp(wx - this.wx, -1.6, 1.6), dz = clamp(wz - this.wz, -1.6, 1.6), lost = clamp(hypot2(this.wx, this.wz) - hypot2(wx, wz), 0, 1.6); this.wx = wx; this.wz = wz; const dF = dx * s + dz * c, dL = dx * c - dz * s;
    const dy = wrap(b.yaw - this.yaw); this.yaw = b.yaw; this.turn += (clamp(dy / dt, -14, 14) - this.turn) * damp(16, dt);
    // The pelvis is heavy: the root may leap to full speed in three ticks, he needs seven to catch up with it.
    this.px[1] -= dL * mass; this.pz[1] -= dF * mass; settle(this.px, 15, dt); settle(this.pz, 15, dt);
    // What a stop takes from him goes down into the leading leg: the hips sink on after the root has come to rest, the ribs still travel over them, then the leg pushes him up.
    this.br[1] += lost * 0.76 * mass; swingTo(this.br, 7.5, 0.86, dt);
    this.lf[1] += dF * (lost > 0 ? 38 : 74) * mass; this.ll[1] += dL * 80 * mass; swingTo(this.lf, 11, 0.62, dt); swingTo(this.ll, 11, 0.62, dt);
    this.dip[1] -= hypot2(dF, dL) * 0.30 * mass; swingTo(this.dip, 13, 0.7, dt);
    this.sw[1] += (dF * (lost > 0 ? 58 : 34) - Math.abs(dL) * 6) * mass; swingTo(this.sw, 9.5, 0.42, dt); // the point of the weapon, last of all
    this.sh[1] += dL * 30 * mass; swingTo(this.sh, 9.5, 0.42, dt);
    this.lag -= dy; if (Math.abs(this.lag) > 0.5) this.round = true; if (this.round) { this.lag = wrap(this.lag); const l = Math.abs(this.lag); this.lag -= Math.sign(this.lag) * Math.min(l * damp(11, dt), 6 * dt); if (l < 0.3) this.round = false; } else { this.lag = clamp(this.lag, -80 * DEG, 80 * DEG); this.lag *= 1 - damp(lerp(19, 11, clamp(Math.abs(this.lag) / 1.2, 0, 1)), dt); }
    swingTo(this.tw, 10.5, 0.55, dt, clamp(-this.turn * 0.075, -0.6, 0.6));
    return hypot2(dx, dz);
  }
  private round = false;
  /** he comes out of a roll with his back to where the root looks: he runs on and turns over his next steps */
  face(turn: number) { this.lag = wrap(turn); this.round = Math.abs(this.lag) > 0.5; }
  /** keep the masses and the world velocity alive while a clip plays */
  track(b: Body, dt: number) { if (dt <= 0) return; this.feel(b, dt, 0); this.lag = 0; const k = damp(12, dt); this.vf += (b.loco.fwd - this.vf) * k; this.vl += (b.loco.left - this.vl) * k; this.amp *= 1 - damp(7, dt); this.run *= 1 - damp(4, dt); this.sprint *= 1 - damp(6, dt); this.walk *= 1 - damp(7, dt); this.kickF = this.kickL = 0; this.still = 0; this.go = false; }

  /** one tick of a swing towards (tx, tz), landing in f.left seconds: the minimum-jerk path from the present place, speed and acceleration */
  private fly(f: Foot, dt: number, evx = 0, evz = 0, eax = 0, eaz = 0) {
    const T = f.left; f.t += dt;
    if (T <= dt * 1.001) { f.x = f.tx; f.z = f.tz; f.vx = f.vz = f.ax = f.az = 0; f.left = 0; return; }
    const T2 = T * T, T3 = T2 * T;
    for (let k = 0; k < 2; k++) {
      const x = k ? f.z : f.x, v = k ? f.vz : f.vx, a = k ? f.az : f.ax, D = (k ? f.tz : f.tx) - x, w = k ? evz : evx, b = k ? eaz : eax, c3 = (20 * D - (12 * v + 8 * w) * T - (3 * a - b) * T2) / (2 * T3), c4 = (-30 * D + (16 * v + 14 * w) * T + (3 * a - 2 * b) * T2) / (2 * T3 * T), c5 = (12 * D - 6 * (v + w) * T - (a - b) * T2) / (2 * T3 * T2);
      const X = x + dt * (v + dt * (a / 2 + dt * (c3 + dt * (c4 + dt * c5)))), V = v + dt * (a + dt * (3 * c3 + dt * (4 * c4 + dt * 5 * c5))), A = a + dt * (6 * c3 + dt * (12 * c4 + dt * 20 * c5)); if (k) { f.z = X; f.vz = V; f.az = A; } else { f.x = X; f.vx = V; f.ax = A; }
    }
    f.left -= dt;
  }
  /** Seen from the body no boot swings faster than a leg can throw it. What it cannot make in time it makes a tick or two later. */
  private leash(f: Foot, b: Body, yaw: number, dt: number, pace = hypot2(this.wx, this.wz)) {
    const c = Math.cos(yaw), s = Math.sin(yaw), wx = f.x - b.x, wz = f.z - b.z, x = wx * c - wz * s, z = wx * s + wz * c, dx = x - f.ox, dz = z - f.oz, d = hypot2(dx, dz), most = dt * Math.max(8.6, 3.4 + 1.75 * pace);
    if (d > most && f.t > dt * 1.5) { const k = 1 - most / d, X = dx * k, Z = dz * k, rx = X * c + Z * s, rz = Z * c - X * s; f.x -= rx; f.z -= rz; const v = most / d; f.vx *= v; f.vz *= v; f.ax *= v; f.az *= v; f.left = Math.max(f.left, dt * (1 + 1.5 * hypot2(f.tx - f.x, f.tz - f.z) / most)); }
  }
  private mark(b: { x: number; z: number }, yaw: number) { const c = Math.cos(yaw), s = Math.sin(yaw); for (const f of this.feet) { const x = f.x - b.x, z = f.z - b.z; f.ox = x * c - z * s; f.oz = x * s + z * c; } }
  /** Move the landing place. The nearer the landing, the less it may still move; a step that has become too long takes longer. */
  private aimAt(f: Foot, x: number, z: number, dt: number, slow = 0.21) {
    if (f.t < 0.02) { f.tx = x; f.tz = z; } else { const dx = x - f.tx, dz = z - f.tz, d = hypot2(dx, dz), m = dt * (0.5 + 46 * f.left); const k = d > m ? m / d : 1; f.tx += dx * k; f.tz += dz * k; }
    const far = hypot2(f.tx - f.x - f.vx * f.left * 0.5, f.tz - f.z - f.vz * f.left * 0.5), time = f.t > 0.5 ? 0 : slow * Math.sqrt(Math.max(0, far - 0.05)); if (f.left < time) f.left = Math.min(time, 0.3);
  }
  private lift(f: Foot) { f.down = false; f.step = -1; f.t = 0; f.l0 = f.lift; f.p0 = f.pitch; f.vx = f.vz = f.ax = f.az = 0; }
  /** turn a loaded foot about its ball, never faster than a boot can grind round in mud */
  private grind(f: Foot, want: number, most: number, dt: number, k = 0.4, fast = 11) { const over = wrap(f.yaw - want); if (Math.abs(over) > most) { const d = Math.sign(over) * Math.min((Math.abs(over) - most) * k, fast * dt); f.yaw -= d; } }
  /** metres the knees give because a boot stands too far off */ sink = 0; private hip = vec(); private hq = quat();
  private dx = 0; private dy = 0; private dz = 0;
  /** hip to ankle for the boot in o at `a`, pitched q about its ball or its heel; returns the length squared */
  private span(o: Pose, a: number, q: number) {
    const c = Math.cos(q), s = Math.sin(q), z = q >= 0 ? BALL + ANKLE * s - BALL * c : -0.045 + ANKLE * s + 0.045 * c, y = q >= 0 ? ANKLE * c + BALL * s : ANKLE * c - 0.045 * s;
    this.dx = o[a] + z * Math.sin(o[a + 3]) - this.kx; this.dz = o[a + 1] + z * Math.cos(o[a + 3]) - this.kz; this.dy = this.ky - y - o[a + 2]; return this.dx * this.dx + this.dy * this.dy + this.dz * this.dz;
  }
  private kx = 0; private ky = 0; private kz = 0;
  /** Last word on the legs, after every blend: boots go where the world has them. A loaded leg that is too short lets the heel come up first, then the pelvis down.
      A leg in the air opens and folds no faster than a knee can. */
  /** how straight a leg may get, as a share of its length: a man who stands or walks carries himself on a nearly straight leg (12 degrees of knee), in a blow he stays ready to give */
  /** how far the pelvis had to come down at each moment of the last steps, 24 to a step: it starts early and goes down softly instead of being pulled onto the boot that lands */
  private known = new Float32Array(24); private lap = 1;
  private foreseen(dt: number) {
    const K = this.known, a = smooth(0.25, 0.7, this.amp); if (this.clip || a <= 0 || !this.go) { if (dt > 0) for (let i = 0; i < 24; i++) K[i] *= 0.9; return 0; }
    const at = (this.beat * 48) % 24, half = this.lap * 0.5, W = 0.48 * half; let m = 0;
    for (let i = 0; i < 24; i++) { let d = Math.abs(at - i - 0.5); if (d > 12) d = 24 - d; m = Math.max(m, K[i] * (1 - smooth(0, W, d / 24 * half))); }
    return Math.min(0.06, m * a);
  }
  private straight = 0; private reachOf() { return 0.974 + 0.0235 * this.straight; }
  plant(b: Body, o: Pose, dt: number) {
    this.straight += ((this.clip ? 0 : 1 - 0.35 * this.run) * (1 - this.block) - this.straight) * damp(9, dt);
    this.write(b, o, b.yaw + o[C.turn], 0); let need = 0; qypr(this.hq, o[C.hipsR], o[C.hipsR + 1], o[C.hipsR + 2]); const most = this.reachOf() * LEG, m2 = most * most, yw = b.yaw + o[C.turn], cw = Math.cos(yw), sw = Math.sin(yw);
    if (!this.clip) for (let i = 0; i < 2; i++) { const f = this.feet[i], a = i ? C.footR : C.footL, k = i ? -1 : 1; if (f.down) continue;
      set3(this.hip, k * HIPX, HIPY, HIPZ); qrot(this.hip, this.hq, this.hip); this.kx = this.hip[0] + o[C.hips]; this.ky = this.hip[1] + STAND + o[C.hips + 1]; this.kz = this.hip[2] + o[C.hips + 2];
      if (!this.clip && !f.down && f.left < 0.15 && f.left > 0.034) { // the leg is longest two ticks before the boot lands: the pelvis is on its way down by then, instead of dropping onto it in one tick
        const T = f.left - 0.034, x = f.tx - k * BALLX * Math.cos(f.yaw) - BALL * Math.sin(f.yaw) - b.x - this.wx * T, z = f.tz + k * BALLX * Math.sin(f.yaw) - BALL * Math.cos(f.yaw) - b.z - this.wz * T, x0 = o[a], z0 = o[a + 1], y0 = o[a + 2];
        o[a] = x * cw - z * sw; o[a + 1] = x * sw + z * cw; o[a + 2] = 0.05; if (this.span(o, a, Math.min(0, o[a + 4])) > m2) need = Math.max(need, Math.min(f.step === 2 ? 0.08 : 0.045, this.dy - Math.sqrt(Math.max(0.09, m2 - this.dx * this.dx - this.dz * this.dz))) * smooth(0.15, 0.034, f.left) * (f.step === 2 ? 1 : smooth(1, 2, hypot2(this.wx, this.wz)))); o[a] = x0; o[a + 1] = z0; o[a + 2] = y0;
      }
    }
    const soon = this.foreseen(dt), front = this.clip || !(this.amp > 0.002) ? 0 : Math.min(Math.max(need, soon, this.sink * 0.84), this.sink + 0.024); // the pelvis comes down onto the boot that lands: the leg behind him gets that much shorter, its heel need not rise for it
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], a = i ? C.footR : C.footL, k = i ? -1 : 1, w = 1 - smooth(0.02, 0.09, o[a + 2]);
      set3(this.hip, k * HIPX, HIPY, HIPZ); qrot(this.hip, this.hq, this.hip); this.kx = this.hip[0] + o[C.hips]; this.ky = this.hip[1] + STAND + o[C.hips + 1]; this.kz = this.hip[2] + o[C.hips + 2];
      if (!f.down) {
        const open = Math.max(0, f.bend - KNEE), top = Math.min(most, LEG * Math.cos(open / 2)), d2 = this.span(o, a, o[a + 4]);
        if (d2 > top * top && open > 0) { const h = hypot2(this.dx, this.dz), low = Math.max(0, this.dy - top * 0.96); o[a + 2] += low; const v = this.dy - low, r = 1 - Math.min(1, Math.sqrt(Math.max(0, top * top - v * v)) / Math.max(h, 1e-6)); o[a] -= this.dx * r; o[a + 1] -= this.dz * r; if (f.left < 0.034) f.left += dt; }
        else { const low = LEG * Math.cos(Math.min(Math.PI * 0.8, f.bend + KNEE) / 2), v2 = low * low - this.dx * this.dx - this.dz * this.dz; if (d2 < low * low && v2 > this.dy * this.dy) o[a + 2] = Math.max(0, o[a + 2] - Math.sqrt(v2) + this.dy); } // nor does it fold faster
      }
      if (this.clip?.def.dense && dt > 0 && !f.down && f.left > 0.034 && this.span(o, a, o[a + 4]) > m2) { // a boot in the air waits for him on its way; it does not pull the pelvis down to it
        const r = 1 - Math.sqrt(Math.max(0.04, m2 - this.dy * this.dy)) / hypot2(this.dx, this.dz); const x = this.dx * r, z = this.dz * r, X = x * cw + z * sw, Z = z * cw - x * sw; if (r > 0 && X * f.vx + Z * f.vz > 0) { o[a] -= x; o[a + 1] -= z; f.x -= X; f.z -= Z; f.vx -= X / dt * 0.5; f.vz -= Z / dt * 0.5; }
      }
      { const y = o[a + 3], lx = o[a] + k * BALLX * Math.cos(y) + BALL * Math.sin(y), lz = o[a + 1] - k * BALLX * Math.sin(y) + BALL * Math.cos(y), x = b.x + lx * cw + lz * sw, z = b.z - lx * sw + lz * cw; if (!f.down && hypot2(x - f.sx, z - f.sz) > 0.012) o[a + 2] = Math.max(o[a + 2], clear(o[a + 4]) - 0.003); f.sx = x; f.sz = z; } // what still travels does not touch
      f.over = 0; if (f.down) this.ky -= front; if (w > 0 && this.span(o, a, o[a + 4]) > m2) {
        let p = o[a + 4]; const top = lerp(p, Math.min(74 * DEG, Math.max(p, f.pitch) + 30 * DEG), this.clip ? 1 : Math.min(1, this.amp * 10)), /* a man who only stands lets the pelvis down, his heel stays on the ground */ back = -(this.dx * Math.sin(o[a + 3]) + this.dz * Math.cos(o[a + 3]));
        if (p < top && back > -0.05) { let lo = p, hi = lerp(p, top, smooth(-0.05, 0.1, back)); if (this.span(o, a, hi) > m2) p = hi; else { for (let n = 0; n < 9; n++) { const m = (lo + hi) / 2; if (this.span(o, a, m) > m2) lo = m; else hi = m; } p = hi; } o[a + 4] = p; if (f.down) f.pitch = p; }
        if (this.span(o, a, p) - m2 > 1e-5) { f.over = (this.dy - Math.sqrt(Math.max(0.09, m2 - this.dx * this.dx - this.dz * this.dz))) * w; need = Math.max(need, f.over + (f.down ? front : 0)); }
      }
      f.bend = 2 * Math.acos(Math.min(1, Math.sqrt(this.span(o, a, o[a + 4])) / LEG));
    }
    if (dt > 0 && !this.clip && this.amp > 0.25) { const i = Math.floor(this.beat * 48) % 24, K = this.known; K[i] += (Math.min(need, 0.06) - K[i]) * (need > K[i] ? 0.6 : 0.3); }
    need = Math.max(Math.min(need, 0.16), soon); this.sink = need > this.sink ? Math.min(need, this.sink + (this.go || this.clip ? 0.035 : 0.024)) : dt > 0 ? Math.max(need, this.sink * 0.86) : this.sink; o[C.hips + 1] -= this.sink; for (const f of this.feet) f.over = f.down ? Math.max(0, f.over - this.sink) : 0;
    if (!this.clip && this.amp > 0.002) for (let i = 0; i < 2; i++) { // running knees go where the boots go, whatever the hips do, as far as a hip joint turns
      const e = i ? -1 : 1, d = wrap(o[i ? C.footR + 3 : C.footL + 3] - o[C.hipsR]), k = this.amp * lerp(smooth(0.5, 0.9, Math.abs(d)), 1, this.run); o[i ? C.kneeR : C.kneeL] += k * (clamp(e * d + 1 * DEG, -18 * DEG, 30 * DEG) - e * 0.6 * d - 6 * DEG); }
  }
  private write(b: Body, o: Pose, yaw: number, draw = 1) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < 2; i++) { const f = this.feet[i], a = i ? C.footR : C.footL, k = i ? -1 : 1, fx = f.x - k * BALLX * Math.cos(f.yaw) - BALL * Math.sin(f.yaw) - b.x, fz = f.z + k * BALLX * Math.sin(f.yaw) - BALL * Math.cos(f.yaw) - b.z; let x = fx * c - fz * s, z = fx * s + fz * c; if (!f.down) { const w = smooth(0.03, 0.12, f.lift), hx = o[C.hips], hz = o[C.hips + 2], d = hypot2(x - hx, z - hz), far = lerp(0.42, 0.60, this.amp), cut = w > 0 && d > far ? w * (1 - (far + 0.2 * Math.tanh((d - far) / 0.2)) / d) : 0; f.cut += clamp(cut - f.cut, -0.05, 0.05) * draw; x -= (x - hx) * f.cut; z -= (z - hz) * f.cut; } else f.cut = 0; o[a] = x; o[a + 1] = z; o[a + 2] = f.lift; o[a + 3] = wrap(f.yaw - yaw); o[a + 4] = f.pitch; }
  }

  update(b: Body, st: CompiledStance, dt: number, o: Pose) {
    if (dt <= 0) { o.set(this.last); this.write(b, o, b.yaw + this.lag); return; }
    this.clip = null; this.time += dt; const W = st.def.weight, L = this.feet, owx = this.wx, owz = this.wz; this.feel(b, dt, 1);
    // Where the speed is heading. The simulation closes a fixed share of the gap every tick, so one difference tells the goal.
    const dx = this.wx - owx, dz = this.wz - owz, now = hypot2(this.wx, this.wz), k0 = this.wx * dx + this.wz * dz < 0 && hypot2(this.wx + dx * HALT, this.wz + dz * HALT) < 0.12 + now * 0.05 ? HALT : GO; let gx = this.wx + dx * k0, gz = this.wz + dz * k0; const m = hypot2(gx, gz); if (m > 7) { gx *= 7 / m; gz *= 7 / m; }
    const want = Math.min(7, m), moving = this.go = want > 0.2 && (now < 0.6 || want > now * (this.go ? 0.3 : 0.6)), yv = b.yaw + this.lag, c = Math.cos(yv), s = Math.sin(yv);
    const gf = gx * s + gz * c, gl = gx * c - gz * s, kv = damp(moving ? lerp(18, 9, this.amp) : 9, dt); this.vf += ((moving ? gf : 0) - this.vf) * kv; this.vl += ((moving ? gl : 0) - this.vl) * kv;
    const v = hypot2(this.vf, this.vl), th = v > 0.15 ? Math.atan2(this.vl, this.vf) : 0, cos = Math.cos(th), tempo = Math.max(v, want * 0.9, 0.5); this.pace += (tempo - this.pace) * damp(moving ? 13 : 6, dt);
    this.amp += ((moving ? smooth(0.1, 1.2, want) : 0) - this.amp) * damp(moving ? 15 : 9, dt); this.run += ((moving ? smooth(1.9, 3.4, want) : 0) - this.run) * damp(9, dt); this.sprint += ((b.loco.sprint ? smooth(4.4, 6, Math.max(v, now)) : 0) - this.sprint) * damp(7, dt); this.walk += ((moving ? 1 : 0) - this.walk) * damp(7, dt); this.block += (clamp(b.loco.block, 0, 1) - this.block) * damp(24, dt);
    const T = this.lap = period(tempo, cos), duty = dutyOf(tempo, cos), pelNow = v > 0.15 ? pelvisYaw(th) * smooth(0.2, 1.2, v) : 0; settle(this.hy, this.amp > 0.3 ? 15 : 24, dt, moving ? pelNow : 0); const pel = this.hy[0]; this.dirYaw = pel;
    for (const f of L) f.since += dt;
    if (moving) {
      if (this.settle <= 0) { // the first step belongs to the foot that is further behind, at once
        const d0 = L[0].x * gx + L[0].z * gz, d1 = L[1].x * gx + L[1].z * gz; let i = d0 < d1 ? 0 : 1; if (!L[0].down && L[1].down) i = 0; else if (!L[1].down && L[0].down) i = 1; this.phase = (duty + 0.01 + i * 0.5) % 1; this.beat = this.phase; this.rate = 1; L[1 - i].early = true; L[i].early = false; }
      this.settle = 1; this.nudge = 0; this.nudgeAt = this.time + 9;
      this.phase = (this.phase + dt / T * this.rate) % 1; this.rate += (1 - this.rate) * damp(5, dt);
      const wy = way(this.wy, want, cos, this.amp), ev = 1 / (1 - duty), ea = ev / ((1 - duty) * T);
      for (let i = 0; i < 2; i++) {
        const f = L[i], g = L[1 - i], p = (this.phase + i * 0.5) % 1, fy = yv + pel * 0.92 + toeOut(i, v), hx = b.x + this.px[0], hz = b.z;
        if (f.down) {
          // Out of leg: the boot leaves early and the count follows it.
          const far = hypot2(f.x - hx - this.wx * 0.03, f.z - hz - this.wz * 0.03), behind = (f.x - b.x) * gx + (f.z - b.z) * gz < 0, torn = far > 0.85;
          if (p < duty) f.early = false; if (p >= duty && p < 0.97 && !f.early || far > (behind ? 0.66 : 0.72) && (f.since > 0.05 || torn) || behind && f.over > 0.012) { const soon = this.sprint > 0.3 && p > duty * 0.5 && p < duty; /* a little early: he only flies longer, the other leg must not hear of it */ if (!soon && (p < duty || p >= 0.97)) this.phase = (duty + 0.005 - i * 0.5 + 1) % 1; this.lift(f); f.early = soon; f.left = Math.max(0.09, (1 - (this.phase + i * 0.5) % 1) * T + dt); f.vx = gx * ev * wy[0]; f.vz = gz * ev * wy[0]; f.ax = gx * ea * wy[1]; f.az = gz * ea * wy[1]; }
          else { const x = clamp(p / duty, 0, 1); patterns(this.w, this.pace, this.sprint, this.along(f.yaw, yv)); const to = shape(this.w, 0, x, 1) * this.amp; f.pitch += (to - f.pitch) * (f.since < 0.02 ? 1 : damp(60, dt)); f.lift = 0; this.grind(f, fy, 48 * DEG, dt); }
        }
        if (!f.down) {
{ const q = (this.phase + i * 0.5) % 1; if (q >= duty) f.early = false; const due = q < duty * 0.8 && !f.early ? 0 : (1 - q) * T / this.rate + dt; /* the tick that is about to pass counts */ f.left = Math.max(0.001, f.left + clamp(due - f.left, -0.6 * dt, 0.6 * dt)); if (due > 0 && (g.down || g.left > f.left)) this.phase = (this.phase - clamp(f.left - due - 3 * dt, 0, 0.9 * dt) / T * this.sprint + 1) % 1; /* the count waits for the boot that lands next */ }
          const D = f.t + f.left, ty = clamp(this.turn, -6, 6) * Math.min(f.left, 0.16) * 0.6, th2 = yv + ty; under(this.at2, i, v, pel, th); const co = Math.cos(th2), si = Math.sin(th2), ahead = duty * T * 0.5 + f.left - dt;
          let tx = b.x + gx * ahead - (gx - this.wx) * 0.05 + this.at2[0] * co + this.at2[1] * si, tz = b.z + gz * ahead - (gz - this.wz) * 0.05 - this.at2[0] * si + this.at2[1] * co;
          const ox = tx - g.x, oz = tz - g.z, od = hypot2(ox, oz); if (g.down && od < 0.16) { const q = 0.16 / Math.max(od, 0.02); tx = g.x + ox * q; tz = g.z + oz * q; } // never into the other boot
          this.aimAt(f, tx, tz, dt);
          this.fly(f, dt, gx * ev * wy[2], gz * ev * wy[2], gx * ea * wy[3], gz * ea * wy[3]); this.leash(f, b, yv, dt); this.air(f, D, Math.min(this.pace, 1.2 + 0.75 * v), this.sprint, this.along(f.yaw, yv), fy, this.amp, 1 - 0.5 * (1 - cos * cos));
          if (f.left <= 1e-6) { this.land(b, i, lerp(0.35, 1, this.run) + this.sprint * 0.3); f.early = (this.phase + i * 0.5) % 1 >= duty; }
        }
      }
    } else this.home(b, st, yv, dt);
    { const d = wrap((this.phase - this.beat) * Math.PI * 2) / (Math.PI * 2); this.beat = (this.beat + (moving ? dt / T * this.rate : 0) + clamp(d * damp(moving ? 14 : 4, dt), -0.6 * dt / T, 0.7 * dt / T) + 1) % 1; if (!moving) this.phase = this.beat; }

    // ── the body
    const A = this.A, G = this.G; A.set(st.idle);
    { const d = wrap(th - this.course), k = lerp(Math.PI, 0.27, smooth(0, 0.3, this.wasAmp)); this.course = wrap(this.course + clamp(d, -k, k)); this.wasAmp = this.amp; } // thrown back the way he came, his speed passes through nothing and its direction flips in one tick: the body turns over to the other gait in a fifth of a second
    if (this.amp > 0.002) { const th = this.course; this.cycle(G, st, v, th); const p0 = pelvisYaw(th); G[C.hipsR] += pel - p0; G[C.torso] += (pel - p0) * 0.35; const low = this.sprint * Math.max(0, Math.cos(th)); G[C.hipsR + 1] += LEAN * 0.4 * low; G[C.torso + 1] += LEAN * low; G[C.head + 1] -= LEAN * 0.8 * low; mix(A, A, G, this.amp); }
    if (this.block > 0.002) { // the guard is held over walking legs
      const k = this.block; for (let i = C.hips; i < C.torso; i++) A[i] = lerp(A[i], lerp(st.block[i], A[i] + st.block[i] - st.idle[i], this.amp), k); mix(A, A, st.block, k * (1 - 0.12 * this.amp), C.torso, C.footL); mix(A, A, st.block, k * (1 - 0.12 * this.amp), EXT); }
    o.set(A);
    { // he stands on one leg while the other one closes: the hips go over it first, and come back onto both as the boot lands
      const g = L[0].down === L[1].down || moving ? null : L[0].down ? L[0] : L[1], f = g ? L[0].down ? L[1] : L[0] : null, big = f && !f.brake ? f.reach : 0, gx1 = g ? g.x - b.x : 0, gz1 = g ? g.z - b.z : 0;
      settle(this.wl, big > 0 ? 21 : 8, dt, g ? big * clamp((gx1 * c - gz1 * s - o[C.hips]) * 0.55, -0.09, 0.09) : 0); settle(this.wa, big > 0 ? 21 : 8, dt, g ? big * clamp((gx1 * s + gz1 * c - 0.1 - o[C.hips + 2]) * 0.4, -0.07, 0.07) : 0);
      swingTo(this.wt, 13, 0.6, dt, g ? big * (g === L[0] ? 1 : -1) : 0); o[C.hips] += this.wl[0]; o[C.hips + 2] += this.wa[0]; o[C.hipsR + 2] += this.wt[0] * 5 * DEG; o[C.torso + 2] -= this.wt[0] * 4 * DEG; }
    this.mass(o, W); this.idle(st, dt, o);
    o[C.turn] = this.lag; o[C.mainRad] = hypot3(o[C.main], o[C.main + 1], o[C.main + 2]); o[C.offRad] = hypot3(o[C.off], o[C.off + 1], o[C.off + 2]);
    this.last.set(o); this.mark(b, yv); this.write(b, o, yv);
  }
  /** how much the travel goes along a boot, +1 .. -1; passes through 0 when he turns back */
  private along(yaw: number, yv: number) { const v = Math.max(0.9, hypot2(this.vf, this.vl)), a = yaw - yv; return (this.vf * Math.cos(a) + this.vl * Math.sin(a)) / v; }
  /** height, pitch and yaw of a boot in the air; D = length of the swing */
  private air(f: Foot, D: number, v: number, spr: number, cos: number, yaw: number, amp: number, big: number) {
    const q = clamp(f.t / Math.max(D, 0.02), 0, 1), w = patterns(this.w, v, spr, cos), e = 1 - smooth(0, 0.35, q), k = lerp(0.55, 1, amp) * big * clamp(D / 0.26, 0.3, 1);
    const p = shape(w, 1, q, 1) * amp * (0.4 + 0.6 * big); this.hold(f, Math.max(shape(w, 1, q, 0) * k, f.l0 * (1 - smooth(0, 0.8, q))), p + (f.p0 - p) * e); this.steer(f, yaw); this.skim(f);
  }
  /** turn a boot in the air so that it arrives straight; never the long way round */
  private steer(f: Foot, yaw: number) { const d = wrap(yaw - f.yaw), far = Math.abs(d) - 1.0; f.yaw += clamp(d * Math.min(1, 0.048 / (f.left + 0.017)) + (far > 0 ? Math.sign(d) * far * 0.35 : 0), -0.24, 0.24); }
  /** height and pitch of a boot in the air, no faster than a leg can move them when one kind of step turns into another */
  private hold(f: Foot, lift: number, pitch: number) { f.lift = Math.min(lift, f.lift + Math.min(0.052, 0.013 + f.t * 0.9)); f.pitch += clamp(pitch - f.pitch, -0.25, 0.25); }
  /** a sole that moves fast is off the ground */
  private skim(f: Foot) { f.lift = Math.max(f.lift, clear(f.pitch) * smooth(0.35, 1.5, hypot2(f.vx, f.vz))); }
  /** The stick is let go in the middle of a stride. The root still runs on for a few hands' breadths (it loses a quarter of its speed every tick).
      A boot in the air that is ahead of him lands where it is going, as fast as it can fall: he must have something to brake against. False = this is not that boot. */
  private caught(b: Body, f: Foot, g: Foot) {
    const v = hypot2(this.wx, this.wz); if (v < 0.9 || !g.down && (f.x - g.x) * this.wx + (f.z - g.z) * this.wz <= 0 || g.step === 2) return false;
    const ux = this.wx / v, uz = this.wz / v, run = v * 0.0675; let T = clamp(f.lift / 2.6, 0.045, 0.075), x = f.x + f.vx * T * 0.4 - b.x, z = f.z + f.vz * T * 0.4 - b.z; const on = x * ux + z * uz - run, cross = Math.max(0, (ux * Math.cos(b.yaw) - uz * Math.sin(b.yaw)) * (f === this.feet[0] ? -1 : 1)), want = clamp(on, 0.16 * (1 - cross), lerp(0.42, 0.01, cross)); // a boot that crosses the other one stays under him
    x += ux * (want - on); z += uz * (want - on); T = clamp(Math.max(T, hypot2(b.x + x - f.x, b.z + z - f.z) / 6.5), 0.045, 0.11); f.tx = b.x + x; f.tz = b.z + z;
    if (g.down) { const dx = f.tx - g.x, dz = f.tz - g.z, d = hypot2(dx, dz); if (d < 0.18) { const q = 0.18 / Math.max(d, 0.02); f.tx = g.x + dx * q; f.tz = g.z + dz * q; } }
    f.step = 2; f.brake = want; f.left = T; f.l0 = f.lift; f.p0 = f.pitch; f.t = 0; return true;
  }
  /** no stick: the boot in the air brakes, the other closes into the stance; now and then one is set anew */
  private home(b: Body, st: CompiledStance, yv: number, dt: number) {
    const L = this.feet, c = Math.cos(yv), s = Math.sin(yv), tau = 0.052, rx = b.x + this.wx * tau, rz = b.z + this.wz * tau; this.settle = Math.max(0, this.settle - dt * 4); const P = this.block > 0.5 ? st.block : st.idle;
    if (this.time > this.nudgeAt) { const r = Math.sin(this.time * 91.7) * 0.5 + 0.5; this.nudge = this.nudge > 0 ? -0.35 - 0.65 * r : 0.35 + 0.65 * r; this.nudgeAt = this.time + 9 + r * 6; }
    let worst = -1, most = 0;
    for (let i = 0; i < 2; i++) { const f = L[i], a = i ? C.footR : C.footL, k = i ? -1 : 1, y = P[a + 3] + this.nudge * 4 * DEG, ax = P[a] + k * this.nudge * 0.016 + k * BALLX * Math.cos(y) + BALL * Math.sin(y), az = P[a + 1] + k * this.nudge * 0.04 - k * BALLX * Math.sin(y) + BALL * Math.cos(y);
      const k0 = f.down ? 0 : f.brake; let tx = rx + ax * c + az * s, tz = rz - ax * s + az * c, fy = yv + y;
      if (f.down) { f.pitch *= 1 - damp(16, dt); f.lift = 0; this.grind(f, fy, 40 * DEG, dt); const e = hypot2(tx - f.x, tz - f.z), ey = Math.abs(wrap(fy - f.yaw)), sum = e + ey * 0.16; if ((e > 0.06 || ey > 18 * DEG) && sum > most && f.since > 0.06) { most = sum; worst = i; }
        const g = L[1 - i]; if ((f.over > 0.012 || this.sink > 0.045 && (f.x - g.x) * this.wx + (f.z - g.z) * this.wz < 0) && (g.down || g.left < (g.step === 2 ? 0.034 : 0.07)) || !g.down && g.brake && g.step !== 2 && hypot2(f.x - b.x - this.px[0] * Math.cos(b.yaw) - this.pz[0] * Math.sin(b.yaw), f.z - b.z + this.px[0] * Math.sin(b.yaw) - this.pz[0] * Math.cos(b.yaw)) > 0.50) { this.lift(f); f.step = 1; f.brake = 0; f.left = 0.24; } } // out of leg: it follows while the other one catches him
      else if (f.step === 2 || f.step !== 1 && this.caught(b, f, L[1 - i])) { // the boot that is ahead of him comes straight down and takes the run
        this.fly(f, dt); this.leash(f, b, yv, dt); const q = clamp(f.t / (f.t + f.left), 0, 1); this.hold(f, f.l0 * (1 - q * Math.sqrt(q)), lerp(f.p0, -9 * DEG * clamp(this.along(f.yaw, yv), 0, 1), smooth(0, 0.7, q)) * (1 - smooth(0.8, 1, q))); this.steer(f, yv + toeOut(i, 1.5));
        if (f.left <= 1e-6) { f.pitch = 0; f.step = -1; f.brake = 0; this.land(b, i, 0.35 + 0.5 * this.run); } }
      else { const g = L[1 - i]; if (f.step !== 1) { f.step = 1; f.left = clamp(f.left, 0.09, 0.15); f.l0 = f.lift; f.p0 = f.pitch; f.t = 0;
          const v = hypot2(this.vf, this.vl), cos = v > 0.1 ? this.vf / v : 0; f.brake = (g.down || (f.x - g.x) * this.wx + (f.z - g.z) * this.wz > 0) ? 0.30 * smooth(1.2, 3.7, v) * smooth(0.55, 0.9, Math.abs(cos)) * Math.sign(cos) : 0; if (f.brake) f.left = clamp(f.left, 0.075, 0.14); }
        if (k0) { under(this.at2, i, 1.5, 0, 0); const q = smooth(0, 0.2, Math.abs(k0)), z = k0 + 0.10, y1 = toeOut(i, 1.5) * 1.6; tx = lerp(tx, rx + this.at2[0] * c + z * s, q); tz = lerp(tz, rz - this.at2[0] * s + z * c, q); fy = yv + lerp(y, y1, q); } // he catches the run on this one
        // A boot caught in the air by the stop may not reach all the way: it brakes where it can, the next step closes.
        void g; this.aimAt(f, tx, tz, dt, k0 ? 0.14 : 0.21); const D = f.t + f.left; this.fly(f, dt); this.leash(f, b, yv, dt); const q = clamp(f.t / D, 0, 1), way = Math.atan2(f.tx - f.x, f.tz - f.z); void way;
        const h = (0.050 + 0.16 * Math.min(0.5, hypot2(f.vx, f.vz) * 0.03 + 0.12)) * (k0 || f.l0 > 0.03 ? 1 : lerp(0.4, 1, Math.min(1, f.reach * 2 + this.amp * 3))) + (k0 ? 0 : 0.07 * f.reach); /* a small correction hardly leaves the ground */ this.hold(f, Math.max(h * Math.sin(Math.PI * Math.pow(q, 0.62)), f.l0 * (1 - q) * (1 - q)), lerp(f.p0, 0, smooth(0, 0.5, q)) + (k0 ? 20 : lerp(9, 20, Math.min(1, f.reach * 2 + this.amp * 3))) * DEG * Math.sin(Math.PI * Math.min(1, q * 1.35)) * (1 - smooth(0.6, 1, q)) - 7 * DEG * smooth(0.55, 0.85, q) * (1 - smooth(0.9, 1, q))); this.steer(f, fy); this.skim(f);
        if (f.left <= 1e-6) { f.pitch = 0; f.step = -1; this.land(b, i, 0.25 + 0.4 * Math.min(1, this.amp)); } }
    }
    if (worst >= 0 && L[1 - worst].down && (L[1 - worst].since > 0.035)) { const f = L[worst]; this.lift(f); f.step = 1; f.brake = 0; f.reach = smooth(0.12, 0.5, most); f.left = lerp(0.19, 0.31, clamp(most * 1.6, 0, 1)); }
  }
  private cycle(o: Pose, st: CompiledStance, v: number, th: number) {
    const g = this.gaits; if (!g) { mix(o, st.walk, st.run, smooth(1.9, 3.5, v)); o[C.hipsR] += this.dirYaw; return; }
    const a = ((th / EIGHTH) % 8 + 8) % 8, i = Math.floor(a) % 8, j = (i + 1) % 8, q = a - Math.floor(a), r = smooth(1.3, 3.7, v), sp = this.sprint * r, ph = this.beat; o.set(st.run);
    const m = g.mask; for (let k = 0; k < m.length; k++) o[m[k]] = 0; const lead = st.run;
    if (r < 1) { readGait(o, g, g.walk[i], ph, (1 - r) * (1 - q), lead); readGait(o, g, g.walk[j], ph, (1 - r) * q, lead); }
    if (r > 0 && sp < 1) { readGait(o, g, g.run[i], ph, (r - sp) * (1 - q), lead); readGait(o, g, g.run[j], ph, (r - sp) * q, lead); }
    if (sp > 0) readGait(o, g, g.sprint, ph, sp, lead);
    fixQuat(o, C.mainQ); fixQuat(o, C.offQ);
  }
  private spin(o: Pose, a: number, y: number, p: number, r: number) { qypr(this.q1, y, p, r); for (let i = 0; i < 4; i++) this.q2[i] = o[a + i]; qmul(this.q3, this.q1, this.q2); for (let i = 0; i < 4; i++) o[a + i] = this.q3[i]; fixQuat(o, a); }
  private mass(o: Pose, W: number) {
    const s = Math.sin(this.lag), c = Math.cos(this.lag), rx = this.px[0], rz = this.pz[0]; // springs are kept along the root's axes, the pose lags behind it
    const x = clamp(rx * c - rz * s, -0.13, 0.13), z = clamp(rx * s + rz * c, -0.13, 0.13), LF = soft(this.lf[0], 17) * DEG, LL = soft(this.ll[0], 18) * DEG, tw = this.tw[0];
    o[C.hips] += x; o[C.hips + 2] += z; const br = Math.max(this.br[0], -0.01); o[C.hips + 1] += clamp(this.dip[0], -0.12, 0.02) - br; o[C.hipsR + 1] += br * 1.1; o[C.torso + 1] += br * 2.3; o[C.head + 1] -= br * 1.4; o[C.shrugR] -= br * 0.9; o[C.shrugL] -= br * 0.9;
    o[C.hipsR + 1] += LF * 0.55; o[C.hipsR + 2] -= LL * 0.55; o[C.torso + 1] += LF; o[C.torso + 2] -= LL * 0.9 + clamp(this.turn * this.go_() * 0.010, -0.12, 0.12); o[C.head + 1] += LF * 0.3; o[C.head + 2] -= LL * 0.3;
    o[C.torso] += tw * 0.55; o[C.head] -= tw * 0.5;
    const a = this.aim; o[C.torso] += clamp(a, -1, 1) * 0.12 * (1 - this.amp);
    const h = lerp(0.5, 1, W); o[C.main + 2] -= this.sw[0] * 0.0065 * h; { const k = this.amp, low = Math.abs(this.sw[0]) * 0.0035 * h + br * 0.45, m = lerp(0.07, 0.012, k); o[C.main + 1] -= soft(low, m); o[C.main] -= 0.045 * k * smooth(0.02, 0.07, low); } // over running legs the iron may swing wide, not low: a heel is coming up there
    o[C.main] -= this.sh[0] * 0.004 * h;
    if (o[C.offRoot] < 0.5) { o[C.off + 2] -= this.sw[0] * 0.005; o[C.off] -= this.sh[0] * 0.003; }
    this.spin(o, C.mainQ, clamp(this.sh[0] * 0.9 * DEG + tw * 0.5, -lerp(0.4, 0.12, this.amp * smooth(0.4, 0.58, W)), 0.4) * h, -this.sw[0] * 0.8 * DEG * h, 0);
  }
  private go_() { return this.go ? 1 : 0; }
  private idle(st: CompiledStance, dt: number, o: Pose) {
    // Standing is work. What recorded people do who only stand (weight from one leg to the other, breath, small looks) goes over his own stance; the hands hang from the ribs and follow late.
    this.still = this.go ? Math.max(0, this.still - 6 * dt) : Math.min(1, this.still + dt); const life = (1 - this.amp) * smooth(0.05, 0.9, this.still), t = this.time, gd = 1 - this.block * 0.7; if (life < 0.003) return;
    const a = breath(t), a1 = breath(t - 0.2), D = this.dev, L = this.devLate, k = life * gd; rest(D, t); rest(L, t - 0.18);
    for (let i = 0; i < REST.mask.length; i++) { const c = REST.mask[i]; o[c] += D[c] * (c < 3 ? SWAY : c < C.head ? 0.7 : 1) * k; }
    o[C.hips + 1] -= 0.016 * this.tired * k; o[C.torso + 1] += (this.tired * 10 - 1.0 * a) * DEG * life; o[C.head + 1] += (this.tired * 7 + 0.5 * a1) * DEG * life;
    this.hang(o, C.main, C.mainQ, L, k, a1); if (o[C.offRoot] < 0.5) this.hang(o, C.off, C.offQ, L, k, a1); void st;
  }
  private dev = newPose(); private devLate = newPose(); private e1 = quat(); private e2 = quat(); private h1 = vec();
  /** a hand hangs from ribs that have turned by the deviations in d */
  private hang(o: Pose, at: number, qa: number, d: Pose, k: number, a: number) {
    const y = d[C.torso] * 0.7 * k; qypr(this.e1, y, d[C.torso + 1] * 0.45 * k, d[C.torso + 2] * 0.35 * k); set3(this.h1, o[at], o[at + 1], o[at + 2]); qrot(this.h1, this.e1, this.h1); o[at] = this.h1[0]; o[at + 1] = this.h1[1] + 0.005 * a * k; o[at + 2] = this.h1[2];
    for (let i = 0; i < 4; i++) this.e2[i] = o[qa + i]; qmul(this.e2, this.e1, this.e2); for (let i = 0; i < 4; i++) o[qa + i] = this.e2[i]; fixQuat(o, qa);
  }

  // ── feet under an authored or solved clip ────────────────────────────────────────────────────────────────
  /** The clip names its steps from where the root stood when it began. Whatever the simulation adds (turning, a longer lunge, a leg in the way), a loaded boot
      stays where it is and the next step lands where the body has got to. Entering from any stride, stray feet step into the clip's stance first.
      A boot he drove down in this blow stays down, even if the enemy stopped his chest half a metre short: he strikes out of the longer stance. */
  /** share of the clip's travel he really makes: less when an enemy's body stands in the way */ private free = 1; private bx = 0; private bz = 0; private was = [0, 0];
  private gap = new Float64Array(8); /** from, to: when the move itself has both boots off the ground */ private leaps = new Float64Array(4); private tall: S2 = [0, 0]; private playT = -9;
  private loose = new Float64Array(12); /** the boot on its way into a dive: speed it brought along (x, z, up), where the dive wants it, where it was drawn */ private thrown = new Float64Array(10); private meant = new Float64Array(10); private real = new Float64Array(10);
  /** Into a roll: a loaded boot stays where it is and pushes, rolling over its ball, until the leg is stretched or out. Then it follows the body.
      The way over to the place the clip has for it is kept in the world: he may still be turning. */
  push(b: Body, clip: Clip, t: number, dt: number, o: Pose) {
    const yaw = b.yaw + o[C.turn], c = Math.cos(yaw), s = Math.sin(yaw), fresh = this.clip !== clip || t < this.clipT, D = this.loose, K = this.thrown, W = this.meant, H = this.real; this.clip = clip; this.clipT = t;
    if (fresh) for (let i = 0; i < 2; i++) { const f = this.feet[i]; D[i * 6 + 5] = -1; if (!f.down) { f.x += f.vx * dt; f.z += f.vz * dt; } }
    qypr(this.hq, o[C.hipsR], o[C.hipsR + 1], o[C.hipsR + 2]); const over = o[C.tumble], ct = Math.cos(over), st = Math.sin(over), cr = Math.cos(o[C.tumbleRoll]), sr = Math.sin(o[C.tumbleRoll]), hy = STAND + o[C.hips + 1], hz = o[C.hips + 2], full = 0.974 * LEG, m2 = full * full;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], a = i ? C.footR : C.footL, k = i ? -1 : 1, d = i * 6; f.since += dt;
      if (D[d + 5] < 0) {
        if (dt > 0 && f.down) { this.grind(f, yaw + (i ? -0.5 : 0.1), 0.3, dt); f.pitch += (Math.max(f.pitch, Math.min(1.1, 90 * t * t)) - f.pitch) * damp(40, dt); f.lift = 0; }
        const x0 = o[a], z0 = o[a + 1], l0 = o[a + 2], y0 = o[a + 3], p0 = o[a + 4], y = wrap(f.yaw - yaw), sy = Math.sin(y), cy = Math.cos(y);
        // the ball of the boot in the body as it was before it turned over
        const X = (f.x - b.x) * c - (f.z - b.z) * s, Z = (f.x - b.x) * s + (f.z - b.z) * c - hz, Y = f.lift - hy, bz = Z * ct - Y * st + hz, up = Y * ct + Z * st, side = X - o[C.hips], bx = side * cr + up * sr + o[C.hips], by = up * cr - side * sr + hy;
        o[a] = bx - k * BALLX * cy - BALL * sy; o[a + 1] = bz + k * BALLX * sy - BALL * cy; o[a + 2] = by; o[a + 3] = y; const tip = over * cy; let q = f.pitch - tip;
        set3(this.hip, k * HIPX, HIPY, HIPZ); qrot(this.hip, this.hq, this.hip); this.kx = this.hip[0] + o[C.hips]; this.ky = this.hip[1] + hy; this.kz = this.hip[2] + hz;
        if (this.span(o, a, q) > m2) { let lo = q, hi = Math.max(q, 76 * DEG - tip); if (this.span(o, a, hi) <= m2) { for (let n = 0; n < 9; n++) { const m = (lo + hi) / 2; if (this.span(o, a, m) > m2) lo = m; else hi = m; } } q = hi; f.pitch = q + tip; }
        o[a + 4] = q; const long = this.span(o, a, q);
        if (!f.down || long - m2 > 1e-4 || t > 0.11 && long > 0.88 * m2 || t > 0.158) { const dx = o[a] - x0, dz = o[a + 1] - z0; D[d] = dx * c + dz * s; D[d + 1] = dz * c - dx * s; D[d + 2] = o[a + 2] - l0; D[d + 3] = wrap(o[a + 3] - y0); D[d + 4] = o[a + 4] - p0; D[d + 5] = t + 1e-6;
          // he takes the speed of the boot with him into the dive: what it did in the world against what the dive wants of it (known a tick later if this is the first)
          const v = i * 5, cx = b.x + x0 * c + z0 * s, cz = b.z + z0 * c - x0 * s, rx = b.x + o[a] * c + o[a + 1] * s, rz = b.z + o[a + 1] * c - o[a] * s, k1 = dt > 0 ? 1 / dt : 0; if (fresh) { K[v] = f.vx; K[v + 1] = f.vz; K[v + 2] = 0; K[v + 3] = 1; } else { K[v] = (rx - H[v] - cx + W[v]) * k1; K[v + 1] = (rz - H[v + 1] - cz + W[v + 1]) * k1; K[v + 2] = (o[a + 2] - H[v + 2] - l0 + W[v + 2]) * k1; K[v + 3] = 0; }
          f.down = false; }
        { const v = i * 5; W[v] = b.x + x0 * c + z0 * s; W[v + 1] = b.z + z0 * c - x0 * s; W[v + 2] = l0; H[v] = b.x + o[a] * c + o[a + 1] * s; H[v + 1] = b.z + o[a + 1] * c - o[a] * s; H[v + 2] = o[a + 2]; }
      } else { const e = Math.min(1, (t - D[d + 5]) / FREED), v = i * 5, x0 = o[a], z0 = o[a + 1];
        if (K[v + 3] && dt > 0) { K[v] -= (b.x + x0 * c + z0 * s - W[v]) / dt; K[v + 1] -= (b.z + z0 * c - x0 * s - W[v + 1]) / dt; K[v + 2] -= (o[a + 2] - W[v + 2]) / dt; K[v + 3] = 0; }
        if (e < 1) { const w = (1 - e) * (1 - e) * (1 + 2 * e), q = e * FREED * (1 - e) * (1 - e), dx = D[d] * w + K[v] * q, dz = D[d + 1] * w + K[v + 1] * q; o[a] += dx * c - dz * s; o[a + 1] += dx * s + dz * c; o[a + 2] += D[d + 2] * w + K[v + 2] * q; o[a + 3] += D[d + 3] * w; o[a + 4] += D[d + 4] * w; } }
    }
  }
  /** share of a way (dx, dz) that is open before he stands breast to breast with an enemy who is (wx, wz) from him */
  private open(wx: number, wz: number, dx: number, dz: number) { const l = hypot2(dx, dz); if (l < 1e-3) return 1; const along = (wx * dx + wz * dz) / l, off = wx * wx + wz * wz - along * along, h = APART * APART - off; if (along <= 0 || h <= 0) return 1; return clamp((along - Math.sqrt(h)) / l, 0, 1); }
  play(b: Body, clip: Clip, t: number, dt: number, o: Pose) {
    const L = this.feet, yaw = b.yaw + o[C.turn], whirl = !!clip.def.dense && clip.def.keys.length > 0, py = whirl ? b.yaw : yaw /* a solved blow that turns him round names its steps on the ground he crosses, their yaw from his hips */, c = Math.cos(py), s = Math.sin(py), fresh = this.clip !== clip || t < this.clipT; this.clip = clip; this.clipT = t; sampleRoot(clip.move, t, this.rt);
    if (fresh) { if (this.time - this.playT > 0.05) this.free = 1; } else if (dt > 0) { const plan = hypot2(this.rt[0] - this.was[0], this.rt[1] - this.was[1]); if (plan > 0.002) this.free += (clamp(hypot2(b.x - this.bx, b.z - this.bz) / plan, 0, 1) - this.free) * damp(26, dt); }
    const gx = b.x - this.bx, gz = b.z - this.bz; this.was[0] = this.rt[0]; this.was[1] = this.rt[1]; this.bx = b.x; this.bz = b.z; this.playT = this.time;
    // One boot stands, unless the move itself is a leap: the one nearest the ground comes down and catches him, the other waits for it.
    const solved = !!clip.def.dense, A = this.leaps; if (fresh) { let n = 0; A.fill(-1); for (const p of clip.steps[0]) for (const q of clip.steps[1]) { const from = Math.max(p[0], q[0]), to = Math.min(p[1], q[1]); if (to - from > 0.07 && n < 4) { A[n++] = from - 0.02; A[n++] = to + 0.02; } } }
    const leap = t > A[0] && t < A[1] || t > A[2] && t < A[3];
    if (solved && !leap && !fresh && dt > 0) { const f = L[0], g = L[1], h = !f.down && !g.down ? (f.left <= g.left ? f : g) : !f.down && g.over > 0.03 ? f : !g.down && f.over > 0.03 ? g : null; if (h && h.step > -3 && h.left > 0.034) { h.step = -5; h.left = Math.min(h.left, 0.05); } }
    if (dt > 0) for (let i = 0; i < 2; i++) {
      const f = L[i], g = L[1 - i], steps = clip.steps[i]; f.since += dt; if (fresh) f.step = -1;
      let n = 0; while (n < steps.length && t >= steps[n][1] - 1e-6) n++;
      const cur = steps[n], on = !!cur && t >= cur[0], home = n ? steps[n - 1] : null, start = clip.start[i];
      // the place he should stand on now
      const X = home ? home[2] : start[0], Z = home ? home[3] : start[1], Y = home ? (home[4] === undefined ? start[2] : home[4] * DEG) : start[2];
      const aim = on || (!f.down && f.step === n + 100) || (cur && cur[0] - t < 0.10 && !f.down) ? cur! : null, ay = aim && aim[4] !== undefined ? aim[4] * DEG : aim ? Y : Y, k = i ? -1 : 1; let ax = aim ? aim[2] : X, az = aim ? aim[3] : Z;
      if (aim) { const w = b.lookAt && b.lookAt[1] > 2 ? b.lookAt : null, c0 = Math.cos(b.yaw), s0 = Math.sin(b.yaw); let give = this.free; // he will not get there: the boot lands where he will be
        if (give < 0.995 || w) { sampleRoot(clip.move, aim[1] + 0.2, this.r1); const dx = this.r1[1] - this.rt[1], dz = this.r1[0] - this.rt[0];
          if (w) give = Math.min(give, this.open(w[0] - b.x, w[2] - b.z, dx * c0 + dz * s0, dz * c0 - dx * s0)); ax -= dx * (1 - give); az -= dz * (1 - give); } }
      const lx = ax - this.rt[1] + k * BALLX * Math.cos(ay) + BALL * Math.sin(ay), lz = az - this.rt[0] - k * BALLX * Math.sin(ay) + BALL * Math.cos(ay), tx = b.x + lx * c + lz * s, tz = b.z - lx * s + lz * c, fy = yaw + ay; this.gap[i * 4] = tx; this.gap[i * 4 + 1] = tz; this.gap[i * 4 + 2] = f.down ? f.x : tx; this.gap[i * 4 + 3] = f.down ? f.z : tz;
      // no boot leaves the ground for its step while the other is still being put right in the air
      if (f.down && f.over > 0.012 && !g.down && g.step === -2 && t < 0.2) { g.step = -3; g.l0 = g.lift; g.p0 = g.pitch; g.t = 0; g.left = 0.05; } // the leg he stands on is at its end: the other comes down where it is
      if (f.down && f.over > 0.012 && !g.down && g.step >= 100 && t < 0.25 && dt > 0) g.left = Math.max(Math.min(g.left, 0.034), g.left - 1.4 * dt); // struck out of a run: he leaves the rear boot behind, so the front one comes down sooner
      if (f.down && !g.down && !leap && solved && on && f.step !== n + 100 && dt > 0) g.left = Math.min(g.left, 0.034); // it is this boot's turn, the other hurries
      const off = solved && !g.down && g.left < 0.034 && f.pitch > 55 * DEG; // he is over the tip of his toe and the other boot is about to land: he lets go
      if (f.down) { const e = hypot2(tx - f.x, tz - f.z), ey = whirl ? 0 : Math.abs(wrap(fy - f.yaw));
        if (on && f.step !== n + 100 && (g.down || (solved ? leap || off : g.step >= 100 && g.left > 0.07)) && (!solved || leap || g.over < 0.05 && (cur[1] - t > 0.06 && (e > 0.05 || Math.abs(wrap(fy - f.yaw)) > 0.2) || e > 0.12))) { this.lift(f); f.step = n + 100; f.left = Math.max(0.05, cur[1] - t); }
        else if (!on && (e > (home && f.step === -1 && !fresh ? 0.44 : 0.17) || ey > 34 * DEG) && f.since > 0.04 && (g.down && g.since > 0.03 || e > 0.55 && t > 0.24 && (g.down || leap || !solved) && hypot2(f.x - b.x, f.z - b.z) > 0.85) || !on && f.over > 0.012 && (g.down || off || t > 0.2 && (leap || !solved)) && ((f.x - b.x) * gx + (f.z - b.z) * gz <= 0 || solved && f.over > 0.05)) { this.lift(f); if (cur && cur[0] - t < 0.12) { f.step = n + 100; f.left = cur[1] - t; } else { f.step = -2; f.left = Math.min(cur ? cur[0] - t : 9, lerp(0.15, 0.21, clamp(e * 2, 0, 1))); } } }
      else if (fresh && !g.down && f.lift < 0.09 && (f.lift < g.lift || f.lift === g.lift && !i)) { f.l0 = f.lift; f.p0 = f.pitch; f.t = 0; f.step = -3; f.left = 0.034; } // out of a run with both boots in the air: the lower one comes straight down again
      else if (f.step <= -3) { }
      else if (fresh || f.step === 1 || f.step === -1) { f.l0 = f.lift; f.p0 = f.pitch; f.t = 0; if (cur && cur[0] - t < 0.12) { f.step = n + 100; f.left = Math.max(0.05, cur[1] - t); } else { f.step = -2; f.left = clamp(f.left || 0.13, 0.08, fresh ? 0.10 : 0.15); } }
      else if (on && f.step === -2) { f.step = n + 100; f.left = Math.max(0.05, cur[1] - t); f.l0 = f.lift; f.p0 = f.pitch; f.t = 0; }
      if (!f.down) { const st = f.step >= 100 ? steps[f.step - 100] : null, h = st ? (st[5] ?? 0.07) : f.step === -3 ? 0 : 0.06; if (f.step === -3) this.aimAt(f, f.x, f.z, dt); else if (f.step === -5) { const T = f.left / dt, dx = tx + gx * T - f.x, dz = tz + gz * T - f.z, k = Math.min(1, (4.8 * dt + hypot2(gx, gz)) * T / Math.max(hypot2(dx, dz), 1e-6)); f.step = -4; f.tx = f.x + dx * k; f.tz = f.z + dz * k; } /* a short quick step: as far as it gets */ else if (f.step !== -4) this.aimAt(f, tx, tz, dt, solved && st && t + f.left > st[1] + 0.005 ? 0.15 : 0.21); const D = f.t + f.left; if (st && st[6]) { const q0 = clamp(f.t / D, 0, 1), q1 = clamp((f.t + dt) / D, 0, 1), d = 16 * st[6] * (q1 * q1 * (1 - q1) * (1 - q1) - q0 * q0 * (1 - q0) * (1 - q0)); f.x += d * c; f.z -= d * s; } this.fly(f, dt); const left = f.left; if (f.step !== -3) this.leash(f, b, yaw, dt, solved ? Math.min(7.5, hypot2(gx, gz) / dt) : undefined); if (f.step === -4) f.left = left; const q = clamp(f.t / D, 0, 1);
        const roll = Math.min(1, D * 3.2) * DEG; this.hold(f, Math.max(h * Math.sin(Math.PI * Math.pow(q, 0.68)), f.l0 * (1 - q) * (1 - q)), lerp(f.p0, 0, smooth(0, 0.45, q)) + roll * (34 * Math.sin(Math.PI * Math.min(1, q * 1.45)) - 13 * smooth(0.55, 0.82, q))); this.steer(f, fy); this.skim(f); if (f.step === -4 && f.left > 1e-6) f.lift = Math.max(f.lift, 0.045 + 0.09 * Math.sin(Math.max(0, f.pitch)));
        if (f.left <= 1e-6) { f.step = -1; this.land(b, i, clamp(0.3 + h * 3, 0.3, 1.2)); } }
      else { const heel = i ? clip.def.feet?.heelR : clip.def.feet?.heelL, a = i ? C.footR : C.footL, want = heel ? o[a + 4] : 0; f.pitch += (want - f.pitch) * damp(f.since < 0.1 ? 26 : 34, dt); f.lift = 0; if (whirl) this.grind(f, fy, 40 * DEG, dt, 0.7, 18); else this.grind(f, fy, 52 * DEG, dt); }
    }
    // Held up by the enemy's body he never got the length of the stance: over a short one he stands taller.
    if (dt > 0) { const g = this.gap, short = clamp(hypot2(g[0] - g[4], g[1] - g[5]) - hypot2(g[2] - g[6], g[3] - g[7]), 0, 0.5); if (fresh) this.tall[0] = this.tall[1] = 0; settle(this.tall, 14, dt, short * 0.28 * smooth(-0.10, -0.24, o[C.hips + 1])); }
    o[C.hips + 1] += this.tall[0]; this.mark(b, yaw); this.write(b, o, yaw);
  }
}
