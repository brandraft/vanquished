// THE FRAME DATA. Single source of truth for animation, combat, audio and VFX. Seconds. f30(n) = n frames at 30 fps.
// Animators: the pose must match these times exactly (contact visible at hits[].t0). Combat: read windows from here, never hardcode.
import type { WeaponId } from '../rig/skeleton.ts';
export const f30 = (n: number) => n / 30;

export interface Hit {
  t0: number; t1: number;
  by: WeaponId | 'body' | 'aoe';
  dmg: number;            // player attacks: multiplier of weapon base damage. boss attacks: HP
  poise: number;          // stance damage (vs boss) / stagger strength (vs player)
  react: 'light' | 'heavy' | 'launch';
  aoe?: { r: number; r1?: number; grow?: number; at?: [number, number]; h?: number }; // ring grows r -> r1 over `grow` s; at = [fwd, left] offset; h = height that must be cleared (roll i-frames always work)
  reach?: number;         // extra hit radius
  unblockable?: boolean; parry?: boolean;
}
export interface Move {
  dur: number;
  hits?: Hit[];
  iframes?: [number, number];
  hyper?: [number, number];                 // hyper-armour: takes damage, does not flinch
  cancel?: { roll?: number; attack?: number; move?: number; block?: number }; // earliest time each action may interrupt
  root?: [t: number, fwd: number, left: number][]; // cumulative root motion, smooth-interpolated, starts at [0,0,0]
  track?: [t0: number, t1: number, degPerSec: number][]; // may turn toward target/stick at this rate in these windows
  charge?: { hold: number; max: number; dmg: number; poise: number }; // clip time freezes at `hold` up to `max` s while the button is held
  stamina?: number;
  loop?: boolean;
  cues?: [t: number, id: string][];         // sfx/vfx cue ids: see docs/CUES in core/types.ts
}
type Book = Record<string, Move>;

// ───────────────────────────── PLAYER ─────────────────────────────
export const PLAYER_COMMON: Book = {
  // 13 i-frames at 30 fps, one frame after input. Chain-roll possible but leaves a vulnerable gap.
  roll:       { dur: f30(24), iframes: [f30(1), f30(14)], cancel: { roll: f30(20), attack: f30(17), move: f30(17), block: f30(20) },
                root: [[0,0,0],[0.10,0.55,0],[0.42,3.3,0],[0.60,4.05,0],[0.80,4.25,0]], stamina: 16, cues: [[0.03,'cloth'],[0.16,'roll'],[0.50,'step']] },
  backstep:   { dur: f30(18), iframes: [f30(1), f30(6)], cancel: { roll: f30(14), attack: f30(12), move: f30(16), block: f30(14) },
                root: [[0,0,0],[0.10,-0.7,0],[0.30,-2.0,0],[0.60,-2.25,0]], stamina: 9, cues: [[0.02,'cloth'],[0.32,'step']] },
  drink:      { dur: 1.75, cancel: { roll: 1.25, attack: 1.45, move: 1.55, block: 1.4 }, cues: [[0.25,'flaskOpen'],[0.72,'drink'],[0.92,'heal']] },
  drinkEmpty: { dur: 1.35, cancel: { roll: 0.9, move: 1.1 }, cues: [[0.25,'flaskOpen']] },
  hitLight:   { dur: 0.50, cancel: { roll: 0.40, move: 0.44, block: 0.34 }, root: [[0,0,0],[0.18,-0.45,0],[0.5,-0.55,0]] },
  hitHeavy:   { dur: 1.00, cancel: { roll: 0.48, move: 0.90, block: 0.52 }, root: [[0,0,0],[0.12,-0.85,0],[0.28,-1.55,0],[0.62,-2.05,0],[1,-2.1,0]], cues: [[0.24,'step'],[0.62,'step']] },
  knockdown:  { dur: 2.10, iframes: [0.05, 1.55], cancel: { roll: 1.50, move: 1.95, block: 1.8 }, root: [[0,0,0],[0.45,-2.9,0],[0.75,-3.6,0],[2.1,-3.6,0]], cues: [[0.45,'bodyfall'],[1.2,'cloth']] },
  blockHit:   { dur: 0.42, cancel: { roll: 0.28, move: 0.34, block: 0 }, root: [[0,0,0],[0.14,-0.5,0],[0.42,-0.6,0]] },
  blockHeavy: { dur: 0.75, cancel: { roll: 0.52, move: 0.62, block: 0 }, root: [[0,0,0],[0.22,-1.4,0],[0.75,-1.6,0]] },
  guardBreak: { dur: 1.40, cancel: { roll: 1.25, move: 1.3 }, root: [[0,0,0],[0.3,-0.9,0],[1.4,-1.1,0]] },
  parry:      { dur: 1.05, cancel: { roll: 0.85, attack: 0.8, move: 0.95, block: 0.8 }, stamina: 10, cues: [[0.10,'swingS']] }, // active window PARRY below
  // the shares of CLASSES[].crit carried by the two blows
  critical:   { dur: 2.70, iframes: [0, 2.7], hits: [{ t0: 0.62, t1: 0.70, by: 'body', dmg: 0.36, poise: 0, react: 'light' }, { t0: 1.55, t1: 1.62, by: 'body', dmg: 0.64, poise: 0, react: 'heavy' }],
                root: [[0,0,0],[0.6,0.55,0],[1.6,0.55,0],[2.7,-0.5,0]], cues: [[0.62,'stab'],[1.55,'tear']] },
  death:      { dur: 3.40, cues: [[0.5,'knee'],[1.45,'bodyfall']] },
  wake:       { dur: 11.45, cues: [[1.9,'splashS'],[2.92,'splashS'],[4.1,'cloth'],[6.3,'step'],[7.2,'cloth'],[8.35,'cloth'],[10.3,'step']] },   // face down in shallow water -> kneel -> fall -> stand. Length: tools/wake/rise.ts
  sitDown:    { dur: 2.70, cues: [[0.9,'cloth'], [1.44,'cloth']] },
  sitIdle:    { dur: 4.00, loop: true },
  witness:    { dur: 40 },                            // the end, seen from the winner's boots: weapon comes down, he watches
  standUp:    { dur: 2.10, cues: [[0.7,'cloth']] },
  takeWeapon: { dur: 2.00, cues: [[0.75,'unsheathe']] },
  kindle:     { dur: 2.60, cues: [[1.1,'kindle']] },
  fogWalk:    { dur: 2.60, root: [[0,0,0],[2.6,3.4,0]], cues: [[0.4,'fog']] },
  takeBanner: { dur: 7.00, cues: [[2.2,'grip'],[4.2,'bannerLift']] },
  holdBanner: { dur: 6.00, loop: true },
  catchBanner: { dur: 4.50, cues: [[0.45,'grip']], root: [[0,0,0],[1.55,0,0],[2.02,.07,.024],[2.57,.18,.165],[3.21,.2495,.262]] },
  shoulderBanner: { dur: 3.00, cues: [[1.29,'bannerLift']], root: [[0,0,0],[2.41,0,0],[2.72,.106,.016],[2.95,.342,.026],[179/60,.4045-1.25/60,.026],[3,.4045,.026]] },
  carryBanner: { dur: 1.10, loop: true, root: [[0,0,0],[1/60,1.25/60,0],[65/60,1.25*65/60,0],[1.1,1.375,0]] },
};
export const PARRY = { t0: f30(5), t1: f30(12) }; // 7 active frames at 30 fps

export interface WeaponClass { id: string; name: string; right: WeaponId; left: WeaponId | null; base: number; /** both blows of a riposte together, HP */ crit: number; guard: number; guardStab: number; canParry: boolean; twoHanded: boolean; blurb: string }
export const CLASSES: Record<'sns' | 'gs' | 'tb', WeaponClass> = {
  sns: { id: 'sns', name: 'Tally Sword & Muster Shield', right: 'sword', left: 'shield', base: 170, crit: 1500, guard: 1.0, guardStab: 0.62, canParry: true, twoHanded: false,
         blurb: 'The sword and shield of a common soldier.' },
  gs:  { id: 'gs', name: 'Gravemarch', right: 'greatsword', left: null, base: 245, crit: 1700, guard: 0.7, guardStab: 0.45, canParry: false, twoHanded: true,
         blurb: 'A heavy sword for slow, strong hands.' },
  tb:  { id: 'tb', name: 'Widow and Orphan', right: 'bladeR', left: 'bladeL', base: 98, crit: 1400, guard: 0.45, guardStab: 0.25, canParry: false, twoHanded: false,
         blurb: 'Two light blades, made as a pair.' },
};

const P = (t0: number, t1: number, by: WeaponId, dmg: number, poise: number, react: Hit['react'] = 'light'): Hit => ({ t0, t1, by, dmg, poise, react });
export const PLAYER_ATTACKS: Record<'sns' | 'gs' | 'tb', Book> = {
  sns: {
    light1:     { dur: 1.05, hits: [P(0.40,0.54,'sword',1.00,10)], cancel: { roll: 0.66, attack: 0.62, move: 0.90, block: 0.70 }, track: [[0,0.36,420]], root: [[0,0,0],[0.25,0.15,0],[0.5,0.85,0],[1.05,0.95,0]], stamina: 17, cues: [[0.38,'swingM']] }, // R->L diagonal cut
    light2:     { dur: 1.05, hits: [P(0.34,0.48,'sword',1.00,10)], cancel: { roll: 0.62, attack: 0.58, move: 0.88, block: 0.66 }, track: [[0,0.3,420]], root: [[0,0,0],[0.2,0.15,0],[0.45,0.75,0],[1.05,0.85,0]], stamina: 17, cues: [[0.32,'swingM']] }, // L->R backhand
    light3:     { dur: 1.30, hits: [P(0.48,0.62,'sword',1.18,14)], cancel: { roll: 0.80, attack: 0.80, move: 1.10, block: 0.85 }, track: [[0,0.42,360]], root: [[0,0,0],[0.3,0.2,0],[0.6,1.25,0],[1.3,1.35,0]], stamina: 19, cues: [[0.46,'swingM']] }, // stepping overhead
    heavy1:     { dur: 1.60, hits: [P(0.78,0.90,'sword',1.55,22,'heavy')], cancel: { roll: 1.10, attack: 1.12, move: 1.40, block: 1.15 }, track: [[0,0.7,300]], charge: { hold: 0.55, max: 0.85, dmg: 1.45, poise: 1.7 }, root: [[0,0,0],[0.55,0.1,0],[0.86,1.7,0],[1.6,1.8,0]], stamina: 27, cues: [[0.76,'thrust']] }, // drawn-back lunging thrust
    rollAttack: { dur: 0.95, hits: [P(0.26,0.40,'sword',0.95,10)], cancel: { roll: 0.60, attack: 0.58, move: 0.80, block: 0.62 }, track: [[0,0.24,360]], root: [[0,0,0],[0.35,1.0,0],[0.95,1.1,0]], stamina: 16, cues: [[0.24,'swingM']] }, // low rising cut out of the crouch
    runAttack:  { dur: 1.20, hits: [P(0.44,0.58,'sword',1.15,14)], cancel: { roll: 0.78, attack: 0.78, move: 1.0, block: 0.8 }, track: [[0,0.36,240]], root: [[0,0,0],[0.5,2.6,0],[1.2,3.0,0]], stamina: 20, cues: [[0.42,'swingM']] },
  },
  gs: {
    light1:     { dur: 1.65, hits: [P(0.72,0.88,'greatsword',1.00,24,'heavy')], hyper: [0.42,0.92], cancel: { roll: 1.10, attack: 1.00, move: 1.42, block: 1.15 }, track: [[0,0.62,260]], root: [[0,0,0],[0.5,0.2,0],[0.85,1.2,0],[1.65,1.3,0]], stamina: 26, cues: [[0.68,'swingL']] }, // wide R->L horizontal from the hip
    light2:     { dur: 1.60, hits: [P(0.62,0.78,'greatsword',1.00,24,'heavy')], hyper: [0.34,0.82], cancel: { roll: 1.02, attack: 0.94, move: 1.36, block: 1.05 }, track: [[0,0.52,260]], root: [[0,0,0],[0.4,0.2,0],[0.75,1.1,0],[1.6,1.2,0]], stamina: 26, cues: [[0.58,'swingL']] }, // returning L->R
    light3:     { dur: 1.95, hits: [P(0.86,0.99,'greatsword',1.22,32,'heavy')], hyper: [0.45,1.05], cancel: { roll: 1.35, attack: 1.30, move: 1.70, block: 1.4 }, track: [[0,0.74,220]], root: [[0,0,0],[0.6,0.3,0],[0.95,1.3,0],[1.95,1.35,0]], stamina: 30, cues: [[0.82,'swingL'],[0.97,'groundHit']] }, // overhead into the mud
    heavy1:     { dur: 2.30, hits: [P(1.05,1.18,'greatsword',1.55,44,'heavy')], hyper: [0.50,1.25], cancel: { roll: 1.62, attack: 1.62, move: 2.0, block: 1.7 }, track: [[0,0.95,200]], charge: { hold: 0.72, max: 1.0, dmg: 1.5, poise: 1.8 }, root: [[0,0,0],[0.7,0.1,0],[1.15,1.9,0],[2.3,2.0,0]], stamina: 36, cues: [[1.01,'swingL'],[1.16,'groundHitL']] }, // shouldered, whole-body overhead
    rollAttack: { dur: 1.40, hits: [P(0.48,0.64,'greatsword',0.92,22,'heavy')], hyper: [0.25,0.68], cancel: { roll: 0.95, attack: 0.92, move: 1.18, block: 0.98 }, track: [[0,0.4,240]], root: [[0,0,0],[0.55,1.2,0],[1.4,1.3,0]], stamina: 24, cues: [[0.45,'swingL']] },
    runAttack:  { dur: 1.75, hits: [P(0.70,0.86,'greatsword',1.18,30,'heavy')], hyper: [0.38,0.92], cancel: { roll: 1.2, attack: 1.15, move: 1.5, block: 1.2 }, track: [[0,0.55,180]], root: [[0,0,0],[0.75,3.4,0],[1.75,3.8,0]], stamina: 29, cues: [[0.66,'swingL'],[0.84,'groundHit']] }, // leaping chop
  },
  tb: {
    light1:     { dur: 0.80, hits: [P(0.27,0.38,'bladeR',1.0,7)], cancel: { roll: 0.48, attack: 0.42, move: 0.66 }, track: [[0,0.24,520]], root: [[0,0,0],[0.35,0.6,0],[0.8,0.7,0]], stamina: 12, cues: [[0.25,'swingS']] },
    light2:     { dur: 0.80, hits: [P(0.24,0.35,'bladeL',1.0,7)], cancel: { roll: 0.46, attack: 0.40, move: 0.64 }, track: [[0,0.2,520]], root: [[0,0,0],[0.32,0.55,0],[0.8,0.65,0]], stamina: 12, cues: [[0.22,'swingS']] },
    light3:     { dur: 0.95, hits: [P(0.28,0.38,'bladeR',0.85,6), P(0.36,0.46,'bladeL',0.85,6)], cancel: { roll: 0.58, attack: 0.54, move: 0.78 }, track: [[0,0.25,480]], root: [[0,0,0],[0.42,0.7,0],[0.95,0.8,0]], stamina: 15, cues: [[0.26,'swingS'],[0.34,'swingS']] }, // crossing X cut
    light4:     { dur: 1.20, hits: [P(0.34,0.46,'bladeR',0.95,8), P(0.56,0.68,'bladeL',1.1,10)], cancel: { roll: 0.84, attack: 0.84, move: 1.02 }, track: [[0,0.3,420]], root: [[0,0,0],[0.62,1.5,0],[1.2,1.6,0]], stamina: 18, cues: [[0.32,'swingS'],[0.54,'swingS']] }, // full spin
    heavy1:     { dur: 1.55, hits: [P(0.60,0.70,'bladeR',1.25,11,'heavy'), P(0.64,0.74,'bladeL',1.25,11,'heavy')], cancel: { roll: 1.02, attack: 1.02, move: 1.32 }, track: [[0,0.55,360]], charge: { hold: 0.42, max: 0.7, dmg: 1.4, poise: 1.6 }, root: [[0,0,0],[0.4,-0.15,0],[0.68,2.0,0],[1.55,2.1,0]], stamina: 24, cues: [[0.58,'swingM']] }, // leaping double overhead
    rollAttack: { dur: 0.80, hits: [P(0.20,0.32,'bladeR',0.9,6), P(0.26,0.38,'bladeL',0.9,6)], cancel: { roll: 0.5, attack: 0.46, move: 0.66 }, track: [[0,0.18,420]], root: [[0,0,0],[0.32,1.1,0],[0.8,1.2,0]], stamina: 12, cues: [[0.18,'swingS']] },
    runAttack:  { dur: 1.05, hits: [P(0.36,0.48,'bladeR',1.05,8), P(0.42,0.54,'bladeL',1.05,8)], cancel: { roll: 0.7, attack: 0.66, move: 0.88 }, track: [[0,0.3,280]], root: [[0,0,0],[0.5,2.8,0],[1.05,3.1,0]], stamina: 16, cues: [[0.34,'swingS'],[0.40,'swingS']] },
  },
};
export const COMBO: Record<'sns' | 'gs' | 'tb', string[]> = { sns: ['light1','light2','light3'], gs: ['light1','light2','light3'], tb: ['light1','light2','light3','light4'] };

// ───────────────────────────── BOSS ─────────────────────────────
// Teaching order, phase 1: sweeps = roll INTO him; slam = wait, then roll; thrust = roll sideways; butt = do not hug him for free; leap = do not flee.
const B = (t0: number, t1: number, by: Hit['by'], dmg: number, react: Hit['react'], x: Partial<Hit> = {}): Hit => ({ t0, t1, by, dmg, poise: react === 'light' ? 20 : react === 'heavy' ? 45 : 90, react, parry: false, ...x });
export interface BossMove extends Move { range: [number, number]; weight: number; next?: [string, number][]; cooldown?: number; arc?: number } // range = metres to target when chosen; next = follow-ups [move, probability] started at cancel.attack; arc = max degrees off facing (default 60)
// Commit as the strike reaches the player. The rig needs the decision
// while the weapon is still travelling out to the end of its arc.
export function followTime(m: Move) {
  const hit = m.hits!.at(-1)!;
  return Math.ceil((hit.t0 + 0.2 * (hit.t1 - hit.t0)) * 60) / 60;
}

type BossBook = Record<string, BossMove>;

export const BOSS_P1: BossBook = {
  sweepR:  { dur: 2.45, range: [0,6.0], weight: 10, hits: [B(1.00,1.26,'standard',235,'heavy',{ parry: true })], track: [[0,0.85,150]], root: [[0,0,0],[0.7,-0.2,0],[1.2,1.3,0],[2.45,1.4,0]], cancel: { attack: 1.62 }, next: [['sweepL',0.6],['butt',0.12]], cues: [[0.25,'bannerCreak'],[0.55,'bossGrunt'],[0.96,'swingXL']] }, // huge R->L at chest height; banner billows behind
  sweepL:  { dur: 2.35, range: [0,5.5], weight: 0, hits: [B(0.62,0.86,'standard',225,'heavy',{ parry: true })], track: [[0,0.5,130]], root: [[0,0,0],[0.8,1.2,0],[2.35,1.3,0]], cancel: { attack: 1.5 }, next: [['slam',0.35]], cues: [[0.58,'swingXL']] }, // returning L->R, lower
  slam:    { dur: 3.05, range: [1.5,6.0], weight: 9, hits: [B(1.42,1.54,'standard',330,'launch'), B(1.50,1.62,'aoe',120,'heavy',{ aoe: { r: 2.0, at: [3.3,0], h: 0.6 } })], track: [[0,1.15,110]], root: [[0,0,0],[1.0,-0.3,0],[1.45,1.2,0],[3.05,1.2,0]], cancel: { attack: 2.4 }, cues: [[0.5,'bossInhale'],[1.36,'swingXL'],[1.48,'slam']] }, // raises, HOLDS a beat too long, then drops
  thrust:  { dur: 2.30, range: [3.5,8.0], weight: 8, hits: [B(0.92,1.14,'standard',260,'heavy',{ parry: true })], track: [[0,0.80,170]], root: [[0,0,0],[0.7,-0.4,0],[1.05,2.8,0],[2.3,2.9,0]], cancel: { attack: 1.55 }, next: [['thrust2',0.45],['sweepL',0.2]], cues: [[0.4,'bossGrunt'],[0.88,'thrustXL']] },
  thrust2: { dur: 2.10, range: [2,8], weight: 0, hits: [B(0.62,0.84,'standard',240,'heavy',{ parry: true })], track: [[0,0.5,200]], root: [[0,0,0],[0.4,-0.1,0],[0.74,2.4,0],[2.1,2.5,0]], cancel: { attack: 1.5 }, cues: [[0.58,'thrustXL']] },
  butt:    { dur: 1.60, range: [0,2.6], weight: 9, arc: 100, hits: [B(0.55,0.68,'body',130,'light',{ reach: 0.55, parry: true })], track: [[0,0.42,260]], root: [[0,0,0],[0.65,0.7,0],[1.6,0.7,0]], cancel: { attack: 0.95 }, next: [['sweepR',0.25],['stomp',0.2]], cues: [[0.50,'swingM']] }, // short jab with the butt spike (hit box: around butt end of the pole)
  stomp:   { dur: 1.75, range: [0,2.4], weight: 5, arc: 180, cooldown: 7, hits: [B(0.78,0.88,'aoe',140,'heavy',{ aoe: { r: 2.7, h: 0.4 } })], cancel: { attack: 1.4 }, cues: [[0.76,'stomp']] },
  leap:    { dur: 3.10, range: [6.5,16], weight: 12, cooldown: 6, hits: [B(1.52,1.66,'standard',300,'launch'), B(1.58,1.74,'aoe',150,'heavy',{ aoe: { r: 2.8, at: [2.4,0], h: 0.6 } })], track: [[0,0.95,200]], root: [[0,0,0],[0.75,-0.3,0],[1.55,7.0,0],[3.1,7.1,0]], cancel: { attack: 2.4 }, cues: [[0.3,'bossInhale'],[0.80,'bossShout'],[1.46,'swingXL'],[1.56,'slam']] }, // root fwd is rescaled by combat so impact lands on the target
  spin:    { dur: 3.60, range: [0,5.0], weight: 5, cooldown: 11, hits: [B(1.05,1.40,'standard',190,'heavy'), B(1.72,2.10,'standard',210,'launch')], track: [[0,0.9,120],[1.4,1.65,80]], root: [[0,0,0],[0.9,-0.2,0],[2.1,3.4,0],[3.6,3.6,0]], cancel: { attack: 2.95 }, cues: [[0.4,'bossGrunt'],[1.0,'swingXL'],[1.68,'swingXL'],[1.7,'bannerSnap']] }, // two full turns of the standard, cloth wrapping round him
};
export const BOSS_P2: BossBook = {
  slashR:  { dur: 1.95, range: [0,4.6], weight: 11, hits: [B(0.70,0.88,'bossSword',215,'heavy',{ parry: true })], track: [[0,0.6,210]], root: [[0,0,0],[0.5,0.1,0],[0.85,1.6,0],[1.95,1.7,0]], cancel: { attack: 1.08 }, next: [['slashL',0.8]], cues: [[0.3,'bossGrunt'],[0.66,'swingXL']] },
  slashL:  { dur: 1.85, range: [0,4.6], weight: 0, hits: [B(0.46,0.64,'bossSword',215,'heavy',{ parry: true })], track: [[0,0.36,200]], root: [[0,0,0],[0.6,1.5,0],[1.85,1.6,0]], cancel: { attack: 1.0 }, next: [['cleave',0.5],['cleaveLate',0.35]], cues: [[0.42,'swingXL']] },
  cleave:  { dur: 2.45, range: [0,4.8], weight: 4, hits: [B(0.80,0.92,'bossSword',300,'launch')], track: [[0,0.62,170]], root: [[0,0,0],[0.5,0.1,0],[0.86,1.5,0],[2.45,1.5,0]], cancel: { attack: 1.9 }, cues: [[0.4,'bossGrunt'],[0.76,'swingXL'],[0.88,'slam']] },
  cleaveLate: { dur: 2.95, range: [0,4.8], weight: 4, hits: [B(1.30,1.42,'bossSword',330,'launch')], track: [[0,1.12,150]], root: [[0,0,0],[1.0,0.1,0],[1.36,1.9,0],[2.95,1.9,0]], cancel: { attack: 2.4 }, cues: [[0.4,'bossInhale'],[1.26,'swingXL'],[1.38,'slam']] }, // same start as cleave, then holds
  rush:    { dur: 3.00, range: [6,18], weight: 13, cooldown: 5, hits: [B(1.62,1.84,'bossSword',285,'launch',{ parry: true })], track: [[0,1.45,140]], root: [[0,0,0],[0.65,0,0],[1.6,8.5,0],[1.9,10,0],[3.0,10.4,0]], cancel: { attack: 2.3 }, next: [['slashR',0.3]], cues: [[0.35,'bossShout'],[0.7,'drag'],[1.58,'swingXL']] }, // runs dragging the blade through the water, rising cut. root rescaled to target
  flip:    { dur: 2.75, range: [4,10], weight: 9, cooldown: 7, hits: [B(1.36,1.50,'bossSword',310,'launch'), B(1.42,1.56,'aoe',130,'heavy',{ aoe: { r: 2.6, at: [2.0,0], h: 0.6 } })], track: [[0,0.75,220]], root: [[0,0,0],[0.65,-0.1,0],[1.4,5.5,0],[2.75,5.6,0]], cancel: { attack: 1.85 }, next: [['flip',0.4]], cues: [[0.62,'bossShout'],[1.30,'swingXL'],[1.42,'slam']] }, // forward somersault slam, may repeat
  quake:   { dur: 3.30, range: [0,7], weight: 7, arc: 180, cooldown: 12, hits: [B(1.15,1.75,'aoe',220,'launch',{ aoe: { r: 1.5, r1: 9.5, grow: 0.6, h: 0.5 } })], cancel: { attack: 2.6 }, cues: [[0.3,'bossInhale'],[1.10,'stomp'],[1.15,'shockwave']] }, // raises knee high, stamps; a ring of water races out
  pierce:  { dur: 2.10, range: [2.5,6.5], weight: 8, hits: [B(0.78,0.98,'bossSword',255,'heavy',{ parry: true })], track: [[0,0.68,230]], root: [[0,0,0],[0.6,-0.4,0],[0.88,3.0,0],[2.1,3.1,0]], cancel: { attack: 1.4 }, next: [['slashR',0.35]], cues: [[0.4,'bossGrunt'],[0.74,'thrustXL']] },
  backhand:{ dur: 1.70, range: [0,3.4], weight: 9, arc: 180, hits: [B(0.60,0.80,'bossSword',190,'heavy')], track: [[0,0.55,420]], root: [[0,0,0],[0.8,0.5,0],[1.7,0.5,0]], cancel: { attack: 1.1 }, next: [['cleave',0.3]], cues: [[0.3,'bossGrunt'],[0.56,'swingXL']] }, // whirls round at someone behind him
  hostRise:{ dur: 4.20, range: [0,30], weight: 6, arc: 180, cooldown: 26, cancel: { attack: 3.6 }, cues: [[0.4,'bossInhale'],[1.2,'hostCall']] }, // below 45% of phase-2 health only. Raises his empty hand; ghost spears erupt in marked lines (combat spawns them from 1.6 s: 5 waves, 0.9 s warning glow each, 170 dmg)
};
export const BOSS_COMMON: Book = {
  hear:       { dur: 24.0, cues: [[5.0,'bossInhale'],[6.4,'armour'],[10.2,'grip'],[16.4,'armour'],[21.8,'bannerCreak']] }, // somebody steps into his water: he straightens, his hand waits, he looks round, he turns back
  forsake:    { dur: 27.0, iframes: [0, 27.0], cues: [[1.4,'plant'],[3.0,'armour'],[4.2,'armour'],[5.0,'ropeTear'],[6.95,'grip'],[8.2,'bannerCreak'],[10.3,'grip'],[10.4,'armour'],[12.3,'bannerCreak'],[16.8,'bossInhale'],[25.2,'swordPull']] },
  forsakeShort: { dur: 8.0, iframes: [0, 8.0], cues: [[0.9,'plant'],[2.4,'ropeTear'],[4.0,'grip'],[6.4,'swordPull']] },
  vigil:      { dur: 8.0, loop: true },              // before the fight: standing with the standard, back to the player, banner barely moving
  intro:      { dur: 5.60, cues: [[.35,'bannerCreak'],[.59,'armour'],[2.17,'bossInhale'],[3.35,'pull'],[4.27,'stomp']] },
  stagger:    { dur: 4.2, cues: [[0.1,'staggerHit'],[0.7,'armour']] },   // stance broken: folds and almost kneels, one hand on the weapon. NEVER lets the knee touch
  critVictim: { dur: 2.7, cues: [[0.62,'bossPain'],[1.55,'bossPain']] },  // synced with player `critical`
  parried:    { dur: 2.4 },
  flinch:     { dur: 0.35 },                          // additive only
  transition: { dur: 11.0, iframes: [0, 11.0], cues: [[0.4,'bossPain'],[1.8,'plant'],[2.0,'choir'],[4.0,'ropeTear'],[6.0,'swordPull'],[7.6,'bossRoar'],[8.0,'shockwave']] }, // staggers, plants the standard, tears his bound hand free, draws the greatsword out of the mud, roars
  kneelKing:  { dur: 36.0, cues: [[0.30,'bossPain'],[1.0,'armour'],[4.0,'armour'],[5.45,'armour'],[10.3,'swordPull'],[12.02,'splashS'],[16.2,'armour'],[26,'motes']] }, // the finale, see clips/boss/kneel.ts
};

export const TUNING = {
  player: { hp: 560, stamina: 100, regen: 44, regenBlock: 14, regenDelay: 0.38, sprintCost: 11, flasks: 5, heal: 250, healTime: 0.55,
            walk: 1.3, run: 4.3, sprint: 6.6, lockRun: 3.7, blockWalk: 1.9, /** speed with the flask at the mouth */ drinkWalk: 2.5, /** how near the open wound a riposte can start */ critReach: 4.0, turn: 720, radius: 0.32, hurt: 0.3, height: 1.7, buffer: 0.4, bufferDodge: 0.55, holdSprint: 0.22 },
  boss: { hp: 9500, phase2At: 0.52, stance: 230, stanceRegen: 7, stanceDelay: 6, walk1: 1.5, run1: 3.2, walk2: 2.3, run2: 5.4, turn: 165, radius: 0.75, height: 3.2 },
  hitstop: { light: 0.034, heavy: 0.05, taken: 0.05, parry: 0.10, crit: 0.067 },
  arenaRadius: 23.2,
};
