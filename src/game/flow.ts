import type { SoundX } from '../audio/index.ts';
import type { RigActor } from '../rig/actor.ts';
import { U as LIGHT } from '../render/shared.ts';
import { field } from '../core/screen.ts';
import { canHold, fillScreen, leaveScreen } from '../core/hold.ts';
// The whole evening, from the title to the title.
import * as THREE from 'three';
import { LAYOUT, type Actor, type Cue, type Quality, type Sound, type Stage, type Vec3, type Vfx, type World } from '../core/types.ts';
import { TUNING } from '../core/moves.ts';
import { WEAPONS, type WeaponId } from '../rig/skeleton.ts';
import { Sim, noInput, type SimEvent, type SimInput } from './sim/sim.ts';
import { clamp, smooth, wrap, DT } from './sim/math.ts';
import type { ClassId } from './sim/player.ts';
import { GameCamera, feel, seeFoe } from './camera.ts';
import { Input } from './input.ts';
import { SHOTS, TAKES, REELS } from './shots.ts';
import { ReelCam, type Reel } from './reel.ts';
import { Post, HOLE, HOME, LAST } from './post.ts';
import { bearer } from '../world/collide.ts';
import { WakeTake } from './wake.ts';
import { WakeWater } from './water.ts';
import { RISE } from '../rig/clips/player/wake.ts';
import { Choosing, choice } from './choosing.ts';
import { TEXT } from './text.ts';
import { ui, uiActions, flushUi, type MenuItem } from './uiState.ts';
import { save, persist } from './store.ts';
import type { Dress } from './wiring.ts';
import { groundH } from '../world/groundbake.ts';
import type { StageX } from '../render/stage.ts';
/** the player with the banner: the catch; then he shoulders it, walks, and the picture goes dark */ const CATCH = 4.5, AWAY = { shoulder: 11, walk: 14, dark: 29.36, end: 36 };
/** death, in seconds: the word appears, a press may cut it short, the picture goes dark */
const FALL = { word: 1.7, patience: 3, dark: 5.2, again: 4 };
export type State = 'title' | 'wake' | 'field' | 'gate' | 'intro' | 'await' | 'salute' | 'fight' | 'dead' | 'dying' | 'kneel' | 'won' | 'taking' | 'holding' | 'leave';
export interface Parts { stage: Stage; world: World & { weaponAnchor?(id: string): THREE.Object3D | undefined; setHost?(standing: number, kneel: number, x?: number, z?: number): void; hostMan?(x: number, z: number, kind?: number): [number, number]; setWind?(w: number): void }; player: Actor; boss: Actor; vfx: Vfx; sound: Sound; input: Input; dress: Dress; auto: Quality }
/** the road and the ground round the fire are higher than the arena: his soles stand on the earth he sees, not ten centimetres under it */
const footing = (x: number, z: number) => z < 27 || z > 57 ? 0 : smooth(27, 31, z) * (1 - smooth(53, 57, z)) * Math.max(0, groundH(x, z) - 0.012);
const FIRE = LAYOUT.fire, GATE = LAYOUT.gate, REST = { x: FIRE.x - 1.55, z: FIRE.z + 0.75 };
/** the last act is staged on the line to the sun: he faces it, the winner stands before it */
const WEST = Math.atan2(LAYOUT.sunDir[0], LAYOUT.sunDir[2]), APART = 3.9;
const QUAL: Quality[] = ['low', 'medium', 'high', 'ultra'];
const TRAILS: Record<ClassId | 'p1' | 'p2', WeaponId[]> = {
  sns: ['sword'], gs: ['greatsword'], tb: ['bladeR', 'bladeL'], p1: ['standard'], p2: ['bossSword'],
};
interface Spot { kind: 'message' | 'cairn' | 'fire' | 'gate' | 'standard'; i: number; x: number; z: number; r: number }

/** beats of the last act, seconds */
export const FIN = { /** his knee touches */ music: 14.86, /** one dead man kneels */ one: 17.8, /** his rank, then all */ rank: 19.6, /** he comes apart */ apart: 26, end: 30.6 };
/** the change, seconds of the clip: the rope gives, his hand opens, the pale hand, the second one, the pole upright again, the ranks */
const CHANGE = { long: { look: 17.55, rope: 5, lean: 19.6, one: 20.8, two: 22, up: 23.2, ranks: 23.4, end: 27, by: 12.6 }, short: { look: 2.15, rope: 2.4, lean: 3.1, one: 4, two: 4.6, up: 5.2, ranks: 4.8, end: 8, by: 2.65 } };
/** he answers whoever comes this near */ const NEAR = 9;
export class Game {
  p: Parts; sim: Sim; cam: GameCamera; state: State = 'title'; t = 0; acc = 0; time = 0; slow = 1; slowT = 0; paused = false; lit = false; gateOpen = false; inArena = false; lockOn = false; runTime = 0; runDeaths = 0; attempt = 0;
  fadeTo = 0; fadeRate = 1; spot: Spot | null = null; spots: Spot[] = []; read = -1; sit = 0; hold = 0; skipName = ''; bossDmgT = 0; bossLagT = 0; hpLagT = 0; banKey = 0; area = false; std: { x: number; z: number; yaw: number } = { x: 0, z: 0, yaw: 0 }; debug: ((g: Game) => void) | null = null; trailOn = false; fightOnly = false; god = false;
  /** tests: a bot may take the wheel */ pilot: ((i: SimInput) => void) | null = null;
  private i = noInput(); private pend: (() => void)[] = []; private a: Vec3 = [0, 0, 0]; private b: Vec3 = [0, 0, 0]; private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private foe = { x: 0, z: 0, top: 3.6, air: 0 }; private me = { x: 0, y: 0, z: 0, yaw: 0, chest: 1.3 }; private musicNow = ''; private fired = new Set<string>(); private lockEdge = 0; private look: Vec3 = [0, 0, 0]; private look2: Vec3 = [0, 0, 0]; private vv = { sprint: false, crit: false, dead: false, combat: false, field: false };
  private choosing: Choosing;
  /** the camera of the scenes */ reel = new ReelCam(); /** the pole in its hole, the sword in the mud, the man who takes the banner */ post: Post; /** the scene walks the player */ private march: [number, number, number] | null = null;
  /** the opening take, and the water it begins in */ opening = new WakeTake(); private water: WakeWater;
  constructor(parts: Parts) { this.p = parts; { const st = parts.stage as unknown as StageX; this.water = new WakeWater(st.fx, (x, z, p, r) => st.ripples.drop(x, z, p, r), k => parts.dress.soak?.(k), LIGHT); } const col = { gateOpen: false, inArena: false };
    this.sim = new Sim({ player: parts.player, boss: parts.boss, seed: (Date.now() & 0xffff) + 1, onCue: c => this.cue(c), onEvent: e => this.event(e), collide: (p, r, who) => { col.gateOpen = this.gateOpen; col.inArena = this.inArena || who === 'boss'; parts.world.collide(p, r, col); } });
    // Only the rig reads this sightline. Combat and input are unchanged.
    (parts.player as Actor & { opponent?: Actor }).opponent = parts.boss;
    this.post = new Post(parts.stage, parts.boss, parts.player);
    this.choosing = new Choosing(this);
    this.cam = new GameCamera(parts.stage.camera); const probe = { x: 0, z: 0 }; this.cam.block = (x, z) => { const s = this.state; if (this.inArena) return Math.hypot(x, z) > 23.9; if (s === 'title') return false; probe.x = x; probe.z = z; col.gateOpen = this.gateOpen; col.inArena = false; parts.world.collide(probe, 0.15, col); return Math.hypot(probe.x - x, probe.z - z) > 0.75; };
    LAYOUT.messages.forEach((m, i) => this.spots.push({ kind: 'message', i, x: m.x, z: m.z, r: 1.5 })); LAYOUT.weapons.forEach((w, i) => this.spots.push({ kind: 'cairn', i, x: w.x, z: w.z, r: 2.35 })); this.spots.push({ kind: 'fire', i: 0, x: FIRE.x, z: FIRE.z, r: 2.3 }, { kind: 'gate', i: 0, x: GATE.x, z: GATE.z + 0.6, r: 2.4 });
    Object.assign(ui.settings, save.settings); this.applySettings(); ui.record.bestTime = save.best; ui.record.deaths = save.deaths; ui.record.lastWeapon = save.weapon;
    uiActions.titleSettings = () => {
      if (this.state !== 'title' || this.paused) return;
      this.pause(true); this.page('settings'); flushUi();
    };
    uiActions.menuHover = i => { if (this.paused && ui.menu.items[i]) ui.menu.index = i; };
    // A second finger can land before another frame. Publish the new hit
    // targets as part of this press, including the return to play.
    uiActions.menuPick = i => {
      if (!this.paused || !ui.menu.items[i]) return;
      ui.menu.index = i;
      this.pick(1);
      flushUi();
    };
    uiActions.menuBack = () => { if (this.paused) { this.menuBack(); flushUi(); } };
    uiActions.menuSet = (i, v) => {
      const m = ui.menu.items[i];
      if (!this.paused || !m || (m.kind !== 'slider' && m.kind !== 'choice')) return;
      ui.menu.index = i;
      m.value = m.kind === 'slider' ? clamp(v, 0, 1) : v;
      this.setItem(m);
    };
    const interrupt = () => {
      if (!(window as any).NO_PAUSE && !this.paused && this.canPause()) this.pause(true);
    };
    parts.input.onUnlock = interrupt;
    document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
    window.addEventListener('blur', () => {
      // Mobile browser chrome can briefly take focus while rotating or
      // entering fullscreen. A hidden document always pauses above.
      if (!field.touch || parts.input.locked || parts.input.device === 'kbm') interrupt();
    });
    field.onResize(() => {
      if (ui.menu.page !== 'settings' || ui.menu.items.some(it => it.id === 'flipScreen') === !!field.turn) return;
      const selected = ui.menu.items[ui.menu.index]?.id;
      this.page('settings');
      const index = ui.menu.items.findIndex(it => it.id === selected);
      ui.menu.index = index >= 0 ? index : ui.menu.items.length - 1;
      flushUi();
    });
    ui.boss.name = TEXT.bossName; ui.hpMax = TUNING.player.hp; ui.boss.hpMax = TUNING.boss.hp; ui.staminaMax = TUNING.player.stamina; ui.flasksMax = TUNING.player.flasks; }

  // ── small tools
  setPhase(p: 0 | 1 | 2) { this.p.world.setPhase(p); this.p.dress.wind?.(p === 2 ? 2.1 : p === 1 ? 1.25 : 1); (this.p.vfx as any).motes?.(p === 2 ? 1 : 0); }
  music(m: Parameters<Sound['music']>[0], sec?: number) { if (m !== this.musicNow) { this.musicNow = m; this.p.sound.music(m, sec); } }
  snd(id: string, at?: { x: number; z: number }, power = 1) { const q = at ?? this.sim.player; this.p.sound.cue({ id, pos: [q.x, 1, q.z], power }); }
  fade(to: number, sec: number) { this.fadeTo = to; this.fadeRate = 1 / Math.max(0.01, sec); if (sec <= 0) ui.fade = to; }
  go(s: State) { this.state = s; this.t = 0; this.fired.clear(); }
  /** true once, when the state clock passes `at` */
  once(at: number, id = String(at)) { if (this.t < at || this.fired.has(id)) return false; this.fired.add(id); return true; }
  after(f: () => void) { this.pend.push(f); }
  banner(kind: 'fallen' | 'vigil' | 'area', text: string, dur: number) { ui.banner = { kind, text, t: 0, dur, key: ++this.banKey }; }
  seen(n: string) { return !!save.seen[n]; }
  mark(n: string) { if (!save.seen[n]) { save.seen[n] = 1; persist(); } }

  // ── states
  title() { this.gatePending = false; this.coming = 0; this.opening.end(); this.reel.end(); this.march = null; this.post.reset(); ui.hud.visible = false; this.water.end(); this.skipT = 0; const G = this.p.stage.grade; G.exposure = G.saturation = 1; G.night = 0; LIGHT.unkFill.value = 1; const S = this.sim, P = S.player, B = S.boss; this.go('title'); this.choosing.reset(); this.cls = ui.weapon = null; ui.ending = { text: null, key: ++this.banKey }; this.setLit(false); this.gateOpen = false; this.inArena = false; this.lockOn = false; this.p.world.setGate('fog'); (this.p.stage as any).setDusk?.(null); this.setPhase(0); this.p.world.setWeaponTaken(null); this.resetBoss(); P.setClass(null); P.control = false; P.reset(LAYOUT.spawn.x, LAYOUT.spawn.z, LAYOUT.spawn.yaw); (P.actor as any).reset?.(); P.script('wake', 0); P.stop = 1e9; void B;
    ui.screen = 'title'; ui.ending.text = null; ui.message = ui.item = ui.prompt = null; ui.banner = null; this.area = false; this.p.dress.wind?.(0.12); this.cam.anchors.boss = { x: 0, z: 0, yaw: Math.PI }; this.cam.play(SHOTS.title, 60, 0); this.skipName = ''; this.music('title'); this.fade(0, 2.6); this.p.stage.grade.saturation = 1; this.runTime = 0; this.runDeaths = 0; this.attempt = 0; }
  // A lethal hit can leave the clock running at 0.45. Clear it before
  // interpolation can show two samples of the previous life at spawn.
  private resetMotion() {
    this.acc = this.slowT = this.hurt = this.bossDmgT = this.bossLagT = this.hpLagT = 0;
    this.slow = 1; this.pend.length = 0;
    const grade = this.p.stage.grade;
    grade.blur = grade.flash = 0; grade.saturation = 1;
    this.sim.reset(); this.cam.reset(); this.p.dress.resetCloth?.(true);
  }
  resetBoss() { this.resetMotion(); const B = this.sim.boss, L = LAYOUT.boss; B.reset(L.x, L.z, L.yaw); (B.actor as any).reset?.(); B.common('vigil', 0); this.p.dress.dissolve(0); this.p.dress.bind?.(true); this.p.dress.passOn?.(false); B.actor.root.visible = true; B.post = this.fightOnly ? null : HOME; this.post.reset(); }
  begin(fromOpening = false) { this.p.sound.unlock().catch(() => {}); this.snd('uiSelect'); this.p.input.wantLock = true; void this.p.input.take();
    if (fromOpening) { this.cut(); this.fade(1, 0); this.wake(); }
    else { this.fade(1, 0.9); this.go('leave'); }
  }
  wake() { const P = this.sim.player; this.go('wake'); ui.screen = 'cutscene'; P.stop = 0; P.reset(LAYOUT.spawn.x, LAYOUT.spawn.z, LAYOUT.spawn.yaw); (P.actor as any).reset?.(); P.control = false; P.script('wake', 0); this.cam.shots = null; this.cam.snap(P.x, P.z, P.yaw); this.opening.begin(this.p.stage.camera.aspect < 1 ? TAKES.wakeTall : TAKES.wake, P.yaw); this.water.begin(P.actor.root); this.p.dress.wind?.(0.12); this.skipName = 'wake'; this.hold = 0; this.letGo = false; this.music('approach'); this.fade(0, 1.1); }
  /** he walks as soon as both boots stand and the stick asks for it; otherwise he finishes standing up */
  private wakes(T: number) { const P = this.sim.player, g = this.p.input;
    if (this.skipT > 0 && (this.skipT -= DT) <= 0) { this.opening.end(); this.water.end(); this.cut(); P.end(0); (P.actor as any).reset?.(); this.cam.snap(P.x, P.z, P.yaw); this.fade(0, 0.5); this.free(); return; }
    if (T < RISE.end - DT / 2 && !(T >= RISE.footR - 0.1 && !this.skipT && Math.hypot(g.mx, g.my) > 0.3)) return; this.mark('wake'); if (P.scripted) P.end(T < RISE.end - DT ? 0.4 : 0.3); this.stiff = 0; this.free(); }
  /** seconds since he got up. Cold and wet he walks first, whatever the stick asks, and runs three seconds later */ private stiff = 99;
  private skipT = 0; private letGo = false;
  free() { const P = this.sim.player; this.p.dress.wind?.(1); this.go('field'); ui.screen = 'play'; P.control = true; this.skipName = ''; if (!this.area) { this.area = true; this.banner('area', TEXT.area, 5); } }
  setLit(v: boolean) { this.lit = v; this.p.world.setFire(v); }
  private gatePending = false;
  enterGate() { if (this.p.stage.warmArena?.() === false || this.p.sound.warmArena?.() === false) { this.gatePending = true; return; } this.gatePending = false; const P = this.sim.player; this.go('gate'); this.snd('fog', P); this.gateOpen = true; this.p.world.setGate('open'); P.x = clamp(P.x, -0.9, 0.9); P.z = Math.max(P.z, GATE.z + 1.1); P.yaw = Math.PI; P.vx = P.vz = 0; P.control = false; P.script('fogWalk'); ui.prompt = null; ui.message = null; ui.screen = 'cutscene'; if (!this.seen('intro')) this.film('enter', 'intro'); this.music('none'); }
  /** start a reel. The same seconds as the scene it shows */
  private film(name: keyof typeof REELS, skip = '', still = false, shift = 0) { const R = REELS[name] as Reel; this.reel.begin(R, this.p.stage.camera, still); this.reel.t = shift; this.skipName = skip; this.hold = 0; }
  arena() { const P = this.sim.player; this.inArena = true; this.gateOpen = false; this.sealed = false; this.snd('gateClose', GATE); P.z = Math.min(P.z, 22.2); }
  /** he hears somebody in his water. One take past the player, his hand, his look; then the player is let go and he does nothing at all */
  intro() { this.go('intro'); const B = this.sim.boss; this.sim.player.control = true; this.march = [0, 17.6, .26]; B.common('hear', .7); this.setPhase(1); }
  private listening(T: number) { const P = this.sim.player, B = this.sim.boss; if (!this.inArena && P.z < 22.2) this.arena();
    if (this.once(5)) this.music('gate'); if (this.once(14.5)) this.music('none', .08);
    if (this.once(10.7) && this.march) this.march = [0, 13.4, .24]; // he wades nearer while we look at the hand, and stops. Then it opens
    /* a gust lifts the cloth off his hand, and lies down again */ if (this.once(10.5)) { this.p.dress.wind?.(2.7); this.p.world.setWind?.(1.7); } if (this.once(17.4)) { this.p.dress.wind?.(1); this.p.world.setWind?.(1); }
    if (this.once(3.6)) this.p.sound.cue({ id: 'splashS', pos: [P.x, .05, P.z], power: .5 });
    if (T > 1 && (!this.reel.on || this.reel.t > REELS.enter.out[0] + 1)) { this.mark('intro'); this.march = null; this.go('await'); ui.screen = 'play'; P.control = true; this.skipName = ''; this.p.input.resumeCombat(); if (B.run?.name === 'hear' && B.run.t < 20) B.common('vigil', 1.6); } }
  private waiting() { const P = this.sim.player, B = this.sim.boss; if (B.run?.name === 'hear' && B.run.t >= B.run.m.dur - .02) B.common('vigil', 0); if (Math.hypot(P.x - B.x, P.z - B.z) < NEAR || P.run?.tag === 'attack' && Math.hypot(P.x - B.x, P.z - B.z) < NEAR + 2) { this.go('salute'); B.common('intro', .5); B.active = true; (this.cam as any).fresh = false; this.lockOn = true; } }
  startFight() { const S = this.sim, P = S.player, B = S.boss; this.go('fight'); ui.screen = 'play'; P.control = true; this.p.input.resumeCombat(); this.lockOn = true; this.setPhase(1);
    B.enterCombat(); ui.boss.visible = true; ui.boss.lag = B.hp; ui.boss.dmg = 0; this.music('phase1'); this.mark('intro'); this.reel.leave(.6); this.march = null; B.think = this.attempt ? 0.9 : 0.6; this.attempt++; this.skipName = ''; }
  death() { this.go('dead'); ui.boss.visible = false; this.lockOn = false; save.deaths++; this.runDeaths++; persist(); ui.record.deaths = save.deaths; this.music('fallen'); this.cam.stopShot(0.3); }
  atFire(first: boolean) { const P = this.sim.player; this.resetBoss(); this.inArena = false; this.gateOpen = false; this.lockOn = false; this.p.world.setGate('fog'); this.setPhase(0); this.setLit(true); ui.boss.visible = false; P.reset(REST.x, REST.z, Math.atan2(FIRE.x - REST.x, FIRE.z - REST.z)); (P.actor as any).reset?.(); P.setClass(this.cls); P.control = false; this.cam.recentre = 0; this.cam.snap(P.x, P.z, Math.atan2(GATE.x - P.x, GATE.z - P.z)); if (!first) { P.script('standUp', 0); } }
  cls: ClassId | null = null;
  take(id: ClassId) { this.cls = id; const P = this.sim.player; P.setClass(id); ui.weapon = id; this.p.world.setWeaponTaken(id); save.weapon = id; persist(); }

  private event(e: SimEvent) { const g = this.p.input, P = this.sim.player, B = this.sim.boss, G = this.p.stage.grade, t = e.type; feel(this.cam, t, e.dmg, P.x, P.z, B.x, B.z);
    if (t === 'bossHit' || t === 'crit') { ui.boss.dmg = (this.bossDmgT > 0 ? ui.boss.dmg : 0) + Math.round(e.dmg); this.bossDmgT = 2.6; this.bossLagT = 0.55; g.rumble(t === 'crit' ? 1 : clamp(e.dmg / 300, 0.3, 0.8), 0.4, t === 'crit' ? 220 : 110); if (t === 'crit') this.slowdown(0.5, 0.18); }
    if (t === 'playerHit') { this.hpLagT = 0.5; g.rumble(1, 0.6, 260); this.hurt = clamp(e.dmg / 260, 0.5, 1); G.blur = Math.max(G.blur, 0.35 * this.hurt); if (e.dmg > 180) this.slowdown(0.45, 0.16); }
    if (t === 'block') g.rumble(0.7, 0.3, 140);
    if (t === 'guardBroken') { g.rumble(1, 0.8, 320); this.hurt = 0.5; this.slowdown(0.35, 0.3); }
    if (t === 'parry') { g.rumble(0.9, 0.9, 200); G.flash = Math.max(G.flash, 0.15); this.slowdown(0.35, 0.3); }
    if (t === 'broken') { g.rumble(0.8, 0.5, 260); G.flash = Math.max(G.flash, 0.07); this.slowdown(0.35, 0.4); }
    if (t === 'playerDead') this.killer = e.move; if (t === 'playerDead') this.after(() => this.death());
    if (t === 'bossDead') this.after(() => this.bossDies()); }
  private killer = ''; /** 1 right after a blow, fades: the world goes grey and narrow for a moment */ private hurt = 0;
  slowdown(k: number, sec: number) { this.slow = k; this.slowT = sec; }
  private cue(c: Cue) { const pl = this.sim?.player; if (this.state === 'title') return; this.p.sound.cue(c); this.p.vfx.cue(c);
    if (c.actor === 'boss' || c.id === 'ghostSpear') { const d = pl ? Math.hypot(c.pos[0] - pl.x, c.pos[2] - pl.z) : 9, k = clamp(1.25 - d / 16, 0, 1); const w = /^(slam|shockwave)$/.test(c.id) ? 0.6 : c.id === 'stomp' ? 0.5 : c.id === 'plant' || c.id === 'bossRoar' ? 0.55 : c.id === 'footBoss' ? 0.06 + 0.12 * k * k : c.id === 'ghostSpear' ? 0.08 : 0; if (w) { this.cam.shake(w * k); if (w > 0.4) this.p.input.rumble(0.8 * k, 0.3, 200); } }
    if (c.id === 'groundHit' || c.id === 'groundHitL') this.cam.shake(0.22);
    if (c.id === 'pull' && this.state === 'salute') this.music('phase1');
    if (c.id === 'phase2') this.after(() => this.transition()); }
  /** struck to half his life he stops fighting, turns his back on it and goes to his place */
  private transition() { ui.boss.dmg = 0; if (this.fightOnly || !this.sim.boss.post) { this.music('transition'); return; } this.music('none', 2); }
  private changing = 0;
  /** at his post. The first time the whole of it; later only the hand */
  private change() { const B = this.sim.boss, P = this.sim.player; B.home = false; this.changing = this.seen('transition') ? 2 : 1; P.end(.2); P.control = false; this.lockOn = true; ui.screen = 'cutscene'; for (const k of ['rope', 'gust', 'wind', 'hand', 'ranks', 'cut', 'clear', 'p2']) this.fired.delete(k); B.common(this.changing === 1 ? 'forsake' : 'forsakeShort', .5); this.film(this.changing === 1 ? 'change' : 'changeShort', 'transition'); this.post.wait(); }
  private changes(T: number) { const P = this.sim.player, K = this.changing === 1 ? CHANGE.long : CHANGE.short, w = this.p.world;
    if (T > K.rope && this.once(0, 'rope')) this.p.dress.bind?.(false);
    // The return must take the sword away from the bearer. Give the
    // player the same mark in both cuts while the camera is on the grip.
    if (T > K.by && this.once(0, 'cut')) { P.x = -1.1; P.z = 7.4; P.yaw = Math.PI; P.vx = P.vz = 0; (P.actor as any).reset?.(); this.cam.snap(P.x, P.z, Math.PI); this.cam.cut = false; }
    const come = 1 - clamp((T - K.lean + .75) / 1.5, 0, 1); /* he steps in from the side */
    this.post.take(+(T > K.look), clamp((T - K.one + .9) / .9, 0, 1), clamp((T - K.two + .9) / .9, 0, 1), (this.changing === 1 ? 1.3 : 1.7) * come * come * (3 - 2 * come));
    if (T > K.look - 1.4 && this.once(0, 'gust')) this.p.dress.wind?.(this.changing === 1 ? 5.4 : 3); // lift the torn strips above both hands
    if (T > K.one && this.once(0, 'hand')) { this.music('transition', K.end - T); this.p.sound.cue({ id: 'grip', pos: [HOLE.x, 1.3, HOLE.z], power: 1 }); }
    if (T > K.ranks && this.once(0, 'ranks')) this.p.dress.wind?.(2.1);
    if (T > K.ranks) w.setHost?.(.24 * smooth(K.ranks, K.end, T), 0);
    if (T > K.end - .4 && this.once(0, 'wind')) this.setPhase(2);
  }
  /** nothing can hurt him now. He goes back, on the sword */
  private bossDies() { const B = this.sim.boss; this.go('dying'); this.slowdown(0.25, 4); (this.p.stage as any).setDusk?.(0); this.p.sound.cue({ id: 'silence', pos: [0, 1, 0] }); this.music('none', .05); ui.boss.lag = 0; this.lockOn = false; ui.boss.visible = false; ui.hud.combat = false; B.goHome(LAST); this.post.stay(); }
  // ── the last act. One clock for everything: the time of the clip `kneelKing`
  private first: [number, number] = [0, 0]; private dusk = 0.72;
  private kneel() { const P = this.sim.player, B = this.sim.boss, W = this.p.world; this.go('kneel'); ui.screen = 'cutscene'; ui.boss.visible = false; B.home = false; B.stop = 0; B.common('kneelKing', .5); P.end(.2); P.stop = 0; P.control = false;
    this.std = { x: HOLE.x, z: HOLE.z, yaw: WEST };
    // the first to kneel: a man of the front rank who lost his helm, with the shaft still through him
    const h = WEST - 0.7; this.first = W.hostMan?.(Math.sin(h), Math.cos(h), 3) ?? [Math.sin(h) * 23.4, Math.cos(h) * 23.4];
    this.film('finale', 'finale'); }
  private kneeling(T: number) { const w = this.p.world, d = this.p.dress, B = this.sim.boss, P = this.sim.player;
    if (this.once(7.2)) { P.end(0); P.x = LAST.x + Math.sin(WEST) * APART; P.z = LAST.z + Math.cos(WEST) * APART; P.yaw = wrap(WEST + Math.PI); P.vx = P.vz = 0; (P.actor as any).reset?.(); P.script('witness', 0); }
    if (this.once(6.6)) { d.wind?.(0.35); w.setWind?.(0.4); (this.p.vfx as any).motes?.(0); }
    if (this.once(14.86)) { B.actor.bone('shinR', this.tmpBone); const k = this.tmpBone.p; this.cue({ id: 'knee', pos: [k[0], 0.05, k[2]], power: 0.6, actor: 'boss' }); (this.p.vfx as any).ripple?.(k[0], k[2], 1.3); (this.p.vfx as any).cue({ id: 'groundHitL', pos: [k[0], 0.05, k[2]], actor: 'boss' }); }
    if (this.once(FIN.music, 'victory')) this.music('victory');
    if (this.once(12.05)) for (const x of [-0.6, 0.1, 0.8, 1.4]) { const px = LAST.x + x * Math.cos(WEST) + 0.87 * Math.sin(WEST), pz = LAST.z - x * Math.sin(WEST) + 0.87 * Math.cos(WEST), v = this.p.vfx as any; v.ripple?.(px, pz, 0.9); v.cue({ id: 'land', pos: [px, 0.05, pz], power: 0.25 }); }
    if (this.once(FIN.apart - 0.8)) { d.wind?.(1.1); w.setWind?.(1); }
    if (T > FIN.apart) d.dissolve(clamp((T - FIN.apart) / 3.3, 0, 1));
    this.host(0.24 + 0.76 * smooth(8, 17, T), T < FIN.rank ? 9 * smooth(FIN.one, FIN.one + 1.7, T) : 10 + 158 * clamp((T - FIN.rank) / 11.6, 0, 1) ** 1.1); (this.p.stage as any).setDusk?.(0.72 * smooth(FIN.rank, FIN.end + 2, T)); this.p.stage.grade.exposure = 1 + .3 * smooth(0, 3, T) * (1 - smooth(19, 26, T)); }
  private host(standing: number, kneel: number) { this.p.world.setHost?.(standing, kneel, this.first[0], this.first[1]); }
  /** the sun goes, then its colour, then the men it shone through */
  private nightfall(T: number) {
    const G = this.p.stage.grade, d = Math.max(0.78, this.dusk), n = smooth(16, 34, T);
    // Let the sun move as soon as we cut wide. Rejoin the original descent
    // before the light goes out and the ranks start to disappear.
    const sunTime = T + 2.4 * (1 - smooth(2, 8, T)) * smooth(0, 2.8, T);
    G.exposure = 0.78 - 0.2 * n; G.night = 0.48 * n;
    this.evening(d + (1.6 - d) * clamp(sunTime / 34, 0, 1), 1 - smooth(20, 31, T));
  }
  private evening(sun: number, standing: number) { this.host(standing, 168); (this.p.stage as any).setDusk?.(sun); }

  // ── one simulation step
  private step() { const S = this.sim, P = S.player, B = S.boss, g = this.p.input, m = g.map; this.t += DT;
    if (this.slowT > 0) { this.slowT -= DT / this.slow; /* seconds on the wall, not of the fight */ if (this.slowT <= 0) this.slow = 1; }
    const i = this.i, mag = Math.hypot(g.mx, g.my), cy = this.cam.yaw, f = -Math.cos(cy), s = Math.sin(cy); // camera right = (-cos, sin)
    i.mx = f * g.mx + s * g.my; i.mz = s * g.mx + Math.cos(cy) * g.my; i.camYaw = cy; const act = m.step(mag > 0.15); i.press = act; i.sprint = m.sprint; i.block = m.held.block; i.heavy = m.held.heavy;
    if (this.stiff < 3.6) { this.stiff += DT; const most = .25 + .4 * smooth(1, 3.6, this.stiff); if (mag > most) { i.mx *= most / mag; i.mz *= most / mag; } i.sprint = false; }
    if (m.take('lock')) this.toggleLock(); if (this.lockOn && (!B.alive || P.dead)) this.lockOn = false; i.lock = this.lockOn;
    const use = m.take('interact'); if (!P.control) i.press = null; else this.pilot?.(i);
    if (this.march) { const [x, z, m] = this.march, dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz), k = d > (this.coming ? .02 : .25) ? m : 0; i.press = null; i.sprint = i.block = i.heavy = i.lock = false; i.mx = k * dx / (d || 1); i.mz = k * dz / (d || 1); if (!k) { i.mx = i.mz = 0; } }
    S.invulnerable = this.god || (this.state === 'fight' && !P.control);
    P.actor.lookAt = this.lookFor(P); B.actor.lookAt = B.alive ? this.set(this.look2, P.x, 1.3, P.z) : null;
    S.player.actor.y = footing(S.player.x, S.player.z); bearer.giant = this.state === 'fight'; bearer.on = S.boss.phase === 2 && !this.changing && (bearer.giant || this.state === 'dying') && this.post.solid; S.step(i); if (choice.quiet) this.choosing.contact(); this.p.dress.step?.(DT); for (const f of this.pend.splice(0)) f(); const T = this.t; // after the events: they may have changed the state and its clock
    switch (this.state) {
      case 'title': if (this.cam.shotT > 58) { this.cam.shotT = 0; } break;
      case 'leave': if (T > 1.0) { this.cut(); this.wake(); } break;
      case 'wake': this.wakes(T); break;
      case 'field':
        if (this.gatePending && this.p.stage.warmArena?.() !== false && this.p.sound.warmArena?.() !== false) this.enterGate();
        else this.field(use);
        break;
      case 'gate': if (T >= 2.6) { if (!this.seen('intro') || this.reel.on) this.intro();
        // on his own feet until the mist can close behind him
        else if (P.z > 22.2 && T < 5) { if (!this.march) { P.end(0.25); P.control = true; this.march = [P.x, 21, .5]; } } else { this.march = null; P.end(0.25); this.arena(); this.quickIntro(); } } break;
      case 'intro': this.listening(T); break;
      case 'await': this.waiting(); break;
      case 'salute': if (!B.run || B.run.name !== 'intro' || B.run.t >= B.run.m.dur - .02) this.startFight(); break;
      case 'fight': this.runTime += DT; if (B.phase === 2) { if (this.once(0, 'p2')) { this.music('phase2'); ui.boss.phase = 2; } } if ((B.phase === 2 || B.run?.name === 'transition' && B.run.t > 4.6) && this.once(0, 'rope')) this.p.dress.bind?.(false); if (B.run?.name === 'transition' && B.run.t > 7.6 && this.once(0, 'wind')) this.setPhase(2);
        if (B.home && B.phase === 1) this.change();
        if (this.changing && /^forsake/.test(B.run?.name ?? '')) this.changes(B.run!.t); else if (this.changing && B.phase === 2) { if (this.once(0, 'wind')) this.setPhase(2); this.post.take(1, 1, 1);
          const gait = (B.actor as RigActor).locoState;
          if (gait && 'leaveStandard' in gait) gait.leaveStandard(B.yaw);
          this.changing = 0;
        }
        if (!P.control && !this.reel.on && !this.cam.inShot && !P.dead) { this.mark('transition'); P.control = true; g.resumeCombat(); ui.screen = 'play'; this.lockOn = true; } break;
      // He goes down all the way before anyone gives it a name. Then it is left to stand.
      case 'dead': { const dark = this.runDeaths > 2 ? FALL.again : FALL.dark; // he knows the word by now
        if (this.once(FALL.word)) { this.banner('fallen', TEXT.fallen, dark + 1 - FALL.word); this.snd('fallen'); }
        if (this.pressed && T > Math.min(FALL.patience, dark - 1.4) && T < dark) this.t = dark; // whoever has seen enough may go
        if (this.once(dark)) this.fade(1, 1.15);
        if (T >= dark + 1.35) { ui.banner = null; this.ease(); this.cut(); this.atFire(false); this.fade(0, 0.9); this.go('field'); this.music('approach'); this.sit = 3; ui.screen = 'play'; }
        break; }
      case 'dying': if (this.once(0.36)) { this.slow = 1; this.slowT = 0; } if (B.home || T > 14) { if (!B.home) { B.x = LAST.x; B.z = LAST.z; B.yaw = LAST.yaw; B.errand = null; } this.kneel(); } break;
      case 'kneel': this.kneeling(T); if (T >= FIN.end) this.finish(); break;
      // the last of them lets go. It begins to fall, and hangs there for as long as it takes somebody to understand
      case 'won': { this.dusk = 0.72 + 0.12 * Math.min(1, T / 20); this.evening(this.dusk, 1); this.p.stage.grade.exposure = 1; this.post.letGo(T);
        if (T > 3.4 && !this.coming && ui.prompt?.text !== TEXT.prompts.banner) ui.prompt = { action: 'interact', text: TEXT.prompts.banner };
        if (T > 3.4 && use && !this.coming) this.takeStandard(); if (this.coming) this.comes(); break; }
      case 'taking': if (this.once(.034)) this.handOver(); this.p.stage.grade.exposure = 1 + .15 * smooth(0, 3, T); this.evening(this.dusk, 1); if (T >= CATCH) { this.go('holding'); P.actor.setStance('banner'); P.script('holdBanner', 0); this.music('ending'); this.nightAt = AWAY.dark; this.mark('ending'); } break;
      case 'holding': this.nightfall(T);
        if (this.once(AWAY.shoulder)) P.script('shoulderBanner', .3);
        if (this.once(AWAY.walk)) P.script('carryBanner', 0);
        if (T > AWAY.shoulder + 1) this.post.close(T - AWAY.shoulder - 1.2);
        // The closing verse starts on the next two-second boundary.
        // He can take the pole whenever he likes. Read the actual cue
        // after the crossfade so black falls on the end of its 32 s.
        if (this.once(8, 'verse')) {
          const elapsed = (this.p.sound as Partial<SoundX>).musicTime?.();
          if (elapsed != null && elapsed > 5.5 && elapsed < 8.5) this.nightAt = T - elapsed + 32 - 3.2;
        }
        if (this.once(this.nightAt, 'night')) this.fade(1, 3.2); if (T > 6 && this.pressed && this.once(0, 'skip')) { this.fade(1, 1.2); this.t = Math.max(this.t, AWAY.end - 1.4); }
        if (this.t > AWAY.end) { this.march = null; this.cut(); (P.actor as any).reset?.(); this.title(); } break;
    } }
  private cut() { this.cam.cut = true; this.p.dress.resetCloth?.(); this.acc = 0; }
  private quickIntro() { this.setPhase(1); const B = this.sim.boss; (this.cam as any).fresh = false; this.startFight(); B.think = 1.3; }
  private pressed = false;
  private finish() { LIGHT.unkFill.value = 1; const P = this.sim.player, B = this.sim.boss; B.active = false; this.go('won'); this.music('victory'); /* a skipped scene may not have reached its first note */ ui.screen = 'play'; ui.hud.combat = false; ui.prompt = null; P.end(0); P.control = false; P.x = 3.4; P.z = -5.9; P.yaw = wrap(WEST + Math.PI); (P.actor as any).reset?.(); P.script('witness', 0); /* behind the lens */
    save.wins++; ui.record.runTime = this.runTime; if (save.best === null || this.runTime < save.best) save.best = this.runTime; ui.record.bestTime = save.best; persist(); this.mark('finale'); this.p.dress.dissolve(1); B.actor.root.visible = true; this.film('falls'); }
  /** he comes from outside the picture, round behind the pole, and is under it when it has come down as far as it will. No cut */
  private nightAt = AWAY.dark;
  private coming = 0; private far = 1;
  private takeStandard() { const P = this.sim.player, c = this.p.stage.camera; this.coming = this.t; ui.prompt = null; ui.banner = null; ui.screen = 'cutscene'; this.cls = null; P.setClass(null); P.end(0); P.control = true;
    c.getWorldDirection(this.v2); const h = Math.hypot(this.v2.x, this.v2.z), fx = this.v2.x / h, fz = this.v2.z / h, out = Math.tan(c.fov * Math.PI / 360) * c.aspect * 3.6 + .6;
    P.x = c.position.x + fx * 3.6 + fz * out; P.z = c.position.z + fz * 3.6 - fx * out; const [x, z] = this.under(); P.yaw = Math.atan2(x - P.x, z - P.z); (P.actor as any).reset?.(); this.far = Math.hypot(x - P.x, z - P.z); }
  private mark2: [number, number] = [0, 0];
  private under() { const s = this.std, m = this.mark2; m[0] = s.x - Math.sin(s.yaw) * .46; m[1] = s.z - Math.cos(s.yaw) * .46; return m; }
  private comes() { const P = this.sim.player, [x, z] = this.under(), d = Math.hypot(x - P.x, z - P.z), b = Math.min(1.3, .6 * d), m = this.march ??= [0, 0, 0], yaw = this.std.yaw; m[0] = x - Math.sin(yaw) * b; m[1] = z - Math.cos(yaw) * b; m[2] = clamp(.28 + .3 * (d - .3), .28, .8);
    this.post.hurry(1 - (d - .08) / (this.far - .08)); if (d > .09 && this.t - this.coming < 4) return;
    this.march = null; this.coming = 0; this.go('taking'); P.control = false; P.x = x; P.z = z; P.yaw = yaw; P.script('catchBanner', .2); this.film('catches', '', true); }
  /** it is in his hands: the captain's pole becomes his, and the cloth does not notice */
  private handOver() { const B = this.sim.boss; this.post.taken(); this.p.dress.passOn?.(true); B.actor.root.visible = false; B.x = 0; B.z = -200; this.p.dress.dissolve(1); }
  private toggleLock() { const B = this.sim.boss, P = this.sim.player; if (!P.control) return; if (this.lockOn) { this.lockOn = false; return; } if (B.alive && Math.hypot(B.x - P.x, B.z - P.z) < 30) this.lockOn = true; else this.cam.recenter(P.yaw); }
  private set(o: Vec3, x: number, y: number, z: number) { o[0] = x; o[1] = y; o[2] = z; return o; }
  private lookFor(P: Sim['player']): Vec3 | null { const B = this.sim.boss; if (this.lockOn) return this.set(this.look, B.x, 2.3, B.z); const q = this.spot; if (q && q.kind !== 'gate') return this.set(this.look, q.x, q.kind === 'standard' ? 1.8 : 0.5, q.z); return null; }

  private near() { const P = this.sim.player; let best: Spot | null = null, bd = 9; if (P.control && !P.run) for (const s of this.spots) { if (s.kind === 'gate' && this.inArena) continue; const d = Math.hypot(P.x - s.x, P.z - s.z); if (d < s.r && d < bd) { bd = d; best = s; } } return best; }
  private field(use: boolean) { const P = this.sim.player;
    if (this.choosing.step()) return;
    if (this.sit) { this.sitting(use); return; }
    this.spot = this.near(); const s = this.spot;
    if (ui.message && this.read >= 0) { const m = LAYOUT.messages[this.read]; if (Math.hypot(P.x - m.x, P.z - m.z) > 2.3) { ui.message = null; this.read = -1; } }
    if (!P.control && P.run?.name !== 'takeWeapon' && !P.scripted) P.control = true;
    if (ui.message && this.read < 0 && !s && this.t - this.answerT > 7) ui.message = null;
    if (this.choosing.approach(s?.kind === 'cairn', use)) return;
    const T = TEXT.prompts; const txt = !s ? null : s.kind === 'message' ? (this.read === s.i ? null : T.message) : s.kind === 'cairn' ? (this.cls ? T.swap : T.take) : s.kind === 'fire' ? (this.lit ? T.rest : T.kindle) : T.gate; if (!txt) ui.prompt = null; else if (ui.prompt?.text !== txt) ui.prompt = { action: 'interact', text: txt };
    if (!use || !s) return;
    if (s.kind === 'message') { if (this.read === s.i) { ui.message = null; this.read = -1; } else { ui.message = { text: this.message(s.i), key: ++this.banKey }; this.read = s.i; this.snd('uiSelect'); } }
    else if (s.kind === 'fire') { P.yaw = Math.atan2(s.x - P.x, s.z - P.z); if (!this.lit) { P.control = false; P.script('kindle'); this.sit = 1; } else { P.control = false; P.script('sitDown'); this.sit = 2; } this.sitT = this.t; ui.prompt = null; }
    else if (s.kind === 'gate') { if (!this.cls) { ui.message = { text: TEXT.emptyHands, key: ++this.banKey }; this.read = -1; this.snd('uiBack'); } else this.enterGate(); } }
  private sitT = 0;
  /** the first deaths are answered: one of the dead on the path knew the blow that killed him */
  private message(i: number) {
    return TEXT.lessons[i] === 'parry' && this.cls !== 'sns' ? TEXT.drink : TEXT.messages[i];
  }
  private answer() { if (this.runDeaths > 3 || !this.killer) return; const i = TEXT.answers[this.killer]; this.killer = ''; if (i === undefined) return; ui.message = { text: this.message(i), key: ++this.banKey }; this.read = -1; this.answerT = this.t; }
  private answerT = -99;
  /** 1 = kindling, 2 = sitting down / resting, 3 = getting up */
  private sitting(use: boolean) { const P = this.sim.player, t = this.t - this.sitT, n = P.run?.name;
    if (this.sit === 1) { if (t > 1.1 && !this.lit) this.setLit(true); if (!P.scripted) { this.sit = 2; P.script('sitDown', 0.3); this.sitT = this.t; } return; }
    if (this.sit === 3) { const g = this.p.input, eager = P.run && P.run.t > 0.7 && (Math.hypot(g.mx, g.my) > 0.3 || g.map.held.dodge); if (n === 'standUp' && P.scripted && !eager) return; this.sit = 0; this.answer(); P.end(0.25); P.control = true; ui.prompt = ui.item = null; return; }
    if (n === 'sitDown') { if (P.scripted) return; P.script('sitIdle', 0.25); P.refill(); this.snd('heal'); if (this.cls === null && !this.area) this.area = true; }
    this.choosing.rest(use); if (choice.open) return;
    if (ui.prompt?.text !== TEXT.prompts.rise) ui.prompt = { action: 'interact', text: TEXT.prompts.rise }; if (use || this.p.input.map.held.dodge) { ui.prompt = ui.item = null; P.script('standUp', 0.2); this.sit = 3; } }

  // ── skipping
  private skipping(dt: number) { const h = this.p.input.map.held, down = !!(h.interact || h.dodge || h.light), first = this.state === 'wake'; if (!down) this.letGo = true; /* the opening can always be skipped; the first time it only says so while a button is down, and the press that began the game does not count */ const on = !!this.skipName && (this.cam.inShot || this.reel.on || first) && (this.seen(this.skipName === 'takeBanner' ? 'ending' : this.skipName) || first && down && this.letGo); ui.skip.visible = on; if (!on) { ui.skip.progress = 0; if (first) this.hold = 0; return; } this.hold = down && (!first || this.letGo) ? this.hold + dt : Math.max(0, this.hold - dt * 3); ui.skip.progress = clamp(this.hold / 0.7, 0, 1); if (this.hold < 0.7) return; this.hold = 0; const n = this.skipName; this.skipName = ''; const P = this.sim.player, B = this.sim.boss; if (n !== 'intro' && n !== 'transition') this.p.input.map.clear();
    if (n === 'wake') { this.fade(1, 0.22); this.skipT = 0.26; } else if (n === 'intro') { this.reel.leave(1); if (this.state === 'gate') { this.t = Math.max(this.t, 2.6); } }
    else if (n === 'transition') { const K = CHANGE.short; if (this.changing === 1) { this.changing = 2; const at = Math.max(K.one - .6, 0); B.common('forsakeShort', .4); B.actor.play('forsakeShort', { fade: .4, at }); if (B.run) { B.run.f = Math.round(at * 60); B.run.t = B.run.pt = at; } this.film('changeShort', '', false, at); } this.reel.leave(1.4); }
    else if (n === 'finale') { this.evening(0.72, 1); this.finish(); } }

  // ── menu
  canPause() { return ui.screen === 'play' || ui.screen === 'cutscene'; }
  /** Resume. With mouse and keyboard the game stays paused until the browser has really handed over the mouse. */
  private resuming = false;
  resume() {
    if (!this.paused || this.resuming) return;
    if (this.state === 'title' || !this.p.input.wantLock || !this.p.input.lost || choice.open || (window as any).NO_PAUSE) { this.pause(false); return; }
    this.resuming = ui.menu.busy = true;
    void this.p.input.take().then(ok => { this.resuming = ui.menu.busy = false; if (ok && this.paused) this.pause(false); });
  }
  pause(v: boolean) {
    if (v === this.paused) return;
    this.paused = v;
    // music tied to the picture waits with it; in the open field and in the fight it plays on behind the menu
    this.p.sound.hold?.(v && (ui.screen === 'cutscene' || !!this.changing || !['fight', 'field', 'await'].includes(this.state)));
    const g = this.p.input;
    g.menuOpen = v || choice.open;
    g.clear();
    if (v) { this.page('pause'); g.release(); }
    else {
      ui.menu.page = 'none'; ui.menu.items = [];
    }
  }
  page(p: 'pause' | 'settings' | 'controls' | 'confirm') {
    const s = ui.settings, T = TEXT;
    const A = (id: string, label: string): MenuItem => ({ id, kind: 'action', label });
    const S = (id: 'master' | 'music' | 'sfx' | 'sensitivity', label: string): MenuItem => ({ id, kind: 'slider', label, value: s[id] });
    const full: MenuItem[] = canHold() && document.fullscreenEnabled ? [{ id: 'fullScreen', kind: 'toggle', label: T.fullScreen, value: s.fullScreen }] : [];
    this.p.input.nav.length = 0;
    ui.menu.page = p; ui.menu.index = 0;
    if (p === 'pause') {
      ui.menu.title = T.paused;
      ui.menu.items = [A('resume', T.resume), ...full, A('controls', T.controls), A('settings', T.settings), A('confirm', T.quit)];
    } else if (p === 'confirm') {
      ui.menu.title = this.inArena && this.sim.boss.alive ? T.leaveFight : T.leaveField;
      ui.menu.items = [A('resume', T.stay), A('quit', T.quit)];
    } else if (p === 'controls') {
      ui.menu.title = T.controls;
      ui.menu.items = [A('back', T.back)];
    } else {
      ui.menu.title = T.settings;
      ui.menu.items = [{ id: 'quality', kind: 'choice', label: T.quality, value: ['auto', ...QUAL].indexOf(s.quality), options: ['Auto', 'Low', 'Medium', 'High', 'Ultra'] }, S('master', T.master), S('music', T.music), S('sfx', T.sfx), S('sensitivity', T.sensitivity), { id: 'invertY', kind: 'toggle', label: T.invertY, value: s.invertY }, A('back', T.back)];
      if (this.state === 'title') ui.menu.items.splice(1, 0, ...full);
      if (field.turn) ui.menu.items.splice(-1, 0, { id: 'flipScreen', kind: 'toggle', label: 'Flip screen', value: s.flipScreen });
    }
  }
  private menuBack() { this.snd('uiBack'); if (ui.menu.page === 'pause' || this.state === 'title') this.resume(); else this.page('pause'); }
  private pick(d: number) {
    const m = ui.menu.items[ui.menu.index];
    if (!m) return;
    this.snd('uiSelect');
    if (m.kind === 'action') {
      if (m.id === 'resume') this.resume();
      else if (m.id === 'back') this.menuBack();
      else if (m.id === 'quit' && ui.menu.page === 'confirm') {
        this.p.input.wantLock = false; this.p.input.release();
        ui.boss.visible = false; this.sit = 0; this.slow = 1; ui.fade = 1;
        this.cut(); this.title(); this.pause(false);
      } else if (m.id === 'confirm' || m.id === 'controls' || m.id === 'settings') this.page(m.id);
      return;
    }
    if (m.kind === 'toggle') m.value = !m.value;
    else if (m.kind === 'choice') m.value = (m.value + d + m.options.length) % m.options.length;
    else return;
    this.setItem(m);
  }
  private setItem(m: MenuItem) { const s = ui.settings as any; if (m.id === 'fullScreen' && m.kind === 'toggle') { if (m.value) void fillScreen(); else leaveScreen(); } if (m.id === 'quality' && m.kind === 'choice') s.quality = m.value ? QUAL[m.value - 1] : 'auto'; else if (m.kind !== 'action') s[m.id] = m.value; save.settings = { ...ui.settings }; persist(); this.applySettings(); }
  /** a fight that stayed slow at the lowest resolution continues one tier down, behind the black of a death */
  private ease() { const q = this.p.stage.quality; if (ui.settings.quality !== 'auto' || q === 'low' || new URLSearchParams(location.search).has('q') || (this.p.stage.stats.strain ?? 0) < 4000) return; this.p.auto = q === 'ultra' ? 'high' : q === 'high' ? 'medium' : 'low'; save.eased = { q: this.p.auto as 'low', at: Date.now() }; persist(); this.applySettings(); }
  applySettings() { const s = ui.settings, q = s.quality === 'auto' ? this.p.auto : s.quality; if (this.p.stage.quality !== q) this.p.stage.setQuality(q); const v = this.p.sound.volumes; v.master = s.master; v.music = s.music; v.sfx = s.sfx; this.p.input.sensitivity = s.sensitivity; this.p.input.invertY = s.invertY; this.p.input.full = s.fullScreen; if (s.flipScreen !== field.flipped) field.flip(s.flipScreen); }
  private menu() {
    const menu = ui.menu, page = menu.page;
    for (const n of this.p.input.nav.splice(0)) {
      const length = menu.items.length, it = menu.items[menu.index];
      if (n === 'up' || n === 'down') {
        menu.index = (menu.index + (n === 'up' ? length - 1 : 1)) % length;
        this.snd('uiMove');
      } else if (n === 'ok') this.pick(1);
      else if (n === 'back') this.menuBack();
      else if (it?.kind === 'slider') {
        it.value = clamp(Math.round((it.value + (n === 'left' ? -0.05 : 0.05)) * 20) / 20, 0, 1);
        this.setItem(it); this.snd('uiMove');
      } else if (it && it.kind !== 'action') this.pick(n === 'left' ? -1 : 1);
      if (page !== menu.page) break;
    }
  }

  /** Nobody plays blind: without the mouse for half a second the game asks for it once more, then pauses. */
  private blind = 0;
  private guard(dt: number) {
    if (this.paused || choice.open || !this.p.input.lost || !this.canPause() || (window as any).NO_PAUSE) { this.blind = 0; return; }
    const was = this.blind; this.blind += dt;
    if (was < .5 && this.blind >= .5) void this.p.input.take().then(ok => { if (!ok && this.p.input.lost && !this.paused && this.canPause()) this.pause(true); });
  }

  // ── one rendered frame
  frame(dt: number) { const g = this.p.input, S = this.sim, P = S.player, B = S.boss, st = this.p.stage; dt = Math.min(dt, 0.1); this.time += dt; g.poll(dt);
    this.guard(dt); const menuKey = g.map.take('menu'); if (this.paused) { this.menu(); } else if (choice.open) { this.choosing.navigate(); } else { g.nav.length = 0; if (menuKey && this.canPause()) this.pause(true); }
    if (this.state === 'title' && !this.paused && g.any && ui.fade < 0.6 && this.t > 0.5) { g.map.clear(); this.begin(); } this.pressed = g.any; g.any = false;
    let alpha = 1; if (!this.paused) { this.skipping(dt); this.acc += dt * this.slow; let n = 0; while (this.acc >= DT - 1e-9 && n < 4) { this.acc -= DT; n++; this.step(); if (this.paused) break; } if (n === 4) this.acc = Math.min(this.acc, DT); alpha = clamp(this.acc / DT, 0, 1); }
    P.actor.present(alpha); B.actor.present(alpha); const cdt = this.paused ? 0 : dt; this.post.present(cdt, this.time, this.state, B, P, this.state === 'fight' ? B.phase === 1 && !B.errand && !B.home && !this.changing : this.state === 'salute' ? B.run?.name === 'intro' && B.run.t > 3.4 : this.state === 'dead' && B.phase === 1); this.p.dress.present?.(alpha); const pr = P.actor.root.position, br = B.actor.root.position;
    // camera
    const v = this.vv; v.sprint = P.sprinting; v.crit = P.run?.name === 'critical'; v.dead = P.dead; const two = this.state === 'dying' || this.state === 'kneel' && this.t < 7.2; /* the picture of two men holds until the scene has taken over */ v.combat = this.state === 'fight' || this.state === 'salute' || two; v.field = this.state === 'field' || this.opening.on; seeFoe(this.foe, B, br.x, br.z); P.actor.bone('chest', this.tmpBone); const me = this.me; me.x = pr.x; me.y = pr.y; me.z = pr.z; me.yaw = P.yaw; me.chest = this.tmpBone.p[1]; this.reel.restore(st.camera); this.cam.update(cdt, me, (this.lockOn || P.dead) && B.alive || two ? this.foe : null, cdt && (!this.opening.on || this.opening.w > 0) ? g.lookX : 0, cdt && (!this.opening.on || this.opening.w > 0) ? g.lookY : 0, v); g.lookX = g.lookY = 0; if (this.opening.on) this.opening.update(cdt, st.camera, this.cam.px, this.cam.pz); if (this.reel.on) this.reel.update(cdt, st.camera);
    const C = st.camera, G = st.grade; G.dof = this.reel.on ? this.reel.dof : this.opening.on ? this.opening.dof : this.cam.dof; G.focus = this.reel.on ? this.reel.focus : this.opening.on ? this.opening.focus : this.cam.focus; const low = P.dead ? 0.12 : (this.state === 'fight' && P.hp < 260 ? 0.72 : 1) * (1 - 0.55 * this.hurt); this.hurt *= Math.exp(-dt * 2.6); G.flash *= Math.exp(-dt * 16); G.saturation += (low - G.saturation) * (1 - Math.exp(-dt * (this.hurt > 0.3 ? 14 : 1.6))); G.blur += ((this.paused ? 1 : 0) - G.blur) * (1 - Math.exp(-dt * 9));
    if (this.cam.inShot || this.reel.on && this.reel.w < .5) { st.focus.set(0, 0, 0); this.v.copy(C.position); C.getWorldDirection(this.v2); st.focus.copy(this.v).addScaledVector(this.v2, 7); st.focus.y = 0; } else st.focus.set(pr.x + (this.lockOn ? (br.x - pr.x) * 0.4 : 0), 0, pr.z + (this.lockOn ? (br.z - pr.z) * 0.4 : 0));
    this.choosing.present(cdt);
    this.trails(); this.set(this.a, pr.x, pr.y, pr.z); this.p.world.update(cdt, this.time, this.a); this.choosing.light(); this.p.dress.update?.(cdt, this.time); this.water.update(cdt, this.time, P.actor); this.p.vfx.update(cdt, this.time); C.getWorldDirection(this.v2); this.p.sound.listener(this.set(this.b, C.position.x, C.position.y, C.position.z), this.set(this.listenerDir, this.v2.x, this.v2.y, this.v2.z));
    this.hud(dt, C, br); this.debug?.(this); st.render(cdt, this.time); }
  private readonly listenerDir: Vec3 = [0, 0, 0];
  private rip = 0;
  /** the mist closes behind him, but never between the eye and the man */ private sealed = true;
  private trails() { if (this.inArena && !this.sealed && Math.hypot(this.p.stage.camera.position.x, this.p.stage.camera.position.z) < 24.2) { this.sealed = true; this.p.world.setGate('fog'); } const vf = this.p.vfx; for (let i = 0; i < 2; i++) { const B = i ? this.sim.boss : this.sim.player; const r = B.run, ids = TRAILS[B.who === 'player' ? this.cls ?? 'sns' : this.sim.boss.phase === 2 ? 'p2' : 'p1']; for (const w of ids) { let on = false; if (r?.m.hits && r.tag === 'attack') for (const h of r.m.hits) if ((h.by === w) && r.t > h.t0 - 0.1 && r.t < h.t1 + 0.07) on = true; const o = B.actor.bones.length ? B.actor.weaponObject(w) : null; if (!o) continue; if (on) { o.updateWorldMatrix(true, false); const d = WEAPONS[w]; this.v.set(0, d.base + (d.tip - d.base) * 0.45, 0).applyMatrix4(o.matrixWorld); this.v2.set(0, d.tip, 0).applyMatrix4(o.matrixWorld); this.set(this.a, this.v.x, this.v.y, this.v.z); this.set(this.b, this.v2.x, this.v2.y, this.v2.z); } vf.trail(B.who + w, this.a, this.b, on, B.who === 'boss' && this.sim.boss.phase === 2 ? 1 : 0); } }
    if (++this.rip % 5 === 0 && !this.paused) for (let i = 0; i < 2; i++) { const B = i ? this.sim.boss : this.sim.player; const l = B.actor.loco, s = Math.hypot(l.fwd, l.left) + (B.run && !B.run.m.loop && this.state !== 'kneel' && this.state !== 'won' ? 1.5 : 0); if (s > 0.4 && B.actor.root.visible) vf.ripple(B.x, B.z, clamp(s / 9, 0.05, 0.8) * (B.who === 'boss' ? 1.6 : 1)); } }
  private hud(dt: number, C: THREE.PerspectiveCamera, br: THREE.Vector3) { const S = this.sim, P = S.player, B = S.boss; ui.time = this.time; ui.device = this.p.input.device; ui.padStyle = this.p.input.padStyle; const df = this.fadeTo - ui.fade; if (df) ui.fade += clamp(df, -dt * this.fadeRate, dt * this.fadeRate);
    ui.hud.visible = ui.screen === 'play' && this.state !== 'won' && this.state !== 'dying'; ui.hud.combat = this.state === 'fight'; ui.hp = P.hp; if (ui.hpLag < P.hp) ui.hpLag = P.hp; else if ((this.hpLagT -= dt) <= 0) ui.hpLag += (P.hp - ui.hpLag) * (1 - Math.exp(-5 * dt)); ui.stamina = P.stamina; ui.staminaLag = ui.staminaLag < P.stamina ? P.stamina : ui.staminaLag + (P.stamina - ui.staminaLag) * (1 - Math.exp(-4 * dt)); ui.flasks = P.flasks; ui.weapon = this.cls; ui.staminaDenied = P.denied;
    const b = ui.boss; b.hp = B.hp; if (b.lag < B.hp) b.lag = B.hp; else if ((this.bossLagT -= dt) <= 0) b.lag += (B.hp - b.lag) * (1 - Math.exp(-4 * dt)); if (this.bossDmgT > 0 && (this.bossDmgT -= dt) <= 0) b.dmg = 0; b.stance = B.critable ? 'broken' : 'normal'; if (this.state === 'fight') { const open = P.control && !P.dead && P.canCrit(); if (!open) { if (ui.prompt?.action === 'light') ui.prompt = null; } else if (ui.prompt?.action !== 'light') ui.prompt = { action: 'light', text: TEXT.prompts.riposte }; } else if (ui.prompt?.action === 'light') ui.prompt = null; b.phase = B.phase;
    const L = ui.lock; L.on = this.lockOn && ui.screen === 'play' && this.state !== 'salute'; /* no mark on him before he has drawn */ if (L.on) { const u: { p: Vec3; q: [number, number, number, number] } = this.tmpBone; B.actor.bone('chest', u); this.v.set(br.x + u.p[0] - B.x, u.p[1] + 0.05, br.z + u.p[2] - B.z).project(C); L.x = (this.v.x * 0.5 + 0.5) * field.width; L.y = (0.5 - this.v.y * 0.5) * field.height; if (this.v.z > 1) L.on = false; }
    if (ui.banner && (ui.banner.t += dt) > ui.banner.dur) ui.banner = null; 
    const touch = ui.touch;
    touch.waiting = this.state === 'intro' || this.state === 'gate' && this.seen('intro') ||
      this.state === 'fight' && !P.control && !P.dead && ui.screen === 'cutscene';
    touch.visible = ui.device === 'touch' && (ui.screen === 'play' || touch.waiting);
    touch.locked = this.lockOn;
    touch.won = this.state === 'won';
    touch.named = !this.runDeaths && !touch.won && this.state !== 'dying' && this.state !== 'kneel';
    this.p.input.menuOpen = this.paused || choice.open; flushUi(); }
  private tmpBone: { p: Vec3; q: [number, number, number, number] } = { p: [0, 0, 0], q: [0, 0, 0, 1] };

  /** dev and tests: straight into the arena */
  jump(o: { weapon?: ClassId; phase?: 1 | 2; hp?: number; bossHp?: number; god?: boolean; force?: string }) { const S = this.sim, P = S.player, B = S.boss; this.cut(); (this.p.stage as any).setDusk?.(null); this.take(o.weapon ?? 'sns'); this.setLit(true); this.attempt = 0; this.resetBoss(); P.reset(0, 9, Math.PI); (P.actor as any).reset?.(); P.control = true; P.setClass(this.cls); this.inArena = true; this.gateOpen = false; this.p.world.setGate('fog'); this.cam.snap(P.x, P.z, Math.PI); this.cam.shots = null; this.god = !!o.god; B.yaw = 0; B.end(0); this.area = true; ui.fade = 0; this.fadeTo = 0; this.p.input.wantLock = true; this.startFight(); if (o.phase === 2) { B.startPhase(2); (B.actor as any).reset?.(); this.setPhase(2); } if (o.hp) P.hp = o.hp; if (o.bossHp) B.hp = o.bossHp; B.forced = o.force ?? null; }
}
