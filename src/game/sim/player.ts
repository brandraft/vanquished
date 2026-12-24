import type { Actor, Cue, Vec3 } from '../../core/types.ts';
import { PLAYER_COMMON, PLAYER_ATTACKS, COMBO, CLASSES, PARRY, TUNING, type Hit, type Move } from '../../core/moves.ts';
import { WEAPONS } from '../../rig/skeleton.ts';
import { criticalApproach } from '../../rig/clips/player/critical.ts';
import { Body, inWin } from './body.ts';
import { DT, DEG, rootAt, clamp, turnTo, wrap } from './math.ts';
export type Act = 'light' | 'heavy' | 'dodge' | 'parry' | 'flask';
export type ClassId = 'sns' | 'gs' | 'tb';
/** one simulation step of intent. mx/mz: desired direction in WORLD space, length 0..1 */
export interface SimInput { mx: number; mz: number; press: Act | null; block: boolean; heavy: boolean; sprint: boolean; lock: boolean; camYaw: number }
export const noInput = (): SimInput => ({ mx: 0, mz: 0, press: null, block: false, heavy: false, sprint: false, lock: false, camYaw: Math.PI });
const T = TUNING.player, NONE: [number, number, number][] = [];
/** how much stamina one point of blocked damage costs, before the weapon's guard stability */
export const GUARD_COST = 0.42;
export interface Foe { x: number; z: number; yaw: number; alive: boolean; critable: boolean; startCritVictim(): void; swing(goal: number, dur: number): void }

export class Player extends Body {
  hp = T.hp; stamina = T.stamina; flasks = T.flasks; cls: ClassId | null = null; dead = false; god = false;
  buf: Act | null = null; bufT = 0; denied = 0; combo = 0; comboT = 0; blocking = false; blockT = 0; sprinting = false; winded = false;
  regenWait = 0; heal = 0; mercy = 0; sinceRoll = 9; hyperNow = false; iframe = false; control = true; magnet = 0;
  foe: Foe | null = null; hitFrom = 0; /** how spent he looks: read by the rig, never by the rules */ private body: { tired: number; wish?: boolean } | undefined;
  private refused = false;
  constructor(a: Actor, emit: (c: Cue) => void) { super(a, 'player', emit); this.body = (a as { locoState?: { tired: number; wish?: boolean } }).locoState; }
  setClass(c: ClassId | null) { this.cls = c; this.actor.setStance(c ?? 'none'); }
  refill() { this.hp = T.hp; this.stamina = T.stamina; this.flasks = T.flasks; this.heal = 0; }
  reset(x: number, z: number, yaw: number) {
    this.laterN = this.serial = this.bufT = this.denied = this.comboT = this.blockT = this.regenWait = this.magnet = this.hitFrom = 0;
    this.sprinting = this.winded = this.hyperNow = this.iframe = this.refused = false; this.sinceRoll = 9;
    this.x = x; this.z = z; this.yaw = yaw; this.vx = this.vz = this.w = 0; this.spin = null; this.end(0); this.dead = false; this.stop = this.later = 0; this.buf = null; this.combo = 0; this.mercy = 0; this.blocking = false; this.refill(); this.sync(false); }
  common(n: string, tag = 'act', fade?: number) { return this.begin(n, n, PLAYER_COMMON[n], tag, fade); }
  spend(n: number) { this.stamina = Math.max(-20, this.stamina - n); this.regenWait = T.regenDelay; }
  /** time at which the running move lets `k` through; free = always */
  may(k: 'roll' | 'attack' | 'move' | 'block') { const r = this.run; if (!r) return true; if (r.tag === 'locked') return false; const c = r.m.cancel?.[k] ?? (k === 'attack' ? r.m.cancel?.move : undefined); return c !== undefined && r.t >= c - 1e-6; }

  think(i: SimInput) {
    if (this.body) this.body.wish = i.press !== null || i.block || Math.hypot(i.mx, i.mz) > 0.15 || !!this.buf; // for the rig alone
    if (i.press) { this.buf = i.press; this.bufT = i.press === 'dodge' ? T.bufferDodge : T.buffer; this.refused = false; } else if (this.buf && this.stop <= 0 && (this.bufT -= DT) <= 0) this.buf = null;
    if (this.dead || !this.control) { this.buf = null; this.blocking = false; const k = this.dead || this.run || Math.hypot(this.vx, this.vz) < .05 ? 0 : Math.exp(-DT * 11); this.vx *= k; this.vz *= k; /* a man on his way finishes his step */ if (this.run && this.run.tag !== 'locked' && !this.dead && !this.run.m.loop && this.run.t >= this.run.m.dur) this.end(); return; }
    if (this.stop > 0) return;
    const r = this.run, mag = Math.hypot(i.mx, i.mz), stick = mag > 0.15 ? Math.atan2(i.mx, i.mz) : null;
    if (r && !r.m.loop && r.t >= r.m.dur - 1e-6) this.end();
    if (this.buf && this.consume(this.buf, i, stick)) this.buf = null;
    // guard: a state, not a move. Rises as soon as the current move allows it.
    const want = i.block && !!this.cls && this.may('block') && !(this.run && /^(roll|backstep|drink|parry)/.test(this.run.name) && this.run.f < 2);
    if (want) { if (this.run && !/^block/.test(this.run.name)) this.end(0.12); this.blocking = true; this.blockT += DT; } else { this.blocking = false; this.blockT = 0; }
    if (this.run && this.run.f > 0 && stick !== null && this.may('move')) { const q = this.run; this.end(0.22); if (q.name === 'roll' && !this.blocking) { const k = Math.max(0, Math.cos(wrap(stick - q.dir))) * T.run * 0.8; this.vx = Math.sin(q.dir) * k; this.vz = Math.cos(q.dir) * k; } } // out of the crouch straight into the stride
    this.move(i, stick, mag);
  }
  private consume(a: Act, i: SimInput, stick: number | null): boolean {
    const k = a === 'dodge' ? 'roll' : 'attack'; if (!this.may(k)) return false;
    if (a !== 'dodge' && !this.cls) return true;
    if (a === 'light' && this.foe && this.canCrit()) { this.critical(); return true; }
    if (a === 'flask') { const e = this.flasks <= 0; this.common(e ? 'drinkEmpty' : 'drink'); return true; }
    if (a === 'parry' && !CLASSES[this.cls!].canParry) return true;
    if (this.stamina <= 0) { if (!this.refused) this.denied++; this.refused = true; return false; } // out of breath: the wish is kept, and granted if the breath comes back in time
    if (a === 'dodge') { this.sprinting = false;
      if (stick !== null) { const r = this.common('roll', 'act', 0.07); r.dir = stick; this.swing(stick, 0.13); } else { const r = this.common('backstep', 'act', 0.06); r.dir = this.yaw; }
      this.spend(this.run!.m.stamina!); this.sinceRoll = 0; return true; }
    if (a === 'parry') { this.spend(this.common('parry', 'act', 0.08).m.stamina!); return true; }
    const book = PLAYER_ATTACKS[this.cls!], chain = COMBO[this.cls!], p = this.run?.name; let n: string;
    if (this.sprinting || (Math.hypot(this.vx, this.vz) > T.sprint * 0.86 && !this.run)) { n = 'runAttack'; this.combo = 1; }
    else if ((p === 'roll' || p === 'backstep')) { n = 'rollAttack'; this.combo = 1; }
    else if (a === 'heavy') { n = 'heavy1'; this.combo = 0; }
    else { if (this.comboT <= 0 && !this.run) this.combo = 0; n = chain[this.combo % chain.length]; this.combo = (this.combo + 1) % chain.length; }
    const m = book[n]; this.sprinting = false; const r = this.begin(n, `${this.cls}.${n}`, m, 'attack', 0.06); this.actor.flinch(-Math.sin(this.yaw), -Math.cos(this.yaw), 0.2); r.dir = this.yaw; this.spin = null; this.spend(m.stamina!); this.magnet = 0;
    if (i.lock && this.foe?.alive) { // tiny magnetism: stretch the lunge by at most 0.4 m when it would fall just short
      const d = Math.hypot(this.foe.x - this.x, this.foe.z - this.z), lunge = m.root ? m.root[m.root.length - 1][1] : 0, w = m.hits?.[0].by, reach = 0.45 + (w && w !== 'aoe' && w !== 'body' ? WEAPONS[w].tip * 0.9 : 1) + TUNING.boss.radius * 0.6;
      const gap = d - lunge - reach; if (gap > 0 && lunge > 0.3) { this.magnet = Math.min(0.4, gap); r.scale = 1 + this.magnet / lunge; } }
    this.comboT = m.dur + 0.45; return true;
  }
  canCrit() { const f = this.foe!; if (!f.critable) return false; const dx = this.x - f.x, dz = this.z - f.z, d = Math.hypot(dx, dz); const at = Math.atan2(dx, dz); return d < T.critReach && Math.abs(wrap(at - f.yaw)) < 145 * DEG && Math.abs(wrap(at + Math.PI - this.yaw)) < 100 * DEG; }
  private critical() {
    const f = this.foe!, dx = this.x - f.x, dz = this.z - f.z, at = Math.atan2(dx, dz);
    const travel = Math.hypot(dx, dz) - 1.70;
    const r = this.common('critical', 'crit', 0.1);
    r.dir = at + Math.PI;
    this.vx = this.vz = 0;
    this.swing(r.dir, 0.13);
    // Drive collision and the feet from the same curve, even in hit-stop.
    r.m = criticalApproach(r.m, travel);
    (this.actor as Actor & { prepareCritical?(move: Move, travel: number): void }).prepareCritical?.(r.m, travel);
    f.swing(at, 0.22);
    f.startCritVictim();
  }

  private move(i: SimInput, stick: number | null, mag: number) {
    const r = this.run, f = this.foe, locked = i.lock && !!f?.alive, toFoe = locked ? Math.atan2(f!.x - this.x, f!.z - this.z) : 0;
    let sp = 0, walkOnly = false;
    let tracked = false; if (r) { for (const w of r.m.track ?? NONE) if (r.t >= w[0] && r.t < w[1] && (stick !== null || locked)) { this.steer(locked ? toFoe : stick!, w[2] * 1.25, 22000, 16); tracked = true; r.dir = this.yaw; }
      if (!tracked) this.w = 0;
      if (r.name === 'backstep' && locked) this.yaw = turnTo(this.yaw, toFoe, 360 * DEG * DT);
      if (/^drink/.test(r.name)) walkOnly = true; }
    const free = !r || walkOnly;
    if (free && stick !== null) {
      if (this.winded && !i.sprint) this.winded = false;
      this.sprinting = i.sprint && !this.winded && !walkOnly && !this.blocking && mag > 0.5 && this.stamina > 0;
      sp = walkOnly ? T.drinkWalk * clamp(mag, 0.4, 1) : this.blocking ? T.blockWalk : this.sprinting ? T.sprint : T.walk + ((locked ? T.lockRun : T.run) - T.walk) * clamp((mag - 0.25) / 0.4, 0, 1);
      if (this.sprinting) { this.stamina -= T.sprintCost * DT; this.regenWait = T.regenDelay; if (this.stamina <= 0) { this.winded = true; this.sprinting = false; } }
    } else this.sprinting = false;
    const face = locked && !this.sprinting ? toFoe : stick; if (free && !this.spin) this.steer(face, T.turn * 1.7, 40000, 22);
    // off the line quickly, stop with a little weight. Unlocked: the body arcs because it moves where it faces.
    let tx = 0, tz = 0; if (sp > 0) { const d = locked && !this.sprinting ? stick! : this.yaw, k = locked && !this.sprinting ? 1 : Math.max(0.4, Math.cos(wrap(stick! - this.yaw))); tx = Math.sin(d) * sp * k; tz = Math.cos(d) * sp * k; }
    const a = 1 - Math.exp(-DT * (r && !walkOnly ? 30 : sp > 0 ? 19 : 17)); this.vx += (tx - this.vx) * a; this.vz += (tz - this.vz) * a;
  }
  private struck = -1; private flight = 0; private lead = 0;
  private scratch: [number, number] = [0, 0];
  strike(dx: number, dz: number) {
    this.run!.dir = Math.atan2(-dx, -dz);
    this.struck = this.serial; this.flight = this.lead = 0;
  }
  /** after thinking: integrate one step */
  integrate(i: SimInput) {
    const yaw0 = this.actor.yaw, frozen = this.stop > 0, moving = this.advance(i.heavy);
    if (this.stop > 0) this.stop--;
    if (this.struck === this.serial && this.run) {
      // Keep the struck body travelling through the stop. Borrow the
      // distance from the same root curve and smoothly pay it back.
      const r = this.run;
      this.flight += DT;
      const fade = clamp((r.t - .04) / .22, 0, 1);
      const elapsed = this.flight * (1 - (r.name === 'hitHeavy' ? .21 : .58) * Math.exp(-340 * this.flight ** 2));
      const t = r.t + (elapsed - r.t) * (1 - fade*fade*(3-2*fade));
      // A rear-spike jab knocks him clear of the giant’s stride.
      // Take the distance before the existing guard and roll cancels.
      const kick = r.name === 'hitLight' ? 1 - (1 - Math.min(1, t / .255)) ** 2 : 0;
      const lead = rootAt(r.m, t, this.scratch)[0] - rootAt(r.m, r.t, this.scratch)[0] - 1.35 * kick;
      this.x += (lead - this.lead) * Math.sin(r.dir);
      this.z += (lead - this.lead) * Math.cos(r.dir);
      this.lead = lead;
      if (fade === 1) this.struck = -1;
    }
    if (!frozen) { this.x += this.vx * DT; this.z += this.vz * DT; this.spinStep();
      this.tick(); }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), l = this.actor.loco; l.fwd = this.vx * s + this.vz * c; l.left = this.vx * c - this.vz * s; l.sprint = this.sprinting; l.turn = wrap(this.yaw - yaw0) / DT;
    l.block += ((this.blocking ? 1 : 0) - l.block) * 0.28; if (this.body) { const want = this.dead || !this.cls ? 0 : clamp(1 - (this.stamina - 5) / 40, 0, 1) * 0.6 + clamp(1 - (this.hp - 80) / 330, 0, 1) * 0.55; this.body.tired += (Math.min(1, want) - this.body.tired) * (want > this.body.tired ? 0.03 : 0.008); } this.sync(!moving);
    const r = this.run; this.iframe = !!r && inWin(r.t, r.m.iframes); this.hyperNow = !!r && inWin(r.t, r.m.hyper);
  }
  private tick() { this.sinceRoll += DT; if (this.comboT > 0) this.comboT -= DT; if (this.mercy > 0) this.mercy -= DT; const r = this.run;
    if (r?.name === 'drink' && r.pt < 0.92 && r.t >= 0.92) { this.flasks--; this.heal = T.heal; }
    if (this.heal > 0 && !this.dead) { const h = Math.min(this.heal, T.heal / T.healTime * DT); this.heal -= h; this.hp = Math.min(T.hp, this.hp + h); }
    // stamina does not come back while the arms or legs are committed
    const busy = r && (r.tag === 'attack' && r.t < (r.m.cancel?.attack ?? 0) || /^(roll|backstep|parry)$/.test(r.name) && r.t < (r.m.cancel?.roll ?? 0));
    if (busy) return; if (this.regenWait > 0) { this.regenWait -= DT; return; }
    if (this.stamina < T.stamina) this.stamina = Math.min(T.stamina, this.stamina + (this.blocking ? T.regenBlock : T.regen) * DT); }

  parryNow() { const r = this.run; return r?.name === 'parry' && r.t >= PARRY.t0 - 1e-6 && r.t < PARRY.t1 - 1e-6; }
  /** a blow arrives from (sx,sz). Returns what became of it. */
  take(h: Hit, sx: number, sz: number, dmg = h.dmg): 'miss' | 'parry' | 'block' | 'break' | 'hit' | 'dead' {
    if (this.dead || this.iframe || this.mercy > 0) return 'miss';
    const from = Math.atan2(sx - this.x, sz - this.z), front = Math.abs(wrap(from - this.yaw)) < 85 * DEG; this.hitFrom = from;
    if (h.parry && front && this.parryNow()) return 'parry';
    const heavy = h.react !== 'light', c = this.cls ? CLASSES[this.cls] : null;
    if (this.blocking && front && c && !h.unblockable && this.blockT > 0.05) {
      this.hp -= this.god ? 0 : dmg * (1 - c.guard); this.spend(dmg * GUARD_COST * (1 - c.guardStab)); if (this.hp <= 0) return this.die();
      this.yaw = turnTo(this.yaw, from, 40 * DEG); const br = this.stamina <= 0;
      this.common(br ? 'guardBreak' : heavy && dmg > 200 ? 'blockHeavy' : 'blockHit', 'act', 0.05).dir = from; if (br) { this.blocking = false; this.mercy = 0.45; }
      return br ? 'break' : 'block'; }
    if (this.hyperNow) dmg *= 0.7; // a man set behind a heavy swing takes the blow on his harness
    if (!this.god) this.hp -= dmg; this.heal = 0; this.mercy = 0.42; if (this.hp <= 0) return this.die();
    if (this.hyperNow && h.react !== 'launch') return 'hit';
    this.blocking = false; this.vx = this.vz = 0; this.combo = 0; this.buf = null; this.swing(from, 0.14);
    this.common(h.react === 'launch' ? 'knockdown' : heavy ? 'hitHeavy' : 'hitLight', 'act', 0.05).dir = from; return 'hit'; }
  private die(): 'dead' { this.hp = 0; this.dead = true; this.blocking = false; this.vx = this.vz = 0; this.common('death', 'locked', 0.08); return 'dead'; }
  /** flow-driven clip that ignores input until it ends (or for ever, if it loops) */
  script(n: string, fade?: number) { this.vx = this.vz = 0; const r = this.common(n, 'locked', fade); r.dir = this.yaw; return r; }
  get scripted() { return this.run?.tag === 'locked' && !this.run.m.loop && this.run.t < this.run.m.dur - 1e-6; }
}
export type { Move, Vec3 };
