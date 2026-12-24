// Headless stand-in for the rig: same contract, no pose. Weapon segments follow plain arcs through each hit window.
import type { Actor, Vec3 } from '../../core/types.ts';
import { PLAYER_COMMON, PLAYER_ATTACKS, BOSS_COMMON, BOSS_P1, BOSS_P2, type Move, type Hit } from '../../core/moves.ts';
import { PLAYER_SKELETON, BOSS_SKELETON, WEAPONS, type WeaponId } from '../../rig/skeleton.ts';
import { clamp, lerp } from './math.ts';
const THRUST = /thrust|pierce|sns\.heavy1/, OVER = /slam|leap|cleave|flip|light3$|heavy1|runAttack/, LEFT = /sweepL|slashL|light2|backhand/, UP = /rush|rollAttack/;
export function moveOf(kind: 'player' | 'boss', clip: string): Move | undefined {
  const i = clip.indexOf('.'); if (i < 0) return (kind === 'player' ? PLAYER_COMMON : BOSS_COMMON)[clip];
  const g = clip.slice(0, i), n = clip.slice(i + 1); return g === 'p1' ? BOSS_P1[n] : g === 'p2' ? BOSS_P2[n] : (PLAYER_ATTACKS as any)[g]?.[n]; }
export class StubActor implements Actor {
  kind: 'player' | 'boss'; x = 0; y = 0; z = 0; yaw = 0; clip: string | null = null; time = 0; done = true; freeze = false;
  loco = { fwd: 0, left: 0, sprint: false, block: 0, turn: 0 }; lookAt: Vec3 | null = null; footfalls: { foot: 'L' | 'R'; power: number }[] = [];
  root: any = null; bones: any[] = []; stance = 'none'; private m?: Move; private rest = new Map<string, Vec3>(); private speed = 1;
  private seg = new Map<string, { a: Vec3; b: Vec3; pa: Vec3; pb: Vec3; fresh: boolean }>();
  constructor(kind: 'player' | 'boss') { this.kind = kind; for (const b of (kind === 'player' ? PLAYER_SKELETON : BOSS_SKELETON).bones) this.rest.set(b.name, b.rest); }
  play(clip: string, o?: { speed?: number; at?: number }) { this.clip = clip; this.time = o?.at ?? 0; this.speed = o?.speed ?? 1; this.done = false; this.m = moveOf(this.kind, clip); this.seg.clear(); }
  stop() { this.clip = null; this.m = undefined; this.done = true; }
  setStance(s: string) { this.stance = s; }
  flinch() {}
  fixedUpdate(dt: number) {
    if (this.clip && this.m && !this.freeze) { this.time += dt * this.speed; if (this.time >= this.m.dur) { if (this.m.loop) this.time -= this.m.dur; else { this.time = this.m.dur; this.done = true; } } }
    const hits = this.m?.hits; if (!hits) return; const ids = new Set<WeaponId>();
    for (const h of hits) if (h.by !== 'aoe') ids.add(h.by === 'body' ? 'standard' : h.by);
    for (const id of ids) { let s = this.seg.get(id); if (!s) { s = { a: [0,0,0], b: [0,0,0], pa: [0,0,0], pb: [0,0,0], fresh: true }; this.seg.set(id, s); }
      s.pa = [...s.a]; s.pb = [...s.b]; this.pose(id, hits, s.a, s.b); if (s.fresh) { s.pa = [...s.a]; s.pb = [...s.b]; s.fresh = false; } } }
  private pose(id: WeaponId, hits: Hit[], a: Vec3, b: Vec3) {
    const boss = this.kind === 'boss', c = this.clip!, w = WEAPONS[id]; let h = hits.find(q => (q.by === id || q.by === 'body') && this.time <= q.t1 + 0.12) ?? hits[0];
    const k = clamp((this.time - h.t0 + 0.02) / (h.t1 - h.t0 + 0.04), 0, 1), y0 = boss ? 1.75 : 1.15; let ang = 0, pit = boss ? -0.24 : -0.08, gf = boss ? 0.7 : 0.35;
    if (c.endsWith('butt')) { // pole reversed, the butt end jabs forward
      ang = Math.PI; pit = 0.35; gf = lerp(-0.4, 0.55, Math.sin(k * Math.PI / 2)); }
    else if (THRUST.test(c)) gf = lerp(boss ? -0.7 : -0.3, boss ? 1.1 : 0.75, Math.sin(k * Math.PI / 2));
    else if (OVER.test(c)) pit = lerp(1.5, boss ? -0.45 : -0.6, k);
    else if (c.endsWith('spin')) ang = lerp(2.2, -4.0, k);
    else { const s = LEFT.test(c) || id === 'bladeL' ? -1 : 1; ang = s * lerp(-1.7, 1.7, k); if (UP.test(c)) pit = lerp(-0.5, 0.5, k); }
    const f = this.yaw + ang, cp = Math.cos(pit), dx = Math.sin(f) * cp, dy = Math.sin(pit), dz = Math.cos(f) * cp;
    const gx = this.x + Math.sin(this.yaw) * gf, gz = this.z + Math.cos(this.yaw) * gf;
    a[0] = gx + dx * w.base; a[1] = y0 + dy * w.base; a[2] = gz + dz * w.base; b[0] = gx + dx * w.tip; b[1] = y0 + dy * w.tip; b[2] = gz + dz * w.tip; }
  bone(name: string, out: { p: Vec3; q: [number, number, number, number] }) { const r = this.rest.get(name)!; const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.p[0] = this.x + r[0] * c + r[2] * s; out.p[1] = this.y + r[1]; out.p[2] = this.z - r[0] * s + r[2] * c; out.q[0] = out.q[2] = 0; out.q[1] = Math.sin(this.yaw / 2); out.q[3] = Math.cos(this.yaw / 2); }
  segment(w: WeaponId, a: Vec3, b: Vec3, pa: Vec3, pb: Vec3) { const s = this.seg.get(w); if (!s) return false; for (let i = 0; i < 3; i++) { a[i] = s.a[i]; b[i] = s.b[i]; pa[i] = s.pa[i]; pb[i] = s.pb[i]; } return true; }
  present() {}
  weaponObject(): any { return null; }
}
