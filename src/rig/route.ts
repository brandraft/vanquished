// The way a weapon takes between two movements. A crossfade knows only the shortest way, and the shortest way from a blow that ended in front of him to a
// blade that hangs behind him leads through his own hips. When a fade begins, the path is tried against the body to come;
// if it cuts him, the hand goes out, the point goes over or round the other side. Tried once per change, not per frame.
import { clamp, copy, hypot3, qaxis, qconj, qmul, qrot, quat, qypr, set3, vec, type F } from './math.ts';
import { C, N, type Pose } from './pose.ts';
import type { Solver } from './solver.ts';
export const SAMPLES = 11;
/** what is added to the fade: hand [left, up, forward], turn of the blade as a rotation vector, and the factor of the turn itself (1 = shortest way) */
export type Detour = Float64Array;
export const newDetour = (): Detour => { const d = new Float64Array(7); d[6] = 1; return d; };
const CAPS = 8, R = [0.19, 0.15, 0.13, 0.13, 0.085, 0.085, 0.075, 0.075]; // hips to ribs, head, thighs, shins, upper arms
const caps = new Float64Array(SAMPLES * CAPS * 6 + 84); const k1 = vec(), q = quat(), dq = quat(), ax = vec(), u = vec(), o = vec();
/** from between the shoulders */ const S0 = Array.from({ length: SAMPLES }, () => vec());
/** from the limb to the blade where they are nearest, and how far down the blade that is */ const away = vec(); let reach = 0;
let slot = 0, cosT = 1, sinT = 0;
function rod(P: F[], a: number, b: number, lo: number, hi: number) {
  const x = P[a], y = P[b]; for (let e = 0; e < 2; e++) { const t = e ? hi : lo, X = x[0] + (y[0] - x[0]) * t, Z = x[2] + (y[2] - x[2]) * t; caps[slot++] = X * cosT - Z * sinT; caps[slot++] = x[1] + (y[1] - x[1]) * t; caps[slot++] = X * sinT + Z * cosT; }
}
/** the body as rods, from a solved pose; turn = what the whole body was turned by, taken out again */
export function figure(s: number, S: Solver, turn = 0) {
  const { P, I } = S; slot = s * CAPS * 6; cosT = Math.cos(turn); sinT = Math.sin(turn); copy(S0[s], S.S0);
  rod(P, I.hips, I.neck, -0.06, 0.8); rod(P, I.neck, I.head, 0.6, 1.9); rod(P, I.thighL, I.shinL, 0, 1); rod(P, I.thighR, I.shinR, 0, 1); rod(P, I.shinL, I.footL, 0, 1); rod(P, I.shinR, I.footR, 0, 1); rod(P, I.upperArmL, I.forearmL, 0, 1); rod(P, I.upperArmR, I.forearmR, 0, 1);
}
/** distance between the blade o + u [lo, hi] and a limb of the figure */
function gap(i: number, lo: number, hi: number) {
  const px = caps[i], py = caps[i + 1], pz = caps[i + 2], dx = caps[i + 3] - px, dy = caps[i + 4] - py, dz = caps[i + 5] - pz, l = hi - lo, ex = u[0] * l, ey = u[1] * l, ez = u[2] * l, rx = o[0] + u[0] * lo - px, ry = o[1] + u[1] * lo - py, rz = o[2] + u[2] * lo - pz;
  const A = dx * dx + dy * dy + dz * dz + 1e-9, E = l * l, f = ex * rx + ey * ry + ez * rz, c = dx * rx + dy * ry + dz * rz, B = dx * ex + dy * ey + dz * ez, den = A * E - B * B; let s = den > 1e-9 ? clamp((c * E - B * f) / den, 0, 1) : 0, t = (B * s - f) / E; if (t < 0) { t = 0; s = clamp(c / A, 0, 1); } else if (t > 1) { t = 1; s = clamp((B + c) / A, 0, 1); }
  reach = lo + t * l; return hypot3(away[0] = rx + ex * t - dx * s, away[1] = ry + ey * t - dy * s, away[2] = rz + ez * t - dz * s);
}
/** the poses of the whole fade, filled by the caller: target pose per sample, and share of the offset and of the parting speed left at that time */
export const way = { pose: Array.from({ length: SAMPLES }, () => new Float64Array(N)), w: new Float64Array(SAMPLES), v: new Float64Array(SAMPLES) };
const HAND = [[0, 0, 0], [0, 0.16, 0], [-0.16, 0, 0], [0, 0, 0.18], [-0.13, 0.13, 0], [-0.13, 0, 0.13], [0, 0.14, 0.14], [-0.12, 0.13, 0.12], [-0.22, 0.10, 0.10]];
const TILT = [[0, 0], [0.6, 0], [1.1, 0], [-0.5, 0], [0, 0.7], [0, -0.7], [0.7, 0.7], [0.7, -0.7]]; // [raise the point, swing it to his left]
/** at, qa = channels of the hand and its blade; offs, vel = what the fade starts with. side -1 = right hand */
export function plan(d: Detour, at: number, qa: number, offs: F, vel: F, lo: number, hi: number, side: number, angle: number): number {
  d.fill(0); d[6] = 1; let best = Infinity, first = 0;
  for (let turn = 0; turn < (angle > 1.9 ? 2 : 1); turn++) { const f = turn ? (angle - 2 * Math.PI) / angle : 1;
    for (let h = 0; h < HAND.length; h++) for (let t = 0; t < TILT.length; t++) {
      const hand = HAND[h], tilt = TILT[t]; let cost = hypot3(hand[0], hand[1], hand[2]) * 0.05 + (Math.abs(tilt[0]) + Math.abs(tilt[1])) * 0.012 + (turn ? 0.03 + (2 * Math.PI - 2 * angle) * 0.02 : 0), first1 = 0;
      for (let s = 0; s < SAMPLES && cost < best; s++) {
        const p = way.pose[s], w = way.w[s], v = way.v[s], b1 = 4 * w * (1 - w); for (let j = 0; j < 3; j++) { o[j] = S0[s][j] + p[at + j] + offs[at + j] * w + vel[at + j] * v + (j ? 1 : -side) * hand[j] * b1; ax[j] = offs[qa + j] * w * f + vel[qa + j] * v; } for (let j = 0; j < 4; j++) q[j] = p[qa + j];
        turnBy(q, ax); qrot(u, q, set3(u, 0, 1, 0)); if (t) { set3(ax, -u[2] * tilt[0] * b1, tilt[1] * b1 * -side, u[0] * tilt[0] * b1); turnBy(q, ax); qrot(u, q, set3(u, 0, 1, 0)); }
        for (let c = 0; c < CAPS; c++) { const g = R[c] - gap((s * CAPS + c) * 6, lo, hi); if (g > 0) { cost += g * (s ? 1 : 0.2); if (g > 0.035) first1++; } } if (o[1] + u[1] * hi < 0.05) cost += (0.05 - o[1] - u[1] * hi) * 0.4;
      }
      if (!h && !t && !turn) first = first1; if (cost < best) { best = cost; d[0] = hand[0] * -side; d[1] = hand[1]; d[2] = hand[2]; d[3] = tilt[0]; d[4] = tilt[1] * -side; d[6] = f; }
    } }
  return first;
}
/** q = rotation by the vector v, then q */
export function turnBy(q: F, v: F) { const l = hypot3(v[0], v[1], v[2]); if (l < 1e-8) return; set3(k1, v[0] / l, v[1] / l, v[2] / l); qaxis(dq, k1, l); qmul(q, dq, q); }
/** add the detour to a blended pose; b = 4 w (1 - w) */
export function follow(p: Pose, d: Detour, at: number, qa: number, b1: number) {
  for (let j = 0; j < 3; j++) p[at + j] += d[j] * b1; if (!d[3] && !d[4]) return; for (let j = 0; j < 4; j++) q[j] = p[qa + j]; qrot(u, q, set3(u, 0, 1, 0)); set3(ax, -u[2] * d[3] * b1, d[4] * b1, u[0] * d[3] * b1); turnBy(q, ax); for (let j = 0; j < 4; j++) p[qa + j] = q[j];
}
/** Where the legs will be two ticks from now, by the way they are going: the arm must start before the knee is there. legs[24] = 1 when the memory is one tick old */
export const newLegs = () => new Float64Array(25);
export function foresee(S: Solver, turn: number, legs: Float64Array) {
  figure(0, S, turn); for (let i = 0; i < 24; i++) { const now = caps[12 + i]; if (legs[24]) caps[12 + i] += 2 * clamp(now - legs[i], -0.12, 0.12); legs[i] = now; } legs[24] = 1;
}
/** A leg that swings into the carried blade moves the arm, not the iron through the leg: the hand gives way outwards, and the point after it.
    give = metres it has already given; returns the new value. ease = how fast it comes back per tick: a running knee is there again every stride. side -1 = right hand */
export function fend(S: Solver, p: Pose, at: number, qa: number, lo: number, hi: number, side: number, give: number, ease = 0.0025, room = 0.035): number {
  for (let j = 0; j < 3; j++) o[j] = S.S0[j] + p[at + j]; for (let j = 0; j < 4; j++) q[j] = p[qa + j]; qrot(u, q, set3(u, 0, 1, 0));
  let deep = 0, far = 1; for (let c = 2; c < 6; c++) { const d = R[c] + room - gap(c * 6, lo, hi); if (d > deep) { deep = d; far = clamp(reach / 0.3, 0, 1); } } /* the pommel lies behind the hand: turning the point out would drive it into the leg, there only the hand gives way */ const want = clamp(deep * 1.7, 0, 0.26); give += clamp(want - give, -ease, 0.04); if (give < 0.002) return Math.max(0, give);
  p[at] += side * give * 0.8; p[at + 1] += give * 0.25; const out = Math.sign(u[2] || 1) * side * give * 1.7 * far; set3(ax, 0, out, 0); turnBy(q, ax); for (let j = 0; j < 4; j++) p[qa + j] = q[j]; return give;
}
/** The same in a roll, where the leg may lie on any side: the blade gives way straight from the leg (or the upper arm), mostly by turning in the hand.
    S = the coming pose, solved before it turns over. st = what it has already given: hand [3], turn [3]; it comes back slowly. k = share that is used */
export function dodge(S: Solver, p: Pose, at: number, qa: number, lo: number, hi: number, st: Float64Array, k: number, seen = false, room = 0.06) {
  if (!seen) figure(0, S); for (let j = 0; j < 6; j++) st[j] *= 0.92; let any = 0;
  for (let n = 0; n < 4; n++) {
    for (let j = 0; j < 3; j++) { o[j] = S.S0[j] + p[at + j] + st[j]; ax[j] = st[3 + j]; } for (let j = 0; j < 4; j++) q[j] = p[qa + j]; turnBy(q, ax); qrot(u, q, set3(u, 0, 1, 0));
    let deep = 0, x = 0, y = 0, z = 0, arm = 1; for (let c = 2; c < CAPS; c++) { const g = gap(c * 6, lo, hi), d = R[c] + (c < 6 ? room : Math.min(room, 0.035)) - g; if (d > deep) { deep = d; const l = Math.max(g, 1e-3); x = away[0] / l; y = away[1] / l; z = away[2] / l; arm = reach; } }
    if (!deep) break; any = 1; const d = Math.min(deep, 0.035), near = clamp(arm / 0.3, -1, 1), turn = d * 0.75 * near / Math.max(0.3, Math.abs(arm)), h = d * (0.75 - 0.5 * Math.abs(near)); // behind the hand the iron goes the other way when it turns
    st[0] += x * h; st[1] += y * h; st[2] += z * h; st[3] += (u[1] * z - u[2] * y) * turn; st[4] += (u[2] * x - u[0] * z) * turn; st[5] += (u[0] * y - u[1] * x) * turn;
  }
  const m = hypot3(st[0], st[1], st[2]), t = hypot3(st[3], st[4], st[5]); if (m > 0.14) for (let j = 0; j < 3; j++) st[j] *= 0.14 / m; if (t > 0.9) for (let j = 3; j < 6; j++) st[j] *= 0.9 / t; if (!any && m + t < 1e-3) return;
  for (let j = 0; j < 3; j++) { p[at + j] += st[j] * k; ax[j] = st[3 + j] * k; } for (let j = 0; j < 4; j++) q[j] = p[qa + j]; turnBy(q, ax); for (let j = 0; j < 4; j++) p[qa + j] = q[j];
}
// ── the last word ──
// Whatever a tick has put together (a blend cut short by a blow, a stumble over somebody's boot), the iron is never drawn inside him. Rods as thick as the drawn body.
type End = [bone: string, x: number, y: number, z: number];
const both = (a: End, b: End, r: number) => [1, -1].map(k => ({ a: [a[0] + (/hips|chest|neck|head/.test(a[0]) ? '' : k > 0 ? 'L' : 'R'), a[1] * k, a[2], a[3]] as End, b: [b[0] + (k > 0 ? 'L' : 'R'), b[1] * k, b[2], b[3]] as End, r }));
/** the drawn man at rest: rods between two places, each held by a bone, and how thick he is there. Seat and thigh plates stand well behind the leg */
const MAN: { a: End; b: End; r: number }[] = [
  { a: ['hips', 0, 0.99, 0], b: ['chest', 0, 1.40, -0.01], r: 0.15 }, { a: ['head', 0, 1.62, 0.01], b: ['head', 0, 1.75, 0.01], r: 0.125 },
  ...both(['thigh', 0.10, 0.90, 0], ['thigh', 0.108, 0.52, 0.01], 0.105), ...both(['thigh', 0.13, 0.87, -0.14], ['thigh', 0.17, 0.70, -0.12], 0.085), ...both(['shin', 0.112, 0.50, 0], ['shin', 0.112, 0.12, -0.025], 0.095), ...both(['foot', 0.112, 0.045, -0.08], ['toe', 0.118, 0.04, 0.15], 0.066),
];
const RODS = 14, NEAR = SAMPLES * CAPS * 6, SKIN = new Float64Array(RODS); MAN.forEach((m, i) => SKIN[i] = m.r + 0.01); SKIN.set([0.092, 0.092, 0.056, 0.056], 10);
const place = vec();
function held(S: Solver, e: End) { const i = S.I[e[0]], r = S.rest[i], P = S.P[i]; set3(place, e[1] - r[0], e[2] - r[1], e[3] - r[2]); qrot(place, S.Q[i], place); caps[slot++] = P[0] + place[0]; caps[slot++] = P[1] + place[1]; caps[slot++] = P[2] + place[2]; }
export const newSlip = () => new Float64Array(6);
const step = new Float64Array(6), was = quat(), turnBack = quat(), from = vec(), to = vec();
/** S = this tick's pose exactly as it will be drawn, with what has been given so far (st) already in p. arm = the arm that holds the iron, which it may touch.
    Gives way straight from the limb, mostly by turning in the hand: hand [3], turn [3], added to st and to p */
export function shun(S: Solver, p: Pose, at: number, qa: number, lo: number, hi: number, st: Float64Array, arm: number) {
  const { P, I } = S; slot = NEAR; cosT = 1; sinT = 0; for (let i = 0; i < MAN.length; i++) { held(S, MAN[i].a); held(S, MAN[i].b); }
  rod(P, I.upperArmL, I.forearmL, 0, 1.15); rod(P, I.upperArmR, I.forearmR, 0, 1.15); rod(P, I.forearmL, I.handL, 0, 0.7); rod(P, I.forearmR, I.handR, 0, 0.7);
  copy(from, S.gripP[arm]); copy(was, S.gripQ[arm]); step.fill(0); const own = arm ? 13 : 12;
  // the channels are written before he turns over: give way in the drawn world, then turn that back
  let any = 0;
  for (let n = 0; n < 12; n++) {
    for (let j = 0; j < 3; j++) { o[j] = from[j] + step[j]; ax[j] = step[3 + j]; q[j] = was[j]; } q[3] = was[3]; turnBy(q, ax); qrot(u, q, set3(u, 0, 1, 0));
    let deep = 0.002, x = 0, y = 0, z = 0, far = 1; for (let c = 0; c < RODS; c++) { if (c === own) continue; const g = gap(NEAR + c * 6, lo, hi), d = SKIN[c] - g; if (d > deep) { deep = d; const l = Math.max(g, 1e-3); x = away[0] / l; y = away[1] / l; z = away[2] / l; far = reach; } }
    if (deep <= 0.002) break; any = 1; const d = Math.min(deep, 0.06), near = clamp(far / 0.3, -1, 1), turn = d * 0.8 * near / Math.max(0.3, Math.abs(far)), h = d * (0.8 - 0.6 * Math.abs(near));
    step[0] += x * h; step[1] += y * h; step[2] += z * h; step[3] += (u[1] * z - u[2] * y) * turn; step[4] += (u[2] * x - u[0] * z) * turn; step[5] += (u[0] * y - u[1] * x) * turn;
  }
  if (!any) return; qypr(turnBack, p[C.turn], p[C.tumble], p[C.tumbleRoll]); qconj(turnBack, turnBack); for (let k = 0; k < 6; k += 3) { set3(to, step[k], step[k + 1], step[k + 2]); qrot(to, turnBack, to); for (let j = 0; j < 3; j++) step[k + j] = to[j]; }
  let k = 1; const m = hypot3(st[0] + step[0], st[1] + step[1], st[2] + step[2]), t = hypot3(st[3] + step[3], st[4] + step[4], st[5] + step[5]); if (m > 0.2) k = Math.min(k, 0.2 / m); if (t > 1.3) k = Math.min(k, 1.3 / t);
  for (let j = 0; j < 6; j++) { step[j] *= k; st[j] += step[j]; } give(p, at, qa, step);
}
/** put what the iron has given into a pose */
export function give(p: Pose, at: number, qa: number, st: Float64Array) {
  for (let j = 0; j < 3; j++) { p[at + j] += st[j]; ax[j] = st[3 + j]; } for (let j = 0; j < 4; j++) q[j] = p[qa + j]; turnBy(q, ax); for (let j = 0; j < 4; j++) p[qa + j] = q[j];
}
