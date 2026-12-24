// The whole fight, without a screen. 60 fixed steps a second, deterministic for a given seed and input.
import type { Actor, Cue, Vec3 } from '../../core/types.ts';
import { CLASSES, TUNING, type Hit } from '../../core/moves.ts';
import { WEAPONS, type WeaponId } from '../../rig/skeleton.ts';
import { isReaction } from '../../rig/clips/player/impact.ts';
import type { RigActor } from '../../rig/actor.ts';
import { Player, noInput, type SimInput } from './player.ts';
import { Separation } from './separation.ts';
import { Boss } from './boss.ts';
import { inWin } from './body.ts';
import { Rng, DT, DEG, clamp, lerp, segSeg, sweep, wrap, type Capsule } from './math.ts';
export interface SimEvent { type: 'bossHit' | 'playerHit' | 'block' | 'guardBroken' | 'parry' | 'broken' | 'phase' | 'bossDead' | 'playerDead' | 'crit' | 'dodged'; move: string; dmg: number; pos: Vec3 }
export interface SimOpts { player: Actor; boss: Actor; seed?: number; collide?: (p: { x: number; z: number }, r: number, who: 'player' | 'boss') => void; onCue?: (c: Cue) => void; onEvent?: (e: SimEvent) => void }
const HS = TUNING.hitstop, a: Vec3 = [0,0,0], b: Vec3 = [0,0,0], pa: Vec3 = [0,0,0], pb: Vec3 = [0,0,0], at: Vec3 = [0,0,0];
const cp = (o: Vec3, v: Vec3) => { o[0] = v[0]; o[1] = v[1]; o[2] = v[2]; };
// his legs as they stand, for keeping a man out of them: joint, joint, thickness
const LEGS = [['thighL', 'shinL', 0.24], ['shinL', 'footL', 0.19], ['footL', 'toeL', 0.16], ['thighR', 'shinR', 0.24], ['shinR', 'footR', 0.19], ['footR', 'toeR', 0.16], ['thighL', 'thighR', 0.26]] as const;
const ba = { p: [0,0,0] as Vec3, q: [0,0,0,1] as [number, number, number, number] }, bb = { p: [0,0,0] as Vec3, q: [0,0,0,1] as [number, number, number, number] };
const steps = (s: number) => Math.round(s * 60);
function struckThigh(actor: Actor, dir: Vec3) {
  actor.bone('thighL', ba); actor.bone('thighR', bb);
  const left = (ba.p[0]-bb.p[0])*dir[0] + (ba.p[2]-bb.p[2])*dir[2] < 0;
  if (!left) cp(ba.p, bb.p);
  actor.bone(left ? 'shinL' : 'shinR', bb);
}
// At impact, find the outside of the struck thigh on the incoming
// side of the moving wood. The collision capsule is wider than the
// thigh and the hand can travel past it in one step.
function sweepMark(actor: Actor, dir: Vec3, point: Vec3, owner?: Actor) {
  struckThigh(actor, dir);
  segSeg(a, b, ba.p, bb.p, point);
  const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
  const t=clamp(((point[0]-a[0])*dx+(point[1]-a[1])*dy+(point[2]-a[2])*dz)/(dx*dx+dy*dy+dz*dz),0,1);
  const vx=lerp(a[0]-pa[0],b[0]-pb[0],t), vy=lerp(a[1]-pa[1],b[1]-pb[1],t), vz=lerp(a[2]-pa[2],b[2]-pb[2],t);
  const speed=Math.hypot(vx,vy,vz);
  if (speed > .001) { dir[0]=vx/speed; dir[1]=vy/speed; dir[2]=vz/speed; }
  // Trace back to first contact with a 10 cm thigh and 4.5 cm pole.
  const x=a[0]+t*dx-point[0], y=a[1]+t*dy-point[1], z=a[2]+t*dz-point[2];
  const gap = Math.hypot(x,y,z);
  const early = (owner as RigActor | undefined)?.contactLead?.(gap,speed,y);
  const along=x*dir[0]+y*dir[1]+z*dir[2];
  const rewind=clamp(along+Math.sqrt(Math.max(0,.145*.145+along*along-x*x-y*y-z*z)),0,speed);
  // The thigh slopes. At the earlier instant the nearest point on
  // its axis can be several centimetres farther towards the knee.
  const wx=a[0]+t*dx-rewind*dir[0], wy=a[1]+t*dy-rewind*dir[1], wz=a[2]+t*dz-rewind*dir[2];
  const ex=bb.p[0]-ba.p[0], ey=bb.p[1]-ba.p[1], ez=bb.p[2]-ba.p[2];
  const h=clamp(((wx-ba.p[0])*ex+(wy-ba.p[1])*ey+(wz-ba.p[2])*ez)/(ex*ex+ey*ey+ez*ez+1e-9),0,1);
  point[0]=ba.p[0]+ex*h; point[1]=ba.p[1]+ey*h; point[2]=ba.p[2]+ez*h;
  const nx=wx-point[0], ny=wy-point[1], nz=wz-point[2];
  const r=.10/(Math.hypot(nx,ny,nz)||1);
  point[0]+=nx*r; point[1]+=ny*r; point[2]+=nz*r;
  return early;
}
export class Sim {
  private separation = new Separation();
  frame = 0; rng: Rng; player: Player; boss: Boss; o: SimOpts; time = 0; damageScale = 1; invulnerable = false; body: Capsule = { a: [0,0,0], b: [0,0,0], r: TUNING.player.hurt, part: 'body' }; bodies = [this.body]; dodged = new Set<number>();
  // for the debug view
  lastSeg: { a: Vec3; b: Vec3; r: number; on: boolean }[] = [{ a: [0,0,0], b: [0,0,0], r: 0, on: false }, { a: [0,0,0], b: [0,0,0], r: 0, on: false }];
  constructor(o: SimOpts) { this.o = o; this.rng = new Rng(o.seed ?? 1); const emit = (c: Cue) => o.onCue?.(c); this.player = new Player(o.player, emit); this.boss = new Boss(o.boss, this.player, this.rng, emit); this.player.foe = this.boss; (o.boss as RigActor).opponent = o.player; }
  reset() {
    this.frame = this.time = this.due = 0;
    this.deferred = undefined; this.dodged.clear();
    this.rng.s = (this.o.seed ?? 1) >>> 0 || 1;
    this.separation.reset();
    for (const s of this.lastSeg) s.on = false;
  }
  private ev(type: SimEvent['type'], move: string, dmg: number, p: Vec3) { this.o.onEvent?.({ type, move, dmg, pos: [p[0], p[1], p[2]] }); }
  private cue(id: string, p: Vec3, power: number, dir?: Vec3, actor?: 'player' | 'boss') { this.o.onCue?.({ id, pos: [p[0], p[1], p[2]], power, dir, actor }); }
  step(i: SimInput) { this.frame++; this.time += DT; const p = this.player, B = this.boss;
    p.settleHold(); B.settleHold(); p.think(i); B.step();
    // an attack from outside the camera's view is always announced by voice
    if (B.run && B.run.tag === 'attack' && B.run.f === 0) { const v = Math.atan2(B.x - p.x, B.z - p.z); if (Math.abs(wrap(v - i.camYaw)) > 48 * DEG) B.cue('bossGrunt', 2.6, 1); }
    const d0 = Math.hypot(p.x - B.x, p.z - B.z);
    p.integrate(i); B.integrate(Math.max(0, d0 - (TUNING.boss.radius + 0.45)));
    const c = this.o.collide;
    const px=p.x,pz=p.z; this.bodiesApart();
    if (B.active) c?.(B, TUNING.boss.radius, 'boss');
    B.sync(B.actor.freeze); B.actor.fixedUpdate(DT);
    p.sync(p.actor.freeze);
    this.separation.resolve(p,B,px,pz);
    this.transitionPressure();
    c?.(p, TUNING.player.radius, 'player');
    p.sync(p.actor.freeze); p.actor.fixedUpdate(DT);
    const x0=p.x,z0=p.z;
    this.separation.settle(p, B);
    if (x0!==p.x || z0!==p.z) {
      c?.(p, TUNING.player.radius, 'player');
      p.sync(p.actor.freeze);
      (p.actor as RigActor).shiftBody?.(p.x-x0,p.z-z0);
    }
    for (const f of p.actor.footfalls) p.cue('footPlayer', 0.03, f.power); for (const f of B.actor.footfalls) B.cue('footBoss', 0.03, f.power);
    if (this.deferred) this.landMark(this.deferred);
    this.playerHits(); this.bossHits(); (p.actor as RigActor).plan?.(); }
  private bodiesApart() { const p = this.player, B = this.boss; if (p.run?.name === 'roll' || p.run?.name === 'critical' || p.dead || (B.dead && !B.active)) return; let dx = p.x - B.x, dz = p.z - B.z, d = Math.hypot(dx, dz); const min = TUNING.player.radius + TUNING.boss.radius * 0.8;
    if (d < min) { if (d < 1e-3) { dx = Math.sin(B.yaw); dz = Math.cos(B.yaw); d = 1; } const k = min / d; p.x = B.x + dx * k; p.z = B.z + dz * k; }
    this.outOfLegs(); }
  private transitionPressure() { const p=this.player,B=this.boss,dx=p.x-B.x,dz=p.z-B.z,d=Math.hypot(dx,dz); const r = B.run;
    if (B.errand && !p.dead && d < 2.5 && d > 0) { // he does not go round anyone: whoever stands in his way is shouldered off to the side he already stands on
      const fx = Math.sin(B.yaw), fz = Math.cos(B.yaw), ahead = (dx * fx + dz * fz) / d, side = dx * fz - dz * fx >= 0 ? 1 : -1, k = clamp((2.5 - d) / .9, 0, 1) * clamp(ahead + .5, 0, 1) * Math.min(1, Math.hypot(B.vx, B.vz)) * 2.6 * DT;
      p.x += (dx / d * .5 + fz * side) * k; p.z += (dz / d * .5 - fx * side) * k; }
    if (/^(transition|forsake|forsakeShort)$/.test(r?.name ?? '') && r && !p.dead && r.t > 0.6 && d < 7.5 && d > 0) { const s = (r.name === 'transition' && r.t > 8 && r.t < 8.6 ? 7 : 1.1 * clamp((7.5 - d) / 3, 0, 1)) * DT; p.x += dx / d * s; p.z += dz / d * s; } }
  // the circle at his centre knows nothing of a wide stance or a deep lunge: his thighs and shins push too, softly, so that nobody is ever thrown
  private outOfLegs() { const p = this.player, B = this.boss; if (!B.active || Math.hypot(p.x - B.x, p.z - B.z) > 3) return; const tall = p.run?.name === 'knockdown' ? 0.8 : 1.6, x0 = p.x, z0 = p.z;
    for (let n = 0; n < 2; n++) for (const [u, v, r] of LEGS) { B.actor.bone(u, ba); B.actor.bone(v, bb); let ax = ba.p[0], ay = ba.p[1], az = ba.p[2], ex = bb.p[0], ey = bb.p[1], ez = bb.p[2]; const lim = tall + r * 0.5; if (ay > lim && ey > lim) continue;
      if (ay > lim) { const k = (lim - ey) / (ay - ey); ax = ex + (ax - ex) * k; az = ez + (az - ez) * k; } else if (ey > lim) { const k = (lim - ay) / (ey - ay); ex = ax + (ex - ax) * k; ez = az + (ez - az) * k; }
      const lx = ex - ax, lz = ez - az, q = clamp(((p.x - ax) * lx + (p.z - az) * lz) / (lx * lx + lz * lz + 1e-9), 0, 1); let dx = p.x - ax - lx * q, dz = p.z - az - lz * q, d = Math.hypot(dx, dz); const min = TUNING.player.radius * 0.8 + r; if (d >= min) continue;
      if (d < 0.05) { dx = p.x - B.x; dz = p.z - B.z; d = Math.hypot(dx, dz) || 1; } const k = (min - Math.min(d, min)) / d; p.x += dx * k; p.z += dz * k; }
    const mx = p.x - x0, mz = p.z - z0, m = Math.hypot(mx, mz), most = 0.09; if (m > most) { p.x = x0 + mx / m * most; p.z = z0 + mz / m * most; } }
  private playerHits() { const p = this.player, B = this.boss, r = p.run, S = this.lastSeg[0]; S.on = false; if (!r?.m.hits || !p.cls || p.stop > 0) return; let caps = false;
    for (let k = 0; k < r.m.hits.length; k++) { const h = r.m.hits[k]; if (r.t < h.t0 - 1e-6 || r.pt >= h.t1 || r.done & (1 << k)) continue; const base = CLASSES[p.cls].base;
      if (h.by === 'body') { if (r.name !== 'critical') continue; r.done |= 1 << k; const dmg = CLASSES[p.cls].crit * h.dmg; at[0] = B.x + Math.sin(B.yaw) * 0.45; at[1] = 1.55; at[2] = B.z + Math.cos(B.yaw) * 0.45; this.cue('crit', at, k ? 1 : 0.7, [-Math.sin(p.yaw), 0.2, -Math.cos(p.yaw)], 'player'); p.stop = B.stop = steps(HS.crit); const res = B.hurt(dmg, 0); this.ev('crit', r.name, dmg, at); if (res === 'dead') this.ev('bossDead', r.name, dmg, at); if (res === 'phase') this.ev('phase', r.name, dmg, at); continue; }
      const w = h.by as WeaponId; if (!p.actor.segment(w, a, b, pa, pb)) continue; S.on = true; cp(S.a, a); cp(S.b, b); S.r = WEAPONS[w].r; const deaf = B.invulnerable; /* he walks, or has not turned yet: the steel rings on him and he does not care */ if (deaf && !B.errand && !/^(intro|hear|vigil)$/.test(B.run?.name ?? '')) continue; if (!caps) { B.updateCaps(); caps = true; }
      const ci = sweep(a, b, pa, pb, WEAPONS[w].r + 0.06, B.caps, B.caps.length, at); if (ci < 0) continue; r.done |= 1 << k;
      const ck = r.m.charge ? r.chargeK : 0, dmg = base * h.dmg * lerp(1, r.m.charge?.dmg ?? 1, ck) * this.damageScale, poise = h.poise * lerp(1, r.m.charge?.poise ?? 1, ck), heavy = h.react === 'heavy', pw = clamp(dmg / 260, 0.25, 1);
      const dir: Vec3 = [p.x - B.x, 0.6, p.z - B.z]; this.cue(B.caps[ci].part === 'head' ? 'hitFlesh' : 'hitArmour', at, pw, dir, 'player'); if (/^(torso|head)$/.test(B.caps[ci].part)) this.cue('hitFlesh', at, pw * 0.7, dir, 'player');
      if (deaf) { p.stop = Math.max(p.stop, steps(HS.light)); continue; }
      const fz = steps(heavy ? HS.heavy : HS.light) + (ck > 0.8 ? 2 : 0); p.stop = Math.max(p.stop, fz); B.hold2(Math.max(2, Math.ceil(fz * 0.7) - 1)); B.actor.flinch(Math.sin(p.yaw), Math.cos(p.yaw), pw * (heavy ? 1.5 : 1.15)); if (!B.run) { B.vx += Math.sin(p.yaw) * 1.6 * pw; B.vz += Math.cos(p.yaw) * 1.6 * pw; }
      const res = B.hurt(dmg, poise); this.ev('bossHit', r.name, dmg, at); if (res === 'broken') { this.cue('guardBreak', at, 1, dir, 'boss'); this.ev('broken', r.name, 0, at); } if (res === 'phase') this.ev('phase', r.name, 0, at); if (res === 'dead') { this.ev('bossDead', r.name, 0, at); B.stop = p.stop = 9; return; } } }
  // Resample the mark at the end of a delayed contact. The pose can
  // move a hand's breadth during the two fixed steps of compression.
  private deferred?: Cue;
  private due = 0;
  private landMark(cue: Cue) {
    if (cue.dir && this.boss.actor.segment('standard',a,b,pa,pb)) {
      const w = WEAPONS.standard, scale = (w.base+.1)/(w.tip-w.base);
      for (let j=0;j<3;j++) { a[j] -= (b[j]-a[j])*scale; pa[j] -= (pb[j]-pa[j])*scale; }
      const p = this.player.actor;
      if (this.frame < this.due) {
        struckThigh(p,cue.dir);
        if (segSeg(a,b,ba.p,bb.p,at) > .19*.19) return;
      }
      sweepMark(p,cue.dir,cue.pos);
    }
    this.deferred = undefined;
    this.o.onCue?.(cue);
  }
  private bossHits() { const p = this.player, B = this.boss, r = B.run, C = this.body, S = this.lastSeg[1]; S.on = false; const crouch = p.run?.name === 'roll' ? 0.8 : p.run?.name === 'knockdown' ? 0.5 : 1.45; C.a[0] = C.b[0] = p.x; C.a[2] = C.b[2] = p.z; C.a[1] = 0.3; C.b[1] = Math.max(0.35, crouch);
    if (!B.active) return;
    for (const s of B.spears) if (s.f <= 0 && s.f > -8 && !s.hit && Math.hypot(p.x - s.x, p.z - s.z) < 0.5 + TUNING.player.hurt) { if (this.land({ t0: 0, t1: 0, by: 'aoe', dmg: 150, poise: 45, react: 'heavy' }, 'hostRise', s.x + 0.01, s.z, [p.x, 1, p.z]) !== 'miss') for (const q of B.spears) if (q.f <= 0) q.hit = true; }
    if (!r || r.tag !== 'attack' || !r.m.hits || B.stop > 0 || this.boss.dead) return;
    for (let k = 0; k < r.m.hits.length; k++) { const h = r.m.hits[k]; if (r.t < h.t0 - 1e-6 || r.pt >= h.t1 || r.done & (1 << k)) continue; let hit = false, sx = B.x, sz = B.z;
      if (h.by === 'aoe') { const q = h.aoe!, o = q.at ?? [0, 0], s = Math.sin(B.yaw), c = Math.cos(B.yaw); const cx = B.x + s * o[0] + c * o[1], cz = B.z + c * o[0] - s * o[1], d = Math.hypot(p.x - cx, p.z - cz), pr = TUNING.player.hurt; // the water it throws up comes from him: a shield held towards him stops it, wherever the pole landed
        if (q.r1 !== undefined) { const g = q.grow || 1, r1 = lerp(q.r, q.r1, clamp((r.t - h.t0) / g, 0, 1)), r0 = r.t - DT < h.t0 ? 0 : lerp(q.r, q.r1, clamp((r.t - DT - h.t0) / g, 0, 1)); hit = d <= r1 + pr && d >= r0 - pr; } else hit = d <= q.r + pr * 0.5;
        at[0] = p.x; at[1] = 0.6; at[2] = p.z; if (hit && r.done && p.mercy > 0) hit = false; }
      else { const w: WeaponId = h.by === 'body' ? 'standard' : h.by; if (!B.actor.segment(w, a, b, pa, pb)) continue; let rad: number = WEAPONS[w].r * 0.7; // what cuts is what the eye sees, not the cloth or the wind of it
       
        if (h.by === 'body') { const W = WEAPONS[w], len = W.tip - W.base; for (const [u, v] of [[a, b], [pa, pb]]) for (let j = 0; j < 3; j++) { const dir = (v[j] - u[j]) / len, g = u[j] - dir * W.base; u[j] = g + dir * W.pommel; v[j] = g + dir * (W.pommel * 0.5); } rad = h.reach ?? 0.4; }
        else { rad += h.reach ?? 0; const W = WEAPONS[w], q = (W.base + 0.1) / (W.tip - W.base); for (let j = 0; j < 3; j++) { a[j] -= (b[j] - a[j]) * q; pa[j] -= (pb[j] - pa[j]) * q; } } // his fists and the haft hurt too: standing on his toes is no shelter
        S.on = true; cp(S.a, a); cp(S.b, b); S.r = rad; hit = sweep(a, b, pa, pb, rad, this.bodies, 1, at) >= 0; }
      if (!hit) continue; const res = this.land(h, r.name, sx, sz, at);
      if (res === 'miss') { if (p.iframe && !this.dodged.has(B.serial * 8 + k)) { this.dodged.add(B.serial * 8 + k); if (this.dodged.size > 64) this.dodged.clear(); this.ev('dodged', r.name, 0, at); } continue; } // may still connect later in the window
      r.done |= 1 << k; if (res === 'parry') return; } }
  private land(h: Hit, move: string, sx: number, sz: number, p0: Vec3) { const p = this.player, B = this.boss; if (this.invulnerable) return 'miss'; const res = p.take(h, sx, sz); if (res === 'miss') return res; const dir: Vec3 = [p.x - sx, 0.4, p.z - sz], n = Math.hypot(dir[0], dir[2]) || 1; dir[0] /= n; dir[2] /= n; const pw = clamp(h.dmg / 320, 0.3, 1);
    if (res === 'parry') { const m: Vec3 = [p.x + Math.sin(p.yaw) * 0.6, 1.3, p.z + Math.cos(p.yaw) * 0.6]; this.cue('parryHit', m, 1, dir, 'player'); p.stop = B.stop = steps(HS.parry); B.vx = B.vz = 0; B.common('parried', 0.08); this.ev('parry', move, 0, m); return res; }
    const reaction = p.run?.name;
    const contact = (h.by === 'standard' || h.by === 'body') &&
      (reaction === 'hitHeavy' || reaction === 'hitLight' || reaction === 'blockHeavy' || reaction === 'blockHit');
    if (contact) {
      // Velocity of the point on the pole nearest the victim, with a
      // component away from the attacker. A shield sheds more sideways force.
      const x = b[0]-a[0], z = b[2]-a[2];
      const q = clamp(((p.x-a[0])*x + (p.z-a[2])*z) / (x*x + z*z + 1e-8), 0, 1);
      const vx = lerp(a[0]-pa[0], b[0]-pb[0], q), vz = lerp(a[2]-pa[2], b[2]-pb[2], q);
      // The renderer interpolates the two poses. Put the impact on the
      // edge of the swept haft, not at the middle of the hurt capsule.
      if (res === 'hit') {
        for (let j = 0; j < 3; j++) p0[j] = lerp(lerp(pa[j], pb[j], q), lerp(a[j], b[j], q), .36);
      }
      const k = (res === 'block' ? 1 : .24) * Math.hypot(vx, vz) + .004;
      const ix = vx + k * dir[0], iz = vz + k * dir[2], speed = Math.hypot(ix, iz);
      if (speed > .001) { dir[0] = ix/speed; dir[2] = iz/speed; }
      p.strike(dir[0], dir[2]);
      (B.actor as RigActor).checkSwing?.(res === 'block');
    }
    if (isReaction(reaction)) {
      // The action clock and root still belong to combat. Use the local
      // velocity of the weapon at the struck plate to pose the receiver.
      let dx = dir[0], dz = dir[2];
      if (!contact && h.by !== 'aoe') {
        const ex = b[0]-a[0], ey = b[1]-a[1], ez = b[2]-a[2];
        const t = clamp(((p0[0]-a[0])*ex + (p0[1]-a[1])*ey + (p0[2]-a[2])*ez)/(ex*ex+ey*ey+ez*ez+1e-9),0,1);
        const vx = lerp(a[0]-pa[0], b[0]-pb[0], t), vz = lerp(a[2]-pa[2], b[2]-pb[2], t);
        const inv = 1/(Math.hypot(vx,vz)+.18);
        dx += vx*inv; dz += vz*inv;
        const d = Math.hypot(dx,dz) || 1; dx /= d; dz /= d;
      }
      (p.actor as RigActor).receiveImpact?.(dx, dz, p0, move);
    }
    if (res === 'block' || res === 'break') { const m: Vec3 = [p.x + Math.sin(p.yaw) * 0.45, 1.15, p.z + Math.cos(p.yaw) * 0.45]; this.cue(res === 'break' ? 'guardBreak' : h.dmg > 200 ? 'blockHeavy' : 'blockHit', m, pw, dir, 'player'); p.hold2(res === 'break' ? steps(HS.parry) : 4); if (res === 'break') B.stop = Math.max(B.stop, 6); this.ev(res === 'break' ? 'guardBroken' : 'block', move, h.dmg, m); return res; }
    // The mark drives spray and sparks only. Keep the same root impulse,
    // block and dodge decisions and the same stun clock.
    const early = contact && res === 'hit' && (move === 'sweepR' || move === 'sweepL') &&
      sweepMark(p.actor,dir,p0,B.actor);
    const rig = p.actor as RigActor;
    if (this.o.onCue && rig.onContact) {
      const cue: Cue = { id: 'bossHitPlayer', pos: [p0[0], p0[1], p0[2]], power: pw, dir, actor: 'player' };
      if (early) { this.deferred = cue; this.due = this.frame + 2; }
      else rig.onContact(cue, this.o.onCue);
    }
    else this.cue('bossHitPlayer', p0, pw, dir, 'player');
    p.hold2(steps(HS.taken)); if (h.by !== 'aoe') B.stop = Math.max(B.stop, 3); if (!p.dead && !contact && !isReaction(reaction)) p.actor.flinch(dir[0], dir[2], pw); this.ev('playerHit', move, h.dmg, p0); if (res === 'dead') this.ev('playerDead', move, h.dmg, p0); return res; }
}
export { noInput, inWin };
export type { SimInput };
