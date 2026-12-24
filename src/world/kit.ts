// Geometry kit for the world: seeded noise, a merged-mesh builder with parametric primitives, and an SDF mesher.
// Vertex layout everywhere: position, normal, surf (material, ao, wear, flex) u8x4, loc (part-local coords, y along the grain).
import * as THREE from 'three';

export type V3 = [number, number, number];
/** World surface ids. Colours and response live in material.ts */
export const SURF = { iron: 0, wood: 1, stone: 2, bone: 3, rag: 4, redrag: 5, rope: 6, leather: 7, gilt: 8, grass: 9, bark: 10, mud: 11, steel: 12, paint: 13, canvas: 14, coal: 15, /** riven ash shafts, unrolled coordinates */ ash: 16, /** what a fire leaves */ cinder: 17, /** stones a man can carry */ cobble: 18 } as const;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
export function heartAt(h: number[][], y: number): [number, number] { let i = 1; while (i < h.length - 1 && h[i][0] < y) i++; const a = h[i - 1], b = h[i]; if (!b) return a ? [a[1], a[2]] : [0, 0]; const t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1); return [mix(a[1], b[1], t), mix(a[2], b[2], t)]; }
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const h2 = (x: number, y: number) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
export function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y); let u = x - xi, v = y - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x: number, y: number, o = 4) { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vnoise(x, y); const t = x * 1.62 + y * 1.18 + 7.3; y = y * 1.62 - x * 1.18 + 3.1; x = t; a *= 0.5; } return s; }
export const n3 = (x: number, y: number, z: number) => (vnoise(x + z * 0.71, y - z * 0.63) + vnoise(y * 0.9 + 17.1, z + x * 0.37) + vnoise(z * 1.1 - 9.2, x - y * 0.41)) / 3;

export const M = (p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: number | V3 = 1, order: THREE.EulerOrder = 'XYZ') =>
  new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], order)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));

export interface Opt { mat?: number; ao?: number; wear?: number; flex?: number }
const S = (o: Opt | undefined, d: number): Required<Opt> => ({ mat: o?.mat ?? d, ao: o?.ao ?? 1, wear: o?.wear ?? 0.35, flex: o?.flex ?? 0 });

export class Geo {
  p: number[] = []; n: number[] = []; s: number[] = []; l: number[] = []; i: number[] = [];
  get verts() { return this.p.length / 3; }
  get tris() { return this.i.length / 3; }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, o: Required<Opt>, lx = x, ly = y, lz = z) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.s.push(o.mat, o.ao, o.wear, o.flex); this.l.push(lx, ly, lz); return this.p.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  add(g: Geo, m?: THREE.Matrix4, o?: Opt) {
    const base = this.verts, e = m?.elements;
    if (!e) { for (const x of g.p) this.p.push(x); for (const x of g.n) this.n.push(x); }
    else {
      const N = new THREE.Matrix3().getNormalMatrix(m!).elements;
      for (let k = 0; k < g.p.length; k += 3) {
        const x = g.p[k], y = g.p[k + 1], z = g.p[k + 2]; this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        const a = g.n[k], b = g.n[k + 1], c = g.n[k + 2]; let nx = N[0] * a + N[3] * b + N[6] * c, ny = N[1] * a + N[4] * b + N[7] * c, nz = N[2] * a + N[5] * b + N[8] * c;
        const L = Math.hypot(nx, ny, nz) || 1; this.n.push(nx / L, ny / L, nz / L);
      }
    }
    const lo = (base * 0.137) % 7; // de-correlates the texture between copies of a part
    for (let k = 0; k < g.l.length; k += 3) this.l.push(g.l[k] + lo, g.l[k + 1] + lo * 1.7, g.l[k + 2]);
    for (let k = 0; k < g.s.length; k += 4) this.s.push(o?.mat ?? g.s[k], g.s[k + 1] * (o?.ao ?? 1), o?.wear ?? g.s[k + 2], o?.flex ?? g.s[k + 3]);
    const flip = m && m.determinant() < 0;
    for (let k = 0; k < g.i.length; k += 3) flip ? this.i.push(base + g.i[k], base + g.i[k + 2], base + g.i[k + 1]) : this.i.push(base + g.i[k], base + g.i[k + 1], base + g.i[k + 2]);
    return this;
  }
  /** mutate every vertex position (normals are left, so keep it gentle) */
  warp(f: (p: V3, k: number) => void) { const t: V3 = [0, 0, 0]; for (let k = 0; k < this.p.length; k += 3) { t[0] = this.p[k]; t[1] = this.p[k + 1]; t[2] = this.p[k + 2]; f(t, k / 3); this.p[k] = t[0]; this.p[k + 1] = t[1]; this.p[k + 2] = t[2]; } return this; }
  /** darken by height, a cheap contact shadow */
  ground(y0: number, y1: number, min = 0.35) { for (let k = 0; k < this.verts; k++) this.s[k * 4 + 1] *= mix(min, 1, sstep(y0, y1, this.p[k * 3 + 1])); return this; }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), nv = this.verts;
    const n = new Int8Array(nv * 4), s = new Uint8Array(nv * 4);
    for (let k = 0; k < nv; k++) {
      if (!(Math.abs(this.n[k * 3]) + Math.abs(this.n[k * 3 + 1]) + Math.abs(this.n[k * 3 + 2]) > 0.05)) { this.n[k * 3] = this.n[k * 3 + 2] = 0; this.n[k * 3 + 1] = 1; } // degenerate tips
      n[k * 4] = this.n[k * 3] * 127; n[k * 4 + 1] = this.n[k * 3 + 1] * 127; n[k * 4 + 2] = this.n[k * 3 + 2] * 127;
      s[k * 4] = this.s[k * 4]; for (let j = 1; j < 4; j++) s[k * 4 + j] = clamp(this.s[k * 4 + j], 0, 1) * 255;
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true));
    g.setAttribute('surf', new THREE.BufferAttribute(s, 4, false));
    g.setAttribute('loc', new THREE.BufferAttribute(new Float32Array(this.l), 3));
    g.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingSphere(); return g;
  }
}

/** Swept tube with parallel-transport frames. end: 'flat' | 'open' | 'broken' | 'point' */
export function tube(path: V3[], rad: number | ((t: number, a: number) => number), sides: number, o?: Opt & { end?: string; start?: string; sx?: number }, R = rng(path.length * 91 + sides)): Geo {
  const g = new Geo(), q = S(o, SURF.wood), n = path.length, r = typeof rad === 'number' ? () => rad : rad, sx = o?.sx ?? 1;
  const T = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3(), P = new THREE.Vector3(); let len = 0;
  const rings: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)]; T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    if (i === 0) { U.set(Math.abs(T.y) > 0.9 ? 1 : 0, Math.abs(T.y) > 0.9 ? 0 : 1, 0).addScaledVector(T, -U.dot(T)).normalize(); }
    else { U.addScaledVector(T, -U.dot(T)).normalize(); P.set(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]); len += P.length(); }
    V.crossVectors(T, U); rings.push(g.verts);
    for (let k = 0; k <= sides; k++) {
      const an = (k % sides) / sides * Math.PI * 2, c = Math.cos(an), s = Math.sin(an), t = i / (n - 1), rr = r(t, an);
      const nx = U.x * c * sx + V.x * s, ny = U.y * c * sx + V.y * s, nz = U.z * c * sx + V.z * s;
      g.v(path[i][0] + (U.x * c / sx + V.x * s) * rr, path[i][1] + (U.y * c / sx + V.y * s) * rr, path[i][2] + (U.z * c / sx + V.z * s) * rr, nx, ny, nz, q, c * rr, len, s * rr);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const a = rings[i] + k, b = rings[i + 1] + k; g.quad(a, a + 1, b + 1, b); }
  const cap = (ring: number, i: number, dir: number, kind?: string) => {
    if (kind === 'open' || kind === 'point') return;
    const a = path[i], b = path[i ? i - 1 : 1]; T.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]).normalize();
    const br = kind === 'broken', rr = r(i ? 1 : 0, 0), w = { ...q, wear: br ? 1 : q.wear, ao: q.ao * (br ? 0.9 : 0.8) };
    const c = g.v(a[0] - (br ? T.x * rr : 0), a[1] - (br ? T.y * rr : 0), a[2] - (br ? T.z * rr : 0), T.x, T.y, T.z, w);
    const first = g.verts;
    for (let k = 0; k <= sides; k++) { const v = (ring + k % sides) * 3, j = br ? (k % sides % 2 ? 0.2 : 3.4 + 3 * R()) * rr : 0; const x = g.p[v] + T.x * j, y = g.p[v + 1] + T.y * j, z = g.p[v + 2] + T.z * j; if (br && k < sides) { g.p[v] = x; g.p[v + 1] = y; g.p[v + 2] = z; } else if (br) { g.p[(ring + sides) * 3] = g.p[ring * 3]; g.p[(ring + sides) * 3 + 1] = g.p[ring * 3 + 1]; g.p[(ring + sides) * 3 + 2] = g.p[ring * 3 + 2]; }
      const u = (ring + k % sides) * 3; g.v(g.p[u], g.p[u + 1], g.p[u + 2], T.x, T.y, T.z, w, x * 3, y * 0.2, z * 3); }
    for (let k = 0; k < sides; k++) dir > 0 ? g.i.push(c, first + k, first + k + 1) : g.i.push(c, first + k + 1, first + k);
  };
  cap(rings[n - 1], n - 1, 1, o?.end); cap(rings[0], 0, -1, o?.start);
  return g;
}

/** Chamfered beam along +Y from 0 to l, w along X and d along Z. Slight natural warp; `broken` splinters the top. */
export function beam(w: number, d: number, l: number, o?: Opt & { bevel?: number; segs?: number; bend?: number; broken?: boolean; taper?: number; seed?: number }): Geo {
  const g = new Geo(), q = S(o, SURF.wood), b = Math.min(o?.bevel ?? 0.012, w * 0.3, d * 0.3), R = rng((o?.seed ?? 1) + Math.round(l * 1000)); const segs = o?.segs ?? (o?.bend || o?.broken ? 5 : 1);
  const X = w / 2, Z = d / 2; // 8 corner verts, each carries the normal of its wide face → soft bevels
  const c: [number, number, number, number][] = [[X, -Z + b, 1, 0], [X, Z - b, 1, 0], [X - b, Z, 0, 1], [-X + b, Z, 0, 1], [-X, Z - b, -1, 0], [-X, -Z + b, -1, 0], [-X + b, -Z, 0, -1], [X - b, -Z, 0, -1]];
  const bx = (o?.bend ?? 0) * (R() * 2 - 1), bz = (o?.bend ?? 0) * (R() * 2 - 1), jag = c.map(() => R());
  for (let i = 0; i <= segs; i++) { const t = i / segs, k = 1 - (o?.taper ?? 0) * t, s = Math.sin(t * Math.PI);
    c.forEach((e, j) => { const y = t * l - (o?.broken && i === segs ? jag[j] * Math.min(l * 0.3, 5 * Math.max(w, d)) : 0); g.v(e[0] * k + bx * s, y, e[1] * k + bz * s, e[2], 0, e[3], { ...q, wear: j ? q.wear : q.wear }, e[0], y, e[1]); }); }
  for (let i = 0; i < segs; i++) for (let j = 0; j < 8; j++) { const a = i * 8 + j, e = i * 8 + (j + 1) % 8; g.quad(a, a + 8, e + 8, e); }
  for (const top of [0, 1]) { const r = top ? segs * 8 : 0, f = g.verts; for (let j = 0; j < 8; j++) { const v = (r + j) * 3; g.v(g.p[v], g.p[v + 1], g.p[v + 2], 0, top ? 1 : -1, 0, { ...q, wear: o?.broken && top ? 1 : q.wear }, g.p[v] * 3, 0, g.p[v + 2] * 3); }
    for (let j = 1; j < 7; j++) top ? g.i.push(f, f + j + 1, f + j) : g.i.push(f, f + j, f + j + 1); }
  return g;
}
/** beam between two points */
export function strut(a: V3, b: V3, w: number, d: number, o?: Parameters<typeof beam>[3]): Geo {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length();
  const m = new THREE.Matrix4().compose(A, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize()), new THREE.Vector3(1, 1, 1));
  return new Geo().add(beam(w, d, l, o), m);
}
/** Surface of revolution around Y. Duplicate a profile point to get a crease. sx/sz squash it. */
export function lathe(prof: [number, number][], segs: number, o?: Opt & { sx?: number; sz?: number; arc?: [number, number]; f?: (a: number, y: number) => number }): Geo {
  if (prof[0][1] > prof[prof.length - 1][1]) prof = [...prof].reverse(); // outward normals need a rising profile
  const g = new Geo(), q = S(o, SURF.iron), n = prof.length, a0 = o?.arc?.[0] ?? 0, a1 = o?.arc?.[1] ?? Math.PI * 2, sx = o?.sx ?? 1, sz = o?.sz ?? 1;
  for (let i = 0; i < n; i++) {
    const same = (a: number, b: number) => prof[a][0] === prof[b][0] && prof[a][1] === prof[b][1];
    let A = i > 0 && !same(i - 1, i) ? i - 1 : i, B = i < n - 1 && !same(i, i + 1) ? i + 1 : i; const dr = prof[B][0] - prof[A][0], dy = prof[B][1] - prof[A][1], L = Math.hypot(dr, dy) || 1;
    for (let k = 0; k <= segs; k++) { const an = a0 + (a1 - a0) * k / segs, c = Math.cos(an), s = Math.sin(an), r = prof[i][0] * (o?.f ? o.f(an, prof[i][1]) : 1);
      const nx = dy / L * c / sx, nz = dy / L * s / sz, ny = -dr / L, NL = Math.hypot(nx, ny, nz) || 1; g.v(c * r * sx, prof[i][1], s * r * sz, nx / NL, ny / NL, nz / NL, q); }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < segs; k++) { const a = i * (segs + 1) + k, b = a + segs + 1; g.quad(a, b, b + 1, a + 1); }
  return g;
}
/** Parametric sheet, normals by finite difference. two = also emit the back side (offset by `thick`). */
export function sheet(f: (u: number, v: number) => V3, nu: number, nv: number, o?: Opt & { thick?: number; two?: boolean; flexf?: (u: number, v: number) => number; cut?: (u: number, v: number) => boolean; aof?: (u: number, v: number) => number; wearf?: (u: number, v: number) => number; matf?: (u: number, v: number) => number }): Geo {
  const g = new Geo(), q = S(o, SURF.rag), e = 1e-3, th = o?.thick ?? 0, sides = o?.two === false ? 1 : 2;
  for (let side = 0; side < sides; side++) { const sg = side ? -1 : 1, base = g.verts;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, p = f(u, v), a = f(u + e, v), b = f(u, v + e), a2 = f(u - e, v), b2 = f(u, v - e);
      const ux = a[0] - a2[0], uy = a[1] - a2[1], uz = a[2] - a2[2], vx = b[0] - b2[0], vy = b[1] - b2[1], vz = b[2] - b2[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx *= sg / L; ny *= sg / L; nz *= sg / L;
      g.v(p[0] + nx * th / 2, p[1] + ny * th / 2, p[2] + nz * th / 2, nx, ny, nz, { mat: o?.matf ? o.matf(u, v) : q.mat, ao: q.ao * (o?.aof ? o.aof(u, v) : 1), wear: o?.wearf ? o.wearf(u, v) : q.wear, flex: o?.flexf ? o.flexf(u, v) : q.flex }, p[0], p[1], side ? p[2] + 3 : p[2]); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { if (o?.cut && o.cut((i + 0.5) / nu, (j + 0.5) / nv)) continue; const a = base + j * (nu + 1) + i, b = a + 1, c = b + nu + 1, d = a + nu + 1; side ? g.quad(a, d, c, b) : g.quad(a, b, c, d); } }
  if (th && sides === 2) { // rim
    const off = (nu + 1) * (nv + 1), edge: number[] = []; for (let i = 0; i <= nu; i++) edge.push(i); for (let j = 1; j <= nv; j++) edge.push(j * (nu + 1) + nu); for (let i = nu - 1; i >= 0; i--) edge.push(nv * (nu + 1) + i); for (let j = nv - 1; j >= 0; j--) edge.push(j * (nu + 1));
    for (let k = 0; k < edge.length - 1; k++) { const a = edge[k], b = edge[k + 1]; g.quad(a, a + off, b + off, b); } }
  return g;
}

// ── SDF helpers ───────────────────────────────────────────────────────────────────────────────────────────────────
export type SDF = (x: number, y: number, z: number) => number;
export const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
export const ell = (x: number, y: number, z: number, a: number, b: number, c: number) => { const k0 = Math.sqrt((x / a) ** 2 + (y / b) ** 2 + (z / c) ** 2), k1 = Math.sqrt((x / a / a) ** 2 + (y / b / b) ** 2 + (z / c / c) ** 2); return k1 < 1e-9 ? -Math.min(a, b, c) : k0 * (k0 - 1) / k1; };
export const box = (x: number, y: number, z: number, a: number, b: number, c: number, r = 0) => { const qx = Math.abs(x) - a + r, qy = Math.abs(y) - b + r, qz = Math.abs(z) - c + r; const mx = Math.max(qx, 0), my = Math.max(qy, 0), mz = Math.max(qz, 0); return Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, qy, qz), 0) - r; };
/** tapered capsule (round cone approx) */
export const cap = (x: number, y: number, z: number, a: V3, b: V3, ra: number, rb = ra) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2]; const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1); const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h; return Math.sqrt(dx * dx + dy * dy + dz * dz) - ra - (rb - ra) * h; };

/** Naive surface nets with block skipping. Normals from the field gradient, AO and edge wear sampled from the field. */
export function sdfMesh(f: SDF, lo: V3, hi: V3, cell: number, o?: Opt & { matf?: (x: number, y: number, z: number) => number; ao?: number; aoDist?: number; lip?: number; skipAO?: boolean }): Geo {
  const B = 6, nx = Math.ceil((hi[0] - lo[0]) / cell / B) * B + 1, ny = Math.ceil((hi[1] - lo[1]) / cell / B) * B + 1, nz = Math.ceil((hi[2] - lo[2]) / cell / B) * B + 1;
  const d = new Float32Array(nx * ny * nz).fill(1e3), sxy = nx * ny, thr = B * cell * 0.87 * (o?.lip ?? 1.6);
  const act: number[] = [];
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    if (Math.abs(f(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell)) > thr) continue; act.push(i, j, k);
    for (let c = k; c <= k + B; c++) for (let b = j; b <= j + B; b++) { const row = b * nx + c * sxy; for (let a = i; a <= i + B; a++) if (d[a + row] === 1e3) d[a + row] = f(lo[0] + a * cell, lo[1] + b * cell, lo[2] + c * cell); }
  }
  const g = new Geo(), q = S(o, SURF.iron), id = new Int32Array(nx * ny * nz).fill(-1), e = cell * 0.5, ad = o?.aoDist ?? cell * 5;
  const co = [0, 1, nx, nx + 1, sxy, sxy + 1, sxy + nx, sxy + nx + 1], ed = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const quads: number[] = [];
  for (let t = 0; t < act.length; t += 3) for (let k = act[t + 2]; k < act[t + 2] + B; k++) for (let j = act[t + 1]; j < act[t + 1] + B; j++) for (let i = act[t]; i < act[t] + B; i++) {
    const p = i + j * nx + k * sxy; let m = 0; for (let c = 0; c < 8; c++) if (d[p + co[c]] < 0) m |= 1 << c; if (m === 0 || m === 255) continue;
    let X = 0, Y = 0, Z = 0, w = 0; for (const [a, b] of ed) { if (((m >> a) & 1) === ((m >> b) & 1)) continue; const da = d[p + co[a]], db = d[p + co[b]], h = da / (da - db); X += (a & 1) + ((b & 1) - (a & 1)) * h; Y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * h; Z += (a >> 2) + ((b >> 2) - (a >> 2)) * h; w++; }
    const x = lo[0] + (i + X / w) * cell, y = lo[1] + (j + Y / w) * cell, z = lo[2] + (k + Z / w) * cell;
    const g1 = f(x + e, y - e, z - e), g2 = f(x - e, y - e, z + e), g3 = f(x - e, y + e, z - e), g4 = f(x + e, y + e, z + e); let gx = g1 - g2 - g3 + g4, gy = -g1 - g2 + g3 + g4, gz = -g1 + g2 - g3 + g4; const L = Math.hypot(gx, gy, gz) || 1; gx /= L; gy /= L; gz /= L;
    let ao = 1, wear = q.wear; if (!o?.skipAO) { ao = clamp(0.35 + 0.65 * f(x + gx * ad, y + gy * ad, z + gz * ad) / ad, 0.15, 1);
      const cv = f(x - gx * cell * 1.5, y - gy * cell * 1.5, z - gz * cell * 1.5) / (cell * 1.5); wear = clamp(q.wear + (cv + 0.93) * 1.6, 0, 1); }
    id[p] = g.v(x, y, z, gx, gy, gz, { mat: o?.matf ? o.matf(x, y, z) : q.mat, ao: ao * q.ao, wear, flex: q.flex });
    const s = d[p] < 0; if (s !== (d[p + 1] < 0)) quads.push(p, 0, s ? 1 : 0); if (s !== (d[p + nx] < 0)) quads.push(p, 1, s ? 1 : 0); if (s !== (d[p + sxy] < 0)) quads.push(p, 2, s ? 1 : 0);
  }
  const st = [1, nx, sxy];
  for (let t = 0; t < quads.length; t += 3) { const p = quads[t], ax = quads[t + 1], u = st[(ax + 1) % 3], v = st[(ax + 2) % 3]; const a = id[p], b = id[p - u], c = id[p - u - v], e2 = id[p - v]; if (a < 0 || b < 0 || c < 0 || e2 < 0) continue; quads[t + 2] ? g.quad(a, b, c, e2) : g.quad(a, e2, c, b); }
  return g;
}
/** How open every point of a finished piece is, worked out once when the meshes are packed: `ao` takes the share of the sky it sees; bare wood also carries in `flex`
 *  how much of the sun the piece itself keeps from it. For things that stand beyond the shadow maps. Positions must be in the world already. */
export function openness(g: Geo, sun: V3, cell = 0.9, reach = 7): Geo {
  const S = new THREE.Vector3(...sun).normalize(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < g.p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], g.p[i]); hi[i % 3] = Math.max(hi[i % 3], g.p[i]); }
  const n = lo.map((v, j) => Math.max(1, Math.ceil((hi[j] - v) / cell + 1e-3))), bin: number[][] = Array.from({ length: n[0] * n[1] * n[2] }, () => []), P = g.p, I = g.i, at = (x: number, j: number) => clamp(Math.floor((x - lo[j]) / cell), 0, n[j] - 1);
  for (let t = 0; t < I.length; t += 3) { const a = [0, 1, 2].map(j => at(Math.min(P[I[t] * 3 + j], P[I[t + 1] * 3 + j], P[I[t + 2] * 3 + j]), j)), b = [0, 1, 2].map(j => at(Math.max(P[I[t] * 3 + j], P[I[t + 1] * 3 + j], P[I[t + 2] * 3 + j]), j)); for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) bin[(z * n[1] + y) * n[0] + x].push(t); }
  const hit = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number) => { const seen = new Set<number>(); let last = -1; for (let s = 0; s < far; s += cell * 0.45) { const x = ox + dx * s, y = oy + dy * s, z = oz + dz * s; if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) { if (s > 0) return false; continue; } const c = (at(z, 2) * n[1] + at(y, 1)) * n[0] + at(x, 0); if (c === last) continue; last = c;
    for (const t of bin[c]) { if (seen.has(t)) continue; seen.add(t); const a = I[t] * 3, b = I[t + 1] * 3, e = I[t + 2] * 3, e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[e] - P[a], e2y = P[e + 1] - P[a + 1], e2z = P[e + 2] - P[a + 2], px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue;
      const tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue; const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) / det; if (v < 0 || u + v > 1) continue; const w = (e2x * qx + e2y * qy + e2z * qz) / det; if (w > 0.02 && w < far) return true; } } return false; };
  const N = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), d = new THREE.Vector3(), rays = 18, suns = 5;
  for (let i = 0; i < g.verts; i++) { N.set(g.n[i * 3], g.n[i * 3 + 1], g.n[i * 3 + 2]); if (N.lengthSq() < 0.01) continue; N.normalize(); A.set(Math.abs(N.y) > 0.8 ? 1 : 0, Math.abs(N.y) > 0.8 ? 0 : 1, 0).cross(N).normalize(); B.crossVectors(N, A); const x = P[i * 3] + N.x * 0.04, y = P[i * 3 + 1] + N.y * 0.04, z = P[i * 3 + 2] + N.z * 0.04; let open = 0, lit = 0;
    for (let k = 0; k < rays; k++) { const u = (k + 0.5) / rays, r = Math.sqrt(u), a = k * 2.399963 + i * 1.7, h = Math.sqrt(1 - u); d.copy(A).multiplyScalar(r * Math.cos(a)).addScaledVector(B, r * Math.sin(a)).addScaledVector(N, h); if (!hit(x, y, z, d.x, d.y, d.z, reach)) open++; }
    g.s[i * 4 + 1] *= 0.12 + 0.88 * open / rays; if (g.s[i * 4] !== SURF.wood) continue; if (N.dot(S) <= 0) { g.s[i * 4 + 3] = 0; continue; } A.set(0, 1, 0).cross(S).normalize(); B.crossVectors(S, A);
    for (let k = 0; k < suns; k++) { const a = k * 2.399963 + i, r = 0.05 * Math.sqrt((k + 0.5) / suns); d.copy(S).addScaledVector(A, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r).normalize(); if (!hit(x, y, z, d.x, d.y, d.z, 26)) lit++; } g.s[i * 4 + 3] = 1 - lit / suns; }
  return g;
}
