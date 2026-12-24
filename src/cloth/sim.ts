// Position-based cloth on typed arrays. A panel is a grid; tears are links that do not exist. No allocation after construction.
import { bindCloth } from './kernel.ts';
import { NOISE, type Wind } from './wind.ts';
import { qrot, vec, type F } from '../rig/math.ts';

/** where a pinned particle or a collider end is fixed: a frame name (bone, or '@' = the standard) and a point in rest space */
export interface Anchor { frame: string; at: [number, number, number] }
export interface CapsuleDef { a: Anchor; b: Anchor; ra: number; rb: number; /** rest-space direction (of a's frame) in which a deeply buried particle leaves */ out?: [number, number, number] }
export interface PanelDef {
  nx: number; ny: number;
  /** rest position; u,v = 0..1 across and down */
  rest(u: number, v: number, o: number[]): void;
  /** link between column c and c+1 is missing from row r down */
  tears: [c: number, r: number][];
  /** last living row per column. Columns of one ribbon should share it */
  ends: number[];
  pin(i: number, j: number): Anchor | null;
  /** frame that carries the rest shape at reset */
  /** soft wall in the frame of the body: a cloak never falls over the face. dot(n, p) <= d in rest space, `k` = share corrected per substep */ keep?: { n: [number, number, number]; d: number; k: number; /** only while the body lies down or tumbles */ lying?: boolean }[];
  body: string; capsules: CapsuleDef[];
  /** drag per mass (1/m), bend 0..1, shear 0..1, iterations */
  aero: number; bend: number; shear: number; iters: number; /** substeps, 2 or 3 */ sub: number; damp?: number; /** gravity factor: heavy cloth falls back faster than life, which reads better */ weight?: number; restPoint?(bone: string, at: [number, number, number]): [number, number, number];
}
/** gives world transforms of frames at the current step. `origin` = rest position of the frame (point local = at - origin) */
export interface Frames { get(name: string, p: F, q: F): void; origin(name: string): readonly number[] }

const G = -9.81, VMAX = 42;
export class ClothSim {
  readonly n: number; readonly nx: number; readonly ny: number; readonly def: PanelDef;
  readonly x: Float64Array; readonly shown: Float64Array; private p: Float64Array; private v: Float64Array;
  /** 1 = exists */ readonly alive: Uint8Array;
  private inv: Float64Array;
  // links
  private li: Uint16Array; private lj: Uint16Array; private lL: Float64Array; private sa: Float64Array; private sb: Float64Array; private kc: Float64Array; private nl: number; private ns = 0;
  private cells: Uint16Array; private share: Float64Array;
  private lraP: Int16Array; private lraL: Float64Array;
  // attached points: pins first, then capsule ends
  private pinI: Uint16Array; private np: number; private ap: Float64Array; private ap0: Float64Array; private al: Float64Array; private af: Uint8Array; private frames: string[]; private fp: F[]; private fq: F[];
  private nc: number; private ra: Float64Array; private rb: Float64Array; private co: Float64Array; private coF: Int8Array; private coW: Float64Array; private box = new Float64Array(6); private rowAt: Uint16Array; private rowBox: Float64Array;
  private src: Frames; private tmp = vec(); private tv = vec(); private started = false; private live: Uint16Array;
  // Interactive resets spread relaxation over the first third of a second.
  // Tools that seek a single still can still request an immediate settled pose.
  incremental = false; private relaxing = 0;
  ground = 0.02; wetY = 0.05; /** set when the last step had to respawn the cloth */ jumped = false; /** farther than this in one tick is not a movement: he was put somewhere else */ maxMove = 1.6;
  private kernel?: ReturnType<typeof bindCloth>;
  constructor(def: PanelDef, src: Frames, module?: WebAssembly.Module) {
    this.def = def; this.src = src; const { nx, ny } = def, n = this.n = nx * ny; this.nx = nx; this.ny = ny;
    this.x = new Float64Array(n * 3); this.p = new Float64Array(n * 3); this.v = new Float64Array(n * 3); this.shown = new Float64Array(n * 3); this.alive = new Uint8Array(n); this.inv = new Float64Array(n);
    const R = new Float64Array(n * 3), o = [0, 0, 0]; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { def.rest(i / (nx - 1), j / (ny - 1), o); R.set(o, (j * nx + i) * 3); this.alive[j * nx + i] = j <= def.ends[i] ? 1 : 0; }
    this.restPos = R; const dist = (a: number, b: number) => Math.hypot(R[a * 3] - R[b * 3], R[a * 3 + 1] - R[b * 3 + 1], R[a * 3 + 2] - R[b * 3 + 2]);
    const torn = new Uint8Array(n); for (const [c, r] of def.tears) for (let j = r; j < ny; j++) torn[j * nx + c] = 1; // link (c,c+1) at row j
    this.torn = torn; const id = (i: number, j: number) => j * nx + i, ok = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && !!this.alive[id(i, j)];
    // anchors
    const fr = this.frames = [def.body], fi = (s: string) => { let k = fr.indexOf(s); if (k < 0) k = fr.push(s) - 1; return k; }, A: { f: number; at: readonly number[] }[] = [], pins: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = ok(i, j) ? def.pin(i, j) : null; this.inv[id(i, j)] = a ? 0 : 1; if (a) { pins.push(id(i, j)); A.push({ f: fi(a.frame), at: a.at }); } }
    this.np = pins.length; this.pinI = Uint16Array.from(pins);
    for (const c of def.capsules) A.push({ f: fi(c.a.frame), at: c.a.at }, { f: fi(c.b.frame), at: c.b.at });
    this.ap = new Float64Array(A.length * 3); this.ap0 = new Float64Array(A.length * 3); this.al = new Float64Array(A.length * 3); this.af = Uint8Array.from(A, a => a.f); A.forEach((a, k) => { const w = src.origin(fr[a.f]); for (let d = 0; d < 3; d++) this.al[k * 3 + d] = a.at[d] - w[d]; });
    this.fp = fr.map(() => vec()); this.fq = fr.map(() => Float64Array.of(0, 0, 0, 1));
    this.nc = def.capsules.length; this.ra = Float64Array.from(def.capsules, c => c.ra); this.rb = Float64Array.from(def.capsules, c => c.rb); this.co = new Float64Array(this.nc * 3); this.coW = new Float64Array(this.nc * 3); this.coF = Int8Array.from(def.capsules, c => c.out ? fi(c.a.frame) : -1);
    def.capsules.forEach((c, k) => c.out && this.co.set(c.out, k * 3));
    // links, ordered top to bottom so that one pass carries the load down the cloth
    const L: [number, number, number, number, number][] = []; // a, b, rest, stretch k, compress k
    const add = (a: number, b: number, ks: number, kc: number, l = dist(a, b)) => { if (this.inv[a] + this.inv[b] > 0) L.push([a, b, l, ks, kc]); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (ok(i, j)) {
      if (ok(i, j - 1)) add(id(i, j - 1), id(i, j), 1, 0.45);
      if (ok(i + 1, j) && !torn[id(i, j)]) add(id(i, j), id(i + 1, j), 1, 0.16);
    }
    this.ns = L.length;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (ok(i, j)) {
      if (ok(i + 1, j + 1) && ok(i + 1, j) && ok(i, j + 1) && !torn[id(i, j)] && !torn[id(i, j + 1)]) { add(id(i, j), id(i + 1, j + 1), def.shear, def.shear * 0.2); add(id(i + 1, j), id(i, j + 1), def.shear, def.shear * 0.2); }
      if (ok(i, j + 2)) add(id(i, j), id(i, j + 2), 0, def.bend, dist(id(i, j), id(i, j + 1)) + dist(id(i, j + 1), id(i, j + 2)));
      if (ok(i + 2, j) && !torn[id(i, j)] && !torn[id(i + 1, j)]) add(id(i, j), id(i + 2, j), 0, def.bend, dist(id(i, j), id(i + 1, j)) + dist(id(i + 1, j), id(i + 2, j)));
    }
    this.nl = L.length; this.li = Uint16Array.from(L, l => l[0] * 3); this.lj = Uint16Array.from(L, l => l[1] * 3); this.lL = Float64Array.from(L, l => l[2] * l[2]); this.kc = Float64Array.from(L, l => l[3] ? l[4] / l[3] : -l[4]);
    this.sa = Float64Array.from(L, l => 2 * this.inv[l[0]] / (this.inv[l[0]] + this.inv[l[1]]) * (l[3] || 1)); this.sb = Float64Array.from(L, l => 2 * this.inv[l[1]] / (this.inv[l[0]] + this.inv[l[1]]) * (l[3] || 1));
    // aero cells
    const C: number[] = [], cnt = new Float64Array(n); for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) if (ok(i, j) && ok(i + 1, j) && ok(i, j + 1) && ok(i + 1, j + 1) && !torn[id(i, j)] && !torn[id(i, j + 1)]) { const q = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]; for (const k of q) cnt[k]++; C.push(...q.map(k => k * 3)); }
    this.cells = Uint16Array.from(C); this.share = Float64Array.from(cnt, c => c ? 1 / c : 0);
    // long-range attachment: shortest path along living links to the nearest pin
    const D = new Float64Array(n).fill(1e9), who = new Int16Array(n).fill(-1); for (const k of pins) { D[k] = 0; who[k] = k; }
    for (let it = 0, ch = true; ch && it < 400; it++) { ch = false; for (const l of L) if (l[3]) for (const [a, b] of [[l[0], l[1]], [l[1], l[0]]]) if (D[a] + l[2] < D[b] - 1e-9) { D[b] = D[a] + l[2]; who[b] = who[a]; ch = true; } }
    this.lraP = who; this.lraL = Float64Array.from(D, d => (d * 1.012 + 0.002) ** 2);
    const lv: number[] = []; for (let k = 0; k < n; k++) if (this.alive[k] && this.inv[k]) lv.push(k * 3); this.live = Uint16Array.from(lv); const ra: number[] = []; for (let q = 0, r = -1; q < lv.length; q++) { const j = Math.floor(lv[q] / 3 / nx); if (j !== r) { ra.push(q); r = j; } } ra.push(lv.length); this.rowAt = Uint16Array.from(ra); this.rowBox = new Float64Array(ra.length * 6);
    if (module) {
      // JS particle offsets count floats. Rust indexes triples.
      const points = (offsets: Uint16Array) => offsets.map(i => i / 3);
      const walls = def.keep?.length ?? 0;
      const kernel = this.kernel = bindCloth(module, [
        this.x, this.p, this.v, this.ap, this.ap0, this.coW, this.pinI, points(this.cells), this.share,
        points(this.li), points(this.lj), this.lL, this.sa, this.sb, this.kc, points(this.live),
        this.lraP, this.lraL, this.ra, this.rb, this.coF, this.rowAt, this.rowBox, NOISE, new Float64Array(5 * walls),
      ], [n, this.np, this.nc, this.ns, this.nl, this.cells.length / 4, this.live.length, this.rowAt.length - 1, walls, def.sub, def.iters]);
      this.x = kernel.x; this.p = kernel.p; this.v = kernel.v;
      this.ap = kernel.ap; this.ap0 = kernel.ap0; this.coW = kernel.coW;
    }
  }
  readonly restPos: Float64Array; readonly torn: Uint8Array;

  private anchors() {
    const { ap, al, af, fp, fq, tv, tmp } = this; for (let f = 0; f < fp.length; f++) this.src.get(this.frames[f], fp[f], fq[f]);
    for (let k = 0; k < af.length; k++) { const p = fp[af[k]]; tv[0] = al[k * 3]; tv[1] = al[k * 3 + 1]; tv[2] = al[k * 3 + 2]; qrot(tmp, fq[af[k]], tv); ap[k * 3] = p[0] + tmp[0]; ap[k * 3 + 1] = p[1] + tmp[1]; ap[k * 3 + 2] = p[2] + tmp[2]; }
    for (let c = 0; c < this.nc; c++) if (this.coF[c] >= 0) { tv[0] = this.co[c * 3]; tv[1] = this.co[c * 3 + 1]; tv[2] = this.co[c * 3 + 2]; qrot(tmp, fq[this.coF[c]], tv); this.coW[c * 3] = tmp[0]; this.coW[c * 3 + 1] = tmp[1]; this.coW[c * 3 + 2] = tmp[2]; }
  }
  /** put the cloth in its rest shape on the body, then let it fall for `settle` seconds */
  reset(wind: Wind, settle = this.incremental ? 1 / 60 : 1.2) {
    this.laidFor = 0; this.up = 1;
    this.relaxing = this.incremental ? 20 : 0;
    this.anchors(); const { x, v, n, restPos: R, tv, tmp } = this, w = this.src.origin(this.frames[0]), p = this.fp[0], q = this.fq[0];
    for (let k = 0; k < n; k++) { for (let d = 0; d < 3; d++) tv[d] = R[k * 3 + d] - w[d]; qrot(tmp, q, tv); for (let d = 0; d < 3; d++) x[k * 3 + d] = p[d] + tmp[d]; }
    v.fill(0); this.ap0.set(this.ap); this.started = true; for (let t = 0; t < settle; t += 1 / 60) this.solve(1 / 60, wind); this.shown.set(x);
  }
  /** take over the state of another cloth of the same panel (hand-over from hand to ground) */
  adopt(o: ClothSim) { this.relaxing = 0; this.x.set(o.x); this.v.set(o.v); this.shown.set(o.shown); this.anchors(); this.ap0.set(this.ap); this.started = true; }

  step(dt: number, wind: Wind) {
    this.jumped = false; if (dt <= 0) { this.shown.set(this.x); return; }
    if (!this.started) { this.reset(wind); return; }
    this.shown.set(this.x); this.ap0.set(this.ap); this.anchors();
    const { ap, ap0, np } = this; let far = 0; for (let k = 0; k < np * 3; k += 3) { const a = ap[k] - ap0[k], b = ap[k + 1] - ap0[k + 1], c = ap[k + 2] - ap0[k + 2]; far = Math.max(far, a * a + b * b + c * c); }
    const most = this.maxMove * Math.max(1, dt * 60); // a step may stand for two ticks
    if (!(far < most * most)) { this.jumped = true; this.reset(wind); return; }
    this.cling(dt, false); this.solve(dt, wind); this.cling(dt, true);
    // The second solve uses stationary anchors. Replaying the actor motion
    // here would inject the same impulse twice.
    if (this.relaxing > 0) { this.relaxing--; this.ap0.set(this.ap); this.solve(dt, wind); }
    if (!(this.x[this.live[this.live.length - 1]] ** 2 < 1e8)) { this.jumped = true; this.reset(wind); }
  }

  /** 1 = his back is upright, 0 = level */ private up = 1; private kc0?: Float64Array; private wet = 0; private padded = 0; private laid = 0;
  /** 0 = as cut, 1 = full of water: no stiffness left, heavy, the wind finds nothing to hold */
  soak(k: number) {
    if (k === this.wet) return;
    this.wet = k; const src = this.kc0 ??= this.kc.slice(), out = this.kernel?.kc ?? this.kc;
    for (let i = 0; i < src.length; i++) out[i] = src[i] * (1 - 0.85 * k);
  }

  /** Soaked and bent double: no wider than he is, and what holds dry cloth away from him lets go. It takes hold again only as the last water runs out: by itself, or the hem would be pushed off his calves while he straightens */
  private hold(nx: number) { if (nx === 1 || nx === -1) return 1 - 0.4 * this.wet; const bent = 1 - Math.min(1, Math.max(0, (this.up - 0.72) / 0.2)); return Math.max(Math.exp(-20 * this.wet) * (1 - bent * Math.min(1, this.wet * 5)), 0.002 * this.wet); }
  private narrow(nx: number, d: number, tip: number) { return nx === 1 || nx === -1 ? this.wet * tip * (d - 0.19) : 0; }

  private lay?: Float64Array; private was?: Float64Array; private laidFor = 0; private hipsAt = -1;
  /** Wet cloth clings: while he bends, the part that lies on his back stays where it lies on him and gives way only slowly. What is below his seat hangs free */
  private cling(dt: number, after: boolean) {
    const wet = Math.min(1, Math.max(0, (this.wet - 0.55) / 0.35)); if (!wet) { this.laidFor = 0; return; }
    if (this.hipsAt < 0) this.hipsAt = this.frames.indexOf('hips'); if (this.hipsAt < 0) return;
    const { x, v, live, restPos: R, tv, tmp, fp, fq } = this, L = this.lay ??= new Float64Array(this.n * 6), T = this.was ??= new Float64Array(this.n * 3), q = fq[0], up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
    const pull = 0.5 * wet * Math.min(1, Math.max(0, (0.9 - up) / 0.35)), give = 1 - Math.exp(-dt * 0.3); if (after) this.laidFor += dt;
    if (!this.laidFor) for (let i = 0; i < live.length; i++) { // spread over his back, what is wider than he is falls over his sides
      const k = live[i], over = Math.max(0, Math.abs(R[k]) - 0.14), sx = Math.sign(R[k]) * (Math.min(Math.abs(R[k]), 0.14) + over * 0.4), sz = Math.max(R[k + 2], -0.2) + over * 0.8;
      for (let f = 0; f < 2; f++) { const w = this.src.origin(this.frames[f ? this.hipsAt : 0]), o = k * 2 + f * 3; L[o] = sx - w[0]; L[o + 1] = R[k + 1] - w[1]; L[o + 2] = sz - w[2]; }
    }
    for (let i = 0; i < live.length; i++) {
      const k = live[i], y = R[k + 1], g = Math.min(1, Math.max(0, (y - 0.62) / 0.2)); if (!g) continue; const m = Math.min(1, Math.max(0, (y - 1) / 0.3));
      if (after) { // where does it lie on him now
        for (let f = 0; f < 2; f++) { const b = f ? this.hipsAt : 0, B = fq[b], P = fp[b], o = k * 2 + f * 3; tv[0] = x[k] - P[0]; tv[1] = x[k + 1] - P[1]; tv[2] = x[k + 2] - P[2]; B[0] = -B[0]; B[1] = -B[1]; B[2] = -B[2]; qrot(tmp, B, tv); B[0] = -B[0]; B[1] = -B[1]; B[2] = -B[2]; for (let d = 0; d < 3; d++) L[o + d] += (tmp[d] - L[o + d]) * give; }
      } else {
        const j = this.hipsAt, o = k * 2; tv[0] = L[o]; tv[1] = L[o + 1]; tv[2] = L[o + 2]; qrot(tmp, fq[0], tv); let a = m * (tmp[0] + fp[0][0]), b = m * (tmp[1] + fp[0][1]), c = m * (tmp[2] + fp[0][2]); tv[0] = L[o + 3]; tv[1] = L[o + 4]; tv[2] = L[o + 5]; qrot(tmp, fq[j], tv); a += (1 - m) * (tmp[0] + fp[j][0]); b += (1 - m) * (tmp[1] + fp[j][1]); c += (1 - m) * (tmp[2] + fp[j][2]);
        const w = pull * g, still = this.laidFor < 0.03 ? 0 : 1 / dt;
        v[k] += ((a - T[k]) * still - v[k]) * w; v[k + 1] += ((b - T[k + 1]) * still - v[k + 1]) * w; v[k + 2] += ((c - T[k + 2]) * still - v[k + 2]) * w;
        x[k] += (a - x[k]) * w; x[k + 1] += (b - x[k + 1]) * w; x[k + 2] += (c - x[k + 2]) * w; T[k] = a; T[k + 1] = b; T[k + 2] = c;
      }
    }
  }

  /** Bent double in wet clothes: the stays that hold the cloth off a standing man's belt let it down onto his back (lie), and upright it hangs clear of the skirts of his coat (clear). Metres */
  private pad(clear: number, lie: number) {
    if (clear !== this.padded) {
      this.padded = clear; const C = this.def.capsules, ra = this.kernel?.ra ?? this.ra, rb = this.kernel?.rb ?? this.rb;
      for (let i = 0; i < C.length; i++) { const f = C[i].a.frame, c = f === 'hips' || f === 'thighL' || f === 'thighR' ? clear : f === 'chest' || f === 'spine2' ? Math.min(0.03, clear * 2) /* his back plate */ : 0; if (c || this.wet === 0) { ra[i] = C[i].ra + c; rb[i] = C[i].rb + c; } }
    }
    if (lie !== this.laid) {
      const d = lie - this.laid; this.laid = lie;
      for (let i = 0; i < this.np; i++) { const f = this.frames[this.af[i]]; if (f === 'hips') this.al[i * 3 + 2] += d; else if (f === 'spine1') this.al[i * 3 + 2] += d * 0.75; else if (f === 'spine2') this.al[i * 3 + 2] += d * 0.4; }
    }
  }

  private solve(dt: number, wind: Wind) {
    if (!this.kernel) return this.solveScalar(dt, wind);
    const { walls, integrate, base, frame } = this.kernel, def = this.def;
    // A soft wall follows the body, not the individual substeps.
    if (def.keep) {
      const q = this.fq[0], w = this.src.origin(this.frames[0]), p = this.fp[0];
      const tip = Math.min(1, Math.max(0, (.62 - (this.up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]))) / .35));
      this.pad(this.wet * 0.035, this.wet * 0.085 * tip);
      for (let i = 0; i < def.keep.length; i++) {
        const wall = def.keep[i], n = wall.n, m = this.tmp, k = 5 * i;
        this.tv.set(n); qrot(m, q, this.tv);
        walls[k] = m[0]; walls[k + 1] = m[1]; walls[k + 2] = m[2];
        walls[k + 3] = wall.d - this.narrow(wall.n[0], wall.d, tip) - n[0] * w[0] - n[1] * w[1] - n[2] * w[2] + p[0] * m[0] + p[1] * m[1] + p[2] * m[2];
        walls[k + 4] = wall.k * (wall.lying ? tip : 1) * this.hold(wall.n[0]);
      }
    }
    // One call with two integer offsets avoids boxing thirteen doubles
    // at the JS/WASM boundary for each garment on each simulation tick.
    frame[0] = dt; frame[1] = wind.x; frame[2] = wind.y; frame[3] = wind.z;
    frame[4] = wind.dx * 5.2; frame[5] = wind.dz * 5.2; frame[6] = wind.t; frame[7] = wind.eddy;
    frame[8] = def.aero * (1 - 0.8 * this.wet); frame[9] = (def.damp ?? 4) * (1 - 0.8 * this.wet); frame[10] = (def.weight ?? 1) * (1 + 0.25 * this.wet);
    frame[11] = this.wetY; frame[12] = this.ground;
    integrate(base, frame.byteOffset);
  }
  // Keep the large reference path out of the small per-panel WebAssembly call.
  private solveScalar(dt: number, wind: Wind) {
    const { x, p, v, ap, ap0, np, pinI, cells, share, li, lj, lL, sa, sb, kc, nl, ns, live, lraP, lraL, nc, ra, rb, box, def, rowAt, rowBox } = this, SUB = def.sub, rows = rowAt.length - 1, h = dt / SUB, ih = 1 / h, nlv = live.length;
    // heavy cloth: neighbours share a little velocity, which removes shimmer but keeps swings
    const c = Math.min(0.45, (def.damp ?? 4) * (1 - 0.8 * this.wet) * dt); for (let k = 0; k < ns; k++) { const a = li[k], b = lj[k], fa = sa[k] * c * 0.5, fb = sb[k] * c * 0.5; for (let d = 0; d < 3; d++) { const e = v[b + d] - v[a + d]; v[a + d] += e * fa; v[b + d] -= e * fb; } }
    const wx = wind.x, wy = wind.y, wz = wind.z, ed = wind.eddy, tm = wind.t, dx = wind.dx * 5.2, dz = wind.dz * 5.2, C = def.aero * (1 - 0.8 * this.wet) * dt, air = 1 - 0.25 * h, gh = G * h * (def.weight ?? 1) * (1 + 0.25 * this.wet);
    for (let s = 0; s < SUB; s++) {
      const a0 = s / SUB, a1 = (s + 1) / SUB;
      // air (once a step): pressure on each cell, implicit in the relative speed, so it can never push past the wind
      if (s === 0) for (let k = 0, kn = cells.length; k < kn; k += 4) {
        const a = cells[k], b = cells[k + 1], e = cells[k + 2], f = cells[k + 3];
        const ux = x[e] - x[a], uy = x[e + 1] - x[a + 1], uz = x[e + 2] - x[a + 2], wx_ = x[f] - x[b], wy_ = x[f + 1] - x[b + 1], wz_ = x[f + 2] - x[b + 2];
        let nxx = uy * wz_ - uz * wy_, nyy = uz * wx_ - ux * wz_, nzz = ux * wy_ - uy * wx_; const l2 = nxx * nxx + nyy * nyy + nzz * nzz; if (l2 < 1e-12) continue; const il = 1 / Math.sqrt(l2); nxx *= il; nyy *= il; nzz *= il;
        const ph = (x[a] * dx + x[a + 2] * dz - x[a + 1] * 2.1 - tm * 14) + 4096, pi = ph | 0, pf = ph - pi, ei = NOISE[pi & 1023] * (1 - pf) + NOISE[(pi & 1023) + 1] * pf;
        const rx = wx - (v[a] + v[b] + v[e] + v[f]) * 0.25, ry = wy - (v[a + 1] + v[b + 1] + v[e + 1] + v[f + 1]) * 0.25, rz = wz - (v[a + 2] + v[b + 2] + v[e + 2] + v[f + 2]) * 0.25;
        const vn = rx * nxx + ry * nyy + rz * nzz + ei * ed, sp = Math.abs(vn) + 0.35; let m = C * sp; m = m / (1 + m) * vn; const ix = nxx * m, iy = nyy * m, iz = nzz * m, tg = C * 0.05;
        for (let q = 0; q < 4; q++) { const g = cells[k + q], w = share[(g / 3) | 0]; v[g] += (ix + rx * tg) * w; v[g + 1] += (iy + ry * tg) * w; v[g + 2] += (iz + rz * tg) * w; }
      }
      for (let q = 0; q < nlv; q++) {
        const k = live[q]; let vx = v[k] * air, vy = (v[k + 1] + gh) * air, vz = v[k + 2] * air; const v2 = vx * vx + vy * vy + vz * vz; if (v2 > VMAX * VMAX) { const f = VMAX / Math.sqrt(v2); vx *= f; vy *= f; vz *= f; } else if (v2 < 0.16) { const f = 1 - 0.12 * (1 - v2 * 6.25); vx *= f; vy *= f; vz *= f; } // settles instead of shivering
        if (x[k + 1] < this.wetY) { const f = 1 - Math.min(0.5, 7 * h); vx *= f; vy *= f; vz *= f; }
        const X = p[k] = x[k], Y = p[k + 1] = x[k + 1], Z = p[k + 2] = x[k + 2]; x[k] = X + vx * h; x[k + 1] = Y + vy * h; x[k + 2] = Z + vz * h;
      }
      for (let q = 0; q < np; q++) { const k = pinI[q] * 3, m = q * 3; for (let d = 0; d < 3; d++) { p[k + d] = x[k + d]; x[k + d] = ap0[m + d] + (ap[m + d] - ap0[m + d]) * a1; v[k + d] = (x[k + d] - p[k + d]) * ih; } }
      for (let it = 0; it < def.iters; it++) {
        for (let k = 0, ke = s === 1 ? nl : ns; k < ke; k++) { // shear and bend once a step, stretch every substep
          const a = li[k], b = lj[k], X = x[b] - x[a], Y = x[b + 1] - x[a + 1], Z = x[b + 2] - x[a + 2], L = lL[k], d2 = X * X + Y * Y + Z * Z; let g = L / (d2 + L) - 0.5; // > 0: too short
          const kk = kc[k]; if (g > 0) g *= kk < 0 ? -kk : kk; else if (kk < 0) continue;
          const fa = g * sa[k], fb = g * sb[k]; x[a] -= X * fa; x[a + 1] -= Y * fa; x[a + 2] -= Z * fa; x[b] += X * fb; x[b + 1] += Y * fb; x[b + 2] += Z * fb;
        }
      }
      for (let q = 0; q < nlv; q++) { const k = live[q], i = (k / 3) | 0, w = lraP[i]; if (w < 0) continue; const m = w * 3, X = x[k] - x[m], Y = x[k + 1] - x[m + 1], Z = x[k + 2] - x[m + 2], d2 = X * X + Y * Y + Z * Z; if (d2 > lraL[i]) { const f = Math.sqrt(lraL[i] / d2) - 1; x[k] += X * f; x[k + 1] += Y * f; x[k + 2] += Z * f; } }
      const q0 = this.fq[0], tip = Math.min(1, Math.max(0, (0.62 - (this.up = 1 - 2 * (q0[0] * q0[0] + q0[2] * q0[2]))) / 0.35)); // 1 when the spine is far from upright
      this.pad(this.wet * 0.035, this.wet * 0.085 * tip);
      if (def.keep) for (let i = 0; i < def.keep.length; i++) { const wall = def.keep[i]; if (wall.lying && tip <= 0) continue; // walls, moving with the body
        const w = this.src.origin(this.frames[0]), n = wall.n, tv = this.tv, tm_ = this.tmp, P = this.fp[0]; tv[0] = n[0]; tv[1] = n[1]; tv[2] = n[2]; qrot(tm_, this.fq[0], tv); const nx = tm_[0], ny = tm_[1], nz = tm_[2], D = wall.d - this.narrow(wall.n[0], wall.d, tip) - n[0] * w[0] - n[1] * w[1] - n[2] * w[2] + P[0] * nx + P[1] * ny + P[2] * nz, kk = wall.k * (wall.lying ? tip : 1) * this.hold(wall.n[0]);
        for (let q = 0; q < nlv; q++) { const k = live[q], e = x[k] * nx + x[k + 1] * ny + x[k + 2] * nz - D; if (e > 0) { const g = e * kk; x[k] -= nx * g; x[k + 1] -= ny * g; x[k + 2] -= nz * g; const o = g * 0.7; p[k] -= nx * o; p[k + 1] -= ny * o; p[k + 2] -= nz * o; } }
      }
      // bodies: boxes per row of the cloth, then the particles of the rows that a capsule can touch
      let bx0 = 1e9, by0 = 1e9, bz0 = 1e9, bx1 = -1e9, by1 = -1e9, bz1 = -1e9;
      for (let r = 0; r < rows; r++) { let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (let q = rowAt[r], e = rowAt[r + 1]; q < e; q++) { const k = live[q], X = x[k], Y = x[k + 1], Z = x[k + 2]; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z; }
        const g = r * 6; rowBox[g] = x0; rowBox[g + 1] = y0; rowBox[g + 2] = z0; rowBox[g + 3] = x1; rowBox[g + 4] = y1; rowBox[g + 5] = z1; if (x0 < bx0) bx0 = x0; if (y0 < by0) by0 = y0; if (z0 < bz0) bz0 = z0; if (x1 > bx1) bx1 = x1; if (y1 > by1) by1 = y1; if (z1 > bz1) bz1 = z1; }
      box[0] = bx0; box[1] = by0; box[2] = bz0; box[3] = bx1; box[4] = by1; box[5] = bz1;
      for (let c = 0; c < nc; c++) {
        const m = (np + c * 2) * 3, m2 = m + 3, r0 = ra[c], r1 = rb[c], rm = Math.max(r0, r1), pad = rm + 0.02;
        const ax = ap0[m] + (ap[m] - ap0[m]) * a1, ay = ap0[m + 1] + (ap[m + 1] - ap0[m + 1]) * a1, az = ap0[m + 2] + (ap[m + 2] - ap0[m + 2]) * a1;
        const bx = ap0[m2] + (ap[m2] - ap0[m2]) * a1 - ax, by = ap0[m2 + 1] + (ap[m2 + 1] - ap0[m2 + 1]) * a1 - ay, bz = ap0[m2 + 2] + (ap[m2 + 2] - ap0[m2 + 2]) * a1 - az;
        const x0 = Math.min(ax, ax + bx) - pad, x1 = Math.max(ax, ax + bx) + pad, y0 = Math.min(ay, ay + by) - pad, y1 = Math.max(ay, ay + by) + pad, z0 = Math.min(az, az + bz) - pad, z1 = Math.max(az, az + bz) + pad;
        if (x0 > bx1 || x1 < bx0 || y0 > by1 || y1 < by0 || z0 > bz1 || z1 < bz0) continue;
        const il = 1 / (bx * bx + by * by + bz * bz + 1e-9), da = a1 - a0, vax = (ap[m] - ap0[m]) * da, vay = (ap[m + 1] - ap0[m + 1]) * da, vaz = (ap[m + 2] - ap0[m + 2]) * da, vbx = (ap[m2] - ap0[m2]) * da - vax, vby = (ap[m2 + 1] - ap0[m2 + 1]) * da - vay, vbz = (ap[m2 + 2] - ap0[m2 + 2]) * da - vaz;
        const of = this.coF[c] >= 0, ox = this.coW[c * 3], oy = this.coW[c * 3 + 1], oz = this.coW[c * 3 + 2];
        for (let r = 0; r < rows; r++) { const g = r * 6; if (x0 > rowBox[g + 3] || x1 < rowBox[g] || y0 > rowBox[g + 4] || y1 < rowBox[g + 1] || z0 > rowBox[g + 5] || z1 < rowBox[g + 2]) continue; for (let q = rowAt[r], qe = rowAt[r + 1]; q < qe; q++) {
          const k = live[q], X = x[k], Y = x[k + 1], Z = x[k + 2]; if (X < x0 || X > x1 || Y < y0 || Y > y1 || Z < z0 || Z > z1) continue;
          let ex = X - ax, ey = Y - ay, ez = Z - az, t = (ex * bx + ey * by + ez * bz) * il; t = t < 0 ? 0 : t > 1 ? 1 : t; ex -= bx * t; ey -= by * t; ez -= bz * t; const rr = r0 + (r1 - r0) * t, d2 = ex * ex + ey * ey + ez * ez; if (d2 >= rr * rr) continue;
          let d = Math.sqrt(d2) + 1e-7;
          if (of) { const u = (1 - d / rr) * rr * 0.9 + (ex * ox + ey * oy + ez * oz < 0 ? rr * 0.5 : 0); ex += ox * u; ey += oy * u; ez += oz * u; const e2 = Math.sqrt(ex * ex + ey * ey + ez * ez) + 1e-7; const nX = ex / e2, nY = ey / e2, nZ = ez / e2;
            // leave along the biased direction until the surface is reached
            const qx = X - ax - bx * t, qy = Y - ay - by * t, qz = Z - az - bz * t, bb = qx * nX + qy * nY + qz * nZ, go = -bb + Math.sqrt(Math.max(0, bb * bb - d2 + rr * rr)); ex = nX; ey = nY; ez = nZ; x[k] = X + nX * go; x[k + 1] = Y + nY * go; x[k + 2] = Z + nZ * go; }
          else { d = 1 / d; ex *= d; ey *= d; ez *= d; const go = rr - 1 / d; x[k] = X + ex * go; x[k + 1] = Y + ey * go; x[k + 2] = Z + ez * go; }
          // velocity seen by the next step = that of the surface along the normal, slowed by friction along it
          const sx = vax + vbx * t, sy = vay + vby * t, sz = vaz + vbz * t; let qx = x[k] - p[k] - sx, qy = x[k + 1] - p[k + 1] - sy, qz = x[k + 2] - p[k + 2] - sz; const nn = qx * ex + qy * ey + qz * ez; qx -= nn * ex; qy -= nn * ey; qz -= nn * ez; const mu = 0.03, keep = nn > 0 ? nn : 0;
          p[k] += keep * ex + qx * mu; p[k + 1] += keep * ey + qy * mu; p[k + 2] += keep * ez + qz * mu;
        } }
      }
      if (by0 < this.ground) for (let q = 0; q < nlv; q++) { const k = live[q]; if (x[k + 1] < this.ground) { x[k + 1] = this.ground; p[k + 1] = Math.max(p[k + 1], this.ground); p[k] += (x[k] - p[k]) * 0.3; p[k + 2] += (x[k + 2] - p[k + 2]) * 0.3; } }
      for (let q = 0; q < nlv; q++) { const k = live[q]; v[k] = (x[k] - p[k]) * ih; v[k + 1] = (x[k + 1] - p[k + 1]) * ih; v[k + 2] = (x[k + 2] - p[k + 2]) * ih; }
    }
  }
  /** worst structural stretch ratio and top speed, for tests */
  stats() { let s = 0, u = 0, fl = 0; const { x, v, li, lj, lL } = this; for (let k = 0; k < this.ns; k++) { const a = li[k], b = lj[k]; const r = Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]) / Math.sqrt(lL[k]); s = Math.max(s, r); } for (const k of this.live) { u = Math.max(u, Math.hypot(v[k], v[k + 1], v[k + 2])); fl += x[k + 1]; } return { stretch: s, speed: u, meanY: fl / this.live.length }; }
}
