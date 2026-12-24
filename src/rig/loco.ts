// Procedural, distance-matched locomotion. Feet are stepped in WORLD space and nailed while planted; the body is a mass carried over them:
// every change of speed kicks springs that throw the hips and chest, so he digs in, brakes, rocks back and settles.
import { hypot2, hypot3, DEG, clamp, damp, lerp, qmul, quat, qweapon, qypr, set3, smooth, vec, wrap } from './math.ts';
import { C, fixQuat, mix, newPose, type Pose } from './pose.ts';
import { march, shelter, breathing } from './clips/boss/performance.ts';
import type { CompiledStance } from './stances.ts';

interface Foot { x: number; z: number; yaw: number; lift: number; pitch: number; down: boolean; sx: number; sz: number; syaw: number; tx: number; tz: number; t: number; dur: number; h: number; q0: number; mode: number; l0: number; p0: number }
const foot = (): Foot => ({ x: 0, z: 0, yaw: 0, lift: 0, pitch: 0, down: true, sx: 0, sz: 0, syaw: 0, tx: 0, tz: 0, t: -1, dur: 0.3, h: 0.06, q0: 0, mode: 0, l0: 0, p0: 0 });
export interface Body { x: number; z: number; yaw: number; loco: { fwd: number; left: number; sprint: boolean; block: number; turn: number; toPost?: boolean }; footfalls: { foot: 'L' | 'R'; power: number }[]; /** the enemy he has in his eye */ lookAt?: ArrayLike<number> | null }
const soft = (x: number, m: number) => m * Math.tanh(x / m);
const ease = (a: number) => a * a * (3 - 2 * a);
const predict = (target: number, now: number, tau: number, t: number) => target * t - (target - now) * tau * (1 - Math.exp(-t / tau));
/** damped spring: [position, velocity] */
const spring = (s: [number, number], k: number, d: number, dt: number, to = 0) => { s[1] += (-k * (s[0] - to) - d * s[1]) * dt; s[0] += s[1] * dt; };
const DUTY0 = 0.62;

export class Loco {
  private readonly steps: Body['footfalls'] = [{ foot: 'L', power: 0 }, { foot: 'R', power: 0 }];
  land(b: Body, side: number, power: number) {
    const step = this.steps[side];
    step.power = power;
    b.footfalls.push(step);
  }
  feet = [foot(), foot()]; phase = 0; vf = 0; vl = 0; amp = 0; run = 0; walk = 0; block = 0; time = 0; dirYaw = 0; leanF = 0; leanL = 0; turnRate = 0; settle = 0; sprint = 0;
  /** what the hands feel of the last change of speed, m/s, body space; the actor's arm spring uses it */ kickF = 0; kickL = 0;
  /** yaw of what he looks at, relative to the body: the chest follows the eyes before the feet do */ aim = 0;
  /** 0 fresh .. 1 spent: deeper, faster breath and lower guard */ tired = 0;
  private a = newPose(); private lastYaw = 0; private lastPlant = 0; private ww: [number, number] = [0, 0]; private seen = false; private duty = DUTY0;
  private sprintStop = false;
  private home = 0;
  private rhythm = 0;
  private opening = 0;
  private postYaw = 0;
  private leavingPost = false;
  leaveStandard(yaw: number) { this.postYaw = yaw; this.leavingPost = true; }
  private leaving = 0;
  private pace = 0;
  private lf: [number, number] = [0, 0]; private ll: [number, number] = [0, 0]; private tf: [number, number] = [0, 0]; private tl: [number, number] = [0, 0]; private sink: [number, number] = [0, 0]; private yawLag: [number, number] = [0, 0]; private still = 0; private hurry = 1; private wait = 1; private carry = 0; private go = false; private nudge = 0; private nudgeAt = 3;
  private springs = [this.lf, this.ll, this.tf, this.tl, this.sink, this.yawLag];
  private transferX: [number, number] = [0, 0];
  private transferZ: [number, number] = [0, 0];
  readonly u: number;
  constructor(u: number) { this.u = u; }
  /** adopt feet from any pose (after a clip) */
  adopt(b: Body, p: Pose) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), u = this.u;
    for (let i = 0; i < 2; i++) { const f = this.feet[i], a = i ? C.footR : C.footL, x = p[a] * u, z = p[a + 1] * u; f.x = b.x + x * c + z * s; f.z = b.z - x * s + z * c; f.lift = Math.max(0, p[a + 2]); f.yaw = b.yaw + p[a + 3]; f.pitch = p[a + 4]; f.down = f.lift < 0.01; f.t = f.down ? -1 : 0; f.dur = 0.22; f.sx = f.x; f.sz = f.z; f.tx = f.x; f.tz = f.z; f.syaw = f.yaw; f.h = Math.max(0.04, f.lift); f.q0 = 0; }
    // He lifts the staff to strike. Its old planting point is no
    // longer under the spike when he walks again.
    this.st.w = 0; this.st.down = false; this.st.vx = this.st.vz = 0;
    this.transferX.fill(0); this.transferZ.fill(0);
    this.opening = this.leaving = 0; this.lastYaw = b.yaw; this.settle = 0; this.sprintStop = false; this.duty = DUTY0;
  }
  reset() { Object.assign(this, new Loco(this.u)); }
  /** the whole man was set down somewhere else */
  move(b: Body, p: Pose) { this.adopt(b, p); this.st.w = 0; this.clear(); }
  clear() { this.home = this.pace = 0; this.vf = this.vl = this.leanF = this.leanL = this.turnRate = this.kickF = this.kickL = 0; for (const s of this.springs) s[0] = s[1] = 0; this.seen = this.go = false; this.lastPlant = -1; this.carry = this.sprint = 0; this.hurry = this.wait = 1; for (const f of this.feet) f.mode = f.l0 = f.p0 = f.q0 = 0; this.nudge = 0; this.nudgeAt = this.time + 3; this.still = 0; }
  /** keep velocities warm while a clip plays, so leaving it does not restart the gait from zero */
  track(b: Body, dt: number) { this.home = this.pace = 0; const k = damp(12, dt); this.vf += (b.loco.fwd - this.vf) * k; this.vl += (b.loco.left - this.vl) * k; this.lastYaw = b.yaw; this.amp *= 1 - damp(6, dt); this.run *= 1 - damp(4, dt); this.kickF = this.kickL = 0; for (const s of this.springs) spring(s, 90, 14, dt); this.leanF = this.lf[0]; this.leanL = this.ll[0]; const c = Math.cos(b.yaw), s = Math.sin(b.yaw); this.ww[0] = b.loco.left * c + b.loco.fwd * s; this.ww[1] = -b.loco.left * s + b.loco.fwd * c; this.seen = true; this.still = 0; }

  update(b: Body, st: CompiledStance, dt: number, o: Pose) {
    if (dt <= 0) dt = 1e-6;
    const u = this.u, ru = Math.sqrt(u), W = st.def.weight, big = u > 1.3; this.time += dt;
    const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw), tf = b.loco.fwd, tl = b.loco.left, wx = tl * cy + tf * sy, wz = -tl * sy + tf * cy; // world velocity of the root, as it really is
    if (!this.seen) { this.ww[0] = wx; this.ww[1] = wz; this.seen = true; }
    const dvx = wx - this.ww[0], dvz = wz - this.ww[1]; this.ww[0] = wx; this.ww[1] = wz; const dF = clamp(dvx * sy + dvz * cy, -1.5, 1.5), dL = clamp(dvx * cy - dvz * sy, -1.5, 1.5); this.kickF = dF; this.kickL = dL;
    // where the speed is heading: the simulation approaches its goal exponentially, so the slope tells the goal
    const tau = big ? 0.2 : 0.055; let px = wx + dvx / dt * tau, pz = wz + dvz / dt * tau; { const m = hypot2(px, pz), top = big ? 9 : 7; if (m > top) { px *= top / m; pz *= top / m; } }
    const want = hypot2(px, pz), now = hypot2(wx, wz), pf = px * sy + pz * cy, pl = px * cy - pz * sy, kv = damp(lerp(18, 7, big ? W : 0), dt); this.vf += (pf - this.vf) * kv; this.vl += (pl - this.vl) * kv;
    const speed = Math.max(now, want * 0.8), v = speed / ru, moving = this.go = want > 0.12 && (now < 0.5 || want > now * (this.go ? 0.35 : 0.6));
    this.amp += ((moving ? smooth(0.05, 1.1, v) : 0) - this.amp) * damp(big ? 5.9 : moving ? 12 : 8, dt); this.run += ((moving ? smooth(1.9, 3.4, v) : 0) - this.run) * damp(moving ? 9 : 7, dt); this.sprint += ((b.loco.sprint ? smooth(4, 6, v) : 0) - this.sprint) * damp(6, dt);
    this.home = clamp(this.home + (b.loco.toPost ? 1.35 : -1.8)*dt,0,1);
    // Keep a step begun in combat when he turns for home. Change the
    // timing and the weight carried on that leg over the first stride.
    this.leaving += dt;
    const longStep = big ? smooth(.11, .54, this.leaving) : 0;
    // At thrusting distance shorten the backswing and gather him
    // behind his guard. Carry that change over part of a step.
    const room = big && b.lookAt ? hypot2(b.lookAt[0]-b.x,b.lookAt[2]-b.z) : 9;
    const space = smooth(3.14,4.76,room);
    if (big) this.opening += (space-this.opening)*damp(8,dt);
    const freedom = longStep*smooth(.19,.92,this.opening)*(1-.62*this.pace);
    const oldWalk=this.walk;
    this.walk += ((moving ? 1 : 0) - this.walk) * damp(7, dt); this.block += (clamp(b.loco.block, 0, 1) - this.block) * damp(24, dt);
    this.pace += ((moving ? smooth(1.85,3.24,speed) : 0) - this.pace) * damp(8,dt);
    const run = lerp(this.run, this.pace, longStep), amp = this.amp, spr = this.sprint, stride = u * (0.68 + 0.42 * v);
    // At a shuffle, shorten the stride before letting cadence drop.
    // Otherwise a turn in place can spend almost a second on one leg.
    const haste = Math.max(smooth(.45,2.2,Math.abs(this.turnRate)), smooth(.14,1.6,Math.abs(this.vl))*.72);
    const period = clamp(.48 + 1.62/Math.max(1,speed), .77, 1.63);
    const T = lerp(Math.min(big ? .693 : Infinity, stride / Math.max(speed, 0.35 * ru)), lerp(period, .76, haste), longStep);
    this.duty += (lerp(lerp(lerp(big ? .658 : .62, .38, run), .32, spr), lerp(.615,.427,this.pace),longStep) - this.duty) * damp(7, dt);
    const duty = this.duty;
    this.turnRate += (wrap(b.yaw - this.lastYaw) / dt - this.turnRate) * damp(12, dt); this.lastYaw = b.yaw;
    // blended carry pose
    const A = this.a; { const fwd = smooth(0.35, 0.85, this.vf / Math.max(speed, 0.5)); this.carry += (run * clamp(amp * 1.5, 0, 1) * (st.def.staff || big ? 1 : fwd) - this.carry) * damp(big ? 9 : spr > 0.2 ? 9 : 5.5, dt); mix(A, st.idle, st.walk, this.walk * (1 - this.carry) * (big ? 1 : 0.35 + 0.65 * fwd)); } mix(A, A, st.run, this.carry); /* weapons are only carried for running when he runs somewhere; circling, they stay on the enemy */ mix(A, A, st.block, this.block); o.set(A);
    if(big && st.def.staff){
      // Ease the long lever into the first stride. The wet yard
      // trails the start of a step by a fraction of a tick.
      const lag=.37*(this.walk-oldWalk)*(1-this.carry);
      for(let j=C.mainQ;j<C.mainQ+4;j++)o[j]+=lag*(st.idle[j]-st.walk[j]);
      fixQuat(o,C.mainQ);
      // When the boots brake the ribs turn back a beat later.
      o[C.torso] += .69*(this.walk-oldWalk)*(st.idle[C.torso]-st.walk[C.torso]);
    }
    const L = this.feet;
    const maxTurn = (big ? 42 : 55) * DEG;
    // ground covered in t seconds while the speed settles to its goal
    if (moving) {
      this.sprintStop = false;
      if (this.settle <= 0) { // push off: the foot that is further behind swings first, at once
        this.duty = DUTY0; const d0 = L[0].x * px + L[0].z * pz, d1 = L[1].x * px + L[1].z * pz; let i = d0 < d1 ? 0 : 1; if (!L[0].down && L[1].down) i = 0; else if (!L[1].down && L[0].down) i = 1; const underway = big && !L[i].down ? clamp(L[i].t, .11, .81) * (1-DUTY0) : .04;
        this.phase = (DUTY0 + underway + i * 0.5) % 1; }
      this.settle = 1;
      // a planted foot that is running out of leg hurries the cycle
      let need = 1; const dirx = px / (want || 1), dirz = pz / (want || 1), back = 0.52 * u + 0.1 * run * u; for (let i = 0; i < 2; i++) { const f = L[i], p = (this.phase + i * 0.5) % 1; if (p < this.duty && f.down) { const beh = (b.x - f.x) * dirx + (b.z - f.z) * dirz, left = (this.duty - p) * T, room = Math.max(0.012, (back - beh) / Math.max(0.3, now)); need = Math.max(need, Math.min(2.2, left / room)); } }
      this.hurry += (need - this.hurry) * damp(need > this.hurry ? 22 : 9, dt); const boost = this.hurry * this.wait; let slow = 1;
      this.phase = (this.phase + dt / T * boost) % 1;
      for (let i = 0; i < 2; i++) {
        const f = L[i], p = (this.phase + i * 0.5) % 1, q = p >= duty ? (p - duty) / (1 - duty) : -1, a = i ? C.footR : C.footL;
        if (q >= 0) {
          const lift0 = f.down || f.t < 0 || f.mode !== 1; if (lift0) { f.mode = 1; f.down = false; f.sx = f.x; f.sz = f.z; f.syaw = f.yaw; f.q0 = q; f.tx = f.x; f.tz = f.z; f.l0 = f.lift; f.p0 = big && freedom < .65 ? -1 : f.pitch; }
          f.t = q; let qq = clamp((q - f.q0) / Math.max(1e-3, 1 - f.q0), 0, 1); const left = (1 - q) * (1 - this.duty) * T / boost, sp = amp * (1 - run * 0.3 * (1-longStep)), nar = lerp(1, lerp(lerp(0.72, 0.42, run), .48, longStep), amp * smooth(0.3, 1, Math.abs(this.vf) / (speed + 0.1)));
          const hx = A[a] * u * nar, hz = A[a + 1] * u * (1 - sp), by = b.yaw + clamp(this.turnRate, -5, 5) * Math.min(0.12, left) * 0.8, c = Math.cos(by), s = Math.sin(by), mid = this.duty * T * lerp(.5, .466-.125*run, longStep) / Math.sqrt(boost), reach = Math.min(mid * want, 0.5 * u) / (want || 1);
          let tx = b.x + predict(px, wx, tau, left) + px * reach + hx * c + hz * s, tz = b.z + predict(pz, wz, tau, left) + pz * reach - hx * s + hz * c, jump = hypot2(tx - f.tx, tz - f.tz), fresh0 = lift0 || qq < 0.05;
          if (!fresh0 && jump > 0.45 * u && q > 0.7) { tx = f.tx; tz = f.tz; } // too late to change it: he lands and the next step corrects
          else if (!fresh0 && jump > 0.45 * u) { f.sx = f.x; f.sz = f.z; f.syaw = f.yaw; f.q0 = q; f.l0 = f.lift; f.p0 = f.pitch; f.tx = tx; f.tz = tz; qq = 0; } // he changed his mind in mid-step: the foot goes on from where it is
          const fresh = fresh0 ? 1 : damp(30, dt); slow = Math.min(slow, left * (5.5 + 0.5 * speed) / Math.max(0.01, hypot2(tx - f.x, tz - f.z) * 1.0)); f.tx += (tx - f.tx) * fresh; f.tz += (tz - f.tz) * fresh;
          const e = ease(qq + longStep*(.26 - .32*run)*qq*(1-qq)); f.x = lerp(f.sx, f.tx, e); f.z = lerp(f.sz, f.tz, e);
          const fy = by + lerp(A[a + 3], (i ? -5 : 5) * DEG + this.dirYaw * 0.55, amp); f.yaw = f.syaw + wrap(fy - f.syaw) * ease(Math.min(1, qq * 1.25));
          const unarmed = !big && st.idle[C.mainFree] > 0.5;
          const hh = lerp(lerp(0.06, 0.085, big ? W : 0), big ? .21 - .09*longStep : unarmed ? 0.19 : 0.278, run) + (unarmed ? 0.05 : 0.09) * spr;
          // Redirecting a swing starts from the height already gained. A second
          // full lift would fold the knee over the hip when sprinting sideways.
          const loft = unarmed ? .8 : lerp(.8,.62,run);
          const liftPhase = lerp(qq, ease(qq), freedom*.58*(1-run));
          const arc = Math.sin(Math.PI * Math.pow(liftPhase, lerp(loft,.60+.35*run+freedom*.14*(1-run),longStep))) * smooth(0, 0.1, qq);
          const carry = f.l0 * (1 - qq) * (1 - qq);
          const height = carry + Math.max(0, hh - carry) * arc;
          // A restart can leave only a few ticks of swing. Lift the
          // boot vertically before spending that turn in the air.
          const replant = f.q0 > .75 || (Math.abs(this.turnRate) > 2.15 && Math.abs(wrap(f.syaw-fy)) > .37);
          f.lift = big && f.lift < .004 && height > .024 && replant ? .018 : height;
          const bk = big ? (Math.abs(this.dirYaw) > 1.75 || this.vf < -0.3 ? 0.35 : 1) : lerp(0.35, 1, smooth(-0.75, 0.15, this.vf));
          const toeOff = lerp(lerp(38, big ? 64 : 73, run), lerp(40,68,run), longStep) * (1 - smooth(0.12, lerp(lerp(.6, .75, run), lerp(.55, 1.01, run), longStep), qq));
          const contact = lerp(18, 6, run) * smooth(0.6, 0.95, qq);
          f.pitch = (toeOff * bk - contact * bk) * DEG * amp;
          if (f.p0 !== -1) f.pitch = lerp(f.p0, f.pitch, smooth(0, big ? .6-.29*freedom : 0.25, qq));
        } else {
          if (!f.down) { f.down = true; f.t = -1; f.lift = 0; this.land(b, i, lerp(0.35, 1, run) + spr * 0.3); this.lastPlant = this.time; }
          const s = p / duty, bk = this.vf < -0.3 ? 0.4 : 1; f.pitch = (-lerp(18, 6, run) * (1 - smooth(0, 0.16, s)) + lerp(lerp(34, big ? 58 : 66, run), lerp(40,68,run), longStep) * smooth(lerp(lerp(.62, big ? .5 : .39, run), .74-.13*run,longStep), 1, s) * bk) * DEG * amp;
          const over = wrap(f.yaw - b.yaw - A[a + 3] * 0.5); if (Math.abs(over) > maxTurn) f.yaw -= over - Math.sign(over) * maxTurn; // the ball of the foot turns in the mud
        }
      }
      this.wait += (clamp(slow, 0.2, 1) - this.wait) * damp(8, dt); // smooth: it also moves the landing spot
    } else { this.wait = 1; // brake on the foot in the air, then bring the feet home one at a time
      if (this.settle > 0.9) this.sprintStop = !big && spr > 0.4;
      // After a sprint let the high boot finish its arc. Leave the other
      // boot planted if it can carry the idle weight without a shuffle.
      if (this.nudge) this.sprintStop = false;
      if (this.settle > 0) this.settle = this.settle > 0.9 ? 0.9 : Math.max(0, this.settle - dt * 5);
      const n = this.nudge;
      for (let i = 0; i < 2; i++) {
        const f = L[i], g = L[1 - i], a = i ? C.footR : C.footL, sgn = i ? -1 : 1, hx = (A[a] + sgn * n * 0.018) * u, hz = (A[a + 1] + sgn * n * 0.045) * u, dx0 = predict(px, wx, tau, 0.4), dz0 = predict(pz, wz, tau, 0.4);
        const tx = b.x + dx0 + hx * cy + hz * sy, tz = b.z + dz0 - hx * sy + hz * cy, ty = b.yaw + A[a + 3] + n * 5 * DEG, err = hypot2(tx - f.x, tz - f.z) / u, ey = Math.abs(wrap(ty - f.yaw));
        if (f.down) {
          f.pitch *= 1 - damp(14, dt); const over = wrap(f.yaw - ty); if (Math.abs(over) > maxTurn) f.yaw -= over - Math.sign(over) * maxTurn;
          const gerr = hypot2(b.x + dx0 + (A[i ? C.footL : C.footR] * cy + A[(i ? C.footL : C.footR) + 1] * sy) * u - g.x, b.z + dz0 + (-A[i ? C.footL : C.footR] * sy + A[(i ? C.footL : C.footR) + 1] * cy) * u - g.z) / u;
          const correct = this.sprintStop ? err > 0.195 || ey > 32 * DEG : err > 0.055 || ey > 22 * DEG;
          if (correct && g.down && this.time - this.lastPlant > (big ? 0.09 : 0.05) && !(gerr > err * 1.6)) { f.down = false; f.mode = 2; f.t = 0; f.q0 = 0; f.dur = big ? lerp(0.267, 0.332, clamp(err * 2, 0, 1)) : lerp(0.17, 0.26, clamp(err * 2, 0, 1)); f.sx = f.x; f.sz = f.z; f.syaw = f.yaw; f.tx = tx; f.tz = tz; f.h = clamp(0.035 + err * 0.16 + ey * 0.03, 0.035, big ? 0.10 : 0.09); }
        } else {
          if (this.settle === 0.9 || f.t < 0 || f.mode !== 2) { f.mode = 2; f.sx = f.x; f.sz = f.z; f.syaw = f.yaw; f.tx = tx; f.tz = tz; f.t = 0; f.dur = big ? 0.3 : 0.15; f.h = Math.max(0.02, f.lift * 0.9); f.q0 = -1; }
          f.t += dt / f.dur; const q = clamp(f.t, 0, 1), e = ease(q), kt = damp(30, dt); f.tx += (tx - f.tx) * kt; f.tz += (tz - f.tz) * kt;
          let ex = f.tx, ez = f.tz;
          if (f.q0 < 0) {
            const l = hypot2(ex - f.sx, ez - f.sz), m = 0.55 * u + (this.sprintStop ? 1.65 * f.h : 0);
            ex += this.vf * 0.02 * sy; ez += this.vf * 0.02 * cy;
            if (l > m) { ex = f.sx + (ex - f.sx) * m / l; ez = f.sz + (ez - f.sz) * m / l; }
          }
          f.x = lerp(f.sx, ex, e); f.z = lerp(f.sz, ez, e); f.yaw = f.syaw + wrap(ty - f.syaw) * e;
          f.lift = f.q0 < 0 ? f.h * (1 - q * q) : f.h * Math.sin(Math.PI * q * q * (3 - 2 * q)); f.pitch = f.q0 < 0 ? f.pitch * (1 - damp(16, dt)) : 22 * Math.sin(Math.PI * Math.min(1, q * 1.5)) * DEG;
          // A braking half-step can begin just after the foot leaves
          // the mud. It still needs to clear the ground on the way home.
          if (big && f.q0 < 0 && f.h < .071) {
            const travel = hypot2(ex-f.sx,ez-f.sz);
            f.lift += (.071-f.h)*smooth(.1,.48,travel)*Math.sin(Math.PI*e);
          }
          if (q >= 1) { f.down = true; f.t = -1; f.lift = 0; f.pitch = 0; f.q0 = 0; this.lastPlant = this.time; this.land(b, i, big ? 0.45 : 0.25); }
        }
      }
    }
    for (let i = 0; i < 2; i++) { const f = L[i], a = i ? C.footR : C.footL, dx = f.x - b.x, dz = f.z - b.z; o[a] = (dx * cy - dz * sy) / u; o[a + 1] = (dx * sy + dz * cy) / u; o[a + 2] = f.lift; o[a + 3] = wrap(f.yaw - b.yaw); o[a + 4] = f.pitch; }

    // Keep the foot solver separate from the upper-body springs. Duty is
    // sampled before push-off, which can reset this.duty for the next tick.
    // Feet can choose a new lead on a sudden reversal. Ease the arm
    // swing and ribcage into that beat instead of jumping half a cycle.
    if (longStep && amp > .07) {
      const delta = wrap((this.phase - this.rhythm)*2*Math.PI)/(2*Math.PI);
      this.rhythm += clamp(delta, -dt/T, 1.8*dt/T);
    } else this.rhythm = this.phase;
    this.balance(st, dt, o, speed, duty);
    if (big) {
      // A heavy body moves onto the boot under it as the other lifts.
      // Damped transfer keeps a shuffle or pivot from moving the hip
      // instantly, even on the frame the AI changes direction.
      const l = smooth(.001, .065, o[C.footR+2]);
      const r = smooth(.001, .065, o[C.footL+2]);
      const load = (1 - run) * .52 * (1 - longStep*amp);
      // When both boots are left behind by a tight pivot, stay
      // with them while the first boot comes around.
      const mid = (o[C.footL] + o[C.footR]) * .5;
      const pivot = (1-smooth(.015,.10,amp)) * smooth(.074,.138,Math.abs(mid));
      const x = l * (o[C.footL] - o[C.hips]) + r * (o[C.footR] - o[C.hips]);
      const z = l * (o[C.footL+1] - o[C.hips+2]) + r * (o[C.footR+1] - o[C.hips+2]);
      spring(this.transferX, 220, 25, dt, soft(x * load + mid * pivot, .083));
      spring(this.transferZ, 220, 25, dt, soft(z * load, .091));
      o[C.hips] += this.transferX[0]; o[C.hips+2] += this.transferZ[0];
    }
    if (longStep && amp > 0) this.procession(o, duty, longStep*ease(amp));
    if (freedom && amp > 0) march(o, this.rhythm, duty, freedom*ease(amp),
      this.pace, this.dirYaw, smooth(.12,1.24,-this.vf), this.home);
    if (big && longStep > freedom) shelter(o, this.rhythm, duty, (longStep-freedom)*ease(amp));
    // A withdrawing giant still has to cross onto the support foot. His
    // belt follows the lead leg while the foot outside the turn catches up.
    if (big) {
      const backing = smooth(.66,1.45,-this.vf);
      const bias = longStep*ease(amp)*backing*(1-run)*.014;
      o[C.hips] += bias * Math.cos((this.rhythm-.5*duty)*Math.PI*2);
      // Lean into the staff as the rear foot swings back.
      if (st.def.staff) o[C.hips+2] += .008*backing*longStep*(1-run)*smooth(.05,.13,o[C.footL+1])*smooth(.005,.056,o[C.footR+2]);
      // Settle onto the leading boot if the other has to catch up.
      const reach = st.def.staff ? smooth(.305,.456,o[C.footL+1])*(1-smooth(.005,.13,o[C.footL+2])) : 0;
      o[C.hips+1] -= .051*reach; o[C.hips+2] += .041*reach;
    }
    this.idle(st, dt, o);
    // Use stride velocity for the heavy ferrule. Predicting from a
    // one-frame change in speed during hit-stop can swing the tip by metres.
    if (st.def.staff && this.home < 1) this.staff(b, big ? this.vl * cy + this.vf * sy : px,
      big ? this.vf * cy - this.vl * sy : pz, cy, sy, T, dt, o, st.def.weight);
    if (this.home) this.weary(o, !!st.def.staff);
    if (this.leavingPost) {
      // Keep the blade across the front of the post until he is clear
      // of the man at his shoulder. Only then let it trail behind him.
      const turn = Math.abs(wrap(b.yaw-this.postYaw)), keep = 1-smooth(.21,1.02,turn);
      if (!keep || st.def.staff) this.leavingPost=false;
      else {
        qweapon(this.sq,set3(this.tip,-.92,-.414,-.142),set3(this.edge,-.26,-.76,.43));
        const j=C.mainQ, a=o[j]*this.sq[0]+o[j+1]*this.sq[1]+o[j+2]*this.sq[2]+o[j+3]*this.sq[3]<0?-keep:keep;
        for (let k=0;k<4;k++) o[j+k]=o[j+k]*(1-keep)+this.sq[k]*a;
        fixQuat(o,j);
      }
    }
  }

  // One cycle between successive contacts of the same boot. Let the
  // hips climb above the loaded leg and drop slightly in double support.
  private procession(o: Pose, duty: number, a: number) {
    const phase = this.rhythm * Math.PI*2, stance = phase - Math.PI*duty;
    const run = this.pace, side = Math.abs(Math.sin(this.dirYaw));
    const shift = Math.cos(stance), high = Math.cos(2*stance), turn = Math.cos(phase-.19);
    const h = a*(1 - .35*side);
    o[C.hips] = lerp(o[C.hips],(.029-.014*run)*shift, a);
    o[C.hips+1] = lerp(o[C.hips+1],lerp(-.03+.016*high,-.085-.049*high,run),a);
    o[C.hips+2] = lerp(o[C.hips+2],.012+.024*run,a);
    o[C.hipsR] = lerp(o[C.hipsR],this.dirYaw*.55-(.094+.042*run)*turn,h);
    o[C.hipsR+2] = lerp(o[C.hipsR+2],.049*shift,h);
    o[C.torso] = lerp(o[C.torso],this.dirYaw*.26-.09+(.11+.05*run)*Math.cos(phase+.05),h);
    o[C.torso+1] = lerp(o[C.torso+1],.115+.132*run-.025*high,h);
    o[C.torso+2] = lerp(o[C.torso+2],-.021-.035*shift,h);
    o[C.shrugR] = lerp(o[C.shrugR],-.024+.062*turn,h);
    o[C.shrugL] = lerp(o[C.shrugL],-.06-.052*turn,h);
  }

  // A right hand trailing iron. The stock runs forward and up from
  // its butt, the sword points down and back from the hilt. Both skim
  // the water. During the first step let the arms take up the weight.
  private weary(o: Pose, post: boolean) {
    const w = ease(this.home), beat = Math.cos(this.rhythm*2*Math.PI)*this.amp;
    o[C.look] *= 1-w;
    o[C.head+1] = lerp(o[C.head+1],.52+.032*beat,w);
    o[C.torso+1] = lerp(o[C.torso+1],.33+.08*beat,w);
    o[C.torso] = lerp(o[C.torso],.165+.079*beat,w);
    o[C.torso+2] = lerp(o[C.torso+2],.085,w);
    o[C.shrugR] = lerp(o[C.shrugR],-.18,w);
    o[C.shrugL] = lerp(o[C.shrugL],-.13,w);
    o[C.offFree] = lerp(o[C.offFree],.91,w);
    o[C.off+1] = lerp(o[C.off+1],-.669,w);
    o[C.off+2] = lerp(o[C.off+2],.081-.14*beat,w);
    o[C.mainRoot] = lerp(o[C.mainRoot],1,w);
    const y = post ? 1.62+.04*beat : 1.34-.055*beat;
    o[C.main] = lerp(o[C.main],-.528,w);
    o[C.main+1] = lerp(o[C.main+1],y/this.u,w);
    o[C.main+2] = lerp(o[C.main+2],.066+.049*beat,w);
    if (post) {
      set3(this.tip,.065,y-.015,.70+.05*beat);
      set3(this.edge,.45,-.33,.83);
      o[C.slide] = lerp(o[C.slide],(hypot3(this.tip[0],this.tip[1],this.tip[2])-1.35)/this.u,w);
    } else {
      const drop = (.025-y)/2.25;
      set3(this.tip,-.19,drop,-Math.sqrt(1-drop*drop-.19*.19));
      set3(this.edge,-.3,-.75,.4);
    }
    qweapon(this.sq,this.tip,this.edge);
    const j=C.mainQ, a=o[j]*this.sq[0]+o[j+1]*this.sq[1]+o[j+2]*this.sq[2]+o[j+3]*this.sq[3]<0?-w:w;
    for (let k=0;k<4;k++) o[j+k]=o[j+k]*(1-w)+this.sq[k]*a;
    fixQuat(o,j);
    o[C.mainRad] = hypot3(o[C.main],o[C.main+1],o[C.main+2]);
    o[C.offRad] = hypot3(o[C.off],o[C.off+1],o[C.off+2]);
  }

  private balance(st: CompiledStance, dt: number, o: Pose, speed: number, duty: number) {
    const big = this.u > 1.3, W = st.def.weight, dF = this.kickF, dL = this.kickL;
    const run = this.run, amp = this.amp, spr = this.sprint;
    // ── the mass. A change of speed throws it; the chest follows the hips late and swings past
    const kh = big ? 26 : 46, kt = big ? 20 : 40; this.lf[1] += dF * kh; this.ll[1] += dL * kh; this.tf[1] += dF * kt; this.tl[1] += dL * kt; this.sink[1] -= hypot2(dF, dL) * (big ? 0.10 : 0.17);
    const k1 = big ? 42 : 95, d1 = big ? 6.5 : 10.5, k2 = big ? 26 : 62, d2 = big ? 4.6 : 7.4; spring(this.lf, k1, d1, dt); spring(this.ll, k1, d1, dt); spring(this.tf, k2, d2, dt); spring(this.tl, k2, d2, dt); spring(this.sink, big ? 60 : 120, big ? 9 : 14, dt); spring(this.yawLag, big ? 40 : 110, big ? 8 : 13, dt, clamp(-this.turnRate * (big ? 0.10 : 0.055), -0.45, 0.45));
    const LF = soft(this.lf[0], 15), LL = soft(this.ll[0], 14), TF = soft(this.tf[0], 15), TL = soft(this.tl[0], 13); this.leanF = LF; this.leanL = LL; const sink = clamp(this.sink[0], -0.10, 0.03);
    const ph = this.rhythm * Math.PI * 2, mid = duty * 0.5 * Math.PI * 2, c2 = Math.cos(2 * (ph - mid)), c1 = Math.cos(ph - mid), sw = Math.cos(ph - 0.12), late = big ? 0.42 : 0.30, c1t = Math.cos(ph - mid - late), swt = Math.cos(ph - 0.12 - late), c2t = Math.cos(2 * (ph - mid) - late); // sw: +1 when the left foot is furthest forward
    const bw = lerp(1, 1.5, W * (1 - run)); let dy = speed > 0.1 ? Math.atan2(this.vl, this.vf) : 0; const bk = Math.abs(dy) > 1.95; if (bk) dy = wrap(dy + Math.PI);
    const pivot = (clamp(dy, -1.2, 1.2) * amp - this.dirYaw) * damp(9, dt);
    this.dirYaw += big ? clamp(pivot,-dt*3.45,dt*3.45) : pivot;
    const across = Math.abs(Math.sin(this.dirYaw)), fw = 1 - across * 0.6, bossy = big ? 1.5 : 1;
    o[C.hips] += amp * lerp(0.030, 0.012, run) * bw * bossy * c1 + LL * 0.0036;
    o[C.hips + 1] += amp * (lerp(0.018 * bw, (big ? -0.040 : -0.056) - 0.008 * spr, run) * c2 - lerp(0.024 + 0.02 * W, 0.075 + 0.03 * spr, run)) + sink;
    o[C.hips + 2] += amp * lerp(0.008, 0.045, run) + LF * 0.0042;
    // Let the loaded leg straighten at a walk. A running stride already
    // has an airborne phase and needs the deeper landing compression.
    const armed = !big && st.idle[C.mainFree] < 0.5 && !st.def.staff;
    if (armed) o[C.hips + 1] += amp * (1 - run) * (1 - this.block) * (0.021 + W * 0.01);
    const hy = -(armed ? lerp(10, 11, run) : lerp(8, 14, run)) * DEG * sw * amp * fw, roll = lerp(3.8, 5, run) * DEG * c1 * amp * bw;
    o[C.hipsR] = lerp(o[C.hipsR], o[C.hipsR] * 0.45, amp) + hy + this.dirYaw * 0.62 + this.yawLag[0] * 0.35; o[C.hipsR + 2] += roll;
    const vfN = this.vf / Math.max(speed, 0.5), vlN = this.vl / Math.max(speed, 0.5), lp = (lerp(2, 7, run) + 6 * spr) * amp, fwdL = lp * (vfN > 0 ? vfN : vfN * 0.6);
    o[C.hipsR + 1] += (LF * 0.75 + fwdL * 0.8 + lerp(1, 3.5, run) * c2 * amp) * DEG; o[C.hipsR + 2] -= (LL * 0.75 + lp * 0.55 * vlN) * DEG;
    const aim = clamp(this.aim, -1.1, 1.1); o[C.hipsR] += aim * (big ? 0.12 : 0.06); o[C.torso] += aim * (big ? 0.48 : 0.22) + (armed ? lerp(10, 12, run) : lerp(9, 17, run)) * DEG * swt * amp * fw + this.dirYaw * 0.22 + this.yawLag[0]; o[C.torso + 1] += (TF + fwdL + (2.6 * run - 1.8 * (1 - run)) * c2t * amp * (big ? 1.4 : 1)) * DEG; o[C.torso + 2] += -(TL + lp * 0.75 * vlN) * DEG - lerp(3, 4.5, run) * DEG * c1t * amp * bw * bossy;
    o[C.head] += this.dirYaw * 0.1 + clamp(this.turnRate * 0.12, -0.6, 0.6); o[C.head + 1] += (TF * 0.35 + fwdL * 0.25) * DEG; o[C.head + 2] -= TL * 0.4 * DEG;
    // arms counter-swing: right hand goes forward with the left foot; the elbows ride up with every push
    const g = lerp(0.9, 2.14, run) * amp * fw * (1 - this.block * 0.84);
    const handPhase = ph - 0.12 - late - lerp(0.23, 0.08, run);
    const m = st.def.swing[0] * g * Math.cos(handPhase), n = -st.def.swing[1] * g * Math.cos(handPhase - 0.13);
    if (st.def.twin && g > 0) {
      // The two light blades can swing independently. The points trail
      // the fists through the low part of the stride.
      const drive = run * g, lift = Math.sin(handPhase + 0.36) * drive;
      o[C.torso] += 3.6 * DEG * drive * swt;
      o[C.torso + 2] += 1.9 * DEG * lift;
      o[C.main + 1] += 0.027 * lift;
      o[C.off + 1] -= 0.034 * lift;
      for (let hand = 0; hand < 2; hand++) {
        const at = hand ? C.offQ : C.mainQ;
        qypr(this.sq, 0, (hand ? 8 : 7) * DEG * lift, (hand ? -4 : 4) * DEG * drive * swt);
        for (let i = 0; i < 4; i++) this.q1[i] = o[at + i];
        qmul(this.q2, this.sq, this.q1);
        for (let i = 0; i < 4; i++) o[at + i] = this.q2[i];
      }
    }
    const bob = amp * 0.012 * c2t * (1 + 1.35 * run);
    // The lead shoulder rises as the other arm extends behind. Let the hand lag behind the rib cage.
    if (!big) {
      const pump = (1 - this.block) * amp * swt * (2.8 + run * 3.6) * DEG;
      o[C.shrugR] += pump;
      o[C.shrugL] -= pump * 0.76;
      o[C.torso + 1] += amp * (2.7 * run * Math.sin(2 * (ph - mid) - 0.62) + 1.25 * swt) * DEG;
      o[C.head + 2] += amp * 1.85 * DEG * c1t;
    }
    // Unburdened wrists trail the change of support. The tired arm hangs a little longer.
    if (st.idle[C.mainFree] > 0.5 && !big) {
      const shift = amp * (1 - run);
      o[C.hips] += 0.052 * shift * c1;
      o[C.torso] += 5.5 * DEG * swt * shift;
      o[C.main + 1] += 0.097 * shift * (1 + Math.cos(handPhase)) * 0.5;
      o[C.off + 1] += 0.121 * shift * (1 - Math.cos(handPhase)) * 0.5;
      o[C.torso + 2] -= 5.6 * DEG * shift * c1t;
      o[C.shrugR] -= 9 * DEG * shift * c1;
      o[C.shrugL] += 6.5 * DEG * shift * c1;
      o[C.main + 2] += 0.177 * shift * Math.sin(handPhase + 0.16);
      o[C.off + 2] -= 0.156 * shift * Math.sin(handPhase - 0.04);
    }
    o[C.main + 2] += m; o[C.main + 1] += m * m * 0.88 + 0.17 * run * m - bob; o[C.main] += Math.max(0, m) * 0.35;
    o[C.off + 2] += n; o[C.off + 1] += n * n * 0.81 + 0.13 * run * n - bob; o[C.off] -= Math.max(0, n) * 0.35;

  }

  private idle(st: CompiledStance, dt: number, o: Pose) {
    const big = this.u > 1.3, moving = this.go, amp = this.amp;
    // ── standing is not standing still: weight goes from leg to leg, the guard floats, now and then a foot is set anew
    this.still = moving ? Math.max(0, this.still - 6 * dt) : Math.min(0.9, this.still + dt); const life = 1.35 * (1 - amp) * smooth(0.1, 0.9, this.still), t = this.time * (big ? 0.62 : 1), s1 = Math.sin(t * 0.83) * 0.62 + Math.sin(t * 1.37 + 1.1) * 0.38, s2 = Math.sin(t * 1.12 + 2.0) * 0.6 + Math.sin(t * 0.47) * 0.4, s3 = Math.sin(t * 1.61 + 0.4) * 0.55 + Math.sin(t * 0.71 + 2.6) * 0.45, gd = 1 - this.block * 0.6;
    if (moving) { this.nudgeAt = this.time + (big ? 4.5 : 3.2); if (this.nudge && amp > 0.5) this.nudge = 0; } else if (this.time > this.nudgeAt) { const r = Math.sin(this.time * 91.7) * 0.5 + 0.5; this.nudge = this.nudge > 0 ? -0.35 - 0.65 * r : 0.35 + 0.65 * r; this.nudgeAt = this.time + (big ? 4 : 2.6) + r * 3.5; }
    if (big) breathing(o, this.time, life*.76*smooth(.19,.92,this.opening));
    // A breath held, then a small transfer onto the front leg. The sword follows the wrist late.
    const gather = smooth(0.25, 0.96, Math.sin(t * 0.81 - 1.3)) * life * gd;
    const armed = !big && st.idle[C.mainFree] < 0.5 && !st.def.staff;
    o[C.hips + 2] += (armed ? 0.018 : 0.032) * gather;
    o[C.torso + 1] -= (armed ? 1.6 : 3.6) * DEG * gather;
    o[C.head + 1] += (big ? 11 : armed ? 1.4 : 5) * DEG * gather;
    o[C.look] *= 1 - (big ? 0.53 : 0.16) * gather;
    o[C.shrugR] -= 4.8 * DEG * gather;
    if (armed) {
      // The shoulder over the weapon yields as the other side takes
      // weight. A smaller pelvic shift keeps the rear boot planted.
      o[C.hips] -= s1 * 0.015 * life * gd;
      o[C.shrugL] += 2.3 * DEG * s2 * life * gd;
      o[C.elbowR] += 3.2 * DEG * s3 * life * gd;
      o[C.elbowL] -= 2.1 * DEG * s1 * life * gd;
      o[C.torso] += (s1 - s3) * 2.15 * DEG * life;
    }
    o[C.curlL] -= (big ? 0.17 : 0.07) * gather;
    o[C.hips] += s1 * 0.036 * life * gd; o[C.hips + 1] -= (0.019 * (1 - s2) + 0.012 * this.tired) * life * gd; o[C.hips + 2] += s2 * 0.020 * life * gd;
    o[C.hipsR] += s1 * 4 * DEG * life; o[C.hipsR + 2] -= s1 * 2.4 * DEG * life; o[C.torso] += s3 * 4 * DEG * life; o[C.torso + 1] += (s2 * 2.2 + this.tired * 9) * DEG * life; o[C.torso + 2] += s1 * 2.6 * DEG * life; o[C.head] += s2 * 2.4 * DEG * life; o[C.head + 1] += this.tired * 6 * DEG * life;
    o[C.main] += s3 * 0.018 * life; o[C.main + 1] += (s1 * 0.022 - this.tired * 0.05) * life * gd; o[C.main + 2] += s2 * 0.012 * life; if (o[C.offRoot] < 0.5) { o[C.off] += s1 * 0.012 * life; o[C.off + 1] += (s3 * 0.018 - this.tired * 0.03) * life * gd; o[C.off + 2] += s1 * 0.009 * life; }
    if (life > 0.01 && !st.def.staff) { qypr(this.sq, s2 * 6 * DEG * life, (s3 * 4 + this.tired * 4) * DEG * life * gd - gather * 4 * DEG, 0); for (let i = 0; i < 4; i++) this.q1[i] = o[C.mainQ + i]; qmul(this.q2, this.sq, this.q1); for (let i = 0; i < 4; i++) o[C.mainQ + i] = this.q2[i]; fixQuat(o, C.mainQ); }
    o[C.mainRad] = hypot3(o[C.main], o[C.main + 1], o[C.main + 2]); o[C.offRad] = hypot3(o[C.off], o[C.off + 1], o[C.off + 2]);
  }
  private st = { phase: 0, vx: 0, vz: 0, x: 0, z: 0, sx: 0, sz: 0, w: 0, down: false }; private tip = vec(); private edge = vec(); private sq = quat(); private q1 = quat(); private q2 = quat();
  /** walking with the pole: its butt is a third foot that lands with the left one and stays put while the body goes past it */
  private staff(b: Body, wx: number, wz: number, cy: number, sy: number, T: number, dt: number, o: Pose, W: number) {
    const s = this.st, u = this.u, want = this.amp * (1 - this.run) * (1 - this.block); s.w += (want - s.w) * damp(5, dt); const w = smooth(0.02, 0.98, s.w), D = u > 1 ? .55 : .62;
    const ox = (u > 1 ? -0.56 : -0.40) * u, oz = 0.20 * u, hx = b.x + ox * cy + oz * sy, hz = b.z - ox * sy + oz * cy; let y = 0;
    // During braking the feet can stop within one tick. Give the
    // standard a few more ticks to take up the change of direction.
    if (u > 1) {
      const k = this.go ? 1 : lerp(1, damp(16,dt), smooth(.74,.84,w));
      s.vx += k*(wx-s.vx); s.vz += k*(wz-s.vz);
      wx=s.vx; wz=s.vz;
    }
    if (w < 0.001) { s.x = hx; s.z = hz; s.down = false; s.sx = hx; s.sz = hz; s.phase = this.phase; return; }
    // The feet can choose a fresh lead on a stop and restart. The
    // standard already in flight must finish its own arc first.
    let p = this.phase;
    if (u > 1) {
      if (s.phase >= D && s.phase < 1) {
        const step = clamp(p-s.phase, dt/T, 1.55*dt/T);
        p = Math.min(1, s.phase + step);
      } else if (p >= D) {
        p = s.phase === 1 ? 1 : Math.min(p, D + dt/T);
      }
      s.phase = p;
      // The fist tightens as the ferrule takes the load. The lower
      // fingers give again as he lifts the pole to bring it forward.
      const load = smooth(.01,.16,p)*(1-smooth(D-.19,D+.12,p));
      o[C.curlR] = lerp(o[C.curlR],.81+.18*load,w);

    }
    if (p < D) s.down = true;
    else { if (s.down) { s.down = false; s.sx = s.x; s.sz = s.z; } const q = (p - D) / (1 - D), e = q*q*q*(10+q*(6*q-15)), ah = (1 - q) * (1 - D) * T + D * T * 0.5; s.x = lerp(s.sx, hx + wx * ah, e); s.z = lerp(s.sz, hz + wz * ah, e); y = lerp(0.09, 0.13, W) * (u > 1 ? .64 : 1) * u * Math.sin(Math.PI * q * q * (3 - 2 * q)); }
    const dx = s.x - b.x, dz = s.z - b.z, bx = dx * cy - dz * sy, bz = dx * sy + dz * cy, sw = Math.cos(p * Math.PI * 2 - 0.4);
    const Hx = (u > 1 ? -0.50 : -0.33) * u, Hy = (1.13 + 0.5 * o[C.hips + 1]) * u + y * 0.7, targetZ = (0.24 + (u > 1 ? .06 : .09) * sw * this.amp) * u; // the hand rides with the body
    // Release sooner and keep the spike low on the return. Let the
    // forearm travel partway with it so the yard cannot catapult
    // the hanging banner above the crosspiece on a circling step.
    const Hz = u > 1 ? lerp(targetZ,clamp(bz,-.08*u,.42*u),.23) : targetZ;
    const butt = u > 1 ? clamp(bx, Hx - 0.20 * u, Hx - 0.025 * u) : bx;
    set3(this.tip, Hx - butt, Hy - y, Hz - bz); const L = hypot3(this.tip[0], this.tip[1], this.tip[2]); set3(this.edge, 0.2, 0, 1); qweapon(this.sq, this.tip, this.edge);
    const q = C.mainQ, sg = o[q] * this.sq[0] + o[q + 1] * this.sq[1] + o[q + 2] * this.sq[2] + o[q + 3] * this.sq[3] < 0 ? -w : w; for (let i = 0; i < 4; i++) o[q + i] = o[q + i] * (1 - w) + this.sq[i] * sg; fixQuat(o, q);
    // solver: hand = main + shoulderCentre * (1 - mainRoot)
    o[C.main] = lerp(o[C.main], Hx / u, w); o[C.main + 1] = lerp(o[C.main + 1], Hy / u, w); o[C.main + 2] = lerp(o[C.main + 2], Hz / u, w); o[C.mainRoot] = lerp(o[C.mainRoot], 1, w); o[C.slide] = lerp(o[C.slide], (L - 1.35) / u, w);
    o[C.mainRad] = hypot3(o[C.main], o[C.main + 1], o[C.main + 2]);
  }
}
