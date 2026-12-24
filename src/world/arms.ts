// Pole arms and small war gear, all generated. Shafts run along +Y from below ground to the point.
import { bar, stud } from './timber.ts';
import * as THREE from 'three';
import { Geo, M, SURF, type SDF, type V3, beam, box, cap, clamp, ell, fbm, lathe, mix, n3, rng, sdfMesh, sheet, smax, smin, sstep, strut, tube, vnoise } from './kit.ts';

/** Four-facet blade: rows of [y, left, right, halfThickness], ridge at `mid` between left and right. */
export function blade(rows: [number, number, number, number][], o?: { mat?: number; mid?: number }): Geo {
  const g = new Geo(), mat = o?.mat ?? SURF.iron, md = o?.mid ?? 0.5;
  for (const [fx, bz] of [[1, 1], [0, 1], [1, -1], [0, -1]] as const) { // facet: right/left of ridge, front/back
    const base = g.verts;
    rows.forEach((r, i) => { const A = rows[Math.max(0, i - 1)], B = rows[Math.min(rows.length - 1, i + 1)], w = Math.max(1e-4, (r[2] - r[1]) * (fx ? 1 - md : md)); const xm = mix(r[1], r[2], md), xe = fx ? r[2] : r[1];
      let nx = (fx ? 1 : -1) * r[3] / w, nz = bz, ny = -(B[3] - A[3]) / Math.max(1e-3, B[0] - A[0]); const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
      g.v(xm, r[0], bz * r[3], nx, ny, nz, { mat, ao: 1, wear: 0.55, flex: 0 }); g.v(xe, r[0], 0, nx, ny, nz, { mat, ao: 1, wear: 1, flex: 0 }); });
    for (let i = 0; i < rows.length - 1; i++) { const a = base + i * 2; (fx ? 1 : -1) * bz > 0 ? g.quad(a, a + 1, a + 3, a + 2) : g.quad(a, a + 2, a + 3, a + 1); }
  }
  return g;
}
/** Flat outline in XY with sharpened rim, thickness along Z */
export function plate(poly: [number, number][], th: number, bev: number, o?: { mat?: number }): Geo {
  const g = new Geo(), mat = o?.mat ?? SURF.iron, n = poly.length; let area = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }); if (area < 0) poly = [...poly].reverse();
  const nr = poly.map((p, i) => { const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n]; let x = b[1] - a[1], y = a[0] - b[0]; const L = Math.hypot(x, y) || 1; return [x / L, y / L]; });
  const ins = poly.map((p, i) => new THREE.Vector2(p[0] - nr[i][0] * bev, p[1] - nr[i][1] * bev)), tri = THREE.ShapeUtils.triangulateShape(ins, []);
  for (const s of [1, -1]) { const b = g.verts; ins.forEach(p => g.v(p.x, p.y, s * th / 2, 0, 0, s, { mat, ao: 1, wear: 0.5, flex: 0 })); for (const t of tri) s > 0 ? g.i.push(b + t[0], b + t[1], b + t[2]) : g.i.push(b + t[0], b + t[2], b + t[1]);
    const e = g.verts; poly.forEach((p, i) => { const x = nr[i][0] * th * 0.5, y = nr[i][1] * th * 0.5, z = s * bev, L = Math.hypot(x, y, z); g.v(ins[i].x, ins[i].y, s * th / 2, x / L, y / L, z / L, { mat, ao: 1, wear: 0.7, flex: 0 }); g.v(p[0], p[1], 0, x / L, y / L, z / L, { mat, ao: 1, wear: 1, flex: 0 }); });
    for (let i = 0; i < n; i++) { const a = e + i * 2, c = e + ((i + 1) % n) * 2; s > 0 ? g.quad(a, a + 1, c + 1, c) : g.quad(a, c, c + 1, a + 1); } }
  return g;
}
export { poles, type Pole } from './poles.ts';
/** tattered cloth hung from (x0,y0) */
export function tatter(w: number, h: number, seed: number, nu: number, nv: number, o?: { mat?: number; strips?: number; hem?: number }): Geo {
  const st = o?.strips ?? 3, R = rng(seed), cuts = Array.from({ length: st + 1 }, () => 0.45 + 0.55 * R());
  const f = (u: number, v: number): V3 => { const k = clamp(u * st, 0, st - 1e-3), i = Math.floor(k), fr = k - i; const len = mix(cuts[i], cuts[i + 1], fr) * (1 - 0.32 * Math.pow(Math.abs(fr - 0.5) * 2, 3) * sstep(0.3, 1, v)) + 0.05 * vnoise(u * 23, seed);
    return [w * (u + 0.05 * vnoise(v * 3, seed + 5) * v) * (1 - 0.12 * v), -h * v * len, (0.055 * Math.sin(u * 11 + seed) + 0.05 * vnoise(u * 5, v * 3 + seed)) * w * (0.4 + v) * 1.6]; };
  return sheet(f, nu, nv, { mat: o?.mat ?? SURF.rag, thick: 0.004, flexf: (u, v) => Math.pow(v, 0.8) * 0.8 + u * 0.2, wearf: (u, v) => v, aof: (u, v) => 0.75 + 0.25 * Math.cos(u * 11 + seed), cut: (u, v) => v > 0.35 && vnoise(u * 9 + seed * 3, v * 7) > 0.62 });
}
/** Far pole used beyond the second LOD ring: 3-sided shaft with a flat head, unit length (scaled per instance) */
export function farPole(): Geo { const g = new Geo(); g.add(tube([[0, -0.08, 0], [0, 0.9, 0]], 0.02, 3, { mat: SURF.wood, end: 'open', start: 'open' })); const o = { mat: SURF.iron, ao: 1, wear: 0.7, flex: 0 }; for (const s of [1, -1]) { const a = g.v(0, 0.88, 0, 0, 0, s, o), b = g.v(0.055, 0.92, 0, 0.5, 0, s, o), c = g.v(0, 1, 0, 0, 0, s, o), d = g.v(-0.055, 0.92, 0, -0.5, 0, s, o); s > 0 ? g.quad(a, b, c, d) : g.quad(a, d, c, b); } return g; }

// ── Armour and gear (SDF where the form is a hammered shell) ───────────────────────────────────────────────────────
const E = Math.PI;
export function sallet(cell = 0.011, solid = false): Geo { // rounded skull, comb, long swept tail, slit
  const f = (x: number, y: number, z: number) => { let d = ell(x, y - 0.02, z, 0.125, 0.16, 0.155); d = smin(d, box(x, y + 0.07, z, 0.122 - Math.max(0, -y - 0.05) * 0.1, 0.09, 0.14, 0.09), 0.06); // skull + skirt
    const tail = Math.max(ell(x, y + 0.1, z + 0.13, 0.13, 0.07, 0.17), -y - 0.165 + Math.max(0, z + 0.05) * 0.4); d = smin(d, tail, 0.05); d = smin(d, box(x, y - 0.09, z + 0.01, 0.006, 0.1, 0.13, 0.006), 0.025); // comb
    if (!solid) d = Math.max(d, -ell(x, y + 0.03, z, 0.095, 0.125, 0.122), -box(x, y + 0.15, z + 0.02, 0.096, 0.12, 0.108, 0.06)); d = Math.max(d, -box(x, y + 0.005 + Math.abs(x) * 0.12, z - 0.15, 0.092, 0.011, 0.06, 0.004)); d = Math.max(d, -(y + 0.155)); // hollow, slit, hem
    const rim = Math.abs(y + 0.147) - 0.009; d = Math.min(d, Math.max(ell(x, y + 0.1, z + 0.035, 0.137, 0.2, 0.2), rim, solid ? -1 : -ell(x, y + 0.1, z + 0.035, 0.105, 0.2, 0.17)));
    return d + 0.0025 * n3(x * 26, y * 26, z * 26); };
  return sdfMesh(f, [-0.16, -0.18, -0.32], [0.16, 0.21, 0.2], cell, { mat: SURF.iron, wear: 0.3 });
}
export function greathelm(cell = 0.011, solid = false): Geo {
  const f = (x: number, y: number, z: number) => { const r = 1 + 0.18 * -y, q = Math.hypot(x / 0.86, z) * 1 - 0.142 * r; let d = Math.max(q, Math.abs(y) - 0.155); d = smax(q, ell(x, y + 0.08, z, 0.3, 0.255, 0.3), 0.02); d = Math.max(d, -y - 0.16 + Math.max(0, z) * -0.25);
    if (!solid) d = Math.max(d, -Math.max(q + 0.026, y - 0.12)); const v = box(x, y, z - 0.13, 0.012, 0.18, 0.03, 0.006); d = Math.min(d, Math.max(v, q - 0.008)); d = Math.min(d, Math.max(Math.abs(y - 0.03) - 0.014, q - 0.007, -(q + 0.02)));
    d = Math.max(d, -box(Math.abs(x) - 0.06, y - 0.052, z - 0.13, 0.044, 0.006, 0.06, 0.002)); for (let i = 0; i < 3; i++) d = Math.max(d, -(Math.hypot(Math.abs(x) - 0.05, y + 0.05 + i * 0.03) - 0.0075 + (z > 0 ? 0 : 1)));
    const dent = 0.03 - Math.hypot(x - 0.1, y - 0.1, z - 0.05) * 0.4; return d + Math.max(0, dent) * 0.5 + 0.002 * n3(x * 24, y * 24, z * 24); };
  return sdfMesh(f, [-0.17, -0.21, -0.2], [0.17, 0.19, 0.2], cell, { mat: SURF.iron, wear: 0.3 });
}
export function kettle(segs = 22): Geo {
  const dent = (a: number, y: number) => 1 + 0.02 * Math.sin(a * 3 + y * 20) + 0.018 * vnoise(a * 2, y * 9);
  const g = lathe([[0.001, 0.13], [0.045, 0.125], [0.085, 0.1], [0.11, 0.055], [0.118, 0.01], [0.121, 0.0], [0.121, 0.0], [0.15, -0.022], [0.19, -0.05], [0.198, -0.056], [0.198, -0.064], [0.19, -0.062], [0.14, -0.03], [0.108, 0.0], [0.1, 0.05], [0.07, 0.1], [0.001, 0.115]].map(p => [p[0], p[1]] as [number, number]), segs, { sx: 0.92, sz: 1.08, f: dent, wear: 0.45 });
  for (let i = 0; i < 12; i++) { const a = i / 12 * E * 2; g.add(lathe([[0, 0.005], [0.005, 0.003], [0.007, 0]], 5, { wear: 1 }), M([Math.cos(a) * 0.122 * 0.92, 0.012, Math.sin(a) * 0.122 * 1.08], [0, -a, -E / 2])); }
  return g;
}
export function roundShield(hi = true): Geo { // planked disc, rim, boss, one bite out of the edge
  const g = new Geo(), R = 0.42, pl = 6;
  for (let i = 0; i < pl; i++) { const x0 = -R + 2 * R * i / pl, x1 = x0 + 2 * R / pl - 0.004; const f = (u: number, v: number): V3 => { const x = mix(x0, x1, u), h = Math.sqrt(Math.max(0, R * R - x * x)) * (1 - 0.13 * Math.max(0, vnoise(i * 3.1, 2.2 + u))), y = mix(-h, h, v) * (i === 1 && v > 0.7 ? 0.8 : 1); return [x, y, 0.05 * (1 - (x * x + y * y) / (R * R)) + (i % 2) * 0.002]; };
    g.add(sheet(f, 4, hi ? 6 : 3, { mat: SURF.paint, thick: 0.012, wearf: (u, v) => 0.3 + 0.6 * Math.abs(v - 0.5) * 2 })); }
  const rim: V3[] = [], N = hi ? 30 : 14; for (let i = 0; i <= N; i++) { const a = 0.75 + (i / N) * 5.4; rim.push([Math.cos(a) * R, Math.sin(a) * R, 0.0 + 0.008 * Math.sin(a * 5)]); } g.add(tube(rim, 0.013, hi ? 6 : 4, { mat: SURF.iron, wear: 0.7 }));
  g.add(lathe([[0.001, 0.075], [0.035, 0.07], [0.062, 0.045], [0.075, 0.01], [0.075, 0.01], [0.115, 0.006], [0.118, 0]], hi ? 16 : 9, { mat: SURF.iron, wear: 0.6 }), M([0, 0, 0.055], [E / 2, 0, 0]));
  if (hi) for (const s of [-1, 1]) g.add(beam(0.03, 0.006, 0.7, { mat: SURF.iron }), M([s * 0.16, -0.35, 0.05])); return g;
}
export function heater(hi = true): Geo { // curved flat-iron shield, leather rim, faded field with a bare diagonal
  const W = 0.3, H = 0.78, half = (v: number) => v < 0.38 ? W : W * Math.pow(Math.max(0, 1 - Math.pow((v - 0.38) / 0.62, 2)), 0.62), f = (u: number, v: number): V3 => { const s = u * 2 - 1, x = s * half(v); return [x, H * (0.45 - v), 0.09 * (1 - (x / W) ** 2) - 0.02 * v]; };
  const g = sheet(f, hi ? 10 : 6, hi ? 14 : 7, { mat: SURF.paint, thick: 0.016, wearf: (u, v) => (Math.abs((u - 0.5) * 0.7 + (v - 0.45)) < 0.1 ? 0.95 : 0.25) + 0.3 * Math.pow(Math.abs(u - 0.5) * 2, 6), aof: () => 1 });
  const e: V3[] = [], N = hi ? 14 : 7; for (let i = 0; i <= N; i++) e.push(f(0, i / N * 0.995)); for (let i = N; i >= 0; i--) e.push(f(1, i / N * 0.995)); e.push(f(0.5, 0), f(0, 0)); g.add(tube(e, 0.012, hi ? 6 : 4, { mat: SURF.iron, wear: 0.65 }));
  if (hi) for (let i = 0; i < 4; i++) g.add(lathe([[0, 0.012], [0.012, 0.007], [0.016, 0]], 6, { wear: 1 }), M([(i % 2 ? 1 : -1) * 0.13, 0.12 - (i >> 1) * 0.22, 0.075], [E / 2, 0, 0])); return g;
}
/** 1.35 m standing shield: five boards pegged edge to edge over a raised rib, two iron straps, its own paint, its own damage */
export function pavise(seed = 1, hi = true): Geo {
  const R = rng(seed * 37 + 3), W = 0.35 + 0.03 * R(), H = 1.32 + 0.14 * R(), B = 5, c = R() > 0.5 ? 1 : -1, bite = R() < 0.6 ? 0.25 + 0.35 * R() : 0, off = Array.from({ length: B }, () => (R() - 0.5) * 0.009), end = Array.from({ length: B }, () => 0.035 * R() * R()), kind = seed % 4, hits = Array.from({ length: 4 }, () => [0.12 + 0.76 * R(), 0.12 + 0.6 * R(), 0.03 + 0.05 * R()]);
  const f = (u: number, v: number): V3 => { const s = u * 2 - 1, top = 0.07 * (1 - s * s), bd = Math.max(0, Math.min(B - 1, Math.floor(u * B)));  let y = H * (1 - v) + top * (1 - v) + (v > 0.99 ? end[bd] : 0); if (bite && s * c > 0.3 && v < 0.25) y -= (s * c - 0.3) * bite * 1.4 * (1 - v * 4) * (0.7 + 0.7 * vnoise(u * 30, seed)); let z = 0.055 * Math.exp(-((s * 3.4) ** 4)) + 0.05 * (1 - s * s) ; for (const [hu, hv, r] of hits) z -= 0.022 * Math.exp(-(((u - hu) * W * 2) ** 2 + ((v - hv) * H) ** 2) / (r * r * 0.35)); return [s * W * (1 - 0.07 * v), y, z]; };
  const bare = (u: number, v: number) => { let k = 0.9 * sstep(0.80, 0.98, v + 0.08 * vnoise(u * 9, seed)); for (const [hu, hv, r] of hits) k = Math.max(k, sstep(1.5, 0.7, Math.hypot((u - hu) * W * 2, (v - hv) * H * 0.55) / r + 0.5 * vnoise(u * 30, v * 40 + seed))); return Math.max(k, sstep(0.44, 0.5, Math.abs(u - 0.5)) * 0.7, sstep(0.35, 0.62, vnoise(u * 5 + seed * 3, v * 1.6 + seed)) * 0.85); };
  const sign = (u: number, v: number) => { const a = Math.abs(u - 0.5); return kind === 0 ? Math.abs(v - 0.30 - a * 0.6) < 0.075 : kind === 1 ? a < 0.12 || Math.abs(v - 0.34) < 0.06 : kind === 2 ? (u < 0.5) !== (v < 0.42) : Math.abs(v - 0.2 - (u - 0.5) * 0.9 * c) < 0.09 || Math.abs(v - 0.45 - (u - 0.5) * 0.9 * c) < 0.05; };
  const mt = (u: number, v: number) => bare(u, v) > 0.55 ? SURF.wood : SURF.paint, wr = (u: number, v: number) => bare(u, v) > 0.55 ? 0.2 + 0.25 * vnoise(u * 20, v * 5) : sign(u, v) ? 0.02 : 0.52, g = new Geo();
  if (!hi) g.add(sheet(f, 10, 5, { mat: SURF.paint, thick: 0.022, matf: mt, wearf: wr }));
  else for (let b = 0; b < B; b++) { const u0 = b / B + 0.0035 + 0.004 * R(), u1 = (b + 1) / B - 0.0035 - 0.004 * R(), sk = (R() - 0.5) * 0.006; g.add(sheet((u, v) => { const p = f(mix(u0, u1, u) + sk * (v - 0.5), v); p[2] += off[b] * 0.8 - 0.004 * Math.pow(Math.abs(u * 2 - 1), 6); return p; }, 4, 14, { mat: SURF.paint, thick: 0.022, matf: (u, v) => mt(mix(u0, u1, u), v), wearf: (u, v) => wr(mix(u0, u1, u), v), aof: (u) => 1 - 0.35 * Math.pow(Math.abs(u * 2 - 1), 6) })); }
  const e: V3[] = []; for (let i = 0; i <= 6; i++) e.push(f(0, 0.94 - i / 6 * 0.94)); for (let i = 1; i <= 8; i++) e.push(f(i / 8, 0)); for (let i = 1; i <= 6; i++) e.push(f(1, i / 6 * (seed % 3 ? 0.94 : 0.5))); g.add(tube(e, 0.0125, hi ? 6 : 4, { mat: SURF.leather, wear: 0.4 }));
  if (hi) for (const v of [0.22 + 0.04 * R(), 0.70 + 0.05 * R()]) { const p: V3[] = []; for (let i = 0; i <= 8; i++) { const q = f(0.015 + 0.97 * i / 8, v); p.push([q[0], q[1], q[2] + 0.017]); } g.add(bar(p, 0.034, 0.005, [0, 0, 1], { seed: seed + 7, wear: 0.35 })); for (let i = 0; i < 6; i++) { const q = f(0.08 + i * 0.168, v); g.add(stud([q[0], q[1], q[2] + 0.020], [0, 0, 1], 0.0085, 'nail', i)); } }
  g.add(strut([-0.02, 1.05, -0.02], [0.03, 0, -0.55], 0.045, 0.035, { mat: SURF.wood, bend: 0.01 })); return g;
}
export function cuirass(cell = 0.017, solid = false): Geo { // breast and back, ridge, arm holes, two fauld lames
  const f = (x: number, y: number, z: number) => { const w = 0.185 - 0.045 * sstep(0.02, -0.2, y) + 0.01 * Math.sin(y * 9), dp = 0.13 + 0.025 * sstep(-0.1, 0.1, y); const o = Math.hypot(x / w, z / dp); let d = (o - 1) * Math.min(w, dp); d -= 0.02 * Math.exp(-Math.abs(x) * 40) * (z > 0 ? 1 : 0.2);
    d = Math.max(d, y - 0.25 - 0.0 + Math.abs(x) * 0.25, -y - 0.21); const lame = 0.012 * sstep(-0.2, -0.33, y) + 0.008 * ((((-y - 0.2) * 14) % 1 + 1) % 1); let fa = (Math.hypot(x / (0.15 + lame * 3), z / (0.115 + lame * 3)) - 1) * 0.12; fa = Math.max(fa, y + 0.2, -y - 0.36); d = Math.min(d, fa);
    let inn = (Math.hypot(x / (w - 0.032), z / (dp - 0.032)) - 1) * 0.12; const rim = Math.max(Math.abs(inn + 0.0) - 0.016, Math.abs(y + 0.2) - 0.011); if (!solid) d = Math.max(d, -inn); d = Math.min(d, rim);
    d = Math.max(d, -(Math.hypot(y - 0.12, z * 0.9) - 0.088 + Math.max(0, 0.1 - Math.abs(x)) * 4), -(Math.hypot(x, (z - 0.03) * 0.95) - 0.085 + Math.max(0, 0.16 - y) * 2)); return d + 0.003 * n3(x * 17, y * 17, z * 17); };
  return sdfMesh(f, [-0.24, -0.4, -0.2], [0.24, 0.29, 0.2], cell, { mat: SURF.iron, wear: 0.3 });
}
export function gauntletGrip(cell = 0.0085): Geo { // iron hand closed on a haft (haft along Y, not included), wrist leaving toward -Z
  const f = (x: number, y: number, z: number) => { let d = box(x - 0.036, y, z + 0.01, 0.016, 0.045, 0.042, 0.014); // back of the hand
    for (let i = 0; i < 4; i++) { const yy = 0.035 - i * 0.0235, l = i === 3 ? 0.9 : 1; const a: V3 = [0.036, yy, 0.03], b: V3 = [0.018 * l, yy - 0.002, 0.052 * l], c: V3 = [-0.022, yy - 0.003, 0.043 * l], e: V3 = [-0.037, yy, 0.012]; d = Math.min(d, smin(cap(x, y, z, a, b, 0.0135, 0.0125), smin(cap(x, y, z, b, c, 0.0125, 0.0115), cap(x, y, z, c, e, 0.0115, 0.0095), 0.004), 0.004)); }
    d = Math.min(d, smin(cap(x, y, z, [0.012, 0.045, -0.035], [-0.03, 0.05, -0.01], 0.015, 0.0135), cap(x, y, z, [-0.03, 0.05, -0.01], [-0.036, 0.047, 0.03], 0.0135, 0.0105), 0.004));
    const t = -z - 0.045, r = 0.036 + 0.035 * sstep(0.02, 0.17, t) + 0.0025 * Math.cos(Math.atan2(y, x - 0.012) * 6); let c = Math.max(Math.hypot(x - 0.014, y) - r, -t, t - 0.17); c = Math.max(c, -Math.max(Math.hypot(x - 0.014, y) - r + 0.018, 0.09 - t)); d = smin(d, c, 0.012); const lame = Math.max(Math.hypot(x - 0.014, y) - 0.047, Math.abs(z + 0.052) - 0.007); return Math.min(d, lame); };
  return sdfMesh(f, [-0.075, -0.09, -0.24], [0.1, 0.09, 0.09], cell, { mat: SURF.iron, wear: 0.45, aoDist: 0.02 });
}
export function hilt(): Geo { // sword stuck deep: only the last hand of blade, guard, grip and pommel show. Point down, +Y up
  const g = new Geo(); g.add(blade([[-0.5, -0.024, 0.024, 0.004], [0.3, -0.029, 0.029, 0.005]], { mat: SURF.steel })); g.add(beam(0.026, 0.02, 0.24, { mat: SURF.iron, bevel: 0.006, wear: 0.7, bend: 0.012, segs: 4 }), M([-0.12, 0.31, 0], [0, 0, -E / 2]));
  g.add(tube([[0, 0.31, 0], [0, 0.38, 0], [0, 0.45, 0]], t => 0.0135 + 0.003 * Math.sin(t * 3.1), 8, { mat: SURF.leather })); g.add(lathe([[0.001, 0], [0.02, 0.004], [0.031, 0.02], [0.031, 0.034], [0.02, 0.05], [0.001, 0.054]], 12, { sz: 0.6, wear: 0.7 }), M([0, 0.445, 0])); return g;
}
export function drum(hi = true): Geo {
  const n = hi ? 24 : 12, g = lathe([[0.24, 0], [0.26, 0.05], [0.266, 0.22], [0.26, 0.39], [0.24, 0.44]], n, { mat: SURF.paint, wear: 0.5 });
  for (const y of [0.0, 0.4]) { g.add(lathe([[0.272, y], [0.285, y + 0.006], [0.285, y + 0.044], [0.272, y + 0.05]], n, { mat: SURF.wood })); }
  g.add(sheet((u, v) => { const a = u * E * 2, r = v * 0.268; const tear = Math.max(0, 1 - Math.hypot(r * Math.cos(a) - 0.06, r * Math.sin(a) - 0.05) / 0.12); return [Math.cos(a) * r, 0.446 - tear * 0.1, Math.sin(a) * r]; }, n, 6, { mat: SURF.canvas, two: false, wear: 0.5, cut: (u, v) => { const a = u * E * 2, r = v * 0.268; return Math.hypot(r * Math.cos(a) - 0.06, r * Math.sin(a) - 0.05) < 0.075 + 0.03 * vnoise(a * 4, 3); } }));
  if (hi) for (let i = 0; i < 10; i++) { const a = i / 10 * E * 2, b = (i + 0.5) / 10 * E * 2, c = (i + 1) / 10 * E * 2, p = (t: number, y: number): V3 => [Math.cos(t) * 0.281, y, Math.sin(t) * 0.281]; g.add(tube([p(a, 0.42), p(b, 0.03)], 0.006, 4, { mat: SURF.rope }), M()); g.add(tube([p(b, 0.03), p(c, 0.42)], 0.006, 4, { mat: SURF.rope })); } return g;
}
export function wheel(R = 0.62, hi = true, gap = 0, seed = 3): Geo { // felloes, 10 tapered spokes, turned hub; gap = radians of missing rim
  const g = new Geo(), n = hi ? 30 : 16, r = rng(seed); const secs = [[R - 0.075, -0.035], [R, -0.035], [R, 0.035], [R - 0.075, 0.035]] as const;
  const a1 = E * 2 - gap; for (let s = 0; s < 4; s++) { const A = secs[s], B = secs[(s + 1) % 4], base = g.verts, dr = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dr, dz); for (let i = 0; i <= n; i++) { const a = i / n * a1, c = Math.cos(a), q = Math.sin(a); for (const P of [A, B]) g.v(c * P[0], q * P[0], P[1], c * dz / L, q * dz / L, -dr / L, { mat: s === 1 ? SURF.iron : SURF.wood, ao: 0.95, wear: 0.4, flex: 0 }, P[0], a * R, P[1]); } for (let i = 0; i < n; i++) { const a = base + i * 2; g.quad(a, a + 1, a + 3, a + 2); } }
  for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * E * 2; const lost = a > a1; if (lost && r() < 0.5) continue; const l = lost ? 0.15 + 0.25 * r() : R - 0.13; g.add(beam(0.042, 0.032, l, { taper: lost ? 0.05 : 0.25, bevel: 0.01, broken: lost }), M([Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0], [0, 0, a - E / 2])); }
  g.add(lathe([[0.001, 0.15], [0.045, 0.15], [0.055, 0.14], [0.06, 0.1], [0.09, 0.07], [0.098, 0.0], [0.09, -0.07], [0.06, -0.1], [0.055, -0.14], [0.001, -0.15]], hi ? 14 : 8, { mat: SURF.wood }), M([0, 0, 0], [E / 2, 0, 0])); for (const z of [0.085, -0.1]) g.add(lathe([[0.075, 0], [0.084, 0.003], [0.082, 0.02], [0.07, 0.022]], hi ? 14 : 8, { mat: SURF.iron, wear: 0.6 }), M([0, 0, z], [E / 2, 0, 0])); return g;
}
/** Four-wheeled baggage wagon, bed along Z, wheels included. Planks missing here and there. */
export function wagon(seed = 1): Geo {
  const g = new Geo(), R = rng(seed), L = 3.0, W = 1.25, y0 = 0.72;
  for (const s of [-1, 1]) g.add(strut([s * 0.42, y0 - 0.08, -L / 2 - 0.12], [s * 0.42, y0 - 0.08, L / 2 + 0.12], 0.1, 0.12, { bevel: 0.02 }));
  for (let i = 0; i < 9; i++) { const w = W / 9; if (R() < 0.12) continue; const br = R() < 0.25; g.add(strut([-W / 2 + w * (i + 0.5), y0, -L / 2], [-W / 2 + w * (i + 0.5), y0 + (R() - 0.5) * 0.02, br ? L * (R() * 0.4) : L / 2], w - 0.008, 0.032, { bevel: 0.006, broken: br, seed: i + seed })); }
  for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) g.add(strut([s * (W / 2 + 0.03), y0 - 0.1, -L / 2 + 0.1 + i * (L - 0.2) / 4], [s * (W / 2 + 0.16), y0 + 0.62, -L / 2 + 0.1 + i * (L - 0.2) / 4], 0.05, 0.06, { bevel: 0.01 }));
    for (let i = 0; i < 3; i++) { const br = R() < 0.35, y = y0 + 0.12 + i * 0.19, x = s * (W / 2 + 0.035 + i * 0.034); g.add(strut([x, y, -L / 2], [x, y + (R() - 0.5) * 0.04, br ? L * (R() * 0.5 - 0.1) : L / 2], 0.028, 0.165, { bevel: 0.006, broken: br, seed: i * 7 + seed })); } }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) if (R() > 0.2) g.add(strut([-W / 2, y0 + 0.12 + i * 0.19, s * L / 2], [W / 2, y0 + 0.12 + i * 0.19, s * L / 2], 0.165, 0.028, { bevel: 0.006 }));
  for (const z of [-0.95, 0.95]) { g.add(strut([-W / 2 - 0.3, 0.52, z], [W / 2 + 0.3, 0.52, z], 0.1, 0.1, { bevel: 0.02 })); g.add(beam(0.7, 0.16, 0.12, { bevel: 0.02 }), M([0, 0.56, z])); for (const s of [-1, 1]) { if (R() < 0.18) continue; const br = R() < 0.4; g.add(wheel(0.58, true, br ? 1.3 : 0, seed + s), M([s * (W / 2 + 0.24), 0.52, z], [R() * 0.1, E / 2, R() * 6])); } }
  return g;
}
export function spade(): Geo { const g = new Geo(); g.add(tube([[0, -0.1, 0], [0.01, 0.6, 0], [0, 1.15, 0]], 0.018, 8, { mat: SURF.wood })); g.add(tube([[-0.07, 1.16, 0], [0.07, 1.16, 0]], 0.016, 8, { mat: SURF.wood })); g.add(sheet((u, v) => { const s = u * 2 - 1, w = 0.1 * (v < 0.7 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - 0.7) / 0.32) ** 2))); return [s * w, -0.08 - v * 0.3, 0.02 * s * s + 0.02 * v]; }, 6, 8, { mat: SURF.iron, thick: 0.008, wearf: (u, v) => v })); return g; }

// ── The fallen ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Pose { pelvis: V3; chest: V3; neck: V3; head: V3; armL: [V3, V3, V3]; armR: [V3, V3, V3]; legL: [V3, V3, V3]; legR: [V3, V3, V3]; cloak?: boolean; helm?: 'sallet' | 'kettle' | 'great'; skirt?: number }
export function soldierSDF(p: Pose): SDF {
  const lam = (x: number, y: number, z: number, a: V3, b: V3, k: number, amp: number) => { const t = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1]) + (z - a[2]) * (b[2] - a[2])) / Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const f = t * k; return amp * (f - Math.floor(f)); };
  const limb = (x: number, y: number, z: number, j: [V3, V3, V3], r0: number, r1: number, r2: number) => { let d = cap(x, y, z, j[0], j[1], r0, r1); d = smin(d, cap(x, y, z, j[1], j[2], r1 * 1.05, r2), 0.015); d = smin(d, Math.hypot(x - j[1][0], y - j[1][1], z - j[1][2]) - r1 * 1.32, 0.02); return d; };
  const H = p.head, up = new THREE.Vector3(H[0] - p.neck[0], H[1] - p.neck[1], H[2] - p.neck[2]).normalize();
  return (x, y, z) => {
    let d = cap(x, y, z, p.pelvis, p.chest, 0.15, 0.185) - lam(x, y, z, p.pelvis, p.chest, 11, 0.008); d = smin(d, cap(x, y, z, p.chest, p.neck, 0.17, 0.085), 0.05); d = smin(d, cap(x, y, z, p.armL[0], p.armR[0], 0.1), 0.06);
    for (const a of [p.armL, p.armR]) { d = smin(d, limb(x, y, z, a, 0.062, 0.05, 0.036), 0.02); d = Math.min(d, ell(x - a[0][0], y - a[0][1], z - a[0][2], 0.115, 0.105, 0.12) + 0.006 * Math.sin(y * 90)); d = smin(d, Math.hypot(x - a[2][0], y - a[2][1], z - a[2][2]) - 0.052, 0.02); }
    for (const l of [p.legL, p.legR]) { d = smin(d, limb(x, y, z, l, 0.092, 0.07, 0.048), 0.03); }
    if (p.skirt) { const t = clamp((p.pelvis[1] + 0.05 - y) / 0.42, 0, 1); d = Math.min(d, Math.max((Math.hypot(x - p.pelvis[0], z - p.pelvis[2]) - 0.17 - 0.1 * t - 0.012 * Math.sin(Math.atan2(z - p.pelvis[2], x - p.pelvis[0]) * 13)) * 0.9, y - p.pelvis[1] - 0.05, p.pelvis[1] - 0.4 - y)); }
    let h = ell(x - H[0], y - H[1], z - H[2], 0.118, 0.148, 0.14); const hy = (x - H[0]) * up.x + (y - H[1]) * up.y + (z - H[2]) * up.z; if (p.helm === 'kettle') h = Math.min(h, Math.max(Math.hypot(x - H[0] - up.x * hy, y - H[1] - up.y * hy, z - H[2] - up.z * hy) - 0.2, Math.abs(hy - 0.03) - 0.022)); if (p.helm === 'great') h = Math.max(Math.hypot(x - H[0] - up.x * hy, y - H[1] - up.y * hy, z - H[2] - up.z * hy) - 0.13 + hy * 0.12, Math.abs(hy) - 0.16);
    d = Math.min(d, h); return d; };
}
export const POSES: Record<string, Pose> = {
  standing: { pelvis: [0, 0.98, 0], chest: [0, 1.32, 0.01], neck: [0, 1.52, 0], head: [0, 1.68, 0.03], armL: [[0.22, 1.43, 0], [0.33, 1.17, 0.02], [0.27, 0.98, 0.2]], armR: [[-0.22, 1.43, 0], [-0.36, 1.2, 0.05], [-0.36, 1.32, 0.32]], legL: [[0.1, 0.92, 0], [0.13, 0.5, 0.04], [0.14, 0.05, -0.02]], legR: [[-0.1, 0.92, 0], [-0.14, 0.5, 0.06], [-0.18, 0.05, 0.02]], skirt: 1, helm: 'great' },
  prone: { pelvis: [0, 0.03, -0.35], chest: [0.03, 0.07, 0.05], neck: [0.05, 0.08, 0.28], head: [0.08, 0.08, 0.44], armL: [[0.24, 0.04, 0.17], [0.42, 0.03, 0.42], [0.3, 0.07, 0.68]], armR: [[-0.17, 0.1, 0.18], [-0.42, 0.02, 0.06], [-0.5, 0.0, -0.2]], legL: [[0.1, 0.0, -0.42], [0.2, 0.04, -0.82], [0.16, -0.05, -1.24]], legR: [[-0.1, 0.02, -0.42], [-0.16, -0.02, -0.86], [-0.28, -0.04, -1.24]] },
  slumped: { pelvis: [0, 0.12, 0], chest: [0.02, 0.44, -0.1], neck: [0.03, 0.63, -0.04], head: [0.05, 0.73, 0.09], armL: [[0.23, 0.53, -0.08], [0.34, 0.27, 0.03], [0.28, 0.08, 0.22]], armR: [[-0.2, 0.55, -0.08], [-0.3, 0.38, 0.14], [-0.14, 0.52, 0.32]], legL: [[0.1, 0.1, 0.05], [0.2, 0.17, 0.46], [0.24, 0.0, 0.86]], legR: [[-0.1, 0.1, 0.05], [-0.18, 0.42, 0.33], [-0.2, 0.02, 0.5]], helm: 'sallet' },
  kneeling: { pelvis: [0, 0.42, 0], chest: [0, 0.74, 0.12], neck: [0, 0.9, 0.2], head: [0.01, 0.98, 0.33], armL: [[0.21, 0.82, 0.13], [0.27, 0.62, 0.36], [0.04, 0.72, 0.52]], armR: [[-0.21, 0.82, 0.13], [-0.29, 0.66, 0.36], [-0.03, 0.88, 0.52]], legL: [[0.11, 0.38, 0], [0.16, 0.4, 0.42], [0.16, 0.02, 0.4]], legR: [[-0.1, 0.36, 0], [-0.13, 0.05, 0.1], [-0.13, 0.03, -0.34]], helm: 'kettle', skirt: 0 },
};
export function soldier(name: string, cell = 0.03): Geo { const f = soldierSDF(POSES[name]); const p = POSES[name], stand = name === 'standing'; const lo: V3 = stand ? [-0.55, 0, -0.35] : name === 'prone' ? [-0.7, -0.2, -1.4] : [-0.55, -0.12, -0.6], hi: V3 = stand ? [0.55, 1.95, 0.55] : name === 'prone' ? [0.65, 0.34, 0.85] : [0.55, 1.25, 1.05];
  return sdfMesh((x, y, z) => f(x, y, z) + 0.004 * n3(x * 14, y * 14, z * 14), lo, hi, cell, { mat: SURF.iron, wear: 0.3, matf: (x, y, z) => n3(x * 6 + 9, y * 6, z * 6) > 0.22 ? SURF.mud : Math.hypot(x - p.head[0], y - p.head[1], z - p.head[2]) < 0.25 ? SURF.iron : n3(x * 3, y * 3 + 4, z * 3) > 0.1 ? SURF.leather : SURF.iron }); }
