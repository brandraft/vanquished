// The Actor: clip playback, layering, inertial crossfades, springs, and output to THREE bones.
import * as THREE from 'three';
import type { Actor, Cue, Vec3 } from '../core/types.ts';
import { BOSS_COMMON, BOSS_P1, BOSS_P2, PLAYER_ATTACKS, PLAYER_COMMON, type Move } from '../core/moves.ts';
import { BOSS_SKELETON, PLAYER_SKELETON, WEAPONS, type WeaponId } from './skeleton.ts';
import { hypot2, hypot3, DEG, add, clamp, copy, damp, lerp, qaxis, qconj, qlerp, qmul, qnorm, qrot, qweapon, quat, set3, smooth, sub, vec, wrap, type F } from './math.ts';
import { C, EXT, N, fixQuat, newPose, type Pose } from './pose.ts';
import { Solver, newExtra } from './solver.ts';
import { compile, sample, sampleDense, sampleRoot, type Link, type Clip, type ClipBook } from './clip.ts';
import { compileStance, type CompiledStance, type StanceName } from './stances.ts';
import { Loco } from './loco.ts';
import { Stride } from './stride.ts';
import { SAMPLES, dodge, fend, figure, follow, foresee, newDetour, newLegs, newSlip, give, plan, shun, turnBy, way } from './route.ts';
import { GAITS } from './clips/player/gait.ts';
import { Impact, isReaction } from './clips/player/impact.ts';
import { criticalStride } from './clips/player/critical.ts';
import { PLAYER_CLIPS } from './clips/player/index.ts';
import { finishSwing, returnArc } from './clips/boss/finish.ts';
import { BOSS_CLIPS } from './clips/boss/index.ts';
import { placeholder } from './clips/placeholder.ts';
export { sampleRoot } from './clip.ts';

/** every playable clip name -> its Move */
export const MOVES: Record<'player' | 'boss', Record<string, Move>> = { player: { ...PLAYER_COMMON }, boss: { ...BOSS_COMMON } };
for (const c of ['sns', 'gs', 'tb'] as const) for (const m in PLAYER_ATTACKS[c]) MOVES.player[`${c}.${m}`] = PLAYER_ATTACKS[c][m];
for (const m in BOSS_P1) MOVES.boss['p1.' + m] = BOSS_P1[m]; for (const m in BOSS_P2) MOVES.boss['p2.' + m] = BOSS_P2[m];

const HELD: Record<StanceName, [WeaponId | null, WeaponId | null]> = { none: [null, null], sns: ['sword', 'shield'], gs: ['greatsword', null], tb: ['bladeR', 'bladeL'], p1: ['standard', null], p2: ['bossSword', null], banner: ['standard', null] };
interface Item { id: WeaponId; obj: THREE.Group; where: 'R' | 'L' | 'world' | 'hidden'; p: F; q: F; pp: F; pq: F; lp: F; lq: F; plp: F; plq: F; fresh: boolean }
export type RigActor = Actor & { opponent?: Actor; movingPole(at: F, rotation: F): boolean; shiftBody(dx: number, dz: number): void; /** end of the tick, after the blows */ plan(): void; onContact(c: Cue, send: (c: Cue) => void): void; receiveImpact(dx: number, dz: number, point: Vec3, move?: string): void; checkSwing(guard?: boolean): void; contactLead(gap: number, speed: number, dy: number): boolean; prepareCritical(move: Move, travel: number): void; prepareReturn(next: string): void; readonly solver: Solver; readonly pose: Pose; readonly loop: boolean; readonly locoState: Loco | Stride; /** what the last guard moves the irons by, for the tools */ slip(): Float64Array[]; clipNames(): string[]; reset(): void; isPlaceholder(name: string): boolean;
  /** Re-express both interpolation samples in the new root. Return the remaining body turn. */
  rebase(yaw: number): number };

export function createActor(kind: 'player' | 'boss'): RigActor {
  const def = kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON, S = new Solver(def), u = S.u, nb = def.bones.length, moves = MOVES[kind], book: ClipBook = kind === 'boss' ? BOSS_CLIPS : PLAYER_CLIPS;
  const stances = {} as Record<StanceName, CompiledStance>; for (const s of ['none', 'sns', 'gs', 'tb', 'p1', 'p2', 'banner'] as const) stances[s] = compileStance(s);
  const clips = new Map<string, Clip>();
  const variants = new Map<string, Map<StanceName, Clip>>();
  let stance: StanceName = kind === 'boss' ? 'p1' : 'none';
  const getClip = (name: string, key = name): Clip | null => {
    const move = moves[name]; if (!move) return null;
    const cached = clips.get(key) ?? variants.get(key)?.get(stance); if (cached) return cached;
    const e = book[key] ?? placeholder(name, move, kind), d = typeof e === 'function' ? { ...e(stance), stance: 'current' } : e;
    if (d.stance !== 'current') { let c = clips.get(key); if (!c) clips.set(key, c = compile(name, d, move, stances[d.stance as StanceName].idle, u)); return c; }
    let v = variants.get(key); if (!v) variants.set(key, v = new Map()); let c = v.get(stance); if (!c) v.set(stance, c = compile(name, d, move, d.guard ? stances[stance].block : stances[stance].idle, u)); return c;
  };
  const legacy = new Loco(u), stride = kind === 'player' ? new Stride() : null; let loco: Loco | Stride = legacy;
  const extra = newExtra(), out = newPose(), tgt = newPose(), prevOut = newPose(), prev2 = newPose(), offs = new Float64Array(N), vel = new Float64Array(N), locoPose = newPose();
  let fadeT = 1, fadeDur = 0, clip: Clip | null = null, lastT = 0, speed = 1, clipFade = false, first = true, holdIdx = 0;
  let started = false;
  // The player's own attacks, rolls and steps stand on the same world-space feet as his walk. A tumbling body has no feet yet.
  const own = () => loco === stride && !!clip && !clip.def.upper && (clip.name.includes('.') || clip.name.startsWith('roll') || clip.name === 'backstep' || clip.name === 'critical' || clip.name.startsWith('hit') || clip.name.startsWith('block')) && (clip.def.freeUntil === undefined || act.time >= clip.def.freeUntil);
  let owned = false, loose = false, given = 0, givenL = 0; const legs = newLegs(), slip = new Float64Array(6), slipL = new Float64Array(6); const past = { x: 0, z: 0, yaw: 0 };
  /** hand the feet of the last drawn pose to the stride, where they stood in the world */
  const stand = (o: { [i: number]: number }, yaw: number) => { past.x = o[0]; past.z = o[2]; past.yaw = yaw; stride!.adopt(past, started ? out : prevOut, started ? S : undefined); };
  // springs
  const fl = { p: vec(), v: vec() }, hd = { p: vec(), v: vec() }, arm = { p: vec(), v: vec() }, hip = { p: 0, v: 0 }, chestPrev = vec(), chestVel = vec();
  const tmp = vec(), tmp2 = vec(), tq = quat();
  // items
  const root = new THREE.Group(); root.name = kind;
  const bones = def.bones.map(b => { const o = new THREE.Bone(); o.name = b.name; return o; });
  def.bones.forEach((b, i) => { const p = S.parent[i]; if (p >= 0) { bones[p].add(bones[i]); bones[i].position.set(b.rest[0] - def.bones[p].rest[0], b.rest[1] - def.bones[p].rest[1], b.rest[2] - def.bones[p].rest[2]); } else root.add(bones[i]); });
  const items = {} as Record<WeaponId, Item>;
  for (const id of Object.keys(WEAPONS) as WeaponId[]) { const obj = new THREE.Group(); obj.name = id; obj.visible = false; root.add(obj); items[id] = { id, obj, where: 'hidden', p: vec(), q: quat(), pp: vec(), pq: quat(), lp: vec(), lq: quat(), plp: vec(), plq: quat(), fresh: true }; }
  const itemList = Object.values(items);
  const setWhere = (it: Item, w: Item['where']) => { if (it.where !== w) { if (it.where === 'hidden' || it.where === 'world') it.fresh = true; it.where = w; } if (it.id === 'shield') S.shield = w === 'L'; };
  const holdStance = (s: StanceName) => {
    const [r, l] = HELD[s]; for (const it of itemList) if (it.where === 'R' || it.where === 'L' || it.where === 'world' && clip?.name === 'sitIdle') { if (it.id !== r && it.id !== l) setWhere(it, 'hidden'); }
    if (stride) { const next = s === 'sns' || s === 'gs' || s === 'tb' || s === 'none' ? stride : legacy; if (next === stride) stride.gaits = GAITS[s] ?? null; if (next !== loco) { next.tired = loco.tired; next.time = loco.time; if (started && next === stride) stand(rootNow, yawNow); else if (started) next.adopt(act, out); loco = next; } }
    if (r) setWhere(items[r], 'R'); if (l) setWhere(items[l], 'L'); const w = r && WEAPONS[r] as { off: number | null }; S.offGrip = w && w.off !== null ? w.off : -0.1;
  };
  function stowFlask() {
    if (clip?.name !== 'drink' && clip?.name !== 'drinkEmpty') return;
    setWhere(items.flask, 'hidden');
    if (stance === 'tb') setWhere(items.bladeL, 'L');
  }


  // During a sip the shield hangs on its forearm strap. The hand can turn
  // the bottle independently, including during a dodge out of the recovery.
  const tmpQ = quat(), strapQ = quat(), strapP = vec(), strapUp = vec(0.16, 0.62, 0.81), strapFace = vec(1, -0.25, 0.08);
  qweapon(strapQ, strapUp, strapFace);
  const enarme = vec(0.205, 0, -0.006); // centre of the leather loop in shield space
  let strap = 0, returning = '';
  let link: Link | undefined;
  const strideRoot = [0, 0];
  let lastStep = 0, strideScale = 1, surge = 0, surgeRate = 0;
  let yawRate = 0, yawCarry = 0, clearance = 0, clearanceRate = 0;
  /** The end of a blow, for the eye alone. The rules let him go early; a man who is asked nothing stays down in the cut and comes up slowly.
   * simT: where the rules are in the blow. act.time falls behind it. idle: the rules are done with it, he is not. trace: where they had him, tick by tick. */
  let simT = 0, rate = 1, held_ = 0, up = 1, idle = false, idleYaw = 0, restX = 0, restZ = 0, restT = 1, offX = 0, offZ = 0, easeT = 1, easeD = 1; const trace = new Float32Array(2 * 256);
  const ENDS: { [s: string]: [hold: number, rise: number] } = { sns: [0.62, 0.85], gs: [0.62, 0.95], tb: [0.55, 0.78] };
  /** in the last part of a blow of his own */ const ending = () => kind === 'player' && loco === stride && !!clip && !!clip.move.hits && clip.name.includes('.') && !!ENDS[stance];
  function linger(dt: number, adv: number) {
    const x = act.x, z = act.z;
    if (ending()) {
      const m = clip!.move, wish = stride!.wish, from = m.hits![m.hits!.length - 1].t1 + 0.02, l = act.loco;
      if (idle && (wish || l.block > 0 || Math.abs(l.fwd) + Math.abs(l.left) > 0.02 || Math.abs(wrap(act.yaw - idleYaw)) > 0.35 || hypot2(act.x - trace[trace.length - 2], act.z - trace[trace.length - 1]) > 0.03)) { finish(l.block > 0 ? 0.3 : rising()); linger(dt, adv); return; }
      if (idle && act.time > Math.min(clip!.dur, simT) - 0.07) { finish(clamp(0.34 + 2 * Math.max(0, -out[C.hips + 1] - 0.05), 0.34, 0.75)); linger(dt, adv); return; }
      if (!idle) { simT += adv; const n = Math.min(254, Math.round(simT * 60)); for (let i = n < 2 ? 0 : n; i < 256; i++) { trace[i * 2] = act.x; trace[i * 2 + 1] = act.z; } }
      let want = 1; const [hold, rise] = ENDS[stance];
      if (act.time < from) held_ = 0;
      else if (wish && !idle) want = act.time < simT - dt ? 1.7 : 1;
      else if ((held_ += adv) < hold) { want = 0.09; up = (clip!.dur - act.time) / rise; }
      else want = up;
      rate += (want - rate) * (1 - Math.exp(-(held_ < hold ? 16 : 7) * adv)); if (act.time < from) rate = 1;
      const t = Math.max(0, Math.min(act.time + adv * rate, simT)); speed = adv > 0 ? (t - act.time) / adv : 1;
      const f = Math.min(254, t * 60), n = Math.floor(f), k = f - n; act.x = lerp(trace[n * 2], trace[n * 2 + 2], k); act.z = lerp(trace[n * 2 + 1], trace[n * 2 + 3], k);
    }
    if (restT < 0.35) { restT += adv; const q = 1 - smooth(0, 0.35, restT); act.x += restX * q; act.z += restZ * q; }
    offX = act.x - x; offZ = act.z - z;
    if (easeT < easeD) { // bent low his head is a metre before his hips: he turns as he comes up, not under it in one tick
      easeT += adv; const k = clamp(easeT / easeD, 0, 1), l = act.loco, c = Math.cos(act.yaw), s = Math.sin(act.yaw), vx = l.fwd * s + l.left * c, vz = l.fwd * c - l.left * s, gap = wrap(act.yaw - yawNow) * Math.exp(-34 * k * adv) * (1 - smooth(0.7, 1, k));
      act.yaw = wrap(act.yaw - gap); const c1 = Math.cos(act.yaw), s1 = Math.sin(act.yaw); l.fwd = vx * s1 + vz * c1; l.left = vx * c1 - vz * s1; if (adv > 0) l.turn = wrap(act.yaw - yawNow) / adv;
    }
  }
  /** a roll begins: seconds since, and what the first step was short of the one before */ let lateT = -1, lateX = 0, lateZ = 0; const LATE = 12;
  let fromJab = false, around = 0, cut = false, spun = false; /** a roll straight from the knee: 1 = he was right down; how far he has drawn the head in; how much of the turn he has still to make */ let low = 0, drawn = 0, lag = 0;
  let salute = 0, strideTime = 1, fromStride = false, uncoil = 0, fromLowCut = false;
  let arc: number[] | null = null;
  let breathPh = 0; const LQ = def.bones.map(() => quat()), PLQ = def.bones.map(() => quat()), hp = vec(), php = vec(); const rootNow = vec(), rootPrev = vec(); let yawNow = 0, yawPrev = 0;
  const wrapYaw = quat();

  const entry = newPose(), qi = quat(), qo = quat(), delta = quat(), dq = vec();
  /** a deep man who reaches for his flask: the hand goes at once, trunk and legs take this long */ let trunk = 0;
  const inertia = (fade: number) => {
    trunk = 0;
    detoured = false;
    refineStride = false;
    fadeDur = kind === 'boss' && clip?.name === 'critVictim' ? Math.max(.242, fade) : fade;
    if (!fromStride && fade > 0 && clip?.name === 'stagger' && kind === 'boss')
      fadeDur = Math.max(.15, fadeDur);
    if (fromStride && fade > 0 && kind === 'boss') {
      // Transfer the walking staff and its sliding palm together.
      if (clip?.name === 'p1.butt') fadeDur = Math.max(fade, .234);
      if (clip?.name === 'stagger') fadeDur = Math.max(fade, .223);
    }
    fadeT = 0; needOffset = fade > 0;
    // A four-tick blend cannot redirect an already extended sword through
    // the torso. Use the opening of the anticipation, never the live swing.
    if (kind === 'player' && clip && fade > 0 && fade <= 0.08) {
      if (clip.move.hits) fadeDur = Math.min(0.145, clip.move.hits[0].t0 * 0.66);
      else if (clip.name.startsWith('roll')) fadeDur = 0.105;
      else fadeDur = 0.095;
    }
  };
  let needOffset = false, refineStride = false; const footFrom = new Float64Array(10); let footStep = [false, false];
  const handRotations = [C.mainQ, C.offQ];
  const jointAngles = [C.turn, C.tumble, C.tumbleRoll, C.hipsR, C.torso, C.head];
  const footIdx = [C.footL, C.footR];

  // Rotation vector of the correction from b to a. Use the same
  // hemisphere for both endpoints when differentiating across a half turn.
  function rotationDelta(dst: F, at: number, a: Pose, b: Pose, ref?: F) {
    for (let j = 0; j < 4; j++) { qo[j] = a[at+j]; qi[j] = b[at+j]; }
    qconj(qi, qi); qmul(delta, qo, qi);
    const l = Math.sqrt(delta[0] ** 2 + delta[1] ** 2 + delta[2] ** 2);
    let angle = 2 * Math.atan2(l, delta[3]);
    if (angle > Math.PI) angle -= 2 * Math.PI;
    if (ref && l > 1e-6) {
      const projection = (ref[at] * delta[0] + ref[at+1] * delta[1] + ref[at+2] * delta[2]) / l;
      angle = projection + wrap(angle - projection);
    }
    const scale = l > 1e-6 ? angle / l : 0;
    for (let j = 0; j < 3; j++) dst[at+j] = delta[j] * scale;
  }
  /** which side of him the long blade hangs on, as his own chest sees it, however far he has turned: 1 = straight out to his left */
  const leftward = () => { const q = S.gripQ[1], c = Math.cos(out[C.turn]), n = Math.sin(out[C.turn]); return 2 * (c * (q[0] * q[1] - q[3] * q[2]) - n * (q[1] * q[2] + q[3] * q[0])); };
  /** a weapon may take longer to come round than the body takes to change */ let armDur = 0;
  const armed = (i: number) => (i >= C.main && i < C.mainRoot) || i === C.elbowR || i === C.elbowL;
  /** the last two poses before an arm gave way to a leg */ const bare = newPose(), bare2 = newPose(), held = newPose(); let warded = false, bareTicks = 0;
  function startBlend(dt: number) {
    needOffset = false; armDur = 0;
    // What the arm gave way to a leg is added again after the blend: it must not be in it twice. A roll starts its own count.
    if (clip?.name === 'roll') { slip.fill(0); slipL.fill(0); }
    const wards = !!stride && bareTicks > 1 && loco === stride && (!clip || clip.def.upper || own()), from = wards ? bare : prevOut, from2 = wards ? bare2 : prev2;
    // A procedural stride has no clip to sample twice. Its first target
    // is the reference until we can difference two actual gait samples.
    if (refineStride) {
      fadeDur -= fadeT; fadeT = 0; refineStride = false;
    } else if (!clip || clip.def.upper) {
      entry.set(tgt); refineStride = fadeDur > 2 * dt;
    } else sample(clip, lastT, entry, u);
    for (let i = 0; i < N; i++) {
      offs[i] = from[i] - entry[i];
      vel[i] = ((from[i] - from2[i]) - (tgt[i] - entry[i])) / dt;
    }
    if (stride && stride.sink > 0 && clip && !clip.def.upper && !own()) { offs[C.hips + 1] -= stride.sink; stride.sink = 0; }
    if (entry[C.ground] < 0) offs[C.ground] = 0; // his own height, from the first tick
    for (const i of jointAngles) {
      offs[i] = wrap(offs[i]);
      vel[i] = wrap(vel[i] * dt) / dt;
    }
    for (const at of handRotations) {
      rotationDelta(offs, at, from, entry);
      rotationDelta(vel, at, from2, entry, offs);
      rotationDelta(entry, at, from, tgt, offs);
      for (let j = at; j < at + 3; j++) vel[j] = (entry[j] - vel[j]) / dt;
    }
    // The further the blade has to come round, the longer it is given: never a wrist faster than a wrist, never into the live swing.
    // Struck, or falling back into his stride, the body answers at once and the iron after it.
    if (loco === stride && !(clip && clip.def.upper) && fadeDur > 0) {
      const far = Math.max(hypot3(offs[C.mainQ], offs[C.mainQ + 1], offs[C.mainQ + 2]), from[C.attach] > 0.5 ? 0 : hypot3(offs[C.offQ], offs[C.offQ + 1], offs[C.offQ + 2]));
      const own = !!clip && (clip.name.includes('.') || clip.name.startsWith('roll') || clip.name === 'backstep' || clip.name === 'critical'), room = clip && own ? clip.move.hits ? clip.move.hits[0].t0 * 0.62 - act.time : 0.2 : 0.48;
      armDur = Math.min(far / 7, room); if (own) fadeDur = Math.max(fadeDur, armDur);
    }
    if (refineStride) entry.set(tgt);
    // Main and mainRoot form one position. When a planted staff is
    // released, convert the velocity of the space change to metres at
    // the shoulder before stopping the scalar weight.
    if (kind === 'boss') for (let j = 0; j < 3; j++) {
      vel[C.main+j] -= S.S0[j] * vel[C.mainRoot] / u;
      vel[C.off+j] -= S.S0[j] * vel[C.offRoot] / u;
    }

    if (cut) for (let i=0; i<N; i++) if (i < C.footL || i >= EXT) vel[i] *= .23;
    // Blend weights and space switches cannot coast past their limits.
    for (let i = C.mainRoot; i <= C.attach; i++) vel[i] = 0;
    for (let i = C.curlR; i <= C.look; i++) vel[i] = 0;
    vel[C.ground] = vel[C.breath] = 0;
  }
  // Try the way of the blades through the coming fade, and go round the body where the shortest way cuts it.
  const probe = kind === 'player' ? new Solver(def) : null, calm = newExtra(); calm.k = 1; // shows where the arms and legs will be, without memory
  const detourR = newDetour(), detourL = newDetour(); let detoured = false;
  // Planned at the end of the tick, after the blows: a man who was struck in it goes nowhere, and the two never cost their time together.
  let late = false, aimT = 0; const aim = newPose();
/** the blend keeps its own reference for its second tick: what is tried out here must not touch it */ const tried = newPose();
  function lane() {
    late = false; if (loco !== stride || !stride || S.pole || !HELD[stance][0] || items[HELD[stance][0]!].where === 'world') return; /* iron on the ground needs no way round him */ const own = !!clip && !clip.def.upper, turned = Math.abs(aim[C.tumble]) + Math.abs(offs[C.tumble]) > 0.2; if (turned) return;
    for (let s = 0; s < SAMPLES; s++) {
      const long = Math.max(fadeDur, armDur), even = 0.5 - Math.sin(Math.asin(1 - 2 * (s + 0.5) / SAMPLES) / 3) /* equal steps of the turn, not of the time */, time = long * even, k = time / long, w = (1 - k) ** 2 * (1 + 2 * k), v = time * (1 - k) ** 2, kb = Math.min(1, time / Math.max(fadeDur, trunk)), wb = (1 - kb) ** 2 * (1 + 2 * kb), vb = time * (1 - kb) ** 2, p = way.pose[s]; if (own) sample(clip!, Math.min(clip!.dur, aimT + time * speed), p, u); else p.set(aim); way.w[s] = w; way.v[s] = v;
      tried.set(p); for (let i = 0; i < N; i++) if ((i < C.footL || i >= EXT) && (i < C.mainQ || i > C.offQ + 3 || (i > C.mainQ + 3 && i < C.offQ))) tried[i] += armed(i) ? offs[i] * w + vel[i] * v : offs[i] * wb + vel[i] * vb;
      for (const at of handRotations) { for (let j = 0; j < 3; j++) dq[j] = offs[at + j] * w + vel[at + j] * v; for (let j = 0; j < 4; j++) qi[j] = tried[at + j]; turnBy(qi, dq); tried.set(qi, at); }
      if (!own) for (let i = C.footL; i < EXT; i++) tried[i] = aim[i]; tried[C.turn] = tried[C.tumble] = tried[C.tumbleRoll] = 0; probe!.shield = S.shield; probe!.offGrip = S.offGrip; probe!.solve(tried, calm); figure(s, probe!);
    }
    const id = HELD[stance][0]!, W = WEAPONS[id], angle = hypot3(offs[C.mainQ], offs[C.mainQ + 1], offs[C.mainQ + 2]); plan(detourR, C.main, C.mainQ, offs, vel, W.pommel, W.tip, -1, angle); detoured = true;
    if (detourR[6] !== 1) for (let i = 0; i < 3; i++) offs[C.mainQ + i] *= detourR[6];
    detourL.fill(0); if (stance === 'tb') { const l = hypot3(offs[C.offQ], offs[C.offQ + 1], offs[C.offQ + 2]); plan(detourL, C.off, C.offQ, offs, vel, WEAPONS.bladeL.pommel, WEAPONS.bladeL.tip, 1, l); if (detourL[6] !== 1) for (let i = 0; i < 3; i++) offs[C.offQ + i] *= detourL[6]; }
  }
  function carryRotation(at: number, w: number, v: number) {
    for (let j = 0; j < 3; j++) {
      dq[j] = offs[at+j] * w + vel[at+j] * v;
      qi[j] = tgt[at+j];
    }
    qi[3] = tgt[at+3];
    const angle = Math.sqrt(dq[0] ** 2 + dq[1] ** 2 + dq[2] ** 2);
    if (angle < 1e-8) return;
    for (let j = 0; j < 3; j++) dq[j] /= angle;
    qaxis(delta, dq, angle); qmul(qo, delta, qi);
    tgt.set(qo, at);
  }
  const pt = (p: F, q: F, y: number, o: Vec3) => { set3(tmp, 0, y, 0); qrot(tmp, q, tmp); o[0] = p[0] + tmp[0]; o[1] = p[1] + tmp[1]; o[2] = p[2] + tmp[2]; };
  // Collision knows the end of a fixed step. At alpha zero the player
  // still sees the start. Flush at the first drawn recoil, or on the
  // next tick if a slow frame skipped it altogether.
  let pending: Cue | undefined, deliver: ((c: Cue) => void) | undefined;
  function flushImpact() {
    if (!pending) return;
    const c = pending; pending = undefined;
    deliver?.(c); deliver = undefined;
  }
  const impact = new Impact();
  let checked = -1, compression = 0, travel = 0, lead = 0, press = 0;
  function takeLoad(dt: number) {
    // The forearm yields. The man behind it keeps going.
    // Compress the bearing leg first, then let the trunk pitch over it.
    compression += dt;
    const k = compression;
    const bend = smooth(0, .088, k) * (1-smooth(.098, .256, k));
    const fold = smooth(.027, .154, k) * (1-smooth(.154, .275, k));
    const centre = smooth(.99, 1.07, checked) * (1-smooth(1.13, 1.23, checked));
    const load = bend * centre;
    out[C.hips+1] -= .068 * load;
    out[C.hips+2] += .067 * load;
    out[C.hipsR] += .119 * load;
    out[C.torso+1] += .172 * fold * centre;
    out[C.head+1] += .144 * fold * centre;
    out[C.shrugR] -= .098 * load;
    // Give with the wrist when the close end catches high.
    out[C.main+1] -= .12 * press * smooth(0,.035,k) * (1-smooth(.04,.15,k)) / u;
  }
  function clearKick() {
    fl.p.fill(0); fl.v.fill(0); hd.p.fill(0); hd.v.fill(0);
    arm.p.fill(0); arm.v.fill(0); hip.p = hip.v = 0;
    extra.armLag.fill(0); extra.torso.fill(0); extra.head.fill(0); extra.hipsY = 0;
  }
  /** what the solver has to know beside the pose */
  function ready(adv: number) {
    extra.k = impact.age >= 0 || checked >= 0 || (loco === stride && adv === 0 && started && (!clip || own()) && hypot2(rootNow[0] - rootPrev[0], rootNow[2] - rootPrev[2]) > 1e-4) ? .32 : started ? 1 - Math.pow(0.68, adv * 60) : 1;
    S.guide.interrupt = cut && !!clip && act.time < .28;
    S.quick = stride && loco === stride && !clip ? stride.amp * (1 - stride.block) : 0; // a recorded arm knows its elbow
    extra.thumbLift = clip?.def.thumbLift?.(act.time) ?? 0;
  }
  function solvePose(adv: number, turn: number) {
    // 4. solve
    ready(adv);
    S.solve(out, extra, turn, started ? PLQ : undefined);
    copy(hp, S.P[S.I.hips]);
    for (let i = 1; i < nb; i++) { qconj(tq, S.Q[S.parent[i]]); if (S.parent[i] === 0) copy(LQ[i], S.Q[i]); else qmul(LQ[i], tq, S.Q[i]); }
    // 5. items
    if (clip?.name === 'drink' || clip?.name === 'drinkEmpty') {
      const end = clip.name === 'drink' ? 1.36 : 1.05;
      strap = smooth(0.075, 0.39, act.time) * (1 - smooth(end - 0.19, end + 0.08, act.time));
    } else strap = Math.max(0, strap - adv * 7);
    yq(act.yaw);
    for (const it of itemList) if (it.where === 'R' || it.where === 'L') {
      const s = it.where === 'R' ? 1 : 0, hb = s ? S.I.handR : S.I.handL;
      let gp = S.gripP[s], gq = S.gripQ[s];
      if (it.id === 'shield' && strap > 0) {
        const fore = S.P[S.I.forearmL], hand = S.P[hb];
        // Gravity turns the released shield about the loose leather loop.
        // Keep that pivot just below the elbow while the hand lifts the flask.
        qrot(strapP, strapQ, enarme);
        for (let j = 0; j < 3; j++) strapP[j] = lerp(gp[j], lerp(fore[j], hand[j], 0.109) - strapP[j], strap);
        qlerp(tmpQ, gq, strapQ, strap); gp = strapP; gq = tmpQ;
      }
      toWorld(gp, it.p); qmul(it.q, wrapYaw, gq);
      qconj(tq, S.Q[hb]); qmul(it.lq, tq, gq); sub(tmp, gp, S.P[hb]); qrot(it.lp, tq, tmp);
      if (it.fresh) { it.fresh = false; copy(it.pp, it.p); copy(it.pq, it.q); copy(it.plp, it.lp); copy(it.plq, it.lq); }
    }
    if (!started) { started = true; copy(php, hp); copy(rootPrev, rootNow); yawPrev = yawNow; for (let i = 0; i < nb; i++) copy(PLQ[i], LQ[i]); }
  }
  /** out of the slow end of a blow: he is drawn a little behind his place and makes it good on the way */
  function leave() { idle = false; restX = offX; restZ = offZ; restT = hypot2(offX, offZ) > 1e-5 ? 0 : 1; simT = held_ = 0; rate = speed = 1; }
  /** the lower he is, the longer he takes to come up into his stride */ const rising = () => 0.24 + 0.75 * clamp(-out[C.hips + 1] - 0.04, 0, 0.36);
  function finish(fade: number) { if (kind === 'player' && ending() && fade > 0 && out[C.hips + 1] < -0.06) { easeT = 0; easeD = Math.max(0.3, fade); } else easeT = easeD = 1; if (kind === 'player') leave(); cut = false; const fell = impact.swept; checked = impact.age = -1; if (!clip) return; const clip0Upper = !!clip.def.upper; stowFlask(); arc = null; link = undefined; S.carryPlant = false; returning = ''; clip = null; act.clip = null; act.done = false; if (loco !== stride) loco.adopt(act, out); else if (!clip0Upper) { if (!owned || fell) stand(rootNow, yawNow); stride!.face(out[C.turn]); } owned = false; inertia(loco === stride && !clip0Upper ? Math.max(fade, stance === 'gs' ? 0.32 : 0.24) : fade); strideTime = 0; clipFade = false; }
  const act: RigActor = {
    kind, x: 0, y: 0, z: 0, yaw: 0, clip: null, time: 0, done: false, loco: { fwd: 0, left: 0, sprint: false, block: 0, turn: 0 }, lookAt: null, freeze: false, footfalls: [], root, bones,
    solver: S, pose: out, get loop() { return !!clip?.loop; }, get locoState() { return loco; }, clipNames: () => Object.keys(moves), isPlaceholder: n => !book[n],
    rebase(yaw) {
      const d = wrap(yaw - act.yaw);
      const q = yq(-d), h = S.I.hips;
      S.rebase(q);
      qrot(hp, q, hp); qrot(php, q, php);
      qmul(LQ[h], q, LQ[h]); qmul(PLQ[h], q, PLQ[h]);
      yawPrev += d; yawNow += d; pivYaw = act.yaw = yaw;
      out[C.turn] -= d; prevOut[C.turn] -= d; prev2[C.turn] -= d; bare[C.turn] -= d; bare2[C.turn] -= d;
      yawRate = yawCarry = 0;
      return salute = wrap(out[C.turn]);
    },
    prepareCritical(move, travel) {
      if (clip?.name === 'critical') clip = criticalStride(clip, move, travel);
    },
    // A moving leg can dislodge even a planted boot. Carry this
    // tick's solved pose and both weapons together, leaving the
    // previous interpolation and sweep samples where they were.
    plan() { if (late && !needOffset && (fadeT < fadeDur || fadeT < armDur)) lane(); },
    shiftBody(dx, dz) {
      rootNow[0]+=dx; rootNow[2]+=dz;
      for (const it of itemList) if (it.where==='R'||it.where==='L') {
        it.p[0]+=dx; it.p[2]+=dz;
      }
      if (stride && loco===stride) for(const foot of stride.feet) {
        foot.x+=dx;foot.z+=dz;foot.tx+=dx;foot.tz+=dz;
      }
      if (grounded) { // shoved a hand's breadth in one tick: he is off his soles
        let lift = 0; for (let i = 0; i < 2; i++) { const b = i * 3; ball[b] += dx; ball[b + 2] += dz; if (hypot2(ball[b] - ball0[b], ball[b + 2] - ball0[b + 2]) > 1.1 / 60 && ball0[b + 1] < 0.052 && ball[b + 1] < 0.0545) { const h = 0.0545 - ball[b + 1]; hover[i] += h; ball[b + 1] += h; out[(i ? C.footR : C.footL) + 2] += h; lift = 1; } }
        if (lift) solvePose(0, 0);
      }
    },
    onContact(c, send) { flushImpact(); pending = c; deliver = send; },
    receiveImpact(dx, dz, point, move) {
      if (!isReaction(clip?.name)) return;
      impact.start(clip.name, out, yawNow, act.x, act.z, dx, dz, point[0], point[1], point[2], move, stance);
      impact.apply(out, yawNow, act.x, act.z, 0);
      clearKick();
      solvePose(0, 0);
    },
    checkSwing(guard) {
      if (!clip?.def.dense && clip?.name !== 'p1.sweepL') return;
      checked = act.time; lead = press = compression = 0; travel = !guard && clip.name === 'p1.sweepR' ? .008 : 0;
      // The collision was found on the pose we just solved. Let the
      // shaft compress from there on subsequent ticks, even in hit-stop.
    },
    contactLead(gap, speed, dy) {
      // The broad contact can catch a man inside the arc a fraction
      // early. Carry the real pole into his thigh over two held ticks.
      // Once the point has passed him, let the return proceed normally.
      const right = clip?.name === 'p1.sweepR';
      if (checked < 0 || checked >= (right ? 1.085 : .716) ||
          gap <= .19 || gap > .68 || speed < .12) return false;
      lead = Math.min(right ? .032 : .023, 1.5*(gap-.095)/Math.max(.25,speed)/60);
      press = clamp(dy,0,.34);
      return true;
    },
    prepareReturn(next) { returning = next; },
    play(name, o) {
      salute = 0;
      fromStride = !clip;
      fromJab = name === 'stagger' && clip?.name === 'p1.butt';
      // Once the spin has left the wind-up, keep the counterweight
      // ahead of the knees until the torso has braked.
      spun = name === 'stagger' && clip?.name === 'p1.spin' && Math.abs(out[C.turn]) > .8;
      cut = (name === 'transition' || name === 'stagger') &&
        (clip?.name === 'p1.sweepL' || clip?.name === 'p1.sweepR' || clip?.name === 'p1.butt' ||
         clip?.name === 'p1.thrust' || clip?.name === 'p1.thrust2' || clip?.name === 'p2.backhand' ||
         clip?.name === 'p2.slashR' || clip?.name === 'p2.slashL' ||
         clip?.name === 'p2.rush' || clip?.name === 'p2.cleave' || clip?.name === 'p2.pierce');
      around = cut && clip?.name==='p1.sweepL' ? smooth(.01,.19,out[C.main]) : 0;
      // The previous yaw correction is already in the outgoing pose.
      yawCarry = 0;
      if (!returning) {
        lastStep = surge = surgeRate = 0;
        // Carry walking velocity through the frame the combat root
        // stops to wind up. The feet keep their contacts underneath.
        if (kind === 'boss' && fromStride && started)
          lastStep = (rootNow[0]-rootPrev[0])*Math.sin(yawNow) + (rootNow[2]-rootPrev[2])*Math.cos(yawNow);
      }
      strideScale = 1;
      fromLowCut = name === 'transition' && clip?.name === 'p1.sweepL';
      // When the standard is still wound behind his left shoulder, the
      // direct return to a two-handed guard cuts straight through his chest.
      uncoil = (name === 'transition' || name === 'stagger') && clip?.name === 'p1.spin'
        ? smooth(.10, .32, out[C.main]) * (1 - smooth(.03, .26, out[C.main+2])) : 0;
      low = 0; if (impact.swept) { loose = true; low = 1; } // the boots are where the fall has drawn them, not where the clip had them
      checked = impact.age = -1;
      link = returning && name.endsWith('.' + returning) ? clip?.def.links?.[returning] : undefined;
      S.carryPlant = !!link || (returning === 'stomp' && clip?.name === 'p1.butt');
      arc = returning && !link ? returnArc(clip?.name, name) : null;
      returning = '';
      const crouched = kind === 'player' && name.startsWith('hit') && out[C.hips + 1] < -0.2 ? clip?.name === 'roll' ? 0.24 : 0.18 : 0; // struck while he is low: the blow does not stand him up in five ticks
      const wasIdle = idle, deep = kind === 'player' && ending() ? rising() : 0; if (kind === 'player') { leave(); easeT = easeD = 1; }
      const c = getClip(name, kind !== 'player' ? name : !clip && book[name + '~'] ? name + '~' : stance === 'gs' && book[name + '<'] && leftward() > 0.15 ? name + '<' : name); if (!c) { console.warn('no clip', name); return; }
      // Full-body playback advances the root without advancing the walking
      // targets. An upper-body replacement hands the legs back immediately.
      if (c.def.upper && clip && !clip.def.upper && !owned) { if (loco === stride) stand(rootNow, yawNow); else loco.adopt(act, out); }
      stowFlask();
      clip = c; act.clip = name; act.time = lastT = o?.at ?? 0; speed = o?.speed ?? 1; act.done = false; holdIdx = 0; clipFade = true;
      if (o?.fade === 0 || (o?.fade === undefined && c.def.fade === 0)) { needOffset = refineStride = false; fadeT = 1; fadeDur = armDur = trunk = 0; clipFade = false; } else if (!first) inertia(spun ? .18 : cut ? .212 : wasIdle && !name.startsWith('roll') && !name.startsWith('hit') ? clamp((c.move.hits?.[0].t0 ?? 0.4) * 0.7, 0.16, 0.3) : o?.fade ?? c.def.fade ?? 0.11); if (c.def.upper) trunk = deep; else if (crouched) fadeDur = Math.max(fadeDur, crouched);
    },
    stop(fade = 0.2) {
      if (!idle && fade > 0 && ending() && !stride!.wish && simT >= clip!.dur - 0.03 && act.time < clip!.dur - 0.06) { idle = true; idleYaw = act.yaw; act.clip = null; act.done = false; return; } // nobody asks anything of him: he takes his time
      const l = act.loco; finish(ending() && fade > 0 && l.block <= 0 ? Math.max(fade, rising()) : fade);
    },
    setStance(s) { if (s === stance) return; if (idle) finish(0.3); stance = s; holdStance(s); if (!clip) inertia(0.22); else if (clip.name === 'sitIdle') { clip = getClip('sitIdle', 'sitIdle')!; holdIdx = 0; } /* at the fire the new weapon lies beside him, too */ },
    flinch(dx, dz, power) { // world-space push direction
      const c = Math.cos(act.yaw), s = Math.sin(act.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c, k = power * (kind === 'boss' ? (clip && !clip.loop ? 4 : 7) : 5.5);
      fl.v[1] += lz * k; fl.v[2] -= lx * k; fl.v[0] += (lx + 0.35 * Math.sign(lx || 1) * Math.abs(lz)) * k * 0.7; hip.v -= power * (kind === 'boss' ? 0.7 : 0.45); hd.v[1] -= lz * k * 0.6; hd.v[2] += lx * k * 0.6; arm.v[2] += lz * k * 0.12; arm.v[0] += lx * k * 0.12;
    },
    fixedUpdate(dt) {
      if (pending) flushImpact();
      act.footfalls.length = 0; const adv = act.freeze ? 0 : dt;
      const wentX = rootNow[0] - rootPrev[0], wentZ = rootNow[2] - rootPrev[2];
      copy(php, hp); copy(rootPrev, rootNow); yawPrev = yawNow; for (let i = 0; i < nb; i++) copy(PLQ[i], LQ[i]);
      for (const it of itemList) { copy(it.pp, it.p); copy(it.pq, it.q); copy(it.plp, it.lp); copy(it.plq, it.lq); }
      if (kind === 'player' && started) linger(dt, adv);
      // The rules stop him for a tick when a roll begins and then throw him. The man they draw keeps the speed he had and flows into the dive; he is where they say again before he lands.
      if (kind === 'player') {
        if (clip?.name === 'roll' && started && lateT < 0 && act.time < dt * 1.5) { lateT = 0; lateX = act.x - rootNow[0] - wentX; lateZ = act.z - rootNow[2] - wentZ; }
        if (lateT >= 0) { if (!act.freeze) lateT += dt; const k = lateT * 60 * Math.exp(-LATE * lateT) * (1 - smooth(0.28, 0.42, lateT)); if (lateT > 0.42 || !started) lateT = -1; else { act.x -= lateX * k; act.z -= lateZ * k; } }
      }
      if (hypot2(act.x - rootNow[0], act.z - rootNow[2]) > 0.8 * u || Math.abs(act.y - rootNow[1]) > 0.8 * u) started = false;
      if (!started) { loco.move(act, out); set3(rootPrev, act.x, act.y, act.z); yawPrev = pivYaw = act.yaw; } // placed somewhere else: he arrives standing, feet and all
      set3(rootNow, act.x, act.y, act.z); yawNow = act.yaw;
      loco.aim = extra.lookYaw * extra.lookW;
      extra.sip = 0;
      let delay = 0;
      // 1. target pose
      if (clip) {
        const mv = clip.move; lastT = act.time; act.time += adv * speed;
        if (act.time >= clip.dur) { if (clip.loop) { act.time %= clip.dur; holdIdx = 0; } else { act.time = clip.dur; act.done = true; } }
        sample(clip, act.time, tgt, u);
        if (checked >= 0 && (clip.def.dense || clip.def.solved)) {
          // Momentum loss after a confirmed collision. The feet and the
          // combat clock keep their marks. Blend back before any follow-up.
          const elapsed = act.time - checked;
          // The shaft still carries him sideways as the simulation holds
          // the two roots. Spend that lead over the following backswing.
          const carried = travel * (1 - Math.exp(-26 * (compression + dt))) + lead*smooth(0,.035,compression+dt);
          delay = (.087 * (1 - Math.exp(-10.5 * elapsed)) - carried) * (1 - smooth(.084, .32, elapsed));
          sampleDense((clip.def.dense ?? clip.def.solved)!, (act.time - delay) * 60, tgt);
          fixQuat(tgt, C.mainQ); fixQuat(tgt, C.offQ);
        }
        if (kind === 'boss' && mv.hits && !clip.def.dense && !clip.def.solved) finishSwing(tgt, clip.name, mv, act.time, returning);
        const h = clip.def.hold; while (h && holdIdx < h.length && h[holdIdx][0] <= act.time + (clip.def.follow ? 1e-8 : 0)) { const [, w, wh] = h[holdIdx++], it = items[w];
          if (typeof wh === 'string') { if (wh === 'world' && it.fresh) it.fresh = false; setWhere(it, wh); }
          else { setWhere(it, 'world'); toWorld(set3(tmp, wh.at[0] * u, wh.at[1] * u, wh.at[2] * u), it.p); qweapon(tq, set3(tmp, wh.tip[0], wh.tip[1], wh.tip[2]), set3(tmp2, wh.edge[0], wh.edge[1], wh.edge[2])); yq(act.yaw); qmul(it.q, wrapYaw, tq); it.fresh = false; }
          for (const r of itemList) if (r.where === 'R') { S.offGrip = WEAPONS[r.id].off ?? -0.1; break; } }
        // The left hand starts reaching before the item changes hands.
        // Once he has let go of the staff it is aiming for the sword.
        if ((clip.name === 'transition' && act.time >= 4.15 && act.time < 5.92) ||
            (clip.name === 'forsake' && act.time >= 24.22) ||
            (clip.name === 'forsakeShort' && act.time >= 5.7))
          S.offGrip = WEAPONS.bossSword.off!;
        if (!own()) for (let f = 0; f < 2; f++) for (const s of clip.steps[f]) if (lastT < s[1] && act.time >= s[1]) loco.land(act, f, clamp(0.3 + (s[5] ?? 0.07) * 3, 0.3, 1.2));
        if (clip.def.upper) { // legs keep walking
          const id = stances[stance].idle; loco.update(act, stances[stance], adv, locoPose);
          if (clip.name === 'drink' || clip.name === 'drinkEmpty') {
            const empty = clip.name === 'drinkEmpty', t = act.time;
            const sip = smooth(0.50, empty ? 0.59 : 0.65, t) * (1 - smooth(empty ? 0.70 : 1.015, empty ? 0.84 : 1.14, t));
            extra.sip = sip;
            // Keep the pelvis over the striding legs. The free shoulder swings
            // with the stride while the drinking side steadies the flask.
            const stride = Math.min(1, loco.amp);
            for (let i = C.hips; i < C.torso; i++) tgt[i] = locoPose[i] + (tgt[i] - id[i]) * (1 - stride * 0.8);
            for (let i = C.torso; i < C.main; i++) tgt[i] += (locoPose[i] - id[i]) * (0.6 - sip * 0.39);
            tgt[C.shrugR] += (locoPose[C.shrugR] - id[C.shrugR]) * 0.7;
            tgt[C.main + 2] += (locoPose[C.main + 2] - id[C.main + 2]) * 0.35;
          } else {
            for (let i = C.hips; i < C.torso; i++) tgt[i] += locoPose[i] - id[i];
            for (let i = C.torso; i < C.main; i++) tgt[i] += (locoPose[i] - id[i]) * 0.6;
          }
          for (let i = C.footL; i < C.nape; i++) tgt[i] = locoPose[i]; for (let i = C.nape; i < N; i++) tgt[i] = i < C.rollR ? tgt[i] + (locoPose[i] - id[i]) * 0.6 : locoPose[i]; if (loco === stride) tgt[C.turn] = locoPose[C.turn];
        } else loco.track(act, adv);
      } else loco.update(act, stances[stance], adv, tgt);
      // 2. inertial crossfade
      if (needOffset || (refineStride && adv > 0)) { startBlend(dt || 1/60); detoured = false; late = kind === 'player'; aim.set(tgt); aimT = act.time; if (low > 0) { low = clip?.name === 'roll' ? smooth(-.2, -.4, offs[C.hips+1]) : 0; drawn = lag = 0; } }
      else if (late) lane(); // nobody asked for it at the end of the last tick
      if (fadeT < fadeDur || fadeT < armDur || fadeT < trunk) {
        fadeT += adv; const long = Math.max(fadeDur, armDur);
        const sb = clamp(fadeT / Math.max(fadeDur, trunk), 0, 1);
        const soft = clip?.name === 'p1.sweepR' && fromStride && offs[C.mainRoot] > .25;
        const wb = (1-sb) ** 2 * (1+2*sb), long1 = Math.max(fadeDur, trunk), vb = kind === 'player' && long1 > 0.2 ? fadeT * (1 - Math.min(1, fadeT / 0.2)) ** 2 : fadeT * (1-sb) ** 2 /* a long fade keeps the place he comes from, not the speed: it would carry him through the ground */, s = clamp(fadeT / long, 0, 1), w = soft ? (1-sb)**3*(1+3*sb+6*sb*sb) : (1-s) ** 2 * (1+2*s), v = fadeT * (1-s) ** 2;
        for (let i = 0; i < N; i++) {
          if (i === C.footL) i = EXT;
          if (i === C.mainQ || i === C.offQ) { carryRotation(i, w, v); i += 3; }
          else tgt[i] += (armed(i) || (soft && (i===C.mainRoot || i===C.slide))) ? offs[i] * w + vel[i] * v : offs[i] * wb + vel[i] * vb;
        }
        // A free arm entering a cut can still be on the upswing. Let
        // it decelerate into the authored reach over the first few ticks.
        if (kind === 'boss' && fromStride && (clip?.name === 'p2.slashR' || clip?.name === 'p2.slashL' || clip?.name === 'p2.backhand') && fadeT < .142) {
          const follow = .475 * (1 - smooth(0, .142, fadeT));
          for (let j = C.off; j < C.off + 3; j++)
            tgt[j] = lerp(tgt[j], prevOut[j] + .58*(prevOut[j]-prev2[j]), follow);
        }
        if (fromStride && clip?.name === 'p2.backhand' && fadeT < .139) {
          // He can turn at full speed into a backhand. Carry the sword
          // round for the first beats before the wrist takes it back.
          const follow = .74 * (1 - smooth(.02, .139, fadeT));
          for (let j = C.main; j < C.off; j++)
            tgt[j] = lerp(tgt[j], prevOut[j] + .79*(prevOut[j]-prev2[j]), follow);
        }
        if (detoured) { const h = 4 * w * (1 - w); follow(tgt, detourR, C.main, C.mainQ, h); if (stance === 'tb') follow(tgt, detourL, C.off, C.offQ, h); }
        if (arc) {
          const h = 4 * w * (1 - w);
          for (let i = 0; i < 3; i++) tgt[C.main + i] += arc[i] * h;
          tgt[C.offSlide] += arc[3] * h;
        }
        fixQuat(tgt, C.mainQ); fixQuat(tgt, C.offQ);
      }
      // Up from a knee and round in one: he draws the head in over the hips and turns under it, no faster than a man can spin.
      // Path and timing are the simulation's; only the last part of the turn he shows comes in the dive.
      if (low > 0 && clip?.name === 'roll') {
        const by = wrap(yawNow - yawPrev), most = .3 * adv * 60; lag += by; lag -= clamp(lag, -most, most); tgt[C.turn] -= lag * low;
        drawn += clamp(Math.min(1, Math.abs(by) / .3) - drawn, -.06, .3) * adv * 60;
        const h = .4 * drawn * low; tgt[C.hipsR+1] -= h * Math.max(0, tgt[C.hipsR+1]); tgt[C.torso+1] -= h * Math.max(0, tgt[C.torso+1]);
      }
      // The knees take the load before the upper body finishes blending.
      if (kind === 'player' && clip && act.time < 0.15 && (clip.name.endsWith('.light1') || clip.name.endsWith('.heavy1') || clip.name === 'parry' || clip.name === 'drink' || clip.name === 'drinkEmpty')) {
        const load = (1 - Math.exp(-52 * act.time)) * (1 - smooth(0.028, 0.15, act.time));
        tgt[C.hips + 1] -= 0.027 * load;
        tgt[C.torso + 1] += 0.026 * load;
      }
      if (fromStride && stance === 'p1' && (clip?.name === 'transition' || clip?.name === 'stagger')) {
        // The walking grip starts outside the bent knee. Hold that
        // width until the base of the staff has cleared the thigh.
        const guard = smooth(0, .066, act.time) * (1 - smooth(.122, .265, act.time));
        tgt[C.main] -= .135 * guard;
        // A walking hand can start directly below the shoulder. Let
        // it swing out before the elbow folds as he loses his stance.
        if (clip.name === 'stagger') {
          const open = smooth(0,.107,act.time)*(1-smooth(.141,.32,act.time));
          tgt[C.off] += .059 * open;
          tgt[C.off+2] += .181 * open;
        }
      }
      if (!fromStride && act.time < .31 && (clip?.name === 'transition' || clip?.name === 'stagger')) {
        // A stance break can interrupt a sweep at any angle. Throw the
        // spike forward as the chest folds to clear a loaded thigh.
        const interrupted = clip.name === 'stagger';
        const reach = smooth(0, interrupted ? .048 : .065, act.time) * (1 - smooth(interrupted ? .11 : .142, interrupted ? .21 : .31, act.time));
        tgt[C.main+2] += (interrupted ? .315 : .342) * reach;
        tgt[C.main+1] += .114 * reach;
        tgt[C.main] -= .072 * reach;
        if (fromLowCut) { tgt[C.main+1] += .11 * reach; tgt[C.main+2] += .10 * reach; }
        if (cut) {
          if(around>0) {
            const air = around * smooth(0,.05,act.time) * (1-smooth(.075,.166,act.time));
            tgt[C.main] += .30*air;
          }
          // Coming out of a jab his hands are close to the breastplate.
          // Start letting go earlier and let the yard settle over nine ticks.
          const a = smooth(0,.091,act.time) * (1 - smooth(fromJab ? .105 : .128, fromJab ? .258 : .243, act.time));
          tgt[C.main+1] += .21 * a;
          tgt[C.main+2] += (stance === 'p2' ? .074 : .18) * a;
          qweapon(tq, set3(tmp, 0, stance==='p1' ? 1 : .64, stance==='p1' ? .01 : 1), set3(tmp2, 1, 0, 0));
          for (let j = 0; j < 4; j++) qi[j] = tgt[C.mainQ+j];
          qlerp(qo, qi, tq, .98*a);
          for (let j = 0; j < 4; j++) tgt[C.mainQ+j] = qo[j];
        }
        if (spun) {
          const lift = smooth(.054,.105,act.time)*(1-smooth(.102,.195,act.time));
          qweapon(tq, set3(tmp, 0, 1, -.92), set3(tmp2, 1, 0, 0));
          for (let j=0;j<4;j++) qi[j]=tgt[C.mainQ+j];
          qlerp(qo,qi,tq, .32*lift);
          for (let j=0;j<4;j++) tgt[C.mainQ+j]=qo[j];
        }
        if (uncoil) {
          // Lift the rear spike over the shoulder before changing hands.
          const lift = uncoil * smooth(0, interrupted ? .036 : .061, act.time) * (1 - smooth(.11, .189, act.time));
          tgt[C.main+1] += .30 * lift;
          tgt[C.main+2] += .41 * lift;
          qweapon(tq, set3(tmp, 0, 1, .15), set3(tmp2, 1, 0, 0));
          for (let j = 0; j < 4; j++) qi[j] = tgt[C.mainQ+j];
          qlerp(qo, qi, tq, .85 * lift);
          for (let j = 0; j < 4; j++) tgt[C.mainQ+j] = qo[j];
        }
      }
      // Leave space for the head to turn toward the moving target.
      if (clip?.name === 'p1.slam' && act.time < 1.34) {
        const high = smooth(.45, .68, act.time) * (1 - smooth(1.08, 1.34, act.time));
        tgt[C.main] -= .087 * high;
        tgt[C.main+2] += .052 * high;
      }
      if (clip?.name === 'p1.leap' && act.time < .84)
        tgt[C.main] -= .08 * smooth(.20, .46, act.time) * (1 - smooth(.65, .84, act.time));
      if (clip?.name === 'p1.butt' && act.time < .31) {
        const gather = smooth(.09, .185, act.time) * (1-smooth(.213, .31, act.time));
        tgt[C.main] += .052*gather;
        tgt[C.main+2] -= .035*gather;
      }
      // On a tight tracking turn, let the catching boot finish rotating
      // in the air before the inside edge takes the weight.
      if (clip?.name === 'p1.butt' && act.time < .36)
        tgt[C.footL+2] += .046 * smooth(.211, .277, act.time) * (1 - smooth(.285, .36, act.time));
      if (clip?.name === 'p2.backhand' && act.time < .66)
        tgt[C.footL+2] += .048 * smooth(.425, .54, act.time) * (1 - smooth(.58, .65, act.time));
      const ours = own(), rolls = !ours && loco === stride && !!clip && !!clip.def.dense && clip.name === 'roll'; if (rolls) { if (loose && act.time <= adv * 1.5) stand(rootPrev, yawPrev); stride!.push(act, clip!, act.time, adv, tgt); if (adv > 0) wardRoll(); }
      else if (ours && stride) { if (loose) { if (clip!.def.dense && clip!.name === 'roll') stride.adopt(act, tgt); else stand(rootPrev, yawPrev); } stride.play(act, clip!, act.time, adv, tgt); stride.plant(act, tgt, adv); gx = 1e9; if (adv > 0) ward(); } else if (loco === stride && (!clip || clip.def.upper)) { stride!.plant(act, tgt, adv); if (!clip && adv > 0) ward(); } else if (clip && clipFade && !clip.def.upper) footCarry(); // feet
      if (clip && !ours) given = givenL = legs[24] = 0; if (!rolls && (clip || loco !== stride || stance === 'gs')) { slip.fill(0); slipL.fill(0); } owned = ours; loose = !!clip && !clip.def.upper && !ours;
      // A return spans the end of this clip and the beginning of the next.
      // Keep both original foot tracks and both combat roots underneath it.
      const route = link ?? clip?.def.links?.[returning];
      if (route) {
        const frame = (act.time - delay) * 60 + (link ? route.change : 0) - route.start;
        if (frame >= 0 && frame <= route.curve.last + 1e-6) {
          sampleDense(route.curve, frame, tgt);
          // A linked return is a single solved movement. The new
          // clip's breathing would kick the shoulder on frame one.
          if (link) tgt[C.breath] = 0;
          if (returning === 'sweepL' || (link && clip?.name === 'p1.sweepL')) {
            // During the return the rear spike must clear the hip.
            // Let both palms run down the stock ahead of the reversal.
            const k = frame + route.start - route.change;
            const feed = .11 * smooth(-14, -4, k) * (1-smooth(14, 22, k));
            tgt[C.slide] -= feed;
            tgt[C.offSlide] -= feed;
          }
          fixQuat(tgt, C.mainQ); fixQuat(tgt, C.offQ);
        } else if (link) link = undefined;
      }
      if (clip && clip.move.hits && kind === 'boss') brake(clip, adv);
      if (clip?.name === 'stagger' && act.time < .32 && !fromStride) {
        // As the chest collapses the unladen hand drops outward.
        // Keep the wrist away from the elbow at the bottom of the shrug.
        const open=smooth(.006,.123,act.time)*(1-smooth(.158,.32,act.time))*(1-tgt[C.attach]);
        tgt[C.off]+=.091*open;tgt[C.off+1]-=.185*open;tgt[C.off+2]+=.112*open;
      }
      if (clip?.name === 'p2.slashL' && link && act.time < .336) {
        const unwind=smooth(.03,.174,act.time)*(1-smooth(.182,.336,act.time));
        tgt[C.off]+=.08*unwind; tgt[C.off+2]+=.061*unwind;
      }
      if (clip?.name === 'p2.slashL' && !fromStride) {
        // A shoulder-height bind at the end of the linked return.
        // Roll the wrist into the cut over the last five lead-in ticks.
        const dist = Math.abs(act.time*60 - 21);
        if (dist < 5) {
          const turn = .115 * Math.exp(-.63*dist) * (1 - smooth(3,5,dist));
          for (let j = 0; j < 4; j++) qi[j] = tgt[C.mainQ+j];
          qaxis(delta,set3(tmp,-.557,-.829,.054),turn);
          qmul(qo,delta,qi);
          for (let j = 0; j < 4; j++) tgt[C.mainQ+j] = qo[j];
        }
      }
      if (clip?.name === 'p2.cleave') {
        // The rear boot is still up on the toe as he lifts his sword.
        // Carry his weight across the instep of the forward boot.
        tgt[C.hips] += .028 * smooth(1.03,1.28,act.time)*(1-smooth(1.59,1.86,act.time));
      }
      if (clip?.name === 'p2.cleaveLate') {
        // The delayed overhead is held on the front foot. Set the
        // toe down before the rear heel starts to come up.
        tgt[C.footL+2] *= 1 - smooth(.52,.65,act.time)*(1-smooth(.81,.96,act.time));
        tgt[C.hips+2] += .084 * smooth(.20,.43,act.time)*(1-smooth(.71,.91,act.time));
      }
      if (clip?.name === 'critVictim' && act.time < .54) {
        // Carry the chest back over the diagonal between the planted
        // boot and the toe dragging behind him as he takes the blade.
        const brace=smooth(.015,.175,act.time)*(1-smooth(.31,.54,act.time));
        tgt[C.hips]+=.024*brace;tgt[C.hips+2]-=.033*brace;
        // The pinned knee slides back before he bears down on the sword.
        tgt[C.footR+2] += .123 * smooth(0, .135, act.time) * (1 - smooth(.15, .305, act.time));
        tgt[C.footL+2] += .089 * smooth(.17, .30, act.time) * (1 - smooth(.35, .52, act.time));
      }
      if (clip?.name === 'p1.slam' && act.time < .24) {
        const step = smooth(0, .224, act.time);
        tgt[C.footR+2] += .101 * 4 * step * (1 - step);
      }
      if (clip?.name === 'p2.backhand' && fromStride && act.time < .11)
        tgt[C.footR+2] *= smooth(.037, .109, act.time);
      if ((clip?.name === 'p1.stomp' || (clip?.name === 'p1.slam' && fromStride)) && act.time < .325) {
        // Clear the walking knee before bringing the pole upright.
        const space = smooth(.004, .112, act.time) * (1 - smooth(.151, .325, act.time));
        tgt[C.main] -= .095*space;
        if (clip.name === 'p1.slam')
          tgt[C.hips+2] += .016*smooth(.04,.15,act.time)*(1-smooth(.22,.325,act.time));
      }
      if (clip?.name === 'p2.slashR') {
        // Carry the forte above the raised thigh on a foreshortened lunge.
        const carry = smooth(.735, .862, act.time) * (1 - smooth(.955, 1.086, act.time));
        tgt[C.main+1] += .061*carry;
        tgt[C.main+2] += .129*carry;
      }
      if (clip?.name === 'p1.thrust' && fromStride && act.time < .32)
        tgt[C.footL+2] *= smooth(.15, .32, act.time);
      if (clip?.name === 'p1.butt' && act.time < .71) {
        // After a wide crossing step the rear boot is still on the
        // wrong side of his pelvis. Bring it underneath the thrust.
        const catchStep = smooth(.252, .505, act.time);
        tgt[C.footR+2] += .122 * 4 * catchStep * (1 - catchStep);
        const lean = smooth(.18, .545, act.time) * (1 - smooth(.55, .71, act.time)) *
          clamp(.49 * (prevOut[C.footR] + .143), 0, .082);
        tgt[C.hips] += lean;
        tgt[C.main] -= lean;
      }
      if (clip?.name === 'p1.sweepR') {
        // Bend through the strike. The hands feed the stock forward so
        // the counterweight clears the lead knee as the point comes low.
        // An early hit holds this load until the weapon has caught up.
        const t = act.time - delay*(1-smooth(1.077,1.183,act.time));
        if (t > 1 && t < 1.25) {
          const drop = smooth(1.012,1.086,t)*(1-smooth(1.126,1.245,t));
          const feed = smooth(1.015,1.088,t)*(1-smooth(1.109,1.245,t));
          const load = smooth(1.014,1.083,t)*(1-smooth(1.13,1.247,t));
          const reach = smooth(1.078,1.137,t)*(1-smooth(1.14,1.231,t));
          tgt[C.main+1] -= .647*drop/u;
          tgt[C.hips+1] -= .182*load/u;
          tgt[C.main+2] += .125*drop/u;
          tgt[C.main] += (.165*reach - .012*drop)/u;
          tgt[C.slide] -= .53*feed/u;
          tgt[C.offSlide] -= .53*feed*.79/u;
          // Swing round the vertical, then pitch around the horizontal
          // normal to the pole. No twist about the stock or the yard.
          const yaw = .495*feed*(1-smooth(1.077,1.19,t));
          const pitch = .249*drop + .066*smooth(1.001,1.034,t)*(1-smooth(1.038,1.085,t));
          for (let j=0;j<4;j++) qi[j] = tgt[C.mainQ+j];
          qaxis(delta,set3(tmp,0,1,0),yaw); qmul(qo,delta,qi);
          qrot(tmp,qo,set3(tmp2,0,1,0));
          const inv = 1/Math.hypot(tmp[0],tmp[2]);
          qaxis(delta,set3(tmp2,-tmp[2]*inv,0,tmp[0]*inv),pitch); qmul(qo,delta,qo);
          tgt.set(qo,C.mainQ);
        }
        // Regrip farther up as the point swings clear of the beard.
        const follow = smooth(1.27,1.365,act.time)*(1-smooth(1.43,1.55,act.time));
        tgt[C.slide] -= .146*follow;
        tgt[C.offSlide] -= .146*follow;
      }
      if (clip?.name === 'p1.butt' && link)
        tgt[C.main+2] += .179*smooth(.01,.158,act.time)*(1-smooth(.206,.386,act.time));
      if (clip?.name === 'p1.spin') {
        tgt[C.main+2] += .043*smooth(1.951,2.081,act.time)*(1-smooth(2.15,2.28,act.time));
        tgt[C.main] -= .122 * smooth(0, .116, act.time) * (1 - smooth(.15, .31, act.time));
        // Brake the second turn on the outside heel. Bring the shaft
        // up through the follow-through as the cloth catches up.
        const catchLeg = smooth(1.89, 2.048, act.time) * (1 - smooth(2.27, 2.51, act.time));
        tgt[C.footL] -= .092 * catchLeg;
        tgt[C.footL+1] -= .047 * catchLeg;
        tgt[C.main+1] += .177 * smooth(1.925, 2.092, act.time) * (1 - smooth(2.187, 2.39, act.time));
      }
      if (clip?.name === 'p1.sweepL') {
        // Give the palm room to peel off the stock on the follow-through.
        tgt[C.attach] = Math.max(tgt[C.attach], (1 - smooth(.785, checked >= 0 ? 1.055 : .976, act.time)) * smooth(.38, .55, act.time));
      }
      S.pole = kind === 'boss' && (!clip || clip.name === 'vigil' || clip.name === 'hear' || !!clip.def.dense || !!clip.def.solved || !!clip.def.follow || !!link);
      if (adv > 0 && kind === 'boss') {
        const turn = wrap(yawNow - yawPrev);
        if (!clip || (fromStride && act.time < .35)) {
          // Steering pauses for one tick as the AI commits. Keep turning
          // at the previous speed, relaxing into the new line of attack.
          const accel = clip ? .021 : .016;
          yawRate += clamp(.40*(turn - yawRate) - .10*yawCarry, -accel, accel);
          yawCarry += yawRate - turn;
        } else { yawRate = turn; yawCarry = 0; }
      }
      // A held frame repeats the last turn as well as the last step.
      if (kind === 'boss' && (!clip || fromStride))
        tgt[C.turn] += yawCarry * (clip ? 1 - smooth(.19, .35, act.time) : 1);
      // A skipped vigil still needs two changes of support to turn
      // round. Step first on the inside, then across to the combat guard.
      if (!clip && Math.abs(salute) > .8 && strideTime < 1) {
        const d = strideTime/fadeDur;
        for (const a of footIdx) {
          const first = a === C.footR;
          const phase = smooth(first ? .05 : .42, first ? .45 : .88, d);
          tgt[a+2] = Math.max(tgt[a+2], .109 * 4*phase*(1-phase));
        }
      }
      // The last two steps into the kneel are authored right through
      // their toe pivots. A second sole lock here offsets the knee pins.
      if (adv > 0 && !ours && !rolls && clip?.name !== 'kneelKing' && !(loco === stride && (!clip || clip.def.upper))) nail(adv);
      if (clip?.name === 'p1.sweepR' && act.time < .35 && Math.abs(yawRate)>.03 && tgt[C.footL+2] > 0 && tgt[C.footR+1]<-.095) {
        // A long tracking turn needs the lead sole a little longer
        // while the other foot is still well behind the centre.
        tgt[C.footL+2] *= 1 - (1-smooth(.215, .283, act.time))*smooth(.03,.048,Math.abs(yawRate))*smooth(.095,.21,-tgt[C.footR+1]);
      }
      if ((S.pole || S.carryPlant) && started && !tgt[C.ground] && Math.abs(wrap(tgt[C.tumble])) < .18 && !tgt[C.kneelR] && !tgt[C.kneelL]) contact();
      if (!clip) strideTime += adv;
      if (S.pole && stance === 'p1' && started && !clip) {
        // A sharp turn can leave the knee well outside the resting pose.
        // Make the staff a wider third point of support on that stride.
        const j = C.mainQ;
        const dx = 2 * (tgt[j]*tgt[j+1] - tgt[j+2]*tgt[j+3]);
        const hand = tgt[C.main]*u + S.S0[0]*(1-tgt[C.mainRoot]);
        const knee = Math.min(S.P[S.I.shinR][0], S.P[S.I.shinL][0], tgt[C.footR]*u, tgt[C.footL]*u);
        const space = Math.min(-.836, knee - .475);
        const inward = .035 * smooth(.01,.10,dx);
        // Rebuild the walking clearance over the first part of the
        // stride. The inertial blend already carries the outgoing wrist.
        const goal = clamp(hand - dx*(1.17 + tgt[C.slide]*u) - space, 0, .48);
        if (adv > 0) {
          clearanceRate += clamp(.29*(goal-clearance) - .73*clearanceRate, -.018, .018);
          clearance += clearanceRate;
        }
        tgt[C.main] -= smooth(0, .19, strideTime) * (clearance + inward) / u;
      } else clearance = clearanceRate = 0;
      if (clip?.name === 'p2.flip' && fromStride && act.time < .135)
        tgt[C.attach] *= smooth(.01, .135, act.time);
      // Let the unarmed wrist follow the forearm as it counters the
      // sword. An item grip here would invert the palm on extension.
      if (clip && (clip.name === 'p2.hostRise' || ((stance === 'p2' || clip.name === 'p1.stomp') && clip.move.hits && !clip.def.upper)))
        tgt[C.offFree] += (1 - tgt[C.offFree]) * (link ? 1 : smooth(.01, .24, act.time)) *
          (1 - smooth(clip.dur - .39, clip.dur - .06, act.time)) * (1 - smooth(0, .58, tgt[C.attach]));
      if (clip?.name === 'transition') {
        const take = smooth(4.18, 4.50, act.time) * (1 - smooth(5.99, 6.19, act.time));
        tgt[C.offFree] += take * (1 - tgt[C.offFree]);
      }
      if (clip?.name === 'stagger' || clip?.name === 'critVictim' || (!clip && kind === 'boss')) {
        const relax = clip ? smooth(.008, .115, act.time) : smooth(.01, .18, strideTime);
        tgt[C.offFree] += relax * (1 - tgt[C.offFree]) * (1 - smooth(.61, .963, tgt[C.attach]));
      }
      if (!clip && act.opponent && stride && loco === stride) {
        impact.gather(tgt, act, act.opponent, loco.block, loco.amp, adv);
        if (warded) impact.gather(held, act, act.opponent, loco.block, loco.amp, 0); // the same on the arms he will blend from
      }
      else impact.release();
      prev2.set(prevOut); prevOut.set(tgt); out.set(tgt); first = false;
      if (stride && loco === stride && (ours || !clip || clip.def.upper)) prevOut[C.hips + 1] += stride.sink; // the give of the knees is the stride's own and never part of a blend
      if (stride) { bare2.set(bare); bare.set(prevOut); if (warded) for (let i = C.main; i < C.offQ + 4; i++) bare[i] = held[i]; warded = false; bareTicks++; }
      breathe(adv);
      if (clip?.def.dense || clip?.def.solved || link) {
        // The bake already includes landing compression and arm inertia.
        // Keep the face and inhalation live, fade out the procedural kick.
        const k = out[C.breath];
        extra.hipsY *= k;
        for (let i = 0; i < 3; i++) { extra.armLag[i] *= k; extra.torso[i] *= k; }
      }
      if (clip?.name === 'transition') {
        // The helm must pass below the trailing spike before he can
        // look back up. Keep the same sightline as the overhead.
        out[C.look] *= smooth(.18, .34, act.time) * (1 - smooth(6.20,6.45,act.time)*(1-smooth(6.70,6.95,act.time)));
      }
      if (kind === 'boss' && act.lookAt && (!clip || clip.name === 'stagger')) {
        const dx = act.lookAt[0]-act.x, dz = act.lookAt[2]-act.z;
        const yaw = act.yaw + out[C.turn], c = Math.cos(yaw), s = Math.sin(yaw);
        const give = clip ? smooth(.258,.387,act.time) +
          (fromStride ? 1-smooth(.02,.22,act.time) : 0) : 1;
        S.guide.shed(S, out, dx*c-dz*s, dx*s+dz*c, give, adv > 0, clip ? 'stagger' : 'move', act, act.opponent);
      } else if (kind === 'boss' && act.lookAt && clip?.move.hits && !cut) {
        // Use the authored gaze as he ducks under the weapon. Looking
        // through a tight turn can push the crown into the blade.
        const t=act.time;
        if (clip.name === 'p1.slam' || clip.name === 'p2.cleave' || clip.name === 'p2.cleaveLate' ||
            clip.name === 'p2.backhand' || clip.name === 'p2.flip' || clip.name === 'p1.stomp')
          out[C.look] *= 1 - smooth(.015, .21, t)*(1-smooth(clip.dur-.18,clip.dur,t));
        const hits = clip.move.hits;
        const last = hits[hits.length-1];
        const draw = clip.name === 'p2.cleave' || clip.name === 'p2.cleaveLate';
        const carry = (clip.name === 'p2.quake'||clip.name === 'p2.backhand'||clip.name === 'p1.butt') && fromStride && t < .23;
        // The blade is already trailing the outside knee during
        // this last step. Keep guarding it across the handover.
        const guard = stance==='p2' && !returning && t>clip.dur-.295 && t>last.t1+.15;
        const end = clip.name === 'p1.slam' ? 1 : 1 - smooth(clip.dur-.22, clip.dur, t);
        const after = smooth(last.t1+.012, last.t1+(clip.name === 'p1.slam' ? .202 : .164), t)*end;
        // Keep the walking staff clear as the leg rises. Coming out of
        // a jab, let the spike clear the knee before it yields sideways.
        const give = clip.name === 'p1.sweepR' ? smooth(1.68,1.91,t)*end : guard ? 1 : clip.name === 'p1.stomp' ? (fromStride ? 1 : smooth(.26,.55,t)) :
          carry ? 1-smooth(.06,.23,t) :
          clip.name==='p1.butt' ? smooth(.568,.72,t)*end :
          clip.name==='p1.sweepL' ? smooth(.728,.89,t)*end :
          draw ? smooth(last.t1-.095,last.t1+.017,t)*end :
          clip.name === 'p2.slashR' ? smooth(last.t1-.052,last.t1+.048,t)*end :
          Math.max(after, checked >= 0 ? smooth(.028, .165, t-checked)*end : 0);
        // Let the elbow bend if the pommel catches after the edge
        // has passed. Leave the cutting side on its intended path.
        if (give > 0 || (draw || clip.name==='p2.slashR') && t > last.t1-.089) {
          const dx = act.lookAt[0]-act.x, dz = act.lookAt[2]-act.z;
          const yaw = act.yaw + out[C.turn], c = Math.cos(yaw), s = Math.sin(yaw);
          S.guide.shed(S, out, dx*c-dz*s, dx*s+dz*c, give, adv > 0, carry || guard ? 'move' : clip.name, act, act.opponent, !carry && t < last.t1);
        } else S.guide.reset();
      } else if (kind === 'boss') S.guide.reset();
      if (kind === 'boss') { S.guide.apply(out,u,adv>0); S.guide.deflect(S,out,adv>0); }
      if (impact.age >= 0) {
        clearKick();
        impact.apply(out, yawNow, act.x, act.z, dt);
        // A buffered roll can interrupt a sweep on the planted knee.
        // Inertialise from that pose, including the released hand.
        if (impact.swept) { prevOut.set(out); bare.set(out); }
      }
      if (checked >= 0 && clip?.name === 'p1.sweepR' && compression < .28) takeLoad(dt);
      if (lead && checked >= 0 && clip?.name === 'p1.sweepL' && compression < .18) {
        compression += dt;
        // Drop the front hand and level the point so it skims the water.
        // The butt passes on the outside of the hip as the knee bends.
        const draw = press*smooth(0,.035,compression)*(1-smooth(.052,.176,compression));
        out[C.main+1] -= .88*draw/u;
        out[C.hips+1] -= .41*draw/u;
        out[C.main] += .474*draw/u;
        out[C.main+2] += .04*draw/u;
        for (let j=0;j<4;j++) qi[j] = out[C.mainQ+j];
        qrot(tmp,qi,set3(tmp2,0,1,0));
        const inv = 1/Math.max(.01,Math.hypot(tmp[0],tmp[2]));
        qaxis(delta,set3(tmp2,-tmp[2]*inv,0,tmp[0]*inv),.367*draw);
        qmul(qo,delta,qi); out.set(qo,C.mainQ);
      }
      if (stride) last(adv, yawNow - yawPrev);
      solvePose(adv, yawNow - yawPrev);
    },
    bone(name, o) { const i = S.I[name]; toWorld(S.P[i], tmp2); o.p[0] = tmp2[0]; o.p[1] = tmp2[1]; o.p[2] = tmp2[2]; yq(act.yaw); qmul(tq, wrapYaw, S.Q[i]); o.q[0] = tq[0]; o.q[1] = tq[1]; o.q[2] = tq[2]; o.q[3] = tq[3]; },
    // A released but moving standard has its own simulation samples. The
    // cloth needs these before presentation, even on a multi-tick render.
    movingPole(at, rotation) {
      const item = items.standard;
      if (item.where !== 'world' || !clip?.def.follow) return false;
      at.set(item.p); rotation.set(item.q); return true;
    },
    segment(w, a, b, pa, pb) {
      const it = items[w]; if (it.where !== 'R' && it.where !== 'L') return false; const d = WEAPONS[w];
      pt(it.p, it.q, d.base, a); pt(it.p, it.q, d.tip, b); pt(it.pp, it.pq, d.base, pa); pt(it.pp, it.pq, d.tip, pb); return true;
    },
    present(al) {
      // A render can come before the next 60 Hz step on a fast display.
      // Both interpolation samples must then belong to the new life.
      if (!started) {
        set3(rootNow, act.x, act.y, act.z); yawNow = act.yaw;
        solvePose(0, 0); started = false;
        for (const it of itemList) it.fresh = true;
      }
      if (impact.age >= 0) al = impact.present(al);
      if (pending && al >= .87) flushImpact();
      root.position.set(lerp(rootPrev[0], rootNow[0], al), lerp(rootPrev[1], rootNow[1], al), lerp(rootPrev[2], rootNow[2], al)); const ry = yawPrev + wrap(yawNow - yawPrev) * al; root.rotation.set(0, ry, 0);
      const h = S.I.hips; bones[h].position.set(lerp(php[0], hp[0], al), lerp(php[1], hp[1], al), lerp(php[2], hp[2], al));
      for (let i = 1; i < nb; i++) { qlerp(tq, PLQ[i], LQ[i], al); bones[i].quaternion.fromArray(tq); }
      for (const it of itemList) {
        const o = it.obj; o.visible = it.where !== 'hidden'; if (!o.visible) continue;
        if (it.where === 'world') { if (o.parent !== root) root.add(o); // stays put while the root moves
          const moving = clip?.def.follow && it.id === 'standard';
          const from = moving ? al : 1;
          set3(tmp, lerp(it.pp[0],it.p[0],from)-root.position.x, lerp(it.pp[1],it.p[1],from)-root.position.y, lerp(it.pp[2],it.p[2],from)-root.position.z);
          yq(-ry); qrot(tmp, wrapYaw, tmp);
          if (moving) { qlerp(tmpQ, it.pq, it.q, al); qmul(tq, wrapYaw, tmpQ); }
          else qmul(tq, wrapYaw, it.q);
          o.position.fromArray(tmp); o.quaternion.fromArray(tq);
        }
        else { const hb = bones[it.where === 'R' ? S.I.handR : S.I.handL]; if (o.parent !== hb) hb.add(o); qlerp(tq, it.plq, it.lq, al); o.quaternion.fromArray(tq); o.position.set(lerp(it.plp[0], it.lp[0], al), lerp(it.plp[1], it.lp[1], al), lerp(it.plp[2], it.lp[2], al)); }
      }
    },
    weaponObject: w => items[w].obj,
    slip: () => [slipR, slipM, hover, ball],
    reset() {
      pending = deliver = undefined;
      impact.release(); checked = impact.age = -1;
      lead = press = travel = compression = strap = 0;
      clip = carryClip = null; arc = null; link = undefined; returning = '';
      act.clip = null; act.done = act.freeze = false; act.lookAt = null;
      act.time = lastT = holdIdx = 0; act.footfalls.length = 0;
      act.loco.fwd = act.loco.left = act.loco.block = act.loco.turn = 0;
      act.loco.sprint = false;
      started = needOffset = refineStride = clipFade = false; first = true;
      fromJab = cut = spun = owned = loose = fromStride = fromLowCut = false;
      late = detoured = warded = false;
      fadeT = speed = strideTime = strideScale = 1;
      armDur = fadeDur = bareTicks = given = givenL = aimT = 0;
      low = drawn = lag = around = salute = uncoil = breathPh = 0;
      lastStep = surge = surgeRate = yawRate = yawCarry = clearance = clearanceRate = 0;
      idle = false; simT = held_ = restX = restZ = offX = offZ = 0; rate = restT = easeT = easeD = 1;
      carryT = 0; carryAt = lateT = -1; stT.fill(-1); gl.fill(9); footStep.fill(false);
      pivYaw = yawNow = yawPrev = act.yaw; gx = act.x; gz = act.z;
      set3(rootNow, act.x, act.y, act.z); copy(rootPrev, rootNow);
      for (const v of [legs, slip, slipL, offs, vel, footFrom, strideRoot, ...gw, ...due, ...stFrom]) v.fill(0);
      clearKick(); extra.sip = extra.lookPitch = extra.lookYaw = extra.lookW = 0;
      legacy.reset(); stride?.reset(); S.reset(); probe?.reset();
      // The blade clearance pass runs before the first solve. Give it
      // the shoulders of the reset skeleton, not the last pose of a fall.
      if (kind === 'player') for (let j = 0; j < 3; j++)
        S.S0[j] = (S.P[S.I.upperArmL][j] + S.P[S.I.upperArmR][j]) * .5;
      for (const it of itemList) { it.where = 'hidden'; it.fresh = true; it.obj.visible = false; }
      holdStance(stance);
      out.set(stances[stance].idle); loco.adopt(act, out);
      for (const p of [prevOut, prev2, bare, bare2, held, tgt, locoPose]) p.set(out);
      set3(chestPrev, out[C.torso], out[C.torso + 1], out[C.torso + 2]); chestVel.fill(0);
    },
  };
  const yq = (y: number) => { wrapYaw[0] = wrapYaw[2] = 0; wrapYaw[1] = Math.sin(y / 2); wrapYaw[3] = Math.cos(y / 2); return wrapYaw; };
  const toWorld = (p: F, o: F) => { yq(act.yaw); qrot(o, wrapYaw, p); o[0] += act.x; o[1] += act.y; o[2] += act.z; return o; };
  const spring = (p: F, v: F, k: number, d: number, dt: number) => { for (let i = 0; i < 3; i++) { v[i] += (-k * p[i] - d * v[i]) * dt; p[i] += v[i] * dt; } };
  function breathe(adv: number) {
    // 3. springs and breathing
    if (adv > 0) {
      spring(fl.p, fl.v, 130, 15, adv); hip.v += (-160 * hip.p - 18 * hip.v) * adv; hip.p += hip.v * adv; hip.p = clamp(hip.p, -0.1, 0.05);
      for (let i = 0; i < 3; i++) { const v = clamp((i ? out[C.torso + i] - chestPrev[i] : wrap(out[C.torso] - chestPrev[0])) / adv, -14, 14), a = (v - chestVel[i]); chestVel[i] = v; chestPrev[i] = out[C.torso + i]; hd.v[i] -= clamp(a, -8, 8) * 0.10; }
      arm.v[2] -= loco.kickF * 0.085; arm.v[0] -= loco.kickL * 0.06; loco.kickF = loco.kickL = 0; // hands arrive late
      spring(hd.p, hd.v, 150, 15, adv); spring(arm.p, arm.v, 140, 14, adv);
      for (const f of act.footfalls) { const k = f.power * (kind === 'boss' ? 0.16 : loco === stride && !clip ? 0.02 : 0.055); /* his solved gait gives with the knees by itself */ hip.v -= k; arm.v[1] -= k * 1.6; hd.v[1] += k * 0.5; }
      for (let i = 0; i < 3; i++) { fl.p[i] = clamp(fl.p[i], -0.6, 0.6); hd.p[i] = clamp(hd.p[i], -0.3, 0.3); }
    }
    if (clip && !clip.def.upper) loco.time += adv; // breath: in quickly, out slowly; deeper and faster when he is spent
    const td = loco.tired, br = out[C.breath] * (1 + td * 1.3), tm = loco.time; breathPh += adv * (kind === 'boss' ? 1.25 : 1.9) * (1 + td * 1.4); const bs = Math.sin(breathPh + 0.45 * Math.sin(breathPh)), b2 = Math.sin(breathPh - 0.9);
    out[C.shrugL] += br * bs * 4.4 * DEG; out[C.shrugR] += br * bs * 4.4 * DEG; extra.hipsY = hip.p + br * b2 * (loco === stride && !clip ? 0.001 : 0.006); /* he breathes with the ribs, the pelvis stays on the legs */ arm.v[1] += br * Math.cos(breathPh + 0.3) * 0.11 * adv; // the hands ride on the ribs
    set3(extra.torso, fl.p[0], fl.p[1] - br * bs * (loco === stride && !clip ? 1.4 : 2.8) * DEG, fl.p[2] + br * Math.sin(tm * 0.43) * 0.7 * DEG);
    set3(extra.head, fl.p[0] * -0.4 + hd.p[0], fl.p[1] * 0.5 + hd.p[1] + br * b2 * 1.3 * DEG, fl.p[2] * 0.4 + hd.p[2]);
    set3(extra.armLag, arm.p[0], arm.p[1] + fl.p[1] * -0.05, arm.p[2]);
    // look at target
    let ly = 0, lp = 0, lw = 0;
    if (act.lookAt) { const hx = act.x, hy = act.y + def.height * 0.93, hz = act.z, dx = act.lookAt[0] - hx, dy = act.lookAt[1] - hy, dz = act.lookAt[2] - hz; ly = wrap(Math.atan2(dx, dz) - act.yaw); lp = clamp(-Math.atan2(dy, hypot2(dx, dz)), -0.75, 0.75); lw = 1 - smooth(1.7, 2.6, Math.abs(ly)); ly = clamp(ly, -1.45, 1.45); }
    const lk = damp(kind === 'boss' ? 4.5 : 9, adv); extra.lookYaw += (ly - extra.lookYaw) * lk; extra.lookPitch += (lp - extra.lookPitch) * lk; extra.lookW += (lw - extra.lookW) * lk;
  }
  function brake(run: Clip, adv: number) {
    const t = act.time;
    if (adv > 0) {
      const step = (act.x-rootPrev[0])*Math.sin(yawNow) + (act.z-rootPrev[2])*Math.cos(yawNow);
      if (run.name === 'p2.rush' && t > .69 && t < 1.46) {
        sampleRoot(run.move, lastT, strideRoot);
        const before = strideRoot[0];
        sampleRoot(run.move, t, strideRoot);
        strideScale += .28 * (clamp(step / Math.max(.001, strideRoot[0]-before), .29, 1.12) - strideScale);
      }
      // A body can stop the combat root in a single tick. Absorb the
      // remaining forward momentum in the bent legs, then settle back.
      if (t <= .025 && fromStride) surgeRate += lerp(.67, 1, smooth(.045,.078,lastStep)) * (lastStep - step);
      else if (t > .025 && (Math.abs(lastStep - step) > .032 || (surgeRate > .022 && lastStep > step))) surgeRate += lastStep - step;
      lastStep = step;
      surgeRate -= clamp(.113*surge + .45*surgeRate, -.030, .030);
      surge += surgeRate;
    }
    const span = (strideScale - 1) * smooth(.65, 1.03, t) * (1 - smooth(1.75, 2.05, t));
    tgt[C.footL+1] *= 1 + span;
    tgt[C.footR+1] *= 1 + span;
    const dx = -Math.sin(tgt[C.turn]) * surge/u, dz = Math.cos(tgt[C.turn]) * surge/u;
    tgt[C.hips] += dx; tgt[C.hips+2] += dz;
    if (fromStride && t < .23) {
      // A root-space grip needs the same carry as its shoulder.
      const reach = tgt[C.mainRoot] * (1 - smooth(.12, .23, t));
      tgt[C.main] += dx * reach; tgt[C.main+2] += dz * reach;
    }
  }

  // Keep a contact in world space until the sole actually clears the
  // ground. This also spans clip changes and the first tick after hit-stop.
  function contact() {
    const last = yawPrev + prevOut[C.turn], now = yawNow + tgt[C.turn];
    const c = Math.cos(last), s = Math.sin(last), cy = Math.cos(now), sy = Math.sin(now);
    for (let f = 0; f < 2; f++) {
      const a = footIdx[f], lift = tgt[a+2];
      // Bleed off horizontal velocity while descending. If contact occurs
      // between simulation ticks the last position is already at rest.
      const high = Math.max(prevOut[a+2], lift);
      if (high >= .10 && clip) continue;
      const dx = (rootPrev[0]-rootNow[0])/u + c*prevOut[a] + s*prevOut[a+1];
      const dz = (rootPrev[2]-rootNow[2])/u - s*prevOut[a] + c*prevOut[a+1];
      const x = cy*dx - sy*dz, z = sy*dx + cy*dz;
      const walking = kind === 'boss' && !clip;
      const w = walking ? smooth(.014, .033, high) : smooth(.022, .052, high);
      const dx1 = tgt[a]-x, dz1 = tgt[a+1]-z;
      const step = Math.min(w, (.006 + .20*(walking ? smooth(.014, .068, high) : smooth(.022, .095, high))) / (Math.hypot(dx1, dz1) + 1e-8));
      tgt[a] = x + dx1*step; tgt[a+1] = z + dz1*step;
      // A planted boot may need to recover a large turn as it lifts.
      // Spend it over the swing instead of letting it snap on toe-off.
      const yaw = prevOut[a+3] + last - now;
      const limit = .016 + (clip ? .365 : .224)*smooth(.022, .094, high);
      tgt[a+3] = yaw + clamp(w * wrap(tgt[a+3] - yaw), -limit, limit);
    }
  }
  /* Feet entering a clip: a planted foot stays where it is until the clip's first step picks it up; otherwise it steps over quickly. */
  let carryT = 0, carryClip: Clip | null = null, carryAt = -1;
  /** a leg on its way into the iron moves the arm; inside a movement only while he is still coming into it */
  function ward() {
    if (!HELD[stance][0] || clip && (Math.abs(tgt[C.tumble]) > .2 || fadeT >= Math.max(fadeDur, armDur) + .05)) { given = givenL = legs[24] = 0; return; }
    const w = WEAPONS[HELD[stance][0]!], side = clip && stance === 'gs' && leftward() > .15 ? 1 : -1, ease = clip || !stride ? .012 : lerp(.012, .0004, smooth(.3, .8, stride.run));
    const going = clip || !stride ? 1 : smooth(.05, .5, stride.amp), room = lerp(.004, .035, going), wide = lerp(.008, .06, going); // legs that only stand need no room
    held.set(tgt); warded = true; foresee(S, prevOut[C.turn], legs); given = fend(S, tgt, C.main, C.mainQ, w.pommel, w.tip, side, given, ease, room);
    if (stance === 'tb') givenL = fend(S, tgt, C.off, C.offQ, WEAPONS.bladeL.pommel, WEAPONS.bladeL.tip, 1, givenL, ease, room);
    if (!clip && stride && stance !== 'gs') { dodge(S, tgt, C.main, C.mainQ, w.pommel, w.tip, slip, 1, true, wide); if (stance === 'tb') dodge(S, tgt, C.off, C.offQ, WEAPONS.bladeL.pommel, WEAPONS.bladeL.tip, slipL, 1, true, wide); } // the iron hangs low beside running legs
  }
  /** a roll that begins out of another stance than the solved one, or against somebody's body, has its legs elsewhere */
  function wardRoll() {
    if (!HELD[stance][0]) return;
    const k = 1 - smooth(.30, .42, act.time); if (!k || S.pole || !probe) return;
    tried.set(tgt); tried[C.turn] = tried[C.tumble] = tried[C.tumbleRoll] = 0; probe.shield = S.shield; probe.offGrip = S.offGrip; probe.like = S; probe.solve(tried, calm); probe.like = null;
    const w = WEAPONS[HELD[stance][0]!]; held.set(tgt); warded = true; dodge(probe, tgt, C.main, C.mainQ, w.pommel, w.tip, slip, k);
    if (stance === 'tb') dodge(probe, tgt, C.off, C.offQ, WEAPONS.bladeL.pommel, WEAPONS.bladeL.tip, slipL, k);
  }
  /** after everything else: the iron he holds is outside of him */ const slipR = newSlip(), slipM = newSlip();
  function last(adv: number, turn: number) {
    const id = HELD[stance][0], armed = !!id && id !== 'standard' && items[id].where === 'R' && !S.pole, two = armed && stance === 'tb' && items.bladeL.where === 'L'; if (!probe) return;
    for (let i = 0; i < 6; i++) { slipR[i] = armed ? slipR[i] * (adv > 0 ? 0.88 : 1) : 0; slipM[i] = two ? slipM[i] * (adv > 0 ? 0.88 : 1) : 0; }
    if (armed) give(out, C.main, C.mainQ, slipR); if (two) give(out, C.off, C.offQ, slipM);
    ready(adv); probe.mimic(S); probe.solve(out, extra, turn, started ? PLQ : undefined); soles(adv, turn);
    if (armed) shun(probe, out, C.main, C.mainQ, WEAPONS[id!].pommel, WEAPONS[id!].tip, slipR, 1); if (two) shun(probe, out, C.off, C.offQ, WEAPONS.bladeL.pommel, WEAPONS.bladeL.tip, slipM, 0);
  }
  /** A sole that travels is off the ground, whoever moved it: a shove, a leg that ends, a step that came too late. And it is never in the ground.
      Balls of the feet in the world a tick ago, and how high each is held up */
  const ball = new Float64Array(6), ball0 = new Float64Array(6), hover = new Float64Array(2); let grounded = false, heave = 0;
  function soles(adv: number, turn: number) {
    const down = Math.abs(wrap(out[C.tumble])) + Math.abs(wrap(out[C.tumbleRoll])) < 0.05 && out[C.ground] < 0.05, c = Math.cos(act.yaw), s = Math.sin(act.yaw); ball0.set(ball); if (adv > 0) heave = heave < 0.001 || !down ? 0 : heave * 0.8; out[C.hips + 1] += heave;
    for (let i = 0; i < 2; i++) {
      const p = probe!.P[i ? S.I.toeR : S.I.toeL], b = i * 3, x = act.x + p[0] * c + p[2] * s, z = act.z - p[0] * s + p[2] * c, had = hover[i]; if (adv > 0) hover[i] *= 0.7;
      const slides = grounded && ball[b + 1] < 0.052 && hypot2(x - ball[b], z - ball[b + 2]) > 1.1 / 60, low = slides ? 0.0545 : 0.024, a = (i ? C.footR : C.footL) + 2;
      hover[i] = down ? Math.max(hover[i], low - p[1]) : 0; if (hover[i] < 0.001) hover[i] = 0; out[a] += hover[i];
      if (hover[i] > had) for (let n = 0; n < 3; n++) { probe!.mimic(S); probe!.solve(out, extra, turn, started ? PLQ : undefined); const miss = low - p[1]; if (miss < 0.001) break; if (n) { heave += miss; out[C.hips + 1] += miss; /* a leg that is folded up cannot rise: he does */ } else { hover[i] += miss * 1.5; out[a] += miss * 1.5; } }
      ball[b] = x; ball[b + 1] = p[1]; ball[b + 2] = z;
    }
    grounded = down;
  }
  const footCarry = () => {
    if (!clip) return;
    if (carryClip !== clip || act.time < carryAt || fadeT <= 1 / 59) { carryClip = clip; carryT = 0; for (let f = 0; f < 2; f++) { const a = footIdx[f]; for (let i = 0; i < 5; i++) footFrom[f * 5 + i] = offs[a + i]; const d = hypot2(offs[a], offs[a + 1]); footStep[f] = !(prevOut[a + 2] < 0.015 && d < 0.34 && clip.firstStep[f][0] < 0.6 && !clip.freeFeet[f]); } }
    carryAt = act.time; carryT += act.freeze ? 0 : 1 / 60;
    for (let f = 0; f < 2; f++) {
      const a = footIdx[f], d = hypot2(footFrom[f * 5], footFrom[f * 5 + 1]); if (footStep[f] === undefined) continue;
      const s = footStep[f] ? clamp(carryT / Math.max(0.16, fadeDur), 0, 1) : clamp((act.time - clip.firstStep[f][0]) / Math.max(0.05, clip.firstStep[f][1] - clip.firstStep[f][0]), 0, 1), w = 1 - s * s * (3 - 2 * s);
      if (w <= 0) continue;
      for (let i = 0; i < 5; i++) if (i !== 2) tgt[a + i] += (i === 3 ? wrap(footFrom[f * 5 + i]) : footFrom[f * 5 + i]) * w;
      // A free ankle has its own lift curve, e.g. the pivot into
      // backhand or the high stamp. Finish the walk on it before
      // letting the new curve pick it up, without an extra hop.
      const keyed = kind === 'boss' && clip.move.hits && clip.freeFeet[f];
      const load = keyed ? 1 - smooth(0, .081, carryT) : w * w;
      tgt[a + 2] += Math.max(0, footFrom[f * 5 + 2]) * load;
      if (clip.name === 'p1.spin' && f === 1 && d > .19) {
        const step = smooth(.047, .306, carryT);
        tgt[a+2] += .089 * 4 * step * (1 - step);
      }
      if (clip.name === 'p2.quake' && f === 0 && d > .29) {
        // On a retreat, touch down on the trailing sole first. The
        // right hip is still crossing onto the other side of that boot.
        const catchStep = smooth(.047, .156, carryT);
        tgt[a+2] *= catchStep;
      }
      if (clip.name === 'p2.backhand' && f === 0 && fromStride && d > .057) {
        // Step inside his old line while spotting the turn. A wide
        // walking stance would leave both boots behind the new hip.
        const step = smooth(0, .164, carryT);
        tgt[a+2] += .080 * 4 * step * (1-step);
      }
      if (!keyed && footStep[f] && d > 0.05) tgt[a + 2] += Math.min(0.10, d * 0.35) * 4 * w * (1 - w);
    }
  };
  /* The ground does not move. Whatever the simulation does to the root (tracking, rescaled leaps, being pushed), a foot that carries weight keeps its spot in the
     world; the difference is paid back while the foot is in the air, and when it grows too large he takes a short extra step. */
  let pivYaw = 0, nailClip: Clip | null = null; void nailClip; const gw = [vec(), vec()], gl = [9, 9], due = [vec(), vec()], stT = [-1, -1], stFrom = [vec(), vec()];
  const nail = (dt: number) => {
    const ty = act.yaw + tgt[C.turn], c = Math.cos(ty), s = Math.sin(ty), jump = hypot2(act.x - gx, act.z - gz) > 0.5 * u; gx = act.x; gz = act.z; pivYaw = act.yaw;
    const loose = !clip || clip.name === 'sitDown' || clip.name === 'standUp' || clip.name === 'sitIdle' || !!clip.def.upper || ((clip.name.startsWith('roll') || clip.name === 'wake') && clip.def.freeUntil !== undefined && act.time < clip.def.freeUntil) || first || jump || Math.abs(tgt[C.tumble] - Math.round(tgt[C.tumble] / (Math.PI * 2)) * Math.PI * 2) > 0.5 || tgt[C.ground] > 0.3;
    for (let f = 0; f < 2; f++) {
      const a = footIdx[f], x = tgt[a] * u, z = tgt[a + 1] * u, wx = act.x + x * c + z * s, wz = act.z - x * s + z * c, wy = ty + tgt[a + 3], g = gw[f], e = due[f], up = tgt[a + 2] > 0.014; let lift = 0;
      if (loose) { e[0] = e[1] = e[2] = 0; stT[f] = -1; }
      else if (stT[f] >= 0) {
        const step = stFrom[f], attack = kind === 'boss' && clip?.move.hits;
        // Interpolate from the plant in world space. A correction relative
        // to the moving goal slides with the root before the sole lifts.
        if (attack && !clip?.freeFeet[f]) {
          step[0] += g[0] - wx;
          step[1] += g[1] - wz;
          step[2] += wrap(g[2] - wy);
        }
        stT[f] += dt / (kind === 'boss' ? 0.26 : 0.17);
        const q = Math.min(1, stT[f]), k = 1 - q * q * (3 - 2 * q);
        for (let i = 0; i < 3; i++) e[i] = step[i] * k;
        lift = (attack ? 0.085 : 0.05) * Math.sin(Math.PI * q);
        if (q >= 1) stT[f] = -1;
      }
      else if (up || gl[f] > 0.014) { const k = 1 - damp(16, dt); e[0] *= k; e[1] *= k; e[2] *= k; }
      else { e[0] += g[0] - wx; e[1] += g[1] - wz; e[2] += wrap(g[2] - wy); const far = hypot2(e[0], e[1]) / u;
        if ((far > 0.24 || Math.abs(e[2]) > 0.38) && (stT[1 - f] < 0 && tgt[C.footL + (1 - f) * 5 + 2] < 0.014 || far > 0.42)) { stT[f] = 0; copy(stFrom[f], e); } }
      set3(g, wx, wz, wy); gl[f] = tgt[a + 2];
      if (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) < 1e-4 && !lift) continue;
      tgt[a] += (e[0] * c - e[1] * s) / u; tgt[a + 1] += (e[0] * s + e[1] * c) / u; tgt[a + 3] += e[2]; tgt[a + 2] = Math.max(tgt[a + 2], lift);
    }
  }; let gx = 0, gz = 0;
  void qnorm; void add;
  for (const s of (kind === 'boss' ? ['p2', 'p1'] : ['sns', 'gs', 'tb', 'none']) as StanceName[]) { stance = s; for (const n in moves) { getClip(n); for (const v of ['~', '<']) if (book[n + v]) getClip(n, n + v); } } // compile up front: nothing is built during play
  act.reset(); return act;
}
