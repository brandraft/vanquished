// The camera: a sprung arm behind the player, a second pair of eyes in a fight, and a few composed shots.
import { hypot2, qrot, quat, vec } from '../rig/math.ts';
import type { PerspectiveCamera } from 'three';
import type { Actor, Vec3 } from '../core/types.ts';
import type { Move } from '../core/moves.ts';
import { clamp, lerp, smooth, wrap, TAU, DEG } from './sim/math.ts';
/** a = start pose, b = end pose (missing = static). Positions are [left, up, forward] of the anchor, or world coordinates. */
export interface Shot { t: number; on: 'world' | 'player' | 'boss'; p: Vec3; l: Vec3; f: number; p2?: Vec3; l2?: Vec3; f2?: number; ease?: 'lin' | 'io' | 'out'; dof?: number; shake?: number; /** the picture needs this much width (aspect): a narrower screen gets a wider lens */ w?: number }
export interface Anchor { x: number; z: number; yaw: number }
const dmp = (r: number, dt: number) => 1 - Math.exp(-r * dt);
/** One quantity of the picture with weight: critically damped, it never exceeds a speed, never a force, and brakes before it arrives. */
class Mass { x = 0; v = 0;
  set(x: number) { this.x = x; this.v = 0; }
  go(goal: number, w: number, vmax: number, amax: number, dt: number) {
    const n = Math.max(1, Math.ceil(dt / .009)), h = dt / n;
    for (let i = 0; i < n; i++) { const gap = goal - this.x, far = Math.abs(gap), s = Math.sign(gap) * Math.min(far * w * .5, Math.sqrt(1.3 * amax * far), vmax);
      this.v += clamp((s - this.v) * w * 2, -amax, amax) * h; this.x += this.v * h; }
  }
}
/** soft maximum: the two arms of the rig hand over without a corner */
const over = (a: number, b: number, s: number) => .5 * (a + b + Math.sqrt((a - b) * (a - b) + s * s));
const shakeNoise = (T: number, a: number, k: number) => Math.sin(T * a + k) * 0.6 + Math.sin(T * a * 1.73 + k * 2.1) * 0.4;
/** The rest of the rig. The eye stands above the player's head and looks a little down: the turning point is his chest, OVER is how far above it the view points, the arm and the lens are those of a man who follows him, not of a landscape. */
const PIVOT = 1.42, ARM = 4.1, REST = .18, OVER = .02, LENS = 43;
/** in a fight: how high the eye stands, and the widest lens. What does not fit makes the rig step back. */
const EYE = 2.5, WIDEST = 50, LONG = Math.tan(LENS * DEG / 2);
export class GameCamera {
  yaw = Math.PI; pitch = REST; dist = ARM; boom = ARM; fov = LENS; px = 0; py = PIVOT; pz = 0; vx = 0; vz = 0; lx = 0; lz = 0; trauma = 0; t = 0; lockW = 0; recentre = 0; recYaw = 0; crit = 0; sprint = 0; kick = 0; yv = 0; tilt = 0; glance = 0; top = 3.6; aYaw = 0; aPitch = -0.045; rp = 0; rv = 0; jp: Vec3 = [0, 0, 0]; jv: Vec3 = [0, 0, 0];
  shots: Shot[] | null = null; shotT = 0; shotDur = 0; blendOut = 0; anchors: Record<'player' | 'boss', Anchor> = { player: { x: 0, z: 0, yaw: 0 }, boss: { x: 0, z: 0, yaw: 0 } }; dof = 0; focus = 5; aspect = 1.78; cut = false; ended = 9;
  private pos: Vec3 = [0, 0, 0]; private look: Vec3 = [0, 0, 0]; private sp: Vec3 = [0, 0, 0]; private sl: Vec3 = [0, 0, 0]; private hp: Vec3 = [0, 0, 0]; private hl: Vec3 = [0, 0, 0]; private hf = 52; cam: PerspectiveCamera; block: ((x: number, z: number) => boolean) | null = null;
  // yaw is the direction the player sees and steers by. The damped
  // bearing can deviate from it considerably during a close crossing.
  private bearing = Math.PI;
  private readonly orbit = new Mass(); private readonly boomOut = new Mass(); private readonly lift = new Mass(); private readonly pan = new Mass(); private readonly nod = new Mass(); private readonly lens = new Mass(); private readonly crown = new Mass(); private readonly arm = new Mass();
  private ox = 0; private oz = 0; private ovx = 0; private ovz = 0; private flank = -1;
  private turn = 0; private tracking = false; private fresh = true;
  private fall = 0; private fallFov = LENS;
  private aim0 = 0; private aimV = 0; private release = 0; private offset = 0; private reach = 0; private rise = 0;
  private readonly sight = { px: 0, pz: 0, bx: 0, bz: 0, high: 0, field: false, turn: 0, prone: 0 };
  private readonly target: PerspectiveCamera['position'];
  constructor(cam: PerspectiveCamera) { this.cam = cam; this.target = cam.position.clone(); }
  // Hard restart only. A normal camera cut may carry motion and shot anchors.
  reset() {
    const { block, aspect } = this;
    this.cam.position.set(0, 0, 0); this.cam.quaternion.identity();
    this.cam.fov = 52; this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    Object.assign(this, new GameCamera(this.cam));
    this.block = block; this.aspect = aspect;
  }
  get inShot() { return !!this.shots; }
  /** the ground was struck: the lens is knocked down once and settles. Hardly any tremble, a film camera has weight */
  shake(a: number) { this.trauma = Math.min(0.62, this.trauma + a * 0.42); this.jv[1] -= Math.min(a, 0.7) * 2.1; }
  snap(x: number, z: number, yaw: number, pitch = REST) { this.px = this.lx = x; this.pz = this.lz = z; this.vx = this.vz = 0; this.release = 0; this.bearing = this.yaw = yaw; pitch = Math.max(REST, pitch); this.fall = this.turn = 0; this.tracking = false; this.fresh = true; this.flank = -1; this.pitch = pitch; this.boom = this.dist = ARM; this.arm.set(this.room(-Math.sin(yaw), -Math.cos(yaw), ARM)); this.fov = LENS; this.lockW = 0; this.ended = 9; this.cut = true; this.yv = this.glance = this.tilt = this.aYaw = this.rp = this.rv = this.kick = 0; this.aPitch = OVER - pitch; this.jp.fill(0); this.jv.fill(0); this.trauma = 0; }
  /** `blend` = seconds to ease from the last shot into the game camera */
  play(shots: Shot[], dur: number, blend = 1) { this.shots = shots; this.shotT = 0; this.shotDur = dur; this.blendOut = blend; }
  stopShot(blend = 0.8) { if (!this.shots) return; this.shots = null; this.blendOut = blend; this.ended = blend > 0 ? 0 : 9; this.fresh = true; if (blend <= 0) this.cut = true; }
  recenter(yaw: number) { this.recentre = 0.45; this.recYaw = yaw; }
  private world(o: Vec3, on: Shot['on'], v: Vec3) { if (on === 'world') { o[0] = v[0]; o[1] = v[1]; o[2] = v[2]; return; } const a = this.anchors[on], s = Math.sin(a.yaw), c = Math.cos(a.yaw); o[0] = a.x + v[0] * c + v[2] * s; o[1] = v[1]; o[2] = a.z - v[0] * s + v[2] * c; }
  /** a blow the lens feels: shoved along (dx, dz), lifted or dropped, rolled */
  jolt(dx: number, dz: number, up: number, roll: number, power = 1) { const v = this.jv; v[0] += dx * power; v[1] += up * power; v[2] += dz * power; this.rv += roll * power; }
  /** foe: root position; `top` = highest thing worth seeing (helm or point of the raised weapon); `air` 0..1 while he travels through the air */
  update(dt: number, p: { x: number; y: number; z: number; yaw: number; chest?: number }, foe: FoeView | null, lookX: number, lookY: number, m: { sprint: boolean; crit: boolean; dead: boolean; combat: boolean; field?: boolean }) {
    // Losing lock used to switch back to the short collision boom on the
    // lethal tick. Keep the last composed view, even if the stick is held.
    // Keep the foreground corridors live as the attacker follows through.
    if (m.dead) {
      if (this.fall === 0) this.fallFov = this.cam.fov;
      this.fall += dt;
      const s = this.sight;
      s.px = p.x; s.pz = p.z; s.bx = foe?.x ?? p.x; s.bz = foe?.z ?? p.z;
      s.high = foe?.high ?? 1.96; s.field = false;
      s.prone = smooth(.26, 1.20, this.fall);
      this.cam.userData.sight = s;
      // Let the edges breathe as the body stretches out and the attacker
      // rises. The rays to both bodies, horizon and eye stay exactly put.
      const lens = this.fallFov + 6.5 * smooth(.18, 1.18, this.fall);
      if (Math.abs(lens - this.cam.fov) > .01) {
        this.cam.fov = lens;
        this.cam.updateProjectionMatrix();
      }
      return;
    }
    this.fall = 0;
    this.t += dt; if (dt > 0) { const vx = (p.x - this.lx) / dt, vz = (p.z - this.lz) / dt, k = dmp(5, dt); if (vx*vx + vz*vz < 900) { this.vx += (vx - this.vx) * k; this.vz += (vz - this.vz) * k; } this.lx = p.x; this.lz = p.z; }
    this.lockW += ((foe ? 1 : 0) - this.lockW) * dmp(foe ? 6 : 3.2, dt); this.crit += ((m.crit ? 1 : 0) - this.crit) * dmp(m.crit ? 7 : 3.5, dt); this.sprint += ((m.sprint ? 1 : 0) - this.sprint) * dmp(3, dt); const lw = this.lockW;
    // pivot: his chest, with a slight lag and a little lead; a roll takes the eye down with him, but only half way
    const kp = dmp(lerp(6.5, 13, lw), dt); this.px += (p.x + this.vx * 0.06 - this.px) * kp; this.pz += (p.z + this.vz * 0.06 - this.pz) * kp; this.py += ((PIVOT + clamp((p.chest ?? 1.3) - 1.3, -1, 0.1) * 0.3) - this.py) * dmp(7, dt);
    if (this.tracking && !foe && !this.shots) {
      // Release from the visible heading, even partway through a turn.
      // Preserve the eye offset and discard the lock spring's momentum.
      this.offset = wrap(this.offset + this.bearing + this.glance - this.yaw);
      this.bearing = this.yaw;
      this.aYaw = this.glance = this.yv = 0;
    }
    this.steer(dt, foe, lookX, lookY);
    const near = this.near;
    const fighting = m.combat && !this.shots;
    const duel = fighting ? foe : null;
    let want = lerp(ARM, ARM + .4 + near * 0.5, lw); want = lerp(want, 3.7, this.crit);
    this.dist += (want - this.dist) * dmp(3, dt);
    const yaw = this.bearing + this.glance + this.crit * 0.62, op = this.pitch + this.tilt * lw - this.crit * 0.05, cp = Math.cos(op), sp = Math.sin(op), bx = -Math.sin(yaw), bz = -Math.cos(yaw), side = 0.82 * lw /* free: he stands in the exact middle */, sx = bz * side, sz = -bx * side;
    // Pikes do not hold the eye back, locked or not: the ones that cross the view are cleared in the shader. Only what a man could not walk round does, and the arm answers it like a weight, without a step.
    if (duel || !dt) this.arm.set(this.dist); else this.arm.go(this.room(bx, bz, this.dist * cp) / cp, 7, 5, 16, dt); this.boom = this.arm.x; const b = this.boom, tight = clamp(1 - b / this.dist, 0, 1);
    const P = this.pos, L = this.look; P[0] = this.px + bx * cp * b + sx; P[2] = this.pz + bz * cp * b + sz; P[1] = Math.max(0.35, this.py + sp * b + tight * .7 - this.crit * 0.55);
    if (duel) this.compose(dt, p, duel);
    else {
      this.turn = 0;
      if (!fighting) this.release = 0;
      // Release into free look around the same pivot. Thumb movement
      // rotates both ends immediately, including the first unlocked frame.
      if (this.release > 0) {
        this.release = Math.max(0, this.release - dt * 2.8);
        const w = smooth(0, 1, this.release);
        P[0] = lerp(P[0], this.px - Math.sin(yaw + this.offset) * this.reach, w);
        P[2] = lerp(P[2], this.pz - Math.cos(yaw + this.offset) * this.reach, w);
        P[1] = lerp(P[1], this.rise, w);
      }
    }
    // aim. Free: along the arm, the man in the middle. Locked: he stands in the left third, the other in the middle, from the mud under his boots to the giant's helm and raised hands.
    const pa = Math.atan2(this.px - P[0], this.pz - P[2]), pd = hypot2(this.px - P[0], this.pz - P[2]); let gYaw = wrap(yaw - 0.0 - this.bearing), gPitch = OVER - op - tight * 0.07, gF = LENS;
    if (duel) { gYaw = this.aYaw; gPitch = this.aPitch; gF = this.fov;
    } else if (foe) { const ba = Math.atan2(foe.x - P[0], foe.z - P[2]), bd = Math.max(1.5, hypot2(foe.x - P[0], foe.z - P[2])); let ax = pa - 10.5 * DEG; const rel = wrap(ba - ax), lim = 6 * DEG; if (rel > lim) ax += Math.min(rel - lim, 7 * DEG); else if (rel < -lim) ax += Math.max(rel + lim, -16 * DEG);
      gYaw = clamp(wrap(ax - this.bearing), -0.6, 0.9); const top = foe.top; this.top += (top - this.top) * dmp(top > this.top ? 10 : 1.6, dt); const up = Math.atan2(this.top + 0.1 - P[1], bd), low = Math.atan2(-0.62 - P[1], pd); gPitch = clamp(lerp((up + low) / 2, 0, 0.12) - this.tilt * 0.5, -0.42, 0.3); gF = clamp((up - low) / DEG + 5, LENS, WIDEST); }
    if (!duel) gF -= this.crit * 8; const kf = foe ? 5.5 : 4; if (!duel) this.aYaw += wrap(gYaw - this.glance * lw - this.aYaw) * dmp(kf, dt); this.aPitch += (gPitch - this.aPitch) * (foe || lw > 0.05 ? dmp(lerp(26, 5, lw), dt) : 1);
    const ly = this.bearing + this.aYaw + this.glance * lw, lp = this.aPitch, far = 12; L[0] = P[0] + Math.sin(ly) * Math.cos(lp) * far; L[2] = P[2] + Math.cos(ly) * Math.cos(lp) * far; L[1] = P[1] + Math.sin(lp) * far;
    this.fov += (gF - this.fov) * dmp(gF > this.fov ? 6 : 2.5, dt); this.kick *= Math.exp(-dt * 7); let F = this.fov + this.kick; this.dof += (0 - this.dof) * dmp(4, dt); let extra = 0;
    if (this.shots) { this.shotT += dt; const T = this.shotT; let i = 0; while (i + 1 < this.shots.length && T >= this.shots[i + 1].t) i++; const s = this.shots[i], t1 = this.shots[i + 1]?.t ?? this.shotDur; let u = clamp((T - s.t) / (t1 - s.t), 0, 1); u = s.ease === 'lin' ? u : s.ease === 'out' ? 1 - (1 - u) ** 3 : u * u * (3 - 2 * u);
      this.world(this.sp, s.on, s.p); this.world(this.sl, s.on, s.l); this.hf = s.f; if (s.p2) { this.world(this.hp, s.on, s.p2); for (let c = 0; c < 3; c++) this.sp[c] = lerp(this.sp[c], this.hp[c], u); } if (s.l2) { this.world(this.hl, s.on, s.l2); for (let c = 0; c < 3; c++) this.sl[c] = lerp(this.sl[c], this.hl[c], u); } if (s.f2) this.hf = lerp(s.f, s.f2, u);
      this.fresh = true; for (let c = 0; c < 3; c++) { this.hp[c] = P[c] = this.sp[c]; this.hl[c] = L[c] = this.sl[c]; } if (s.w && this.aspect < s.w) this.hf = Math.atan(Math.tan(this.hf * Math.PI / 360) * s.w / this.aspect) * 360 / Math.PI; if (s.w && this.aspect < s.w) { const up = Math.hypot(L[0] - P[0], L[1] - P[1], L[2] - P[2]) * Math.tan(this.hf * Math.PI / 360) * Math.min(0.2, 0.13 * (s.w / this.aspect - 1)); L[1] += up; this.hl[1] = L[1]; } /* a tall screen has sky to spare, not water */ F = this.hf; this.dof = s.dof ?? 0; extra = s.shake ?? 0.05; this.focus = Math.hypot(L[0] - P[0], L[1] - P[1], L[2] - P[2]);
      if (T >= this.shotDur) { this.shots = null; this.ended = this.blendOut > 0 ? 0 : 9; } }
    // Only blend back from a compatible shoulder shot. The phase
    // change can end in front of the player, even after a skip. Cut at
    // handoff instead of dragging the eye through the controlled body.
    else if (duel && this.ended < this.blendOut &&
      (hypot2(this.hp[0] - p.x, this.hp[2] - p.z) > 6 ||
       (p.x - this.hp[0]) * Math.sin(pa) + (p.z - this.hp[2]) * Math.cos(pa) < 3)) this.ended = this.blendOut;
    else if (this.ended < this.blendOut) { this.ended += dt; const w = smooth(0, this.blendOut, this.ended); for (let c = 0; c < 3; c++) { P[c] = lerp(this.hp[c], P[c], w); L[c] = lerp(this.hl[c], L[c], w); } F = lerp(this.hf, F, w); }
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this.frameFov = F;
    this.sight.field = !!m.field && !this.shots;
    this.place(dt, p, duel, fighting || this.sight.field, extra);
    this.tracking = !!duel;
  }
  private near = 0;
  /** how far the eye may stand from the player that way: the wagons of the gate, the rim of the ring, the one tree within reach of the road */
  private room(dx: number, dz: number, far: number) {
    const x = this.px, z = this.pz, inward = x * dx + z * dz, c = 25.4 * 25.4 - x * x - z * z; let free = far;
    if (z < 25 && c > 0) free = Math.min(free, Math.sqrt(inward * inward + c) - inward);
    else if (dz < 0 && Math.abs(x + dx * (z - 25) / -dz) > 1.2 /* else it looks through the open middle */) free = Math.min(free, (z - 25.9) / -dz);
    const tx = -9.5 - x, tz = 57.5 - z, on = tx * dx + tz * dz, off = Math.abs(tx * dz - tz * dx); if (on > 0 && off < .7) free = Math.min(free, on - Math.sqrt(.49 - off * off));
    return Math.max(1.3, free);
  }
  /** how far the raised pole stands over his helm in the picture, 0..1 */
  private tall = 0;
  private tip0 = 0; private tipV = 0;
  private steer(dt: number, foe: FoeView | null, lookX: number, lookY: number) {
    if (this.recentre > 0) { this.recentre -= dt; this.bearing += wrap(this.recYaw - this.bearing) * dmp(14, dt); this.pitch += (REST - this.pitch) * dmp(9, dt); }
    let near = 0, d = 9; if (foe) { const dx = foe.x - this.px, dz = foe.z - this.pz; d = hypot2(dx, dz); near = 1 - smooth(2, 8, d);
      // a sprung head, not a rail: it follows firmly at range and calmly when he is on top of you or passing overhead
      const calm = Math.max(1 - smooth(1.0, 3.2, d), foe.air * (1 - smooth(4, 7, d))), w = lerp(8.2, 4.3, calm), max = lerp(3.8, 2.5, calm), desired = Math.atan2(dx, dz) + 0.13, n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n;
      for (let i = 0; i < n; i++) { this.yv += (wrap(desired - this.bearing) * w * w - 2 * w * this.yv) * h; this.yv = clamp(this.yv, -max, max); this.bearing += this.yv * h; }
      this.pitch += (REST - this.pitch) * dmp(4, dt); this.tilt = clamp(this.tilt + lookY * 0.35, -0.12, 0.28); const glance = clamp(this.glance - lookX * .6, -.55, .55);
      this.glance = glance; /* the thumb always gets an answer, locked or not */ }
    else { this.yv *= Math.exp(-dt * 10); this.bearing -= lookX; this.bearing += this.yv * dt; this.pitch = clamp(this.pitch + lookY, -0.42, 1.15); if (lookX || lookY) { this.recentre = 0; this.yv = 0; } }
    if (!foe) { this.bearing += this.glance; this.glance = 0; } this.tilt *= Math.exp(-dt * 1.2); this.glance *= Math.exp(-dt * 1.4); this.bearing = wrap(this.bearing);
    this.near = near;
  }
  /** The fight is one composed two-shot, taken from above and behind the player's shoulder: he stands in the lower half, the giant over him, and the ground they fight for lies open between the two.
   *  Six masses carry it: where the rig stands, how far round, how far back, how high, where it points, how long the lens is. The view is computed from them alone, so nothing can jump. */
  private compose(dt: number, p: { x: number; z: number }, duel: FoeView) {
    const { orbit, boomOut, lift, pan, nod, lens, crown } = this, P = this.pos, aspect = Math.max(1.2, this.cam.aspect), moved = this.tracking && hypot2(p.x - this.ox, p.z - this.oz) > 5 /* he was set down elsewhere: that is a cut */, start = !this.tracking || moved, settle = start && (moved || this.fresh);
    const dx = duel.x - p.x, dz = duel.z - p.z, d = hypot2(dx, dz), bearing = d > .05 ? Math.atan2(dx, dz) : this.bearing, near = 1 - smooth(2, 7, d), swing = duel.swing ?? 0, thumb = this.glance + this.crit * .42;
    if (start) { // take over from wherever the eye is now, or, after a cut, stand in the finished picture at once
      const C = this.cam.position; this.ox = this.px; this.oz = this.pz; this.ovx = this.vx; this.ovz = this.vz;
      orbit.set(Math.atan2(this.px - C.x, this.pz - C.z) - thumb); boomOut.set(hypot2(this.px - C.x, this.pz - C.z)); lift.set(C.y); pan.set(wrap(this.yaw - orbit.x - thumb)); nod.set(this.aPitch); lens.set(this.fov); crown.set(duel.hy ?? 3.4);
      if (settle) { this.ox = p.x; this.oz = p.z; this.ovx = this.ovz = 0; }
    }
    { // the rig walks after the player like an operator with a heavy load
      const n = Math.max(1, Math.ceil(dt / .009)), h = dt / n, w = 11; for (let i = 0; i < n; i++) { let ax = (p.x - this.ox) * w * w - 2 * w * this.ovx, az = (p.z - this.oz) * w * w - 2 * w * this.ovz; const a = hypot2(ax, az), k = a > 52 ? 52 / a : 1; ax *= k; az *= k; this.ovx += ax * h; this.ovz += az * h; this.ox += this.ovx * h; this.oz += this.ovz * h; } }
    // Round him. Two pictures are equally good, he left of the player or right of him. After a crossing the rig goes to the nearer one instead of all the way round.
    const off = lerp(.30, .50, near); let gap = wrap(bearing + this.flank * off - orbit.x); const other = wrap(bearing - this.flank * off - orbit.x);
    if (settle) { orbit.set(bearing + this.flank * off); gap = 0; } else if (d > 1.15 && Math.abs(other) + .8 < Math.abs(gap)) { this.flank = -this.flank; gap = other; }
    if (Math.abs(gap) > 2.3 && gap * orbit.v < 0 && Math.abs(orbit.v) > .5) gap -= Math.sign(gap) * TAU; // half a turn away both ways are equal: keep going
    const behind = smooth(1.0, 1.8, Math.abs(gap)); // calm while they circle, quick when he has slipped past the giant and stands behind him
    orbit.go(orbit.x + gap, lerp(4, 5.5, smooth(1, 2.4, d)), Math.min(lerp(1.8, 2.6, behind), lerp(8.5, 13, behind) / boomOut.x), lerp(8, 14, behind), dt);
    const a = orbit.x + thumb, fx = Math.sin(a), fz = Math.cos(a);
    // How far back. Never nearer to him than his shoulders need, and outside the circle of the steel while it is moving: the picture breathes in with the wind-up and closes on the blow.
    const qx = duel.x - this.ox, qz = duel.z - this.oz, along = qx * fx + qz * fz, across2 = Math.max(0, qx * qx + qz * qz - along * along), R = lerp(4.1, (duel.steel ?? 5.2) + .75, swing);
    let reach = over(lerp(4.6, 5.0, smooth(6, 14, d)) + .6 * this.tall - this.crit * .7, Math.sqrt(Math.max(0, R * R - across2)) - along, .5);
    const pf = this.ox * fx + this.oz * fz, rim = pf + Math.sqrt(Math.max(0, pf * pf + 25.4 * 25.4 - this.ox * this.ox - this.oz * this.oz)), wanted = reach; reach = Math.max(3.1, -over(-reach, -rim, .5));
    const wall = clamp((wanted - reach) / 1.6, 0, 1), legs = duel.legs ?? 0, up = EYE - .6 * wall /* his back to the rim: no room behind him, so the eye comes down to keep both */ - .5 * this.crit + .15 * legs;
    if (settle) { boomOut.set(reach); lift.set(up); } else { boomOut.go(reach, 8, 8, 40, dt); lift.go(up, lerp(5, 8, legs), lerp(1.6, 2.4, legs), lerp(9, 14, legs), dt); }
    const Ex = P[0] = this.ox - fx * boomOut.x, Ez = P[2] = this.oz - fz * boomOut.x, Ey = P[1] = Math.max(.7, lift.x + this.tilt * 1.75);
    // The lens: long enough to make him large, and just wide enough that the helm stays under the upper edge.
    const pa = Math.atan2(p.x - Ex, p.z - Ez), pd = hypot2(p.x - Ex, p.z - Ez), span = wrap(Math.atan2(duel.x - Ex, duel.z - Ez) - pa);
    const feet = Math.atan2(-.04 - Ey, Math.max(1.4, pd - .42)); const top = duel.hy ?? 3.4; if (settle) crown.set(top); else crown.go(top, 6, 6, 40, dt);
    // His helm and both hands stay under the upper edge, and so does whatever comes down on the player. The view gives way a little to a raised pole, no more: its head may leave at the top, or the player would shrink with every wind-up.
    const hd = Math.max(1.6, hypot2((duel.hx ?? duel.x) - Ex, (duel.hz ?? duel.z) - Ez) - .3), high = Math.atan2(crown.x + .10 - Ey, hd), ux = Math.sin(a + pan.x), uz = Math.cos(a + pan.x), ahead = duel.tx === undefined ? 0 : (duel.tx - Ex) * ux + (duel.tz! - Ez) * uz, held = smooth(1.2, 2.6, ahead), load = (duel.load ?? 0) * held;
    const tipAt = load > 0 ? wrap(Math.atan2(duel.tx! - Ex, duel.tz! - Ez) - pa) : 0; let tipUp = held > 0 ? Math.atan2(duel.ty! + .12 - Ey, Math.max(1.6, ahead)) : 0; const hands = duel.ax === undefined ? high : Math.max(Math.atan2(duel.ay! - .05 - Ey, Math.max(1.6, (duel.ax - Ex) * ux + (duel.az! - Ez) * uz)), Math.atan2(duel.ly! - .05 - Ey, Math.max(1.6, (duel.lx! - Ex) * ux + (duel.lz! - Ez) * uz)));
    if (settle || !held) this.tipV = 0; else if (dt > 0) this.tipV += (clamp((tipUp - this.tip0) / dt, -1.2, 1.2) - this.tipV) * dmp(10, dt); this.tip0 = tipUp; tipUp += Math.max(0, this.tipV) * .5;
    const peak = Math.max(high, Math.min(hands, high + .4)), sum = lerp(peak, Math.max(peak, Math.min(tipUp, high + .6)), held * .3) - feet, t = Math.tan(Math.min(1.3, sum) * .5);
    // More than the long lens can hold: first the rig steps back a little, then his boots come down to the lower edge, and the lens opens for the rest.
    this.tall += (held * smooth(-.09, .08, sum - Math.atan(.92 * LONG) - Math.atan((this.heel + .06) * LONG)) - this.tall) * (settle ? 1 : dmp(9, dt));
    const heel = this.heel + .06 + 0.07 * this.tall, head = lerp(.92, .98, this.tall);
    let v = 2 * t / (head + heel); v += (sum - Math.atan(head * v) - Math.atan(heel * v)) / (head / (1 + head * head * v * v) + heel / (1 + heel * heel * v * v));
    const base = LENS - smooth(7, 14, d) * 4 - this.crit * 6, both = Math.atan(Math.tan(Math.min(1.25, Math.abs(span) * .5)) / .70 / aspect) * 2 / DEG /* side by side they need the width */, F = clamp(Math.max(over(over(base, Math.atan(v) * 2 / DEG, 1.5), Math.min(WIDEST, both), 1.5), load * Math.min(WIDEST, Math.atan(Math.tan(Math.min(1.2, Math.abs(tipAt) * .5 / .84)) / aspect) * 2 / DEG)), 36, WIDEST); if (settle) lens.set(F); else lens.go(F, 7, 55, 340, dt);
    // Point it between them; the player never leaves the middle half.
    const half = Math.tan(lens.x * DEG * .5), room = Math.atan(.46 * half * Math.min(1.78, aspect)), edge = Math.atan(.93 * half * aspect), keep = Math.atan(.71 * half * Math.min(1.78, aspect)), mid = clamp(span * .5, -room, room), his = Math.atan(.70 * half * aspect), aim = wrap(pa + clamp(clamp(lerp(mid, clamp(mid, tipAt - edge, tipAt + edge), load), span - his, span + his), -keep, keep) - a); let tip = feet + Math.atan(heel * half); tip = Math.max(tip, Math.min(tip + .24, high - Math.atan(.93 * half))); // the helm before the boots, where both do not fit
    // A sweep brings the pole head down between the eye and the player. The view bows after it, as far as his crown leaves room.
    if (ahead > .6) { const low = Math.max(-.66, Math.atan2(duel.ty! - .15 - Ey, Math.max(1.2, ahead)) + Math.min(0, this.tipV) * .25); tip = lerp(tip, Math.min(tip, Math.max(Math.atan2(top + .05 - Ey, hd) - Math.atan(.86 * half), low + Math.atan(.92 * half))), smooth(.6, 1.4, ahead)); }
    // A heavy head trails what it follows. It leads by that much, so nobody slides out of the picture while the two part.
    if (start) this.aimV = 0; else if (dt > 0) this.aimV += (clamp(wrap(aim - this.aim0) / dt, -1.6, 1.6) - this.aimV) * dmp(9, dt); this.aim0 = aim;
    if (settle) { pan.set(aim); nod.set(tip); } else { pan.go(pan.x + wrap(aim + this.aimV * .2 - pan.x), 8, 2.0, 20, dt); nod.go(tip, 7, 1.3, 11, dt); }
    this.tilt = clamp(this.tilt, -.3, .3); this.turn = smooth(.4, 1.6, Math.abs(orbit.v)); this.fresh = false;
    // The rest of the camera (letting go of the lock, blends, the last view of a dying man) starts from here.
    const heading = a + pan.x, rx = this.px - Ex, rz = this.pz - Ez; this.aYaw = wrap(heading - this.bearing - this.glance * this.lockW); this.aPitch = nod.x; this.fov = lens.x;
    this.release = 1; this.reach = hypot2(rx, rz); this.offset = wrap(Math.atan2(rx, rz) - this.bearing - this.glance - this.crit * .62); this.rise = Ey;
  }
  /** where the player's soles stand: share of the half height below the middle. A phone keeps them clear of the thumbs. */
  private get heel() { return this.cam.aspect > 2 ? .66 : .86; }
  private frameFov = LENS;
  private place(dt: number, p: { x: number; y: number; z: number }, duel: FoeView | null, fighting: boolean, extra: number) {
    const q = this.trauma * this.trauma, T = this.t, P = this.pos, L = this.look;
    { const st = Math.max(1, Math.ceil(dt / 0.009)), h = dt / st; for (let i = 0; i < st; i++) { for (let c = 0; c < 3; c++) { this.jv[c] += (-260 * this.jp[c] - 19 * this.jv[c]) * h; this.jp[c] = clamp(this.jp[c] + this.jv[c] * h, -0.6, 0.6); } this.rv += (-190 * this.rp - 15 * this.rv) * h; this.rp += this.rv * h; } }
    // someone is holding it: never quite still
    const C = this.cam, J = this.jp, hand = this.shots ? 0 : 0.010 + 0.016 * this.sprint, hx = shakeNoise(T, 1.1, 1) * (0.012 * extra * 10 + hand * 1.6), hy = shakeNoise(T, 0.9, 4) * (0.009 * extra * 10 + hand * 1.3);
    C.position.set(P[0] + shakeNoise(T, 37, 0) * 0.09 * q + J[0], Math.max(0.2, P[1] + shakeNoise(T, 41, 2) * 0.1 * q + J[1]), P[2] + shakeNoise(T, 33, 5) * 0.09 * q + J[2]);
    const tx = L[0] + hx + shakeNoise(T, 29, 3) * .2 * q + J[0] * 2.2;
    const ty = L[1] + hy + shakeNoise(T, 31, 1) * .2 * q + J[1] * 2.6;
    const tz = L[2] + J[2] * 2.2, roll = shakeNoise(T, 27, 7) * .02 * q + this.rp;
    this.target.set(tx, ty, tz);
    this.yaw = duel || this.release > 0
      ? Math.atan2(this.target.x - C.position.x, this.target.z - C.position.z)
      : this.bearing;
    C.lookAt(this.target);
    if (fighting) {
      const s = this.sight;
      s.px = p.x; s.pz = p.z;
      if (duel) {
        s.bx = duel.x; s.bz = duel.z;
        s.high = duel.high === undefined ? 1.96 : duel.high;
      } else {
        s.bx = p.x; s.bz = p.z; s.high = 1.96;
      }
      s.turn = this.turn; s.prone = 0;
      C.userData.sight = s;
    } else C.userData.sight = undefined;
    C.rotateZ(roll);
    this.aspect = C.aspect;
    if (Math.abs(C.fov - this.frameFov) > .01) {
      C.fov = this.frameFov;
      C.updateProjectionMatrix();
    }
  }
}
/** what of the enemy has to stay in the picture this step */
const sa: Vec3 = [0, 0, 0], sb: Vec3 = [0, 0, 0], sc: Vec3 = [0, 0, 0], sd: Vec3 = [0, 0, 0], bo: { p: Vec3; q: [number, number, number, number] } = { p: [0, 0, 0], q: [0, 0, 0, 1] };
// Highest point of Orsolt's back ornament in the chest bone's frame.
// When he stoops the top of that frame rises above the helmet.
const crestTip = vec(.79, 1.10, -.73), crest = vec(), chestQ = quat();
export interface FoeView { x: number; z: number; top: number; air: number; high?: number; approach?: number; /** 0..1 while the steel is on its way */ swing?: number; /** how far from his middle it reaches */ steel?: number; /** 0..1 while he loads the blow: its point belongs in the picture */ load?: number; tx?: number; ty?: number; tz?: number; /** 0..1 while a cut at the legs is on its way: its cross-piece passes between them and the eye */ legs?: number;
  hx?: number; hy?: number; hz?: number; ax?: number; ay?: number; az?: number;
  lx?: number; ly?: number; lz?: number; flip?: number;
  cx?: number; cy?: number; cz?: number }
export function seeFoe(o: FoeView, B: { x: number; z: number; phase: 1 | 2; actor: Actor; run: { name: string; t: number; m: Move } | null }, x = B.x, z = B.z) { o.x = x; o.z = z; B.actor.bone('head', bo);
  o.hx = bo.p[0] + x - B.x; o.hy = o.top = bo.p[1] + .65; o.hz = bo.p[2] + z - B.z;
  B.actor.bone('chest', bo);
  chestQ.set(bo.q); qrot(crest, chestQ, crestTip);
  o.cx = bo.p[0] + crest[0] + x - B.x; o.cy = bo.p[1] + crest[1] + .14; o.cz = bo.p[2] + crest[2] + z - B.z;
  B.actor.bone('handR', bo);
  o.ax = bo.p[0] + x - B.x; o.ay = bo.p[1] + .29; o.az = bo.p[2] + z - B.z;
  // His empty hand signals the summons. Both feet pass over his head in a flip.
  B.actor.bone('handL', bo);
  o.lx = bo.p[0] + x - B.x; o.ly = bo.p[1] + .4; o.lz = bo.p[2] + z - B.z;
  o.flip = 0;
  if (B.run?.name === 'flip') {
    B.actor.bone('toeL', bo); const y = bo.p[1];
    B.actor.bone('toeR', bo); o.flip = Math.max(y, bo.p[1]) + .21;
  }
  o.high = Math.max(o.top, o.ay, o.ly, o.flip);
  if (B.actor.segment(B.phase === 2 ? 'bossSword' : 'standard', sa, sb, sc, sd)) { o.tx = sb[0] + x - B.x; o.ty = sb[1]; o.tz = sb[2] + z - B.z; } if (o.tx !== undefined) o.top = Math.max(o.top, Math.min(sb[1], 7), Math.min(sa[1], 5)); const r = B.run;
  const landed = r?.name === 'leap' ? r.t - r.m.hits![0].t0 : -1;
  o.approach = smooth(-.95, -.47, landed) * (1 - smooth(.02, .19, landed));
  o.swing = o.load = o.legs = 0; o.steel = B.phase === 2 ? 4.2 : 5.1;
  if (r?.m.hits) for (let i = 0; i < r.m.hits.length; i++) { const h = r.m.hits[i]; if (h.by === 'aoe' || h.by === 'body') continue; const w = smooth(-.85, -.18, r.t - h.t0) * (1 - smooth(.02, .5, r.t - h.t1)); if (w > o.swing) o.swing = w; const l = smooth(-1.6, -.9, r.t - h.t0) * (1 - smooth(-.10, .06, r.t - h.t0)); if (l > o.load) o.load = l; }
  if (r && (r.name === 'sweepR' || r.name === 'sweepL')) { const t = r.t - r.m.hits![0].t0; o.legs = smooth(-1, -.55, t) * (1 - smooth(.32, .75, t)); }
  o.air = r && (r.name === 'leap' || r.name === 'rush' || r.name === 'flip') && r.t > 0.6 && r.t < r.m.hits![0].t0 + 0.1 ? 1 : 0; return o; }
/** how the lens takes each blow. (px, pz) the player, (bx, bz) the enemy */
export function feel(c: GameCamera, type: string, dmg: number, px: number, pz: number, bx: number, bz: number) {
  let x = bx - px, z = bz - pz; const n = Math.hypot(x, z) || 1; x /= n; z /= n; const side = Math.sin(c.t * 7.3) < 0 ? -1 : 1;
  if (type === 'bossHit') { const k = clamp(dmg / 280, 0.25, 1); c.jolt(x, z, -0.35, 0.16 * side, 0.7 + 2.0 * k); c.shake(0.04 + 0.10 * k); c.kick -= 0.5 + 0.9 * k; }
  else if (type === 'crit') { c.jolt(x, z, -0.5, 0.25 * side, 4.6); c.shake(0.25); c.kick -= 3; }
  else if (type === 'playerHit') { const k = clamp(dmg / 300, 0.45, 1); c.jolt(-x, -z, -0.40, 0.18 * side, 6 * k); c.shake(0.18 + 0.2 * k); c.kick += 1.6 * k; }
  else if (type === 'block') { const k = clamp(dmg / 300, 0.35, 1); c.jolt(-x, -z, -0.30, 0.12 * side, 4.4 * k); c.shake(0.08 + 0.12 * k); c.kick -= 0.6; }
  else if (type === 'guardBroken') { c.jolt(-x, -z, 0.4, 0.2 * side, 6); c.shake(0.3); c.kick += 1.8; }
  else if (type === 'parry') { c.jolt(x, z, 0.1, 0.2 * side, 6.5); c.shake(0.2); c.kick -= 4.5; }
  else if (type === 'broken') { c.jolt(x, z, -0.6, 0.25 * side, 5); c.shake(0.25); c.kick -= 3; }
}
export { DEG };
