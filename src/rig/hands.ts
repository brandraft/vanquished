// Real hands. Fifteen finger bones on each hand, a palm that settles on what it holds, and small helpers that take a share
// of every turn so that a bent joint keeps its flesh. The clips know nothing of this: they still say how far a hand is closed
// (`fingersA`, `thumb`), and the solved contact grips in handData.ts say what closed means on this handle at this lean.
// Rest rotations are identity everywhere, like the rest of the skeleton. Nothing is allocated after construction.
import { Bone, Matrix4, Object3D, type Quaternion } from 'three';
import { GRIPS, HANDS, SHAPES, type GripTable } from './handData.ts';
export { GRIPS, HANDS, SHAPES } from './handData.ts';

export type Who = keyof typeof HANDS;
export type Side = 'L' | 'R';
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
/** A hand in 25 numbers. 0..2 where the palm sits (shares of the palm's length: along, thumbward, toward the back) · 3 cup of the palm ·
 *  thumb: 4 opposition, 5 flexion, 6 roll, 7 and 8 bends · then per finger: spread (+ toward the thumb), three bends. Degrees */
export const POSE = 25;
export type HandPose = Float32Array;
export const shape = (name: string): HandPose => new Float32Array(SHAPES[name]);

const S = Math.SQRT1_2, RAD = Math.PI / 180;
const clamp01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;
const ease = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Contact grip for a handle that crosses the palm at `y` (weapon space) and leans `lean` degrees from the thumb toward the fingertips */
export function sampleGrip(out: HandPose, g: GripTable, y: number, lean: number) {
  const ny = g.y.length, nl = g.lean.length;
  let i = 0; while (i < ny - 2 && y > g.y[i + 1]) i++;
  let j = 0; while (j < nl - 2 && lean > g.lean[j + 1]) j++;
  const u = ny > 1 ? clamp01((y - g.y[i]) / (g.y[i + 1] - g.y[i])) : 0, v = nl > 1 ? clamp01((lean - g.lean[j]) / (g.lean[j + 1] - g.lean[j])) : 0;
  const i1 = Math.min(i + 1, ny - 1), j1 = Math.min(j + 1, nl - 1), a = g.v[i * nl + j], b = g.v[i * nl + j1], c = g.v[i1 * nl + j], d = g.v[i1 * nl + j1];
  for (let k = 0; k < POSE; k++) out[k] = (a[k] * (1 - v) + b[k] * v) * (1 - u) + (c[k] * (1 - v) + d[k] * v) * u;
  return out;
}

// Which finger moves when. The little finger leads the closing and lets go last. Shares of the whole movement.
const LEAD = [.30, .22, .13, .06, 0], SPAN = .70;
/** a + (b - a) with every finger on its own clock. k = 0: a, 1: b. `out` may be `a` or `b` */
export function blendHand(out: HandPose, a: ArrayLike<number>, b: ArrayLike<number>, k: number) {
  const m = ease(0, 1, k);
  for (let i = 0; i < 4; i++) out[i] = a[i] + (b[i] - a[i]) * m;
  for (let f = 0; f < 5; f++) {
    const t = ease(0, 1, (k - LEAD[f]) / SPAN), o = f ? 5 + 4 * f : 4, n = f ? 4 : 5;
    for (let i = o; i < o + n; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  }
  return out;
}

const ALONG = [S, -S, 0], BACK = [S, S, 0], PALMWARD = [-S, -S, 0];
const NONE = new Bone();

/** The bones of one hand under a `hand` bone, and what turns a pose into them. Bind pose: the A-pose of the skeletons, fingers along (±1,-1,0), thumb forward */
export class HandRig {
  readonly side: Side; readonly hand: Bone; readonly palm: number;
  readonly bones: Bone[] = []; readonly inverses: Matrix4[] = [];
  /** what the hand does. Write it, then `apply()` */
  readonly pose: HandPose = new Float32Array(SHAPES.relaxed);
  private k: number; private T: typeof HANDS[Who]; private seat: Bone; private home: [number, number, number]; private m4: Bone; private m5: Bone; private th: Bone[]; private f: Bone[][];
  /** `inverse` = bind matrix of the hand bone (rest rotation identity). `grow` scales the hand for another body. `only` = bones the mesh was given */
  constructor(who: Who, side: Side, hand: Bone, inverse: Matrix4, grow = 1, only?: string[]) {
    const T = this.T = HANDS[who], k = this.k = side === 'L' ? 1 : -1, by = new Map<string, Bone>(), rest = new Map<string, number[]>([['hand', [0, 0, 0]]]);
    this.side = side; this.hand = hand; this.palm = T.palm * grow; by.set('hand', hand);
    for (const [name, parent, x, y, z] of T.bones) {
      if (only && !only.includes(name)) continue;
      const o = new Bone(), p = rest.get(parent)!, c = [x * k * grow, y * grow, z * grow];
      o.name = 'hand.' + name + side; o.position.set(c[0] - p[0], c[1] - p[1], c[2] - p[2]);
      by.get(parent)!.add(o); by.set(name, o); rest.set(name, c);
      this.bones.push(o); this.inverses.push(new Matrix4().makeTranslation(-c[0], -c[1], -c[2]).multiply(inverse));
    }
    const at = (n: string) => by.get(n) ?? NONE; const c = this.seat = at('palm'); this.home = c.position.toArray() as [number, number, number];
    this.m4 = at('meta4'); this.m5 = at('meta5'); this.th = ['thumb0', 'thumb1h', 'thumb1', 'thumb2h', 'thumb2'].map(at);
    this.f = FINGERS.slice(1).map(n => ['0h', '0', '1h', '1', '2h', '2'].map(j => at(n + j))); this.apply();
  }
  bone(name: string) { return this.bones.find(b => b.name === 'hand.' + name + this.side); }
  // turn about a left-hand axis; the right hand is the mirror image
  private turn(b: Bone, ax: ArrayLike<number>, deg: number) { const h = deg * RAD * .5, s = Math.sin(h), k = this.k; b.quaternion.set(ax[0] * s, ax[1] * s * k, ax[2] * s * k, Math.cos(h)); }
  private then(b: Bone, ax: ArrayLike<number>, deg: number) { // b = b * turn
    const h = deg * RAD * .5, s = Math.sin(h), k = this.k, x = ax[0] * s, y = ax[1] * s * k, z = ax[2] * s * k, w = Math.cos(h), q = b.quaternion, a = q.x, c = q.y, d = q.z, e = q.w;
    q.set(e * x + a * w + c * z - d * y, e * y - a * z + c * w + d * x, e * z + a * y - c * x + d * w, e * w - a * x - c * y - d * z);
  }
  /** pose -> bones */
  apply() {
    const { T, pose: p, palm, k, home, th } = this, H = T.hinge;
    this.seat.position.set(home[0] + palm * S * (p[0] + p[2]) * k, home[1] + palm * S * (p[2] - p[0]), home[2] + palm * p[1]);
    this.turn(this.m4, H.ring, p[3] * .6); this.turn(this.m5, H.little, p[3]);
    this.turn(th[0], ALONG, p[4]); this.then(th[0], BACK, p[5]); this.then(th[0], T.roll, p[6]);
    this.turn(th[1], H.thumb, p[7] * .5); this.turn(th[2], H.thumb, p[7]); this.turn(th[3], H.thumb, p[8] * .5); this.turn(th[4], H.thumb, p[8]);
    for (let i = 0; i < 4; i++) {
      const o = 9 + 4 * i, a = H[FINGERS[i + 1]], b = this.f[i];
      this.turn(b[0], PALMWARD, p[o] * .5); this.then(b[0], a, p[o + 1] * .5); this.turn(b[1], PALMWARD, p[o]); this.then(b[1], a, p[o + 1]);
      this.turn(b[2], a, p[o + 2] * .5); this.turn(b[3], a, p[o + 2]); this.turn(b[4], a, p[o + 3] * .5); this.turn(b[5], a, p[o + 3]);
    }
  }
}

/** What the clips ask of a hand: 0 open .. 1 closed. The solver writes it into `fingersA` as 6 + 72 c degrees */
const closed = (q: Quaternion) => clamp01((2 * Math.atan2(Math.abs(q.z), Math.abs(q.w)) / RAD - 6) / 72);

// ── the arm between shoulder and hand
const TW = [.12, .38, .64, .90], SHARE = [.04, .32, .68, .94];
/** Skin does not turn at a joint, it turns along the bone. The forearm takes the hand's turn over its whole length, the upper arm
 *  winds up from the shoulder, elbow and wrist bend over more than one bone. */
class ArmRig {
  readonly bones: Bone[] = []; readonly inverses: Matrix4[] = [];
  private k: number; private u: Quaternion; private f: Quaternion; private h: Quaternion; private by: Record<string, Bone> = {}; private turned = new Float64Array(3); private slip = new Float64Array(3);
  constructor(side: Side, upper: Bone, fore: Bone, hand: Bone, invU: Matrix4, invF: Matrix4, invH: Matrix4, only: string[]) {
    this.k = side === 'L' ? 1 : -1; this.u = upper.quaternion; this.f = fore.quaternion; this.h = hand.quaternion;
    const p = (m: Matrix4) => [-m.elements[12], -m.elements[13], -m.elements[14]], a = p(invU), b = p(invF), c = p(invH), mix = (x: number[], y: number[], t: number) => x.map((v, i) => v + (y[i] - v) * t);
    const all: [string, Bone, number[], number[]][] = [['up0', upper, a, a], ['up1', upper, mix(a, b, .45), a], ['elbowA', upper, b, a], ['elbowB', upper, b, a], ...TW.map((t, i) => ['fore' + i, fore, mix(b, c, t), b] as [string, Bone, number[], number[]]), ['wristH', fore, c, b]];
    for (const [n, parent, at, from] of all) {
      if (!only.includes(n)) continue; const o = new Bone(); o.name = (n === 'wristH' ? 'hand.' : 'arm.') + n + side; o.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]); parent.add(o); this.by[n] = o; this.bones.push(o); this.inverses.push(new Matrix4().makeTranslation(-at[0], -at[1], -at[2]));
    }
  }
  /** turn about the arm's own axis, followed a little past half a turn. Some clips send a hand all the way round its forearm, which no wrist does:
      somewhere the helper that carries half of it must change sides, and it does so in a few steps instead of one */
  private twist(q: Quaternion, i: number) {
    let t = 2 * Math.atan2((q.x * this.k - q.y) * S, q.w); const l = this.turned[i]; t -= Math.PI * 2 * Math.round((t - l) / (Math.PI * 2));
    if (Math.abs(t) > 3.8) { const r = Math.PI * 2 * Math.round(t / (Math.PI * 2)); t -= r; this.slip[i] += r; }
    const s = this.slip[i]; this.slip[i] = Math.abs(s) < .5 ? 0 : s - Math.sign(s) * .5; this.turned[i] = t; return t + this.slip[i];
  }
  private about(b: Bone | undefined, a: number) { if (b) { const s = Math.sin(a * .5) * S; b.quaternion.set(s * this.k, -s, 0, Math.cos(a * .5)); } }
  update() {
    const { by, f, h, k } = this, tu = this.twist(this.u, 0), sum = this.twist(f, 1) + this.twist(h, 2), tf = this.turned[1], th = this.turned[2]; // sum may be on its way round; tf and th are what the bones really have
    this.about(by.up0, -.85 * tu); this.about(by.up1, -.42 * tu);
    for (let i = 0; i < 4; i++) this.about(by[FORE[i]], SHARE[i] * sum - tf);
    if (by.elbowA) { // the bend without the turn, in thirds
      const c = Math.cos(tf * .5), s = -Math.sin(tf * .5) * S, x = s * k, y = -s; let a = f.x * c + f.w * x - f.z * y, b = f.y * c + f.w * y + f.z * x, d = f.z * c + f.x * y - f.y * x, w = f.w * c - f.x * x - f.y * y;
      if (w < 0) { a = -a; b = -b; d = -d; w = -w; } const l = Math.hypot(a, b, d) || 1e-9, g = Math.atan2(l, w), p = Math.sin(g / 3) / l, r = Math.sin(g * 2 / 3) / l;
      by.elbowA.quaternion.set(a * p, b * p, d * p, Math.cos(g / 3)); by.elbowB.quaternion.set(a * r, b * r, d * r, Math.cos(g * 2 / 3));
    }
    const w = by.wristH; if (w) {
      // turn first, then half of the bend
      const t = by.fore3 ? th : (th + this.slip[2]) * .5, c = Math.cos(th * .5), s = -Math.sin(th * .5) * S, x = s * k, y = -s; let a = c * h.x + x * h.w + y * h.z, b = c * h.y + y * h.w - x * h.z, d = c * h.z + x * h.y - y * h.x, e = c * h.w - x * h.x - y * h.y;
      if (e < 0) { a = -a; b = -b; d = -d; e = -e; } const l = Math.hypot(a, b, d) || 1e-9, g = Math.atan2(l, e), p = Math.sin(g * .5) / l; a *= p; b *= p; d *= p; e = Math.cos(g * .5);
      const C = Math.cos(t * .5), Q = Math.sin(t * .5) * S, X = Q * k, Y = -Q; w.quaternion.set(C * a + X * e + Y * d, C * b + Y * e - X * d, C * d + X * b - Y * a, C * e - X * a - Y * b);
    }
  }
}
const FORE = ['fore0', 'fore1', 'fore2', 'fore3'];

interface One { side: Side; hand: Bone; curl: Quaternion; thumb: Quaternion; rig: HandRig; arm: ArmRig; at: Float64Array; near: number; lean: number; along: number; table: GripTable | null; key: Float64Array; ready: boolean }

/** A character's two hands. `update` reads the clip's curl and the thing in the hand, and settles the fingers on it. */
export class Hands {
  readonly who: Who; readonly rig: Record<Side, HandRig>;
  private F = { relaxed: shape('relaxed'), open: shape('open'), fist: shape('fist'), brace: shape('brace') };
  private want = new Float32Array(POSE); private loose = new Float32Array(POSE); private root: Object3D; private st: One[];
  private o = new Float64Array(7); private things: Object3D[] = []; private grips: Record<Side, Record<string, GripTable>> = { L: {}, R: {} }; private kids = -1;
  constructor(who: Who, bones: Bone[], inverses: Matrix4[], only: Record<Side, string[]>) {
    const at = (n: string) => bones.findIndex(b => b.name === n); this.who = who; if (who === 'boss') this.F.relaxed = shape('old'); this.root = bones[0].parent ?? bones[0];
    this.st = (['L', 'R'] as Side[]).map(side => {
      const h = at('hand' + side), f = at('forearm' + side), u = at('upperArm' + side), arm = new ArmRig(side, bones[u], bones[f], bones[h], inverses[u], inverses[f], inverses[h], only[side]);
      return { side, hand: bones[h], curl: bones[at('fingersA' + side)].quaternion, thumb: bones[at('thumb' + side)].quaternion, rig: new HandRig(who, side, bones[h], inverses[h], 1, only[side]), arm, at: new Float64Array(7), near: 0, lean: 0, along: 0, table: null, key: new Float64Array(12).fill(NaN), ready: false };
    });
    this.rig = { L: this.st[0].rig, R: this.st[1].rig };
    for (const k in GRIPS) { const [w, id, s] = k.split('.'); if (w === who) this.grips[s as Side][id] = GRIPS[k]; }
  }
  /** the palette's order: per side what the mesh header lists, arm first */
  *palette(): Generator<[Bone, Matrix4]> { for (const s of this.st) for (const r of [s.arm, s.rig]) for (let i = 0; i < r.bones.length; i++) yield [r.bones[i], r.inverses[i]]; }
  /** where an object is in the body's own space, without touching any world matrix: position 0..2, rotation 3..6 */
  private place(o: Object3D, out: Float64Array) {
    let px = 0, py = 0, pz = 0, x = 0, y = 0, z = 0, w = 1;
    for (let n: Object3D | null = o; n && n !== this.root; n = n.parent) {
      const q = n.quaternion, a = q.x, b = q.y, c = q.z, d = q.w, v = n.position;
      const tx = 2 * (b * pz - c * py), ty = 2 * (c * px - a * pz), tz = 2 * (a * py - b * px);
      const X = px + d * tx + b * tz - c * ty + v.x, Y = py + d * ty + c * tx - a * tz + v.y, Z = pz + d * tz + a * ty - b * tx + v.z; px = X; py = Y; pz = Z;
      const x1 = d * x + a * w + b * z - c * y, y1 = d * y - a * z + b * w + c * x, z1 = d * z + a * y - b * x + c * w; w = d * w - a * x - b * y - c * z; x = x1; y = y1; z = z1;
    }
    out[0] = px; out[1] = py; out[2] = pz; out[3] = x; out[4] = y; out[5] = z; out[6] = w;
  }
  update() {
    // the list of things to hold changes only when something changes hands
    const a = this.st[0], b = this.st[1]; let n = this.scan(this.root, this.scan(b.hand, this.scan(a.hand, 7)));
    if (n !== this.kids) { this.kids = n; this.things.length = 0; this.look(a.hand); this.look(b.hand); this.look(this.root); }
    this.one(a); this.one(b);
  }
  private scan(p: Object3D, n: number) { const c = p.children; for (let i = 0; i < c.length; i++) if (c[i].visible) n = (Math.imul(n, 31) + c[i].id) | 0; return n; }
  private look(p: Object3D) { for (const o of p.children) if (o.visible && (o.name in this.grips.L || o.name in this.grips.R)) this.things.push(o); }
  /** how well this hand sits on a thing, how the handle leans in the palm, and where along it the palm is */
  private meet(st: One, t: Object3D) {
    const g = this.grips[st.side][t.name]; if (!g) return;
    this.place(t, this.o); const o = this.o, h = st.at, P = st.rig.palm, k = st.side === 'L' ? 1 : -1, x = o[3], y = o[4], z = o[5], w = o[6], a = -h[3], b = -h[4], c = -h[5], d = h[6];
    // handle axis and origin, turned into the hand's bind frame and mirrored to the left
    let vx = 2 * (x * y - w * z), vy = 1 - 2 * (x * x + z * z), vz = 2 * (y * z + w * x), tx = 2 * (b * vz - c * vy), ty = 2 * (c * vx - a * vz), tz = 2 * (a * vy - b * vx);
    let ax = (vx + d * tx + b * tz - c * ty) * k, ay = vy + d * ty + c * tx - a * tz, az = vz + d * tz + a * ty - b * tx;
    vx = o[0] - h[0]; vy = o[1] - h[1]; vz = o[2] - h[2]; tx = 2 * (b * vz - c * vy); ty = 2 * (c * vx - a * vz); tz = 2 * (a * vy - b * vx);
    const X = (vx + d * tx + b * tz - c * ty) * k, Y = vy + d * ty + c * tx - a * tz, Z = vz + d * tz + a * ty - b * tx, s = az < 0 ? -1 : 1; ax *= s; ay *= s; az *= s;
    // from the middle of the grip: along the hand, toward the palm side, toward the thumb
    const f = (X - Y) * S - .95 * P, p = -(X + Y) * S - .34 * P, df = (ax - ay) * S, dp = -(ax + ay) * S, u = f * df + p * dp + Z * az, off = Math.hypot(f - u * df, p - u * dp, Z - u * az) / P;
    const e = ease(.95, .22, off) * ease(.03, .30, az + .4 * Math.abs(df)) * (1 - ease(.45, .8, Math.abs(dp)));
    if (e > st.near) { st.near = e; st.lean = Math.atan2(df, Math.max(az, .05)) / RAD; st.along = -u * s; st.table = g; }
  }
  private one(st: One) {
    st.arm.update();
    const { rig, at, key, thumb } = st, k = st.side === 'L' ? 1 : -1, c = closed(st.curl), lift = clamp01((8 + 40 * c - 2 * Math.atan2(Math.abs(thumb.x * k - thumb.y) * S, Math.abs(thumb.w)) / RAD) / 42);
    this.place(st.hand, at); st.near = 0; st.table = null; st.lean = st.along = 0; const T = this.things; for (let i = 0; i < T.length; i++) this.meet(st, T[i]);
    // a palm near the ground that faces it
    const x = at[3], y = at[4], z = at[5], w = at[6], down = st.near > 0 ? 0 : S * ((2 * (x * y + w * z)) * k + 1 - 2 * (x * x + z * z)), low = at[1] - rig.palm * S * (2 * (x * y + w * z) * -k + (1 - 2 * (x * x + z * z))) * .5, brace = down > 0 ? ease(.45, .85, down) * ease(2.0, .9, low / rig.palm) : 0;
    // shadow, mirror and picture share one pose
    let same = st.ready; const now = this.o; now[0] = c; now[1] = lift; now[2] = st.near; now[3] = st.lean; now[4] = st.along; now[5] = brace; now[6] = 0;
    for (let i = 0; i < 6; i++) { if (key[i] !== now[i]) same = false; key[i] = now[i]; } for (let i = 0; i < 7; i++) { if (key[5 + i] !== at[i] && i) same = false; if (i) key[5 + i] = at[i]; } if (same) return;
    const { relaxed, open, fist } = this.F, { want, loose } = this, out = rig.pose;
    if (c < .42) blendHand(loose, open, relaxed, this.who === 'boss' ? (c / .42) ** 1.5 : c / .42); else blendHand(loose, relaxed, fist, (c - .42) / .58);
    if (brace > 0) { const b = this.F.brace; for (let j = 0; j < POSE; j++) loose[j] += (b[j] - loose[j]) * brace; }
    if (st.table) {
      sampleGrip(want, st.table, st.along, st.lean);
      // a thumb the clip lifts leaves the handle, the fingers stay
      if (lift > 0) { want[4] -= 14 * lift; want[5] -= 18 * lift; want[7] *= 1 - .6 * lift; want[8] *= 1 - .6 * lift; }
      blendHand(want, loose, want, clamp01((c - .10) / .72) * st.near);
    } else want.set(loose);
    // a different thing, or none: fingers travel, they do not jump
    if (st.ready) for (let j = 0; j < POSE; j++) { const lim = j < 3 ? .035 : 12, d = want[j] - out[j]; out[j] += d > lim ? lim : d < -lim ? -lim : d; } else out.set(want);
    if (st.ready) for (let j = 0; j < POSE; j++) if (Math.abs(out[j] - want[j]) > .001) { key[0] = NaN; break; }
    st.ready = true; rig.apply();
  }
}

/** Give a skinned character its hands: bones go to the end of the palette in the order the mesh was written, and settle before the first one is drawn */
export function addHands(who: Who, only: Record<Side, string[]>, bones: Bone[], inverses: Matrix4[]) {
  const hands = new Hands(who, bones, inverses, only);
  for (const [b, i] of hands.palette()) { bones.push(b); inverses.push(i); }
  class HandDriver extends Object3D { override updateMatrixWorld() { hands.update(); } }
  const d = new HandDriver(), root = bones[0]; d.name = 'hands'; d.userData.hands = hands; root.add(d); root.children.pop(); root.children.unshift(d);
  return hands;
}
