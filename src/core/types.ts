// Shared contracts between modules.
import type * as THREE from 'three';
import type { WeaponId } from '../rig/skeleton.ts';

export type Vec3 = [number, number, number];

// ── World layout (metres). Ground is flat at y = 0 for gameplay everywhere the player can walk. Water surface y = 0.045.
// The sun hangs over -Z. The player comes from +Z. Orsolt stands at the centre with his back to them, looking at the sun.
const sun: Vec3 = [0.20, 0.155, -0.97];
export const LAYOUT = {
  arena: { x: 0, z: 0, r: 24 },
  sunDir: sun, lightDir: sun,                      // disc, shadow maps and offline bakes share one bearing and elevation
  boss: { x: 0, z: 0, yaw: Math.PI },              // yaw 0 faces +Z
  path: [[4, 70], [-2.5, 58], [2, 47], [0, 36], [0, 25]] as [number, number][], // walkable corridor centre line
  pathWidth: 4.2,                                  // half-width, widens to 6 near the fire
  spawn: { x: 1.4, z: 69.5, yaw: Math.PI }, // from here the play camera sees all three graves past his head, on an upright phone too
  weapons: [{ id: 'sns', x: 0.05, z: 63.7 }, { id: 'gs', x: 1.74, z: 63.48 }, { id: 'tb', x: 3.42, z: 63.65 }],
  fire: { x: 2.6, z: 34.5 },
  gate: { x: 0, z: 25, halfWidth: 2.1, height: 4.6 },
  messages: [
    { x: -1.6, z: 59.2 }, { x: -1.0, z: 54 }, { x: 1.6, z: 47.8 }, { x: 1.2, z: 40.5 }, { x: -1.7, z: 30.5 },
  ],
};

// ── Cues: sim → audio + VFX + camera. `pos` is world space.
export interface Cue { id: string; pos: Vec3; dir?: Vec3; power?: number; actor?: 'player' | 'boss' }
export type CueSink = (c: Cue) => void;
/* Cue ids besides those in moves.ts:
   hitFlesh hitArmour (player hits boss; power 0..1) · bossHitPlayer · blockHit blockHeavy guardBreak parryHit · crit
   footPlayer footBoss (each foot plant; power) · land · trailStart/trailEnd are NOT cues (render reads weapon segments)
   uiMove uiSelect uiBack · fallen · vigilEnded · ghostWarn ghostSpear · gateClose · phase2 */

// ── Animation ↔ sim. One Actor per character. All transforms are plain arrays; no THREE objects needed to simulate.
export interface Actor {
  readonly kind: 'player' | 'boss';
  /** root transform, owned by sim, written before fixedUpdate */
  x: number; y: number; z: number; yaw: number;
  /** start a one-shot or loop named exactly like in moves.ts (player attacks: `${class}.${move}`, e.g. 'gs.light1'; boss: 'p1.slam', 'p2.rush', common: 'intro') */
  play(clip: string, o?: { fade?: number; speed?: number; at?: number }): void;
  /** return to locomotion */
  stop(fade?: number): void;
  clip: string | null; time: number; done: boolean;
  /** local-space velocity in m/s for the procedural locomotion layer (fwd, left); `sprint`, `block` (0..1), stance per weapon class / boss phase */
  loco: { fwd: number; left: number; sprint: boolean; block: number; turn: number; toPost?: boolean };
  setStance(s: 'none' | 'sns' | 'gs' | 'tb' | 'p1' | 'p2' | 'banner'): void;
  /** world point to look at, or null */
  lookAt: Vec3 | null;
  freeze: boolean;       // hit-stop: pose holds but clip time does not advance
  flinch(dirX: number, dirZ: number, power: number): void; // additive recoil spring
  /** advance clip time, solve pose. dt = 1/60 * timescale */
  fixedUpdate(dt: number): void;
  /** world transform of a bone at the current sim step (pos + quaternion xyzw) */
  bone(name: string, out: { p: Vec3; q: [number, number, number, number] }): void;
  /** world-space damaging segment of a held weapon now, and at the previous step (for swept tests). false when not held */
  segment(w: WeaponId, a: Vec3, b: Vec3, prevA: Vec3, prevB: Vec3): boolean;
  /** foot plants since last step */
  footfalls: { foot: 'L' | 'R'; power: number }[];
  /** write interpolated pose to THREE bones / weapon objects */
  present(alpha: number): void;
  readonly root: THREE.Object3D;                  // add to the scene
  readonly bones: THREE.Bone[];                   // order = skeleton order
  weaponObject(w: WeaponId): THREE.Object3D;      // group in weapon space; sculpted meshes are added to it
}

// ── Render
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export interface Stage {
  readonly renderer: THREE.WebGLRenderer; readonly scene: THREE.Scene; readonly camera: THREE.PerspectiveCamera;
  setQuality(q: Quality): void; readonly quality: Quality;
  resize(): void;
  /** One batch during the approach. True once all gate-only draws are resident. */
  warmArena?(): boolean;
  /** Compile and draw all passes needed for the title and field. */
  warmup(onProgress?: (f: number) => void): Promise<void>;
  render(dt: number, time: number): void;
  /** cinematic controls, all smoothly applied */
  grade: { exposure: number; saturation: number; vignette: number; fade: number; dof: number; focus: number; warmth: number; blur: number; flash: number; /** 0..1, the last light has gone */ night?: number };
  /** world focus for shadow map + fog detail */
  focus: THREE.Vector3;
  stats: { fps: number; gpuMs: number; cpuMs: number; scale: number; calls: number; tris: number; /** ms of missed frames at the lowest resolution of this tier, fades while it runs well */ strain?: number };
}
export interface Vfx {
  /** cue-driven one-shots: sparks, water splash, mud, blood-dark mist, gold motes, shock ring, ghost spears ... */
  cue(c: Cue): void;
  /** weapon trail: feed world segments each rendered frame while active */
  trail(id: string, a: Vec3, b: Vec3, active: boolean, tint?: number): void;
  /** character interaction with water: ripples */
  ripple(x: number, z: number, power: number): void;
  update(dt: number, time: number): void;
}
export interface World {
  update(dt: number, time: number, playerPos: Vec3): void;
  /** keep a circle of radius r inside walkable space, mutates p. `sealed` = fog gate closed behind the player */
  collide(p: { x: number; z: number }, r: number, state: { gateOpen: boolean; inArena: boolean }): void;
  setFire(lit: boolean): void;
  setGate(state: 'hidden' | 'fog' | 'open'): void;
  setWeaponTaken(id: string | null): void;
  setPhase(p: 0 | 1 | 2): void;                    // drives wind, mist, ghost light in the spears
}

// ── Audio
export interface Sound {
  /** Schedule the remaining bank and report whether combat can begin. */
  warmArena?(): boolean;
  unlock(): Promise<void>;
  load(onProgress?: (f: number) => void): Promise<void>;
  cue(c: Cue): void;
  /** `to`: for 'transition' the seconds until phase two's first downbeat (up to 8), for 'none' the seconds the fade takes */
  music(state: 'none' | 'title' | 'approach' | 'gate' | 'phase1' | 'transition' | 'phase2' | 'victory' | 'ending' | 'fallen', to?: number): void;
  /** stop the sound's clock while a scene is paused; it goes on from the same instant */
  hold?(v: boolean): void;
  listener(pos: Vec3, fwd: Vec3): void;
  volumes: { master: number; music: number; sfx: number };
}
