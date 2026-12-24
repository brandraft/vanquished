// The cut of every cloth in the game: size, tears, where it is sewn on, what it may not pass through.
import type { Anchor, CapsuleDef, PanelDef } from './sim.ts';
import { BOSS_SKELETON, PLAYER_SKELETON } from '../rig/skeleton.ts';

export interface Look { /** albedo multiplier at the bottom edge, fades in from a quarter down; 1 = none */ hem?: number;
  /** Strength from 0 to 1 on darkened hems. Defaults to 0.84 staining and 0.89 matte finish. */
  stain?: number; matte?: number;
  /** Old puncture in pattern coordinates (u, v, radius in metres). */
  tear?: [number, number, number];
  /** nominal size in metres, for the woven detail and the painted texture */
  w: number; h: number; seed: number; emblem?: boolean; holes: number;
  /** linear albedo of the dye, how much light passes, colour of the light that passed */
  dye: [number, number, number]; dye2: [number, number, number]; trans: number; glow: [number, number, number];
  /** distance from the lower end that stays wet, metres */ wet: number;
  /** Static relief of folds pressed into the wool, in metres. */ fold?(u: number, v: number): number;
  /** render subdivision per cell */ sub: [number, number];
}
export interface Panel { def: PanelDef; look: Look }
type V = [number, number, number];
const cap = (fa: string, a: V, fb: string, b: V, ra: number, rb = ra, out?: V): CapsuleDef => ({ a: { frame: fa, at: a }, b: { frame: fb, at: b }, ra, rb, out });
const R = (kind: 'boss' | 'player') => { const m = new Map((kind === 'boss' ? BOSS_SKELETON : PLAYER_SKELETON).bones.map(b => [b.name, b.rest])); return (n: string): V => [...m.get(n)!] as V; };
/** living rows per column, given one length per ribbon */
const ends = (nx: number, tears: [number, number][], len: number[]) => { const cuts = tears.map(t => t[0]).sort((a, b) => a - b), o: number[] = []; for (let i = 0, r = 0; i < nx; i++) { while (r < cuts.length && i > cuts[r]) r++; o.push(len[r]); } return o; };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t, S = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const RED: V = [0.082, 0.0155, 0.0125], RED2: V = [0.021, 0.0072, 0.0068], GLOW: V = [0.66, 0.072, 0.030];

// Armour at the girdle is wider than it is deep. The second and third
// capsules lie across the ribcage. Their order also serves the shoulder cloth.
const bossBody = (out?: V, skirt = false): CapsuleDef[] => { const r = R('boss'); return [
  cap('hips', [-0.14, 1.765, -0.022], 'hips', [0.14, 1.765, -0.022], 0.339, 0.339, out),
  ...skirt ? [] : [cap('spine2', [0, 2.335, 0.022], 'spine1', [0, 2.014, 0], 0.385, 0.35, out),
  cap('chest', [0.14, 2.57, 0], 'chest', [-0.14, 2.57, 0], 0.39, 0.379, out)],
  ...(['L', 'R'] as const).flatMap(s => [
    // Same socket point in either frame. Use hip orientation for the cloth's
    // exit direction so a twisting knee cannot turn a ribbon inside out.
    cap('hips', r('thigh' + s), 'shin' + s, r('shin' + s), skirt ? 0.268 : 0.291, skirt ? 0.196 : 0.205,
      skirt && out ? [0, 0, 1.5 * out[2]] : out),
    cap('shin' + s, r('shin' + s), 'foot' + s, r('foot' + s), skirt ? 0.13 : 0.195, skirt ? 0.106 : 0.127),
  ]),
]; };
const bossArms = (): CapsuleDef[] => { const r = R('boss'); return (['L', 'R'] as const).flatMap(s => [
  cap('upperArm' + s, r('upperArm' + s), 'forearm' + s, r('forearm' + s), s === 'L' ? 0.333 : 0.264, s === 'L' ? 0.176 : 0.14),
  cap('forearm' + s, r('forearm' + s), 'hand' + s, r('hand' + s), 0.16, 0.125),
]); };
const bossHead = () => cap('head', [0, 2.91, 0.155], 'head', [0, 3.31, 0.107], 0.232, 0.205);
const playerBody = (out?: V): CapsuleDef[] => { const r = R('player'); return [
  cap('chest', [0.07, 1.385, -0.012], 'chest', [-0.07, 1.385, -0.012], 0.142, 0.142, out), cap('spine2', [0, 1.26, 0], 'hips', [0, 1.02, 0], 0.144, 0.137, out), cap('hips', [0.045, 0.92, 0], 'hips', [-0.045, 0.92, 0], 0.172, 0.172, out),
  cap('head', [0, 1.615, 0], 'head', [0, 1.70, 0.01], 0.13, 0.135),
  ...(['L', 'R'] as const).flatMap(s => [cap('upperArm' + s, r('upperArm' + s), 'forearm' + s, r('forearm' + s), 0.099, 0.067), cap('forearm' + s, r('forearm' + s), 'hand' + s, r('hand' + s), 0.052, 0.045),
    cap('thigh' + s, r('thigh' + s), 'shin' + s, r('shin' + s), 0.132, 0.083), cap('shin' + s, r('shin' + s), 'foot' + s, r('foot' + s), 0.076, 0.06)]),
]; };

export const YARD_Y = 2.55, BANNER_W = 1.5, BANNER_H = 2.4, TIES = [0, 3, 6, 10, 13, 17, 20, 23];
/** x of a tie on the yard. Slightly closer than the cloth is wide, so the head of the banner hangs in shallow scallops */
export const tieX = (i: number) => (i / 23 - 0.5) * BANNER_W * 0.86 + Math.sin(i * 2.1) * 0.014;
export function bannerPanel(who: 'boss' | 'player' | null): Panel {
  const nx = 24, ny = 36, tears: [number, number][] = [[2, 26], [5, 18], [8, 23], [11, 20], [13, 27], [16, 21], [19, 16], [21, 25]];
  const pole = [cap('@', [0, -1.25, 0], '@', [0, 2.95, 0], 0.052, 0.052, [0, 0, 1]), cap('@', [-0.78, YARD_Y, 0], '@', [0.78, YARD_Y, 0], 0.03, 0.03, [0, 0, 1])];
  if (who === 'boss') {
    // The two new grips on the planted staff. Its wrapped centre
    // stands 1.162 m above the water, and the yard faces back to us.
    pole.push(cap('@', [0,-.004,0], '@', [-.077,-.007,.098], .094,.095,[0,0,1]),
      cap('@', [0,.388,0], '@', [-.05,.324,-.089], .094,.095,[0,0,1]));
  }
  return {
    def: { nx, ny, tears, ends: ends(nx, tears, [33, 29, 35, 31, 34, 30, 35, 28, 32]), body: '@', aero: 0.60, bend: 0.055, shear: 0.18, iters: 1, sub: 3, damp: 2.7, weight: 1.5,
      rest(u, v, o) { o[0] = (u - 0.5) * BANNER_W; o[1] = YARD_Y - 0.062 - v * BANNER_H; o[2] = 0.062; },
      pin(i, j) { return j === 0 && TIES.includes(i) ? { frame: '@', at: [tieX(i), YARD_Y - 0.052, 0.034] } : null; },
      capsules: [...pole, ...(who === 'boss' ? [...bossBody(), ...bossArms(), bossHead()] : who === 'player' ? playerBody() : [])] },
    look: { w: BANNER_W, h: BANNER_H, seed: 3, emblem: true, holes: 9, dye: RED, dye2: RED2, trans: 0.86, glow: GLOW, wet: 0.35, sub: [4, 2] },
  };
}
/** Orsolt's surcoat below the belt. side 1 = front, -1 = back */
export function tabardPanel(side: 1 | -1): Panel {
  const nx = 11, ny = 17, H = side > 0 ? 1.61 : 1.52;
  const tears: [number, number][] = side > 0 ? [[2, 6], [6, 9]] : [[2, 5], [5, 8]];
  // Caught up under the broken shoulder, opening into two long tails.
  // Start under the fauld, then unfold over the edge of the hip plates.
  const rest = (u: number, v: number, o: number[]) => {
    const x = (u - 0.52) * lerp(0.288, 0.735, S(0, 0.67, v)), pleat = Math.sin(18 * u + side + 12 * v) * lerp(0.009, 0.031, S(0, 0.24, v)) + Math.cos(9 * u - 16 * v) * 0.022;
    const depth = (side > 0 ? 0.333 : 0.346) + 0.076 * S(0, 0.13, v) + 0.037 * S(0.11, 0.41, v);
    o[0] = x + (side > 0 ? 0.35 : 0.39) * v * v + 0.018 * Math.sin(11 * u + 5 * v);
    o[1] = 1.963 - H * v + 0.154 * x + 0.013 * Math.sin(8 * u + side) + v * (0.25 * S(0.59, 0, u) - 0.077 * Math.sin(20 * u + side));
    o[2] = side * (depth - x * x * lerp(0.60, 0.24, S(0, 0.38, v)) + pleat);
  };
  return {
    def: { nx, ny, tears, ends: ends(nx, tears, side > 0 ? [8, 11, 16] : [6, 9, 14]), body: 'hips',
      keep: [{ n: [0, 0, -side], d: side > 0 ? -0.332 : -0.406, k: 0.64 }, { n: [0, 1, 0], d: 1.874, k: 0.43 }, { n: [-0.806, -0.592, 0], d: side > 0 ? -0.801 : -0.941, k: 0.021 }],
      rest, weight: 1.94, aero: 0.47, bend: 0.085, shear: 0.37, iters: 1, sub: 2, damp: 7.8,
      pin(i, j) { if (j > 1) return null; const o: V = [0, 0, 0]; rest(i / (nx - 1), j / (ny - 1), o); return { frame: 'hips', at: o }; }, capsules: bossBody([0, 0, side], true) },
    look: { w: 0.759, h: H, hem: 0.135, seed: side > 0 ? 24 : 33, holes: 13, dye: [0.066, 0.0115, 0.0082], dye2: [0.0098, 0.0042, 0.003], trans: 0.43, glow: GLOW, wet: 0.815, sub: [3, 2] },
  };
}
/** The remnant of his mantle emerges from under the right side of the pelt. */
export function mantlePanel(): Panel {
  const nx = 9, ny = 12, tears: [number, number][] = [[1, 5], [4, 6], [6, 4]];
  const rest = (u: number, v: number, o: number[]) => {
    const w = 0.451 + 0.165 * v;
    o[0] = -0.339 + u * w - 0.105 * v;
    o[1] = 2.54 - 0.116 * (1 - u) - v * 1.055;
    o[2] = -0.503 + 0.056 * (1 - u) ** 2 - 0.106 * S(0, 0.35, v) + 0.043 * Math.sin(17 * u + 2.8 * v);
  };
  return {
    def: { nx, ny, tears, ends: ends(nx, tears, [7, 11, 10, 8]), body: 'chest',
      keep: [{ n: [0, 0, 1], d: -0.499, k: 0.69 }, { n: [0, 1, 0], d: 2.381, k: 0.58 },
        { n: [1, 0, 0], d: 0.34, k: 0.12 }, { n: [-1, 0, 0], d: 0.51, k: 0.12 }],
      rest, weight: 2.17, aero: 0.41, bend: 0.075, shear: 0.36, iters: 1, sub: 2, damp: 8.1,
      pin(i, j) { if (j > 1) return null; const o: V = [0, 0, 0]; rest(i / (nx - 1), j / (ny - 1), o); return { frame: 'chest', at: o }; },
      capsules: [...bossBody([0, 0, -1]).slice(0, 3), ...bossArms().slice(2), cap('chest', [-0.365, 2.58, -0.32], 'chest', [0.12, 2.56, -0.395], 0.152, 0.169, [0, 0, -1])] },
    look: { w: 0.77, h: 1.17, hem: 0.24, seed: 23, holes: 5, dye: [0.084, 0.0136, 0.0110], dye2: [0.024, 0.0080, 0.0075], trans: 0.8, glow: GLOW, wet: 0.1, sub: [3, 2] },
  };
}
// The hanging wool is drawn in at four different places along the
// shoulder tape. Each ridge travels down the bias, splitting or merging
// on the way. Evaluate this once, in the cloth's own pattern coordinates.
function pressedWool(u: number, v: number) {
  const { exp, sin } = Math;
  const g = (x: number, w: number) => exp(-(x*x)/(w*w));
  const l = u + .037 * sin(5.7*v + u*6.3) + .027 * sin(9*v - u*4);
  const first = l - .184 + .059*v, middle = l - .381 - .084*sin(4*v);
  const caught = l - .715 + .168*v, free = l - .827 - .088*v;
  const lock = .008 * g(first+.065,.043) + .022 * g(first,.041+.027*v);
  const back = .018 * g(middle,.069) - .006 * g(middle+.073,.041)
    + .022 * g(middle+.016-.285*v,.047) * (1-S(.22,.69,v));
  const drop = .026 * g(caught,.063) + .011 * g(caught-.068,.039)*S(.27,.51,v)
    + .021 * g(free,.051) + .017 * g(free+.118-.044*v,.031);
  const hitch = g(u-.795,.215)*g(v-.57+.28*u,.038) - .45*g(u-.871,.214)*g(v-.64+.28*u,.029);
  const curl = g(u-.025,.047) + g(u-.968,.039);
  const selvage = curl * (.011+.009*sin(28*v+u*2));
  return S(.055,.209,v) * (.001 + lock + back + drop + .012*hitch + selvage) * (1.42-.61*S(.64,.96,v));
}

/** The Claimant's rain cloak. Cut on the bias with a shorter inside
 * corner to leave room for the purse on the left hip. */
export function cloakPanel(): Panel {
  // Leave room for the greave and for a curved edge between successive
  // rows of particles as the trailing foot rises.
  const capsules = playerBody([0, 0, -1]);
  for (const c of capsules) {
    if (c.a.frame.startsWith('shin')) { c.ra = .139; c.rb = .126; }
    if (c.a.frame.startsWith('thigh')) c.rb = .115;
  }
  const nx = 18, ny = 23, tears: [number, number][] = [[2, 13], [6, 15], [10, 15], [14, 11]];
  const rest = (u: number, v: number, o: number[]) => {
    const k = 2 * u - 1, waist = S(.01,.29,v), flare = S(.25,.83,v);
    const yoke = 1 - S(.016,.184,v);
    const width = .191 - .033 * waist + .151 * flare + .039 * v - .052 * yoke;
    const fall = .022 * Math.sin(8.6*k - 1.6*v + .63) + .012 * Math.cos(15.5*k+3.5*v);
    const tuck = .019*Math.sin(12*k-2.8*v-.85) * (1-S(.18,.77,v))
      + .016*Math.sin(16.7*k+5*v+.72)*S(.4,.71,v);
    o[0] = k * width - .032 + .014*yoke - .034 * waist - .032 * v * v + .018 * Math.sin(3.4 * u) * flare;
    o[1] = 1.407 - .018*k*k*(1-waist) - v * (1.024 - .078*k)
      + (.064 * Math.sin(5.2*k+.6) + .027 * Math.cos(12*k)) * flare;
    o[2] = -.177 + .055*k*k + .024*yoke - .026*waist - .066*flare
      + (fall+tuck)*(.41+.59*waist) + .017*k*k*flare;
  };
  return {
    def: { nx, ny, tears, ends: ends(nx, tears, [17, 21, 20, 16, 13]), body: 'chest',
      keep: [{ n: [0, .041, .999], d: -.099, k: .25 },
        { n: [0, 1, 0], d: 1.01, k: 0.195 }, { n: [0, .58, .815], d: .357, k: .104, lying: true },
        { n: [1, 0, 0], d: .24, k: .087, lying: true }, { n: [-1, 0, 0], d: .34, k: .112, lying: true }],
      rest, weight: 3.01, aero: .37, bend: .074, shear: .181, iters: 1, sub: 3, damp: 9.9,
      pin(i, j) {
        // The yoke bears the load. A shallow gathering below it
        // leaves the skirt free to turn and bunch above the calves.
        if (j > 5.6 || (j > 2.9 && i !== 2 && i !== nx - 3)) return null;
        const o: V = [0, 0, 0], u = i / (nx - 1), k = 2*u - 1;
        rest(u, j / (ny - 1), o);
        o[1] -= .017 * S(0,3,j) * (1-k*k);
        o[2] -= .012 * S(0,3,j) + .008 * S(2,5,j);
        return { frame: j >= 5 ? 'spine1' : j >= 3 ? 'spine2' : 'chest', at: o } as Anchor;
      }, capsules },
    look: { w: .86, h: 1.18, seed: 84, holes: 5, tear: [.77, .234, .036], dye: [.027, .028, .031], dye2: [.0077, .0073, .0075], hem: .56, stain: .74, matte: .94, trans: .18, glow: [.44, .36, .26], wet: .49, fold: pressedWool, sub: [3, 2] },
  };
}
