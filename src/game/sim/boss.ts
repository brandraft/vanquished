import type { Actor, Cue, Vec3 } from '../../core/types.ts';
import { BOSS_P1, BOSS_P2, BOSS_COMMON, TUNING, followTime, type BossMove } from '../../core/moves.ts';
import { Body, inWin } from './body.ts';
import { Rng, DT, DEG, clamp, lerp, wrap, type Capsule } from './math.ts';
import type { Player } from './player.ts';
import { rootAt } from './math.ts';
const T = TUNING.boss, RO: [number, number] = [0, 0], NONE: [number, number, number][] = [];
/** distance from his root at which the blow of a travelling attack lands */
export const LAND: Record<string, number> = { leap: 2.9, rush: 2.3, flip: 2.2 };
const edge: Vec3 = [0, 0, 0], tip: Vec3 = [0, 0, 0], lastEdge: Vec3 = [0, 0, 0], lastTip: Vec3 = [0, 0, 0];
const REACT = 15;                       // steps between what the player does and what he notices
const HIST = 64;
export interface Spear { x: number; z: number; f: number; hit: boolean }
const PROP: [string, string, number, string][] = [['hips', 'chest', 0.42, 'torso'], ['chest', 'neck', 0.36, 'torso'], ['neck', 'head', 0.26, 'head'],
  ['upperArmL', 'forearmL', 0.17, 'arm'], ['forearmL', 'handL', 0.14, 'arm'], ['upperArmR', 'forearmR', 0.17, 'arm'], ['forearmR', 'handR', 0.14, 'arm'],
  ['thighL', 'shinL', 0.2, 'leg'], ['shinL', 'footL', 0.17, 'leg'], ['thighR', 'shinR', 0.2, 'leg'], ['shinR', 'footR', 0.17, 'leg']];

export class Boss extends Body {
  hp = T.hp; phase: 1 | 2 = 1; stance = T.stance; stanceWait = 0; active = false; dead = false; rng: Rng; p: Player;
  think = 0.8; breath = 1; strafe = 1; strafeT = 0; recent: string[] = []; cd: Record<string, number> = {}; forced: string | null = null; hug = 0; far = 0; chain = 0; since = 0; /** feet are stepping round */ turning = false; punished = -1; /** he stands and looks: no step, no blow */ hold = 0; opener = false; private whiffed = -1;
  caps: Capsule[] = PROP.map(q => ({ a: [0, 0, 0], b: [0, 0, 0], r: q[2], part: q[3] })); spears: Spear[] = []; waves = 0; wavesLeft = 0; waveT = 0;
  h = { d: new Float32Array(HIST), drink: new Int32Array(HIST), roll: new Int32Array(HIST), miss: new Int32Array(HIST) }; n = 0; rollsSeen: number[] = []; started: ((name: string, r: { chained: boolean }) => void) | null = null;
  // Commit once so the raised weapon promises another blow even if
  // the player steps out of range before the next attack actually starts.
  private followUp: string | null = null;
  /** the story calls him back to his place: he turns his back on the fight and walks there */ errand: { x: number; z: number; yaw: number } | null = null; /** he has arrived and stands */ home = false; /** the change between the phases happens at his post */ post: { x: number; z: number; yaw: number } | null = null;
  private splashSerial = -1;
  constructor(a: Actor, p: Player, rng: Rng, emit: (c: Cue) => void) { super(a, 'boss', emit); this.p = p; this.rng = rng; a.setStance('p1'); }
  get critable() { const r = this.run; return !!r && !this.dead && ((r.name === 'stagger' && r.t > 0.35 && r.t < r.m.dur - 0.25) || (r.name === 'parried' && r.t > 0.15 && r.t < r.m.dur - 0.2)); }
  get broken() { const n = this.run?.name; return n === 'stagger' || n === 'parried'; }
  get alive() { return this.active && !this.dead; }
  get invulnerable() { return !this.active || this.dead || !!this.errand || /^(transition|intro|vigil|hear|forsake|forsakeShort)$/.test(this.run?.name ?? ''); }
  get attacking() { return this.run?.tag === 'attack'; }
  common(n: string, fade?: number) { return this.begin(n, n, BOSS_COMMON[n], 'common', fade); }
  reset(x: number, z: number, yaw: number) {
    this.actor.loco.toPost = false;
    this.stanceWait = this.laterN = this.serial = this.chain = this.since = this.strafeT = this.waves = this.waveT = 0;
    this.punished = this.whiffed = this.splashSerial = -1; this.strafe = 1; this.forced = null;
    for (const h of Object.values(this.h)) h.fill(0);
    this.followUp = null; this.errand = null; this.home = false; this.x = x; this.z = z; this.yaw = yaw; this.w = 0; this.spin = null; this.turning = false; this.hp = T.hp; this.phase = 1; this.stance = T.stance; this.active = this.dead = false; this.run = null; this.stop = this.later = 0; this.cd = {}; this.recent = []; this.think = 0.8; this.hold = 0; this.opener = false; this.breath = 1; this.spears.length = 0; this.wavesLeft = 0; this.vx = this.vz = 0; this.n = 0; this.rollsSeen.length = 0; this.hug = this.far = 0; this.sync(false); this.actor.setStance('p1'); this.common('vigil', 0); }
  start() { this.active = true; if (this.run) this.end(0.4); this.think = 0.5; }
  // Transfer the salute into the combat root on the pose already shown.
  // When skipped he still has to turn off the planted foot.
  enterCombat() {
    if (this.run?.name === 'intro' || this.run?.name === 'vigil') {
      this.yaw = Math.atan2(this.p.x - this.x, this.p.z - this.z);
      const remaining = (this.actor as Actor & { rebase?(yaw: number): number }).rebase?.(this.yaw) ?? 0;
      this.end(.38 + .17 * Math.abs(remaining));
      this.sync(false);
    }
    this.start();
  }
  startPhase(p: 1 | 2) { this.phase = p; this.actor.setStance(p === 1 ? 'p1' : 'p2'); if (p === 2) this.hp = Math.min(this.hp, T.hp * T.phase2At); }
  startCritVictim() { this.common('critVictim', 0.1); this.stance = T.stance; }

  private see() { const i = this.n % HIST, p = this.p; this.h.d[i] = Math.hypot(p.x - this.x, p.z - this.z); this.h.drink[i] = p.run?.name === 'drink' ? p.serial : 0; this.h.roll[i] = p.run?.name === 'roll' ? p.serial : 0; const q = p.run; this.h.miss[i] = q?.tag === 'attack' && !q.done && q.m.hits && q.t > q.m.hits[q.m.hits.length - 1].t1 ? p.serial : 0; this.n++; }
  step() { // decisions
    this.see(); for (const k in this.cd) this.cd[k] -= DT; if (this.stanceWait > 0) this.stanceWait -= DT; else if (!this.broken) this.stance = Math.min(T.stance, this.stance + T.stanceRegen * DT);
    this.breath = Math.min(1, this.breath + DT * (this.phase === 1 ? 0.13 : 0.17));
    this.ghosts();
    // Death cancels a promised attack, never the active swing or a
    // later hit within it. Release the link before its first sample.
    if (this.p.dead && this.followUp) {
      this.followUp = null;
      (this.actor as Actor & { prepareReturn?(next: string): void }).prepareReturn?.('');
    }
    if (this.stop > 0) return; const r = this.run, p = this.p;
    if (this.errand) { this.walkHome(); return; }
    if (!this.active || this.dead) { this.vx = this.vz = 0; return; }
    if (r && /^(transition|forsake|forsakeShort)$/.test(r.name)) { if (r.t >= r.m.dur - 1e-6) { this.end(0.25); this.startPhase(2); this.hold = 1.15; this.think = 0; this.opener = true; this.breath = 1; } return; }
    const seen = (this.n - 1 - REACT + HIST * 4) % HIST, sd = this.n > REACT ? this.h.d[seen] : this.h.d[0], sDrink = this.n > REACT ? this.h.drink[seen] : 0, sRoll = this.n > REACT ? this.h.roll[seen] : 0, sMiss = this.n > REACT ? this.h.miss[seen] : 0;
    if (sRoll && this.rollsSeen[this.rollsSeen.length - 2] !== sRoll) { this.rollsSeen.push(sRoll, this.n); if (this.rollsSeen.length > 12) this.rollsSeen.splice(0, 2); }
    this.hug = sd < 2.5 ? this.hug + DT : 0; this.far = sd > 7.5 ? this.far + DT : 0;
    if (this.hp <= T.hp * T.phase2At + 0.5 && this.phase === 1 && r?.name !== 'critVictim') { this.vx = this.vz = 0; if (this.post) this.goHome(this.post); else this.common('transition', 0.2); this.cue('phase2', 1); return; }
    const toP = Math.atan2(p.x - this.x, p.z - this.z), off = Math.abs(wrap(toP - this.yaw));
    if (r) { this.vx *= 0.7; this.vz *= 0.7; let tracked = false;
      for (const w of r.m.track ?? NONE) if (r.t >= w[0] && r.t < w[1]) { this.steer(toP, w[2] * 1.15, w[2] * 9, 9); tracked = true; r.dir = this.yaw; }
      if (!tracked && this.w) { this.w *= 0.8; if (Math.abs(this.w) < 0.02) this.w = 0; this.yaw = wrap(this.yaw + this.w * DT); r.dir = this.yaw; }
      if (LAND[r.name]) this.rescale(r.name);
      const a = r.m as BossMove, c = r.m.cancel?.attack;
      if (r.tag === 'attack' && a.next && c !== undefined && !p.dead) {
        const commit = followTime(a);
        if (r.pt < commit && r.t >= commit) {
          this.followUp = this.follow(a, sd, off, sDrink);
          if (this.followUp) (this.actor as Actor & { prepareReturn?(next: string): void }).prepareReturn?.(this.followUp);
        }
        if (r.pt < c && r.t >= c && this.followUp) {
          // The stomp was chosen before the butt landed. If that blow sent the player out of reach, he stays his foot.
          if (this.followUp === 'stomp' && sd > this.book().stomp.range[1]) {
            this.followUp = null;
            (this.actor as Actor & { prepareReturn?(next: string): void }).prepareReturn?.('');
          } else { this.launch(this.followUp, true); return; }
        }
      }
      // One splash where the tip actually settles. Ignore low passes
      // during a live swing, interruptions and every pending return.
      const canPlant = a.next || r.name === 'spin' || r.name === 'thrust2' || r.name === 'stomp';
      if (canPlant && !this.followUp && this.splashSerial !== this.serial && a.hits) {
        const after = r.t - a.hits[a.hits.length - 1].t1;
        if (after > 0 && after < 0.22 && this.actor.segment(this.phase === 1 ? 'standard' : 'bossSword', edge, tip, lastEdge, lastTip) && tip[1] < 0.06) {
          this.splashSerial = this.serial;
          this.emit({ id: 'splashS', pos: [tip[0], 0.03, tip[2]], actor: 'boss' });
        }
      }
      if (r.t >= r.m.dur - 1e-6 && !r.m.loop) { const atk = r.tag === 'attack'; this.end(0.3); this.think = atk ? this.pause() : 0.3; if (r.name === 'stagger') this.stance = T.stance; this.chain = 0; } else return; }
    if (p.dead) { this.think = 9; this.wander(sd, toP, true); return; }
    if (this.forced) { this.think -= DT; const m = this.book()[this.forced]; const lo = m.range[0], hi = m.range[1]; if (this.think <= 0 && off < 50 * DEG && sd >= lo - 0.4 && sd <= hi) this.launch(this.forced, false); else this.wander(sd, toP, false, (Math.min(hi, 12) * 0.6 + lo * 0.4)); return; }
    // someone drinking in front of him
    if (sDrink && this.punished !== sDrink) { this.punished = sDrink; if (sd > 2.6 && this.rng.next() < 0.62) { const pick = this.phase === 1 ? (sd > 6.8 ? 'leap' : sd > 3 ? 'thrust' : 'sweepR') : (sd > 6 ? 'rush' : sd > 2.5 ? 'pierce' : 'slashR'); if (off < 70 * DEG && !(this.cd[pick] > 1.5)) { this.launch(pick, false); return; } } else if (sd > 5.5) this.hold = Math.max(this.hold, 0.9); } // he lets the thirsty drink, sometimes: he stops and watches
    if (sMiss && this.whiffed !== sMiss) { this.whiffed = sMiss; if (sd < 5 && this.rng.next() < 0.28) { this.think = Math.min(this.think, 0.05); this.hold = 0; } } // a blow that found only air is an invitation
    if (this.hold > 0) { this.hold -= DT; this.wander(sd, toP, false, undefined, true); return; }
    if (this.opener) { this.opener = false; const n = sd > 6 ? 'rush' : sd > 3.8 ? 'flip' : 'slashR'; if (off < 70 * DEG) { this.launch(n, false); return; } }
    this.think -= DT; this.since += DT;
    if (this.think <= 0) { const m = this.choose(sd, off); if (m) { this.launch(m, false); return; } }
    this.wander(sd, toP, false);
  }
  goHome(to: { x: number; z: number; yaw: number }) { this.followUp = null; this.errand = to; this.home = false; this.spin = null; if (this.run) this.end(.45); }
  /** heavy, straight, without a look at anyone; he slows before he arrives and turns to the sun on his last steps */
  private walkHome() {
    const e = this.errand!, dx = e.x - this.x, dz = e.z - this.z, d = Math.hypot(dx, dz), p2 = this.phase === 2, near = d < .55;
    if (near) { const err = Math.abs(wrap(e.yaw - this.yaw)); this.steer(e.yaw, 120, 420, 5); const k = 1 - Math.exp(-DT * 6); this.vx += (dx * 2.2 - this.vx) * k; this.vz += (dz * 2.2 - this.vz) * k;
      if (d < .02 && err < .02 && Math.abs(this.w) < .1) { this.x = e.x; this.z = e.z; this.yaw = e.yaw; this.vx = this.vz = this.w = 0; this.home = true; this.errand = null; } return; }
    const to = Math.atan2(dx, dz), err = Math.abs(wrap(to - this.yaw)); this.steer(to, 150, 420, 5);
    const v = Math.min(clamp(1.5 + d * .16, 1.7, p2 ? 2.7 : 3), .5 + d * 1.3) * clamp(1.25 - err, 0, 1), a = 1 - Math.exp(-DT * 4);
    this.vx += (Math.sin(this.yaw) * v - this.vx) * a; this.vz += (Math.cos(this.yaw) * v - this.vz) * a;
  }
  book() { return this.phase === 1 ? BOSS_P1 : BOSS_P2; }
  private pause() { const [a, b] = this.phase === 1 ? [0.4, 1.6] : [0.15, 0.9]; return clamp(lerp(b, a + (b - a) * 0.22, clamp(this.breath, 0, 1)) * this.rng.range(0.6, 1.2), a, b); }
  private choose(d: number, off: number): string | null {
    const bk = this.book(); let sum = 0; const c: [string, number][] = []; const now = this.n; let rolls = 0; for (let i = 1; i < this.rollsSeen.length; i += 2) if (now - this.rollsSeen[i] < 130) rolls++;
    for (const n in bk) { const m = bk[n]; if (!m.weight || d < m.range[0] || d > m.range[1] || off > ((m.arc ?? 60) + (this.think < -0.3 && m.track?.length ? 45 : 0)) * DEG || // circled for a while: he turns inside the swing
      this.cd[n] > 0) continue;
      if (n === 'hostRise' && this.hp > T.hp * T.phase2At * 0.45) continue;
      let w = m.weight; const l = this.recent; if (l[0] === n) w *= 0.22; else if (l[1] === n) w *= 0.55; else if (l[2] === n) w *= 0.8;
      if (off > 100 * DEG && m.arc === 180) w *= 3;
      if (/^(butt|stomp|backhand)$/.test(n)) w *= this.hug > 1.4 || off > 75 * DEG ? 0.8 : 0.3; else if (this.hug > 1.4 && /quake|spin/.test(n)) w *= 1.8; // short answers belong to someone who hugs him
      if (rolls >= 2 && /^(slam|cleaveLate|spin)$/.test(n)) w *= 1.9;      // he has seen you roll early
      if (this.far > 1.6 && /leap|rush|flip/.test(n)) w *= 2;
      if (this.p.stamina < 25 && /sweepR|slashR/.test(n)) w *= 1.35;
      if (n === 'hostRise') w *= 3;
      c.push([n, w]); sum += w; }
    if (!sum) return null; let x = this.rng.next() * sum; for (const [n, w] of c) if ((x -= w) <= 0) return n; return c[c.length - 1][0]; }
  private follow(m: BossMove, d: number, off: number, drink: number): string | null {
    if (this.forced || !m.next || this.chain >= (this.phase === 1 ? 2 : 4)) return null; const bk = this.book(); let x = this.rng.next();
    for (const [n, pr] of m.next) { const q = bk[n], fit = d <= q.range[1] + (n === 'stomp' ? 0 : 1.2) && /* the stomp does not travel: only on someone still at his feet */ d >= q.range[0] - 0.5 && off < 110 * DEG, k = fit ? pr * (drink ? 1.4 : 1) : 0; if ((x -= k) < 0) return n; } return null; }
  launch(n: string, chained: boolean) { this.followUp = null; const m = this.book()[n]; this.vx = this.vz = 0; this.begin(n, `p${this.phase}.${n}`, m, 'attack', chained ? 0.28 : 0.2); if (m.cooldown) this.cd[n] = m.cooldown + this.rng.range(0, 2);
    this.recent.unshift(n); if (this.recent.length > 4) this.recent.pop(); this.breath = Math.max(0, this.breath - (this.phase === 1 ? 0.24 : 0.17)); this.chain = chained ? this.chain + 1 : 0; this.since = 0;
    if (n === 'hostRise') { this.wavesLeft = 5; this.waveT = 1.6; this.waves = 0; }
    this.started?.(n, { chained }); }
  /** travelling attacks: spread what is left of the root motion so the blow lands where the target is, until tracking ends */
  private rescale(n: string) { const r = this.run!, m = r.m, end = m.track![m.track!.length - 1][1]; if (r.t > end) return; const o = RO, hit = m.hits![0].t0; rootAt(m, r.t, o); const now = o[0]; rootAt(m, hit, o); const left = o[0] - now; if (left < 0.3) return;
    const d = Math.hypot(this.p.x - this.x, this.p.z - this.z); r.scale = clamp((d - LAND[n]) / left, 0.05, 1.9); }
  private wander(d: number, toP: number, idle: boolean, pref?: number, still = false) {
    this.strafeT -= DT; if (this.strafeT <= 0) { this.strafeT = this.rng.range(1.1, 2.8); this.strafe = this.rng.next() < 0.25 ? 0 : -this.strafe || (this.rng.next() < 0.5 ? 1 : -1); }
    const p2 = this.phase === 2, w = p2 ? T.walk2 : T.walk1, run = p2 ? T.run2 : T.run1, want = pref ?? (p2 ? 4.2 : 3.8); let f = 0, l = 0;
    if (!idle) { if (d > want + 5) f = run; else if (d > want + 0.5) f = lerp(w, run, clamp((d - want - 1.5) / 4, 0, 1)); else if (d < want - (pref ? 0.4 : 1.2)) f = -w; if (d < want + 2.5) l = this.strafe * w * 0.62; if (this.think < 0) f = Math.max(f, d > 2.4 ? w : 0); if (this.think < 0.5 && d < 7) l *= 0.25; /* he squares up before he strikes */ if (still) f = l = 0; }
    // standing, he follows with eyes and shoulders first; then the feet step round. Walking, the turn is part of the walk
    const off = Math.abs(wrap(toP - this.yaw)), slow = Math.hypot(this.vx, this.vz) < 0.5; if (off > (slow && this.think > 0.5 ? 24 : 9) * DEG) this.turning = true; else if (off < 4 * DEG) this.turning = false;
    const tr = idle ? 24 : p2 ? T.turn * 1.4 : T.turn; this.steer(this.turning ? toP : null, tr, tr * 4.5, 5); const s = Math.sin(this.yaw), c = Math.cos(this.yaw), a = 1 - Math.exp(-DT * 5);
    this.vx += (s * f + c * l - this.vx) * a; this.vz += (c * f - s * l - this.vz) * a; }

  /** ghost spears: 5 waves in marked patterns, 0.9 s of warning each */
  private ghosts() {
    if (this.wavesLeft > 0 && this.active && !this.dead) { const r = this.run; if ((this.waveT -= DT) <= 0 && (r?.name === 'hostRise' || this.waves > 0)) { this.wave(this.waves++); this.wavesLeft--; this.waveT = 0.72; } }
    for (let i = this.spears.length - 1; i >= 0; i--) { const s = this.spears[i]; s.f--; if (s.f === 0) this.emit({ id: 'ghostSpear', pos: [s.x, 0, s.z] }); if (s.f < -9) this.spears.splice(i, 1); } }
  private wave(k: number) { const p = this.p, add = (x: number, z: number) => { if (x * x + z * z > 23.5 * 23.5) return; this.spears.push({ x, z, f: 54, hit: false }); this.emit({ id: 'ghostWarn', pos: [x, 0, z], power: 0.9 }); };
    const a = Math.atan2(p.x - this.x, p.z - this.z);
    if (k === 0 || k === 2) { for (const o of k ? [-0.42, 0, 0.42] : [0]) for (let i = 0; i < 11; i++) { const d = 2 + i * 1.25; add(this.x + Math.sin(a + o) * d, this.z + Math.cos(a + o) * d); } }
    else if (k === 1 || k === 4) { add(p.x, p.z); const gap = this.rng.next() * 6.28; for (let i = 0; i < 9; i++) { const q = gap + i / 11 * 6.28; add(p.x + Math.sin(q) * 2.9, p.z + Math.cos(q) * 2.9); } }
    else for (let i = 0; i < 26; i++) { const q = a + i * 0.62, d = 1.8 + i * 0.42; add(this.x + Math.sin(q) * d, this.z + Math.cos(q) * d); } }

  integrate(limit: number) { const yaw0 = this.actor.yaw, frozen = this.stop > 0, moving = this.advance(false, limit); if (this.stop > 0) this.stop--;
    if (!frozen) { this.x += this.vx * DT; this.z += this.vz * DT; this.spinStep(); }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), l = this.actor.loco; l.toPost = !!this.errand; l.fwd = this.vx * s + this.vz * c; l.left = this.vx * c - this.vz * s; l.turn = wrap(this.yaw - yaw0) / DT; this.sync(!moving); }
  private bone0: { p: Vec3; q: [number, number, number, number] } = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  updateCaps() { const o = this.bone0; for (let i = 0; i < PROP.length; i++) { const c = this.caps[i]; o.p = c.a; this.actor.bone(PROP[i][0], o); o.p = c.b; this.actor.bone(PROP[i][1], o); }
    const h = this.caps[2]; h.b[1] += 0.22; }
  hurt(dmg: number, poise: number): 'hit' | 'broken' | 'phase' | 'dead' {
    if (this.invulnerable) return 'hit'; const floor = this.phase === 1 ? T.hp * T.phase2At : 0; this.hp = Math.max(floor, this.hp - dmg);
    if (this.hp <= 0) { this.dead = true; this.spears.length = 0; this.wavesLeft = 0; this.vx = this.vz = 0; return 'dead'; }
    if (this.phase === 1 && this.hp <= floor) return 'phase';
    if (!this.broken && this.run?.name !== 'critVictim') { this.stance -= poise; this.stanceWait = T.stanceDelay; if (this.stance <= 0) { this.stance = 0; this.vx = this.vz = 0; this.common('stagger', 0.1); return 'broken'; } } return 'hit'; }
}
export { inWin };
