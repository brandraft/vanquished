import { ShaftGuide } from './clips/boss/clearance.ts';
// Pose channels -> bones. Spine FK, clavicles, two-bone arms with automatic elbow comfort and wrist relief, two-bone legs with heel/toe roll,
// whole-body tumble with ground contact. Works in root space; no allocation.
import { hypot2, hypot3, type F, DEG, add, clamp, copy, cross, damp, dot, len, lerp, mad, norm, perp, qaxis, qbasis, qconj, qlerp, qmul, qnorm, qrot, qypr, quat, qweapon, set3, smooth, sub, vec, wrap } from './math.ts';
import { C, type Pose } from './pose.ts';
import { BOSS_SKELETON, PLAYER_SKELETON, WEAPONS, type SkeletonDef } from './skeleton.ts';

const distance = (a: F, b: F) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const X = vec(1, 0, 0), Y = vec(0, 1, 0), Z = vec(0, 0, 1);
/** additive layer (springs) the actor hands to the solver, radians / units */
export interface Extra { thumbLift?: number; sip: number; torso: F; head: F; hipsY: number; armLag: F; lookYaw: number; lookPitch: number; lookW: number; /** how fast elbows may re-orient this step, 1 = instantly */ k: number }
export const newExtra = (): Extra => ({ sip: 0, torso: vec(), head: vec(), hipsY: 0, armLag: vec(), lookYaw: 0, lookPitch: 0, lookW: 0, k: 1 });

interface Limb { a: number; b: number; c: number; d1: F; d2: F; la: number; lb: number; q1: F; q2: F }

export class Solver {
  readonly u: number; readonly P: F[]; readonly Q: F[]; readonly rest: F[]; readonly parent: number[]; readonly I: Record<string, number> = {};
  /** weapon main grip in root space: position + orientation (after hand limits), and the off hand's item */
  readonly gripP = [vec(), vec()]; readonly gripQ = [quat(), quat()];
  /** rotation from hand bone to held item, and grip centre in hand space. index 0 = L, 1 = R */
  private flatHands: F[] = [];
  readonly G: F[]; readonly GS = quat(); readonly palm: F[];
  // A circular grip is free to roll inside the glove. The yard has its
  // own orientation, independent of both wrists. Swivels come from the bake.
  pole = false;
  guide = new ShaftGuide();
  // Do not change a loaded boot pivot when the arms finish a link.
  carryPlant = false;
  /** set by the actor: does the left hand hold a shield (different grip mapping) */
  shield = false; offGrip = -0.24;
  /** 0..1: the arms come from a recording and need no smoothing against flips */ quick = 0;
  readonly maxWrist = 62 * DEG;
  private arm: Limb[]; private leg: Limb[]; private sho: F[]; private hip: F[]; private radius: number[]; private legLen: number; private standY: number;
  readonly def: SkeletonDef;
  constructor(def: SkeletonDef) {
    this.def = def; this.u = def.name === 'boss' ? 1.88 : 1;
    const id = this.I; def.bones.forEach((b, i) => id[b.name] = i);
    this.P = def.bones.map(b => vec(...b.rest)); this.Q = def.bones.map(() => quat()); this.rest = def.bones.map(b => vec(...b.rest)); this.parent = def.bones.map(b => (b.parent ? id[b.parent] : -1));
    const limb = (A: string, B: string, Cc: string, side: F): Limb => {
      const a = id[A], b = id[B], c = id[Cc], d1 = sub(vec(), this.rest[b], this.rest[a]), d2 = sub(vec(), this.rest[c], this.rest[b]), la = len(d1), lb = len(d2);
      norm(d1, d1); norm(d2, d2);
      const inv = (d: F) => { const n = perp(vec(), side, d, side), x = cross(vec(), d, n), q = qbasis(quat(), d, n, x); return qconj(quat(), q); };
      return { a, b, c, d1, d2, la, lb, q1: inv(d1), q2: inv(d2) };
    };
    this.previous = def.bones.map(() => quat());
    this.redirected = new Uint8Array(def.bones.length);
    this.arm = ['L', 'R'].map(s => limb('upperArm' + s, 'forearm' + s, 'hand' + s, Z));
    this.leg = ['L', 'R'].map(s => limb('thigh' + s, 'shin' + s, 'foot' + s, Z));
    this.sho = ['L', 'R'].map(s => sub(vec(), this.rest[id['upperArm' + s]], this.rest[id['clavicle' + s]]));
    this.hip = ['L', 'R'].map(s => sub(vec(), this.rest[id['thigh' + s]], this.rest[id.hips]));
    const palmLen = len(sub(vec(), this.rest[id.fingersAR], this.rest[id.handR]));
    this.G = []; this.palm = [];
    for (const k of [1, -1]) {
      const f = norm(vec(), vec(k, -1, 0)), pn = norm(vec(), vec(-k, -1, 0));
      // Remap the glove's diagonal finger ray to forward and the back
      // of the hand to up. Spread the fingers slightly away from the head.
      const r = Math.SQRT1_2;
      const flat = qbasis(quat(), vec(0, k*r, k*r), vec(0, r, -r), vec(-k, 0, 0));
      this.flatHands.push(qmul(flat, qypr(quat(), k * 14 * DEG, 0, 0), flat));
      this.G.push(qbasis(quat(), cross(vec(), Z, f), Z, f));
      this.palm.push(add(vec(), mad(vec(), vec(), f, palmLen * 0.95), mad(vec(), vec(), pn, palmLen * 0.34)));
    }
    { const f = norm(vec(), vec(1, -1, 0)), back = norm(vec(), vec(1, 1, 0)); qbasis(this.GS, mad(vec(), vec(), f, -1), Z, back); }
    const R: Record<string, number> = { head: 0.125, neck: 0.08, chest: 0.13, spine2: 0.13, spine1: 0.12, hips: 0.13, upperArm: 0.065, forearm: 0.05, hand: 0.045, fingersA: 0.03, thigh: 0.08, shin: 0.06, foot: 0.055, toe: 0.028 };
    this.radius = def.bones.map(b => (R[b.name.replace(/[LR]$/, '')] ?? 0) * this.u);
    this.standY = this.rest[id.hips][1]; this.legLen = this.leg[0].la + this.leg[0].lb;
  }

  // A new life has no previous pose to constrain an elbow, a toe or a
  // winding wrist. Keep the skeleton and the buffers shared with the renderer.
  reset() {
    this.guide.clear();
    this.like = null;
    this.pole = this.shield = this.carryPlant = false;
    this.ek = 1;
    this.redirected.fill(0);
    for (let i = 0; i < this.Q.length; i++) {
      copy(this.P[i], this.rest[i]);
      const q = this.Q[i];
      q[0] = q[1] = q[2] = 0; q[3] = 1;
      copy(this.previous[i], q);
    }
    for (let i = 0; i < 2; i++) {
      this.twist[i] = this.relief[i] = this.roll[i] = this.pitch[i] = this.toeCurl[i] = 0;
      set3(this.lastFore[i], 0, -1, 0);
      set3(this.elbow[i], i ? -1 : 1, -1, 0);
      set3(this.knee[i], 0, 0, 1);
      this.gripP[i].fill(0); copy(this.gripQ[i], this.Q[0]);
    }
  }

  /** take over everything the other solver remembers of the last tick: the next solve here is the next solve there */
  mimic(S: Solver) {
    this.shield = S.shield; this.offGrip = S.offGrip; this.quick = S.quick; this.ek = S.ek; this.like = null; for (let i = 1; i < this.previous.length; i++) copy(this.previous[i], S.previous[i]);
    for (let i = 0; i < 2; i++) { this.twist[i] = S.twist[i]; this.relief[i] = S.relief[i]; this.roll[i] = S.roll[i]; this.pitch[i] = S.pitch[i]; this.toeCurl[i] = S.toeCurl[i]; copy(this.lastFore[i], S.lastFore[i]); copy(this.elbow[i], S.elbow[i]); copy(this.knee[i], S.knee[i]); }
  }
  private t = Array.from({ length: 14 }, () => vec()); private tq = Array.from({ length: 8 }, () => quat());
  private shaft = vec();
  private previous: F[];
  private previousToLocal = quat();
  // Keep the palm on the hilt during a rapid change of wrist orientation.
  // Constrain the wrist before subtracting its offset from the grip target.
  private turnHand(id: number, to: F) {
    const from = this.tq[6];
    qmul(from, this.previousToLocal, this.previous[id]);
    const d = dot(from, to) + from[3] * to[3];
    const max = this.ek === 0 ? 0 : 28 * DEG / 2;
    if (Math.abs(d) >= Math.cos(max)) return;
    const scale = (d < 0 ? -1 : 1) * Math.sin(max) / Math.sqrt(1 - d*d);
    const old = Math.cos(max) - d * scale;
    for (let j = 0; j < 4; j++) to[j] = old * from[j] + scale * to[j];
    qnorm(to, to);
  }
  private redirected: Uint8Array;


  /** two-bone chain; writes Q of both bones and P of mid and end. pole = side the joint points to. */
  /** how far a knee closes: hip to ankle as a share of the leg; a man who rolls sits on his heel */ private fold = 0.32;
  /** a man thrown forward with bent legs: the knee goes out to the side, round the line from hip to ankle, and not into the ground */
  private out = [vec(), vec()]; private overMud(L: Limb, hip: F, ank: F, pole: F, m: F) {
    const x = ank[0] - hip[0], y = ank[1] - hip[1], z = ank[2] - hip[2], d = Math.max(1e-4, Math.sqrt(x * x + y * y + z * z)), ux = x / d, uy = y / d, uz = z / d, along = clamp((L.la ** 2 - L.lb ** 2 + d * d) / (2 * d), -L.la, L.la), r = Math.sqrt(Math.max(0, L.la ** 2 - along * along)), s = Math.sqrt(Math.max(0, 1 - uy * uy)); if (r < 0.01 || s < 0.05) return;
    const o = pole[0] * ux + pole[1] * uy + pole[2] * uz; let px = pole[0] - o * ux, py = pole[1] - o * uy, pz = pole[2] - o * uz; const l = Math.max(1e-5, Math.sqrt(px * px + py * py + pz * pz)); px /= l; py /= l; pz /= l;
    const want = 0.062 - (hip[1] + uy * along); if (py * r >= want) { set3(m, 0, 0, 0); return; }
    const ax = -uy * ux / s, ay = s, az = -uy * uz / s, c0 = px * ax + py * ay + pz * az; let bx = px - c0 * ax, by = py - c0 * ay, bz = pz - c0 * az; const b = Math.max(1e-5, Math.sqrt(bx * bx + by * by + bz * bz)), c = Math.min(1, want / r / s), q = Math.sqrt(1 - c * c) / b * (bx * m[0] + by * m[1] + bz * m[2] < 0 ? -1 : 1); /* the side he fell to stays the side */ set3(m, bx * Math.sign(q || 1), by * Math.sign(q || 1), bz * Math.sign(q || 1)); bx *= q; by *= q; bz *= q;
    pole[0] = ax * c + bx; pole[1] = ay * c + by; pole[2] = az * c + bz;
  }
  private two(L: Limb, from: F, target: F, pole: F, inward: number, soft: number) {
    const [dir, p, e, u, n, x] = this.t, q = this.tq[7], full = L.la + L.lb;
    sub(dir, target, from); let d = len(dir); norm(dir, dir);
    const s = soft * full, m = 0.9985 * full; if (d > s) d = s + (m - s) * (1 - Math.exp(-(d - s) / (m - s)));
    d = Math.max(d, (inward < 0 ? this.fold : 0.32) * full);
    perp(p, pole, dir, Y);
    const ca = clamp((L.la * L.la + d * d - L.lb * L.lb) / (2 * L.la * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
    if (inward < 0 && this.u > 1) this.constrainHip(dir, p, ca, sa, L === this.leg[0] ? 1 : -1);
    mad(e, from, dir, L.la * ca); mad(e, e, p, L.la * sa); copy(this.P[L.b], e);
    mad(this.P[L.c], from, dir, d);
    sub(u, e, from); norm(u, u); set3(n, dir[0] * sa - p[0] * ca, dir[1] * sa - p[1] * ca, dir[2] * sa - p[2] * ca); if (inward < 0) set3(n, -n[0], -n[1], -n[2]);
    cross(x, u, n); qbasis(q, u, n, x); qmul(this.Q[L.a], q, L.q1);
    sub(u, this.P[L.c], e); norm(u, u); // forearm: bend direction in the same plane
    cross(x, dir, p); cross(n, x, u); if (inward > 0) set3(n, -n[0], -n[1], -n[2]);
    cross(x, u, n); qbasis(q, u, n, x); qmul(this.Q[L.b], q, L.q2);
  }

  // With fixed ankle and hip, all valid knees lie on one circle.
  // Work in the pelvis. Transport the neutral fold (-Z) from a hanging
  // thigh to the actual one by the shortest rotation. The two components
  // of the shin in that frame are linear in the knee pole (up to scale).
  // Intersect the circle with the desired swivel plane to cap the twist
  // exactly, keeping both bone lengths and the sole's world contact.
  private constrainHip(dir: F, pole: F, c: number, s: number, side: number) {
    const hip = this.Q[this.I.hips], inv = this.tq[7], d = this.t[2], p = this.t[3];
    qconj(inv, hip); qrot(d, inv, dir); qrot(p, inv, pole);
    const k = c - d[1], h = s - p[1];
    const turn = Math.atan2(d[0]*h - p[0]*k, p[2]*k - d[2]*h) * side;
    const stop = turn > 0 ? 40 * DEG : 45 * DEG;
    const excess = Math.abs(turn) - stop + 6 * DEG;
    if (excess <= 0) return;
    const angle = Math.sign(turn) * side * (stop - 6 * DEG * Math.exp(-excess / (6 * DEG)));
    const nx = Math.cos(angle), nz = Math.sin(angle), dn = nx*d[0] + nz*d[2];
    // Project the plane normal into the knee circle. Pick the forward
    // intersection, i.e. the one folding the shin back, never forward.
    const m = this.t[4], e = this.t[5];
    set3(m, k*nx - c*dn*d[0], dn - c*dn*d[1], k*nz - c*dn*d[2]);
    const r = len(m);
    if (r < 1e-7) return;
    const a = clamp(s*dn/r, -1, 1), b = Math.sqrt(1 - a*a);
    cross(e, d, m);
    for (let j = 0; j < 3; j++) p[j] = (a*m[j] + b*e[j])/r;
    qrot(pole, hip, p);
  }

  /** hand orientation for a wanted item orientation, with the handle allowed to sit diagonally in the palm */
  private handRot(side: number, item: F, G: F, fore: F, out: F) {
    const g = this.tq[6], loc = this.t[6], k = side ? -1 : 1; qconj(g, G);
    if (this.pole) {
      qrot(this.shaft, item, Y);
      qweapon(out, this.shaft, fore);
      qmul(out, out, g);
    } else qmul(out, item, g);
    qconj(g, out); qrot(loc, g, fore); // forearm direction in hand space; fingers = (k,-1,0)/√2, thumb = +Z, back = (k,1,0)/√2
    const al = (loc[0] * k - loc[1]) * Math.SQRT1_2, th = loc[2], r = hypot2(al, th) || 1;
    const phi = 52 * DEG * (th / r) * smooth(0.05, 0.5, r); // rotate the fingers toward the forearm about the palm axis
    const pn = this.t[7]; set3(pn, -k * Math.SQRT1_2, -Math.SQRT1_2, 0); // F -> thumb is a rotation about  F x Z
    set3(loc, -Math.SQRT1_2, -k * Math.SQRT1_2, 0); // F x Z = (-1/√2... , for F=(k,-1,0)/√2) => (-1,-k,0)/√2
    qaxis(g, loc, phi); qmul(out, out, g); return out;
  }

  private armSolve(p: Pose, side: number, S0: F, sip = 0, thumbLift = 0) {
    const { I, P, Q } = this, L = this.arm[side], k = side ? -1 : 1, full = L.la + L.lb, u = this.u;
    const cl = side ? I.clavicleR : I.clavicleL, chest = I.chest, W = this.t[8], tl = this.t[9], pole = this.t[10], sh = P[L.a], wrist = this.t[11], tmp = this.t[12], hq = Q[L.c];
    const plant = clamp(p[side ? C.palmR : C.palmL], 0, 1);
    // Slow the guiding palm before it seats. A linear grip weight
    // clipped to one stopped the wrist in a single frame.
    const a = clamp(p[C.attach] / .956, 0, 1);
    const att = side ? 0 : this.pole ? a + a*a*(1-a) : p[C.attach];
    const free = p[side ? C.mainFree : C.offFree], item = this.tq[2], G = !side && this.shield ? this.GS : this.G[side];
    // target grip centre
    const at = side ? C.main : C.off, rootSpace = p[side ? C.mainRoot : C.offRoot];
    set3(W, p[at] * u, p[at + 1] * u, p[at + 2] * u); mad(W, W, S0, 1 - rootSpace);
    const qa = side ? C.mainQ : C.offQ; item[0] = p[qa]; item[1] = p[qa + 1]; item[2] = p[qa + 2]; item[3] = p[qa + 3];
    // The neck is 8 cm above the grip. Target the opening in the visor
    // after the head has followed the gaze, breath and stride.
    if (sip > 0) {
      qrot(tmp, Q[I.head], set3(tmp, 0, -0.054, 0.125));
      add(tmp, tmp, P[I.head]);
      qrot(tl, item, set3(tl, 0, 0.08, 0));
      for (let j = 0; j < 3; j++) W[j] = lerp(W[j], tmp[j] - tl[j], sip);
    }
    if (att > 0) { // left hand on the weapon as it really ended up
      set3(tmp, 0, this.offGrip + p[C.offSlide] * u, 0); qrot(tmp, this.gripQ[1], tmp); add(tmp, tmp, this.gripP[1]);
      set3(W, lerp(W[0], tmp[0], att), lerp(W[1], tmp[1], att), lerp(W[2], tmp[2], att)); qlerp(item, item, this.gripQ[1], att);
    }
    const Gm = this.tq[3]; copy(Gm, G); if (!side && att > 0 && this.shield) qlerp(Gm, G, this.G[0], att);
    // clavicle: protract / raise with reach
    const cr = this.sho[side]; qconj(this.tq[0], Q[chest]);
    qrot(tmp, Q[chest], cr); add(tmp, tmp, P[cl]); sub(tl, W, tmp); qrot(tl, this.tq[0], tl); set3(tl, tl[0] / full, tl[1] / full, tl[2] / full);
    const cross_ = Math.max(0, -tl[0] * k), prot = 24 * DEG * smooth(0.25, 1.1, tl[2]) - 16 * DEG * smooth(0.1, 0.9, -tl[2]) + 16 * DEG * smooth(0.1, 0.8, cross_);
    const raise = 30 * DEG * smooth(0.1, 1.0, tl[1]) - 4 * DEG * smooth(0.5, 1, -tl[1]) + p[side ? C.shrugR : C.shrugL];
    qypr(this.tq[1], -k * (prot + (p[side ? C.protR : C.protL] || 0)), 0, k * raise); qmul(Q[cl], Q[chest], this.tq[1]); qrot(sh, Q[cl], cr); add(sh, sh, P[cl]);
    // elbow pole in chest space
    sub(tl, W, sh); qrot(tl, this.tq[0], tl); set3(tl, tl[0] / full, tl[1] / full, tl[2] / full);
    const hi = smooth(-0.15, 0.85, tl[1]), ac = smooth(0, 0.7, -tl[0] * k), back = smooth(0.05, 0.6, -tl[2]);
    set3(pole, k * lerp(lerp(0.5, 0.85, ac), 0.95, hi), lerp(lerp(-1, -0.6, ac), -0.15, hi), lerp(-0.35, 0.45, hi) - 0.7 * back * (1 - hi));
    qrot(pole, Q[chest], pole);
    const dirW = this.t[13], fore = tmp; sub(dirW, W, sh); norm(dirW, dirW); const along = dot(pole, dirW) / (len(pole) || 1), sure = lerp(0.12, 1, smooth(0.12, 0.6, Math.sqrt(Math.max(0, 1 - along * along)))); perp(pole, pole, dirW, Y); // arm nearly in line with where the elbow wants to go: no reason to hurry it round
    const user = p[side ? C.elbowR : C.elbowL], palm = this.palm[side], q = this.tq[4], q2 = this.tq[5];
    // choose the most comfortable swivel (softmin over candidates)
    // Prefer a swivel that keeps the forearm clear of the shaft. Ignore the free arm.
    const avoid = u > 1 ? (side ? 1 - free : att) : 0;
    if (avoid) qrot(this.shaft, item, Y);
    let sum = 0, ang = 0;
    if (free < 0.99 && !this.pole) for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 24 * DEG; qaxis(q, dirW, k * (a + user)); qrot(wrist, q, pole); const pv = this.t[2]; copy(pv, wrist);
      const po = this.sv; copy(po, pv);
      this.two(L, sh, W, po, 1, 0.93); sub(fore, P[L.c], P[L.b]); norm(fore, fore);
      this.handRot(side, item, Gm, fore, hq); qconj(q, Q[L.b]); qmul(q2, q, hq); // hand relative to forearm
      const F_ = this.t[3]; set3(F_, k * Math.SQRT1_2, -Math.SQRT1_2, 0); qrot(wrist, q2, F_);
      const bend = Math.acos(clamp(dot(wrist, F_), -1, 1)), tw = Math.abs(wrap(2 * Math.atan2(q2[0] * F_[0] + q2[1] * F_[1] + q2[2] * F_[2], q2[3])));
      let cost = (bend / (50 * DEG)) ** 2 + (Math.max(0, tw - 50 * DEG) / (45 * DEG)) ** 2 + (a / (60 * DEG)) ** 2 * 0.8;
      if (avoid) {
        const parallel = dot(fore, this.shaft);
        cost += 5 * avoid * smooth(0.67, 0.98, parallel * parallel);
      }
      const w = Math.exp(-cost / 0.6) + 1e-9; sum += w; ang += w * a;
    }
    qaxis(q, dirW, k * (user + (sum ? ang / sum * (1 - free) : 0))); qrot(this.sv, q, pole);
    if (this.pole) {
      this.two(L, sh, W, this.sv, 1, 0.93);
    }
    { const m = this.elbow[side], dc = this.t[5]; qrot(dc, this.tq[0], dirW); if (this.ek < 1) { const al = dot(m, dc); mad(m, m, dc, -al); if (len(m) < 0.02) copy(m, this.sv); norm(m, m); } qrot(tl, this.tq[0], this.sv); // elbow direction lives in chest space and moves continuously, so it never flips
      if (this.ek < 1) { const e = this.pole ? Math.min(1, this.ek * 2.8) : this.quick ? lerp(this.ek * sure, Math.min(1, this.ek * 2.8), this.quick) : this.ek * sure; set3(m, m[0] + (tl[0] - m[0]) * e, m[1] + (tl[1] - m[1]) * e, m[2] + (tl[2] - m[2]) * e); if (len(m) < 0.05) copy(m, tl); else norm(m, m); } else copy(m, tl);
      qrot(this.sv, Q[chest], m); }
    copy(wrist, W); sub(fore, W, P[L.b]); norm(fore, fore); if (free > 0 && this.ek < 1) { qrot(tl, Q[chest], this.lastFore[side]); mad(fore, set3(this.t[5], fore[0] * (1 - free * 0.8), fore[1] * (1 - free * 0.8), fore[2] * (1 - free * 0.8)), tl, free * 0.8); norm(fore, fore); }
    for (let it = 0; it < 3; it++) {
      if (free < 1) this.handRot(side, item, Gm, fore, hq);
      if (free > 0) { // relaxed hand continues the forearm
        qypr(q, 0, 0, -k * 10 * DEG); qmul(q, Q[L.b], q); if (free < 1) qlerp(hq, hq, q, free); else copy(hq, q);
      }
      // limit wrist bend relative to the forearm; the weapon keeps its authored direction
      if (it) { const F_ = this.t[3], f2 = this.t[4], ax = this.t[5]; set3(F_, k * Math.SQRT1_2, -Math.SQRT1_2, 0); qrot(f2, hq, F_); const b = Math.acos(clamp(dot(f2, fore), -1, 1));
        const lim = this.maxWrist; if (b > lim * 0.7) { cross(ax, f2, fore); if (len(ax) > 1e-4) { norm(ax, ax); const nb = lim * 0.7 + lim * 0.3 * (1 - Math.exp(-(b - lim * 0.7) / (lim * 0.3))); qaxis(q, ax, b - nb); qmul(hq, q, hq); } } }
      if (plant) qlerp(hq, hq, this.flatHands[side], plant);
      if (it === 2 && this.ek < 1) this.turnHand(L.c, hq);
      qrot(wrist, hq, palm); sub(wrist, W, wrist);
      this.two(L, sh, wrist, this.sv, 1, 0.93); sub(fore, P[L.c], P[L.b]); norm(fore, fore);
    }
    qconj(this.tq[7], Q[chest]); qrot(this.lastFore[side], this.tq[7], fore);
    // Distribute twist only after following the hand across the ±π cut.
    // Keep the winding until the hand is well past the seam. Then bleed
    // off the extra turn over the recovery without moving the grip.
    const axis = set3(this.t[3], k * Math.SQRT1_2, -Math.SQRT1_2, 0);
    qconj(q, Q[L.b]); qmul(q2, q, hq);
    const raw = 2 * Math.atan2(dot(q2, axis), q2[3]), old = this.twist[side];
    let angle = this.ek === 1 ? wrap(raw) : old + wrap(raw - old);
    if (Math.abs(angle) > 1.28 * Math.PI) {
      const neutral = wrap(angle);
      this.relief[side] += (angle - neutral) * 0.55;
      angle = neutral;
    }
    this.twist[side] = angle;
    const rest = this.relief[side];
    this.relief[side] = this.ek === 1 ? 0 : rest - clamp(rest * 0.16, -0.135, 0.135) * this.ek / 0.32;
    const want = clamp(angle * 0.55 + this.relief[side], -1.95, 1.95);
    const turn = this.ek === 1 ? want : this.roll[side] + clamp(want - this.roll[side], -this.ek, this.ek);
    this.roll[side] = turn;
    qaxis(q, axis, turn); qmul(Q[L.b], Q[L.b], q);
    // what the hand holds
    const gp = this.gripP[side], gq = this.gripQ[side]; qrot(gp, hq, palm); add(gp, gp, P[L.c]);
    qmul(q, hq, Gm); if (free > 0) qlerp(gq, item, q, free); else copy(gq, item);
    if (side) { set3(tmp, 0, -p[C.slide] * u, 0); qrot(tmp, gq, tmp); add(gp, gp, tmp); }
    // fingers
    const cu = p[side ? C.curlR : C.curlL], ax = this.t[3]; set3(ax, 0, 0, -k);
    const fa = side ? I.fingersAR : I.fingersAL, fb = side ? I.fingersBR : I.fingersBL, thb = side ? I.thumbR : I.thumbL;
    this.child(fa); qaxis(q, ax, (6 + 72 * cu) * DEG); qmul(Q[fa], hq, q); this.child(fb); qaxis(q, ax, (10 + 88 * cu) * DEG); qmul(Q[fb], Q[fa], q);
    this.child(thb); set3(ax, k * Math.SQRT1_2, -Math.SQRT1_2, 0); qaxis(q, ax, -k * -(8 + 40 * cu - thumbLift) * DEG); qmul(Q[thb], hq, q);
  }
  private twist = [0, 0];
  private relief = [0, 0];
  private roll = [0, 0];
  readonly pitch = [0, 0];
  private toeCurl = [0, 0];
  /** a solver that only looks ahead borrows the knees of the one it looks ahead for */ like: Solver | null = null;
  private sv = vec(); private lastFore = [vec(0, -1, 0), vec(0, -1, 0)]; private elbow = [vec(1, -1, 0), vec(-1, -1, 0)]; private ek = 1; private knee = [vec(0, 0, 1), vec(0, 0, 1)];
  private child(i: number) { const p = this.parent[i], o = this.P[i]; sub(o, this.rest[i], this.rest[p]); qrot(o, this.Q[p], o); add(o, o, this.P[p]); }

  // Rotate about the ball (heel up) or the heel (toes up).
  private placeFoot(p: Pose, a: number, foot: number, toe: number, pitch: number) {
    const { u, Q } = this, rf = this.rest[foot], rt = this.rest[toe], ank = this.t[8], piv = this.t[9], q = this.tq[0], qy = this.tq[1];
    if (pitch >= 0) set3(piv, rt[0] - rf[0], this.pole || this.carryPlant ? rt[1] : 0, rt[2] - rf[2]); else set3(piv, 0, 0, -0.045 * u);
    set3(ank, 0, rf[1], 0); sub(ank, ank, piv); qypr(q, 0, pitch, (foot === this.leg[1].c ? -(p[C.rollR] || 0) : p[C.rollL] || 0)); qrot(ank, q, ank); add(ank, ank, piv);
    qypr(qy, p[a + 3], 0, 0); qrot(ank, qy, ank); ank[0] += p[a] * u; ank[2] += p[a + 1] * u; ank[1] += (p[C.ground] < 0 ? p[a + 2] : Math.max(0, p[a + 2])) * u; /* before a body turns over, its boot may well be lower than the ground */ qmul(Q[foot], qy, q);
    // The raised heel rocks onto the round toe cap, behind its front seam.
    if (this.def.name === 'player') ank[1] += 0.011 * smooth(0.24, 0.80, pitch);
  }
  // A boot rolled onto the toe and a knee on the mud pin both ends
  // of the shin. Intersect the shin sphere with the ground, then
  // carry the pelvis on the thigh. On the second landing the hips
  // come level, so both legs give the same height.
  private kneecap(side: number, ank: F) {
    const knee = this.t[11], x = side ? -.37 : .37, y = .208;
    const dz = Math.sqrt(Math.max(0, this.leg[side].lb**2 - (ank[1]-y)**2 - (ank[0]-x)**2));
    return set3(knee, x, y, ank[2] + dz);
  }
  private bearWeight(p: Pose) {
    const { I, P, Q, u } = this, h = I.hips, L = this.leg[1], hip = this.t[12];
    this.placeFoot(p, C.footR, L.c, I.toeR, p[C.footR + 4]);
    const K = this.kneecap(1, this.t[8]);
    qrot(hip, Q[h], this.hip[1]);
    const d = Math.sqrt(Math.max(0, L.la**2 - (P[h][0]+hip[0]-K[0])**2 - (P[h][2]+hip[2]-K[2])**2));
    const dy = K[1] + d - hip[1] - P[h][1];
    P[h][1] += clamp(dy,-.12*u,.12*u)*smooth(.89,1,p[C.kneelR]);
  }
  private legSolve(p: Pose, side: number) {
    const { I, P, Q, u } = this, L = this.leg[side], k = side ? -1 : 1, a = side ? C.footR : C.footL, foot = L.c, toe = side ? I.toeR : I.toeL;
    qrot(P[L.a], Q[I.hips], this.hip[side]); add(P[L.a], P[L.a], P[I.hips]);
    const lift = Math.max(0, p[a + 2]) * u, yaw = p[a + 3], ank = this.t[8], pole = this.t[10], q = this.tq[0];
    let pitch = p[a + 4];
    this.placeFoot(p, a, foot, toe, pitch);
    const hip = P[L.a];
    // Only a loaded trailing boot can help extend the leg. Taper
    // assistance out as the foot leaves the ground. The authored heel
    // remains in charge of a deep crouch or a toe pivot.
    const behind = (hip[0] - ank[0]) * Math.sin(yaw) + (hip[2] - ank[2]) * Math.cos(yaw);
    const load = (1 - smooth(0.014 * u, 0.090 * u, lift)) * (p[C.ground] < 0 ? 1 - smooth(0.02, 0.35, Math.abs(p[C.tumble])) : 1); // a man on his back has no loaded boot
    const assist = load * smooth(-0.015 * u, 0.16 * u, behind) * smooth(-0.13, 0.04, pitch);
    const reach = distance(ank, hip) / this.legLen;
    const taut = this.def.name === 'player' ? 0.996 : 0.971;
    if (assist > 0 && reach > taut && pitch < 48 * DEG) {
      const room = 48 * DEG - pitch;
      pitch += assist * room * (1 - Math.exp(-6.5 * (reach - taut) / room));
    }
    if (this.ek < 1) {
      const step = lerp(21, 9, load) * DEG * this.ek / 0.32;
      pitch = this.pitch[side] + clamp(pitch - this.pitch[side], -step, step);
    }
    this.pitch[side] = pitch;
    this.placeFoot(p, a, foot, toe, pitch);
    const hy = Math.atan2(2 * (Q[I.hips][0] * Q[I.hips][2] + Q[I.hips][3] * Q[I.hips][1]), 1 - 2 * (Q[I.hips][0] ** 2 + Q[I.hips][1] ** 2));
    const ky = hy + wrap(yaw - hy) * 0.6 + k * (6 * DEG) + k * p[side ? C.kneeR : C.kneeL];
    const up = 0.25 + (p[side ? C.raiseR : C.raiseL] || 0); set3(pole, Math.sin(ky), up, Math.cos(ky)); copy(this.sv, pole);
    { const m = this.knee[side], c = Math.cos(hy), sn = Math.sin(hy), px = pole[0] * c - pole[2] * sn, pz = pole[0] * sn + pole[2] * c; // knees, like elbows, never flip: their direction moves continuously in the hips' space
      const L2 = this.like, ek = L2 ? L2.ek : this.ek; if (L2) copy(m, L2.knee[side]); if (ek < 1) { const e = ek * 0.6; m[0] += (px - m[0]) * e; m[2] += (pz - m[2]) * e; const l = hypot2(m[0], m[2]); if (l < 0.05) { m[0] = px; m[2] = pz; } else { m[0] /= l; m[2] /= l; } } else { m[0] = px; m[2] = pz; }
      set3(this.sv, m[0] * c + m[2] * sn, up, -m[0] * sn + m[2] * c); }
    const kneel = clamp(p[side ? C.kneelR : C.kneelL], 0, 1);
    if (kneel && this.def.name === 'boss') {
      sub(pole, this.kneecap(side, ank), hip);
      norm(pole, pole);
      for (let j = 0; j < 3; j++) this.sv[j] = lerp(this.sv[j], pole[j], kneel);
    } else if (kneel) {
      // With the knee under load, solve the two horizontal distances
      // from the thigh socket to the knee and from knee to ankle. This
      // avoids trying to drive a prone shin with the standing knee pole.
      const y = 0.086 * u, x = (hip[0] + ank[0]) * 0.5 + k * 0.012 * u;
      const z = hip[2] - Math.sqrt(Math.max(0, L.la**2 - (y-hip[1])**2 - (x-hip[0])**2));
      const heel = z - Math.sqrt(Math.max(0, L.lb**2 - (y-ank[1])**2 - (x-ank[0])**2));
      ank[2] = lerp(ank[2], heel, kneel * (side ? 1 - p[C.toeBraceR] : 1) * (1 - smooth(0.375, 0.435, (hip[1] - y) / u)));
      norm(pole, set3(pole, k * 0.021 * u, ank[2] - hip[2], hip[1] - ank[1]));
      for (let j = 0; j < 3; j++) this.sv[j] = lerp(this.sv[j], pole[j], kneel);
    }
    if (this.pole && this.ek < 1 && !kneel && !p[C.ground] && lift < .16) {
      // Either leg can run out of reach when the tracked target has
      // moved or the leading boot planted wide. Peel the toe vertically
      // before allowing the ankle to follow the pelvis forward.
      const flat2 = (ank[0] - hip[0]) ** 2 + (ank[2] - hip[2]) ** 2;
      const down = Math.sqrt(Math.max(0, (.994 * this.legLen) ** 2 - flat2));
      const release = clamp(hip[1] - down - ank[1], 0, .135);
      ank[1] += release * (1 - smooth(.07, .16, lift));
    }
    if (this.def.name === 'player' && Math.abs(p[C.tumble]) < 0.25) this.overMud(L, hip, ank, this.sv, this.out[side]);
    this.two(L, P[L.a], ank, this.sv, -1, lerp(this.pole || this.carryPlant ? 0.99 : this.def.name === 'boss' ? 0.965 : 0.9985, 0.996, kneel));
    this.child(toe); const flat = p[C.ground] < 0 ? 1 : 1 - smooth(0.02 * u, 0.09 * u, lift); // toes stay on the ground while the heel rises
    const bend = -clamp(pitch, 0, 82 * DEG) * lerp(0.35, 1, flat);
    const toeStep = 12 * DEG * this.ek / 0.32;
    this.toeCurl[side] = this.ek === 1 ? bend : this.toeCurl[side] + clamp(bend - this.toeCurl[side], -toeStep, toeStep);
    qypr(q, 0, this.toeCurl[side], 0); qmul(Q[toe], Q[foot], q);
  }

  // At full extension, a small change in a grip can put the limb on
  // the other side of an IK singularity. Follow that solution along the
  // shortest arc. Rebuild affected descendants and grip centres here,
  // before combat samples the segment, so presentation uses the same pose.
  private limitTurns(p: Pose, yawDelta: number, max: number, local?: F[]) {
    const { Q, P, I, previous, redirected } = this;
    const cy = Math.cos(yawDelta / 2), sy = Math.sin(yawDelta / 2);
    const threshold = Math.cos(max / 2), arc = Math.sin(max / 2);
    for (let i = 1; i < Q.length; i++) {
      const from = previous[i], to = Q[i], parent = this.parent[i];
      const x = cy * from[0] - sy * from[2], y = cy * from[1] - sy * from[3];
      const z = cy * from[2] + sy * from[0], w = cy * from[3] + sy * from[1];
      const d = x * to[0] + y * to[1] + z * to[2] + w * to[3];
      if (redirected[parent]) this.child(i);
      redirected[i] = redirected[parent];
      if (Math.abs(d) < threshold) {
        const scale = (d < 0 ? -arc : arc) / Math.sqrt(1 - d*d), old = threshold - d * scale;
        to[0] = old*x + scale*to[0]; to[1] = old*y + scale*to[1];
        to[2] = old*z + scale*to[2]; to[3] = old*w + scale*to[3];
        qnorm(to, to);
        redirected[i] = 1;
      }
      // Parent and child may rotate in opposite directions. Bound the
      // articulation as well as absolute limb speed. The previous local
      // frame survives a second IK pass on the same collision tick.
      if (local && parent > 0) {
        const a = this.tq[7]; qmul(a, Q[parent], local[i]);
        const b = a[0]*to[0] + a[1]*to[1] + a[2]*to[2] + a[3]*to[3];
        if (Math.abs(b) < threshold) {
          const scale = (b < 0 ? -arc : arc) / Math.sqrt(1 - b*b), old = threshold - b * scale;
          for (let k = 0; k < 4; k++) to[k] = old*a[k] + scale*to[k];
          qnorm(to, to); redirected[i] = 1;
        }
      }
      copy(from, to);
    }
    for (let side = 0; side < 2; side++) {
      const hand = side ? I.handR : I.handL;
      if (!redirected[hand]) continue;
      const grip = this.gripP[side];
      qrot(grip, Q[hand], this.palm[side]); add(grip, grip, P[hand]);
      if (side && p[C.slide]) {
        qrot(this.t[0], this.gripQ[side], set3(this.t[0], 0, -p[C.slide] * this.u, 0));
        add(grip, grip, this.t[0]);
      }
    }
  }

  // A coordinate change, without a new IK step or an extra sample in
  // the velocity history. Cloth reads gripP and gripQ before presentation.
  rebase(q: F) {
    for (let i = 1; i < this.P.length; i++) {
      qrot(this.P[i], q, this.P[i]);
      qmul(this.Q[i], q, this.Q[i]);
      qmul(this.previous[i], q, this.previous[i]);
    }
    for (let i = 0; i < 2; i++) {
      qrot(this.gripP[i], q, this.gripP[i]);
      qmul(this.gripQ[i], q, this.gripQ[i]);
    }
  }

  /** turn a bone further by the turn vector at `at`, in its own axes */
  private bend(p: Pose, at: number, o: F) {
    const x = p[at], y = p[at + 1], z = p[at + 2]; if (!x && !y && !z) return;
    const l = hypot3(x, y, z), s = Math.sin(l / 2) / l, b = this.bq; b[0] = x * s; b[1] = y * s; b[2] = z * s; b[3] = Math.cos(l / 2); qmul(o, o, b);
  }
  private bq = quat();
  solve(p: Pose, x: Extra, yawDelta = 0, local?: F[]) {
    this.ek = x.k; const { I, P, Q, u } = this, h = I.hips, q = this.tq[0], q1 = this.tq[1];
    set3(P[h], p[C.hips] * u, this.standY + (p[C.hips + 1] + x.hipsY) * u, p[C.hips + 2] * u);
    qypr(Q[h], p[C.hipsR], p[C.hipsR + 1], p[C.hipsR + 2]);
    if (this.def.name === 'boss' && p[C.kneelR] > .89) this.bearWeight(p);
    qypr(q1, p[C.torso] + x.torso[0], p[C.torso + 1] + x.torso[1], p[C.torso + 2] + x.torso[2]);
    // the unwrapped yaw difference decides which way the spine twists
    this.child(I.spine1); qlerp(Q[I.spine1], Q[h], q1, 0.30); this.bend(p, C.waist, Q[I.spine1]); this.child(I.spine2); qlerp(Q[I.spine2], Q[h], q1, 0.68); this.bend(p, C.ribs, Q[I.spine2]); this.child(I.chest); copy(Q[I.chest], q1);
    // head: authored direction, blended toward the look target, limited against the ribs
    this.child(I.neck);
    const w = clamp(p[C.look], 0, 1) * x.lookW; let gy = p[C.head], gp = p[C.head + 1]; gy += wrap(x.lookYaw - gy) * w; gp += (x.lookPitch - gp) * w;
    const dy = wrap(gy - p[C.torso]); gy = p[C.torso] + 72 * DEG * Math.tanh(dy / (72 * DEG));
    qypr(q, gy + x.head[0], gp + x.head[1], p[C.head + 2] + x.head[2]); qlerp(Q[I.neck], Q[I.chest], q, 0.45); this.bend(p, C.nape, Q[I.neck]); this.child(I.head); copy(Q[I.head], q);
    // Express last tick's world hand orientation in this tick's pre-tumble frame.
    qypr(this.previousToLocal, yawDelta + p[C.turn], p[C.tumble], p[C.tumbleRoll]);
    qconj(this.previousToLocal, this.previousToLocal);
    // arms
    const S0 = this.S0; add(S0, this.rest[I.upperArmL], this.rest[I.upperArmR]); set3(S0, S0[0] / 2, S0[1] / 2, S0[2] / 2); sub(S0, S0, this.rest[I.chest]); qrot(S0, Q[I.chest], S0); add(S0, S0, P[I.chest]); mad(S0, S0, x.armLag, u);
    this.child(I.clavicleL); this.child(I.clavicleR); if (this.guide.interrupt) this.guide.begin(this);
    this.armSolve(p, 1, S0, 0, x.thumbLift); this.armSolve(p, 0, S0, x.sip);
    this.fold = p[C.ground] < 0 ? 0.27 : this.def.name === 'boss' && p[C.kneelR] ? .295 : .32; this.legSolve(p, 0); this.legSolve(p, 1);
    if (this.guide.interrupt) {
      this.guide.guide(this,p[C.slide]*u);
      if (p[C.attach]>.1) this.armSolve(p,0,S0,x.sip);
    }
    // whole-body tumble, turn, ground contact
    const tu = p[C.tumble], tr = p[C.tumbleRoll], turn = p[C.turn], g = clamp(p[C.ground], 0, 1);
    if (tu || tr || turn || g) {
      const c = this.t[0], r = this.t[1]; copy(c, P[h]); qypr(q1, turn, tu, tr); set3(r, c[0], 0, c[2]); qypr(q, turn, 0, 0); qrot(r, q, r); r[1] = c[1];
      const xf = (o: F) => { sub(o, o, c); qrot(o, q1, o); add(o, o, r); };
      for (let i = 1; i < P.length; i++) { xf(P[i]); qmul(Q[i], q1, Q[i]); }
      for (let i = 0; i < 2; i++) { xf(this.gripP[i]); qmul(this.gripQ[i], q1, this.gripQ[i]); }
    }
    if (this.ek === 1) {
      for (let i = 1; i < Q.length; i++) copy(this.previous[i], Q[i]);
    } else this.limitTurns(p, yawDelta, this.ek === 0 ? 0 : 34.9 * DEG, local);
    if (p[C.ground] < 0) { // a solved roll knows its own height: -1 = where the pelvis is, below that so much lower
      const d = Math.min(0, p[C.ground] + 1) * u;
      if (d) { for (let i = 1; i < P.length; i++) P[i][1] += d; this.gripP[0][1] += d; this.gripP[1][1] += d; }
    } else if (tu || tr || g) {
      // Load the surface that actually faces down. Sample the back plate,
      // skirt yoke and heel after the tumble, not a sphere at the hip.
      const tau = 0.01 * u;
      let m = Infinity;
      for (let i = 1; i < P.length; i++) if (this.radius[i]) m = Math.min(m, P[i][1] - this.radius[i]);
      let sum = 0;
      for (let i = 1; i < P.length; i++) if (this.radius[i]) sum += Math.exp(-(P[i][1] - this.radius[i] - m) / tau);
      m -= tau * Math.log(sum) - tau;
      if (this.def.name === 'player' && g > 0) {
        m = Math.min(m, this.support(h, -0.254, -0.186, 0.036), this.support(h, -0.333, -0.116, 0.125), this.support(I.chest, -0.142, -0.197, 0.045),
          this.hem(I.thighR, -0.154), this.hem(I.thighL, 0.154),
          this.support(I.shinL, 0, 0.086, 0), this.support(I.shinR, 0, 0.086, 0),
          this.support(I.footL, -0.089, -0.062, 0.036), this.support(I.footR, -0.089, -0.062, 0.036),
          this.support(I.toeL, -0.029, 0.012, 0.067), this.support(I.toeR, -0.029, 0.012, 0.067),
          P[I.upperArmR][1] - 0.104, P[I.upperArmL][1] - 0.104,
          P[I.forearmL][1] - 0.102, P[I.forearmR][1] - 0.102);
      }
      const d = -m * g + Math.max(0, -m) * (1 - g);
      for (let i = 1; i < P.length; i++) P[i][1] += d;
      this.gripP[0][1] += d; this.gripP[1][1] += d;
    }
  }
  // The skirt corners turn with both the belt and the thigh. Evaluate
  // their bind points using the same skin weights as the long panels.
  private hem(thigh: number, x: number) {
    const h = this.I.hips, v = this.t[0];
    set3(v, x, 0.483, -0.133);
    sub(v, v, this.rest[h]); qrot(v, this.Q[h], v);
    const belt = v[1] + this.P[h][1];
    set3(v, x, 0.483, -0.133);
    sub(v, v, this.rest[thigh]); qrot(v, this.Q[thigh], v);
    return lerp(belt, v[1] + this.P[thigh][1], 0.26);
  }
  private support(id: number, y: number, z: number, halfWidth: number) {
    const q = this.Q[id];
    return this.P[id][1] + (1 - 2 * (q[0]*q[0] + q[2]*q[2])) * y
      + 2 * (q[1]*q[2] - q[0]*q[3]) * z - 2 * Math.abs(q[0]*q[1] + q[2]*q[3]) * halfWidth;
  }
  readonly S0 = vec();
}
export const skeletonOf = (kind: 'player' | 'boss') => (kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON);
void WEAPONS; void damp; void qnorm; void perp;
