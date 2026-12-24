// Where a shaft enters the marsh. Close to the eye the baked relief is not fine enough, so real mud is set round the wood:
// a torn lip, a slot behind the lean, clods; in standing water the skin of the water instead. Local +X is the way the shaft leans.
import { Geo, M, SURF, type V3, fbm, mix, rng, sheet, sstep, vnoise } from './kit.ts';
import { contactGeo } from './ground.ts';

const TAU = Math.PI * 2;
const clod = (R: () => number, r: number): Geo => { // a lump of peat, broken not rounded
  const g = new Geo(), t = (1 + Math.sqrt(5)) / 2, v: V3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]], f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const s = v.map(() => 0.45 + 0.85 * R()), sq = 0.38 + 0.3 * R(); v.forEach((p, i) => { const L = Math.hypot(...p); g.v(p[0] / L * r * s[i], p[1] / L * r * s[i] * sq, p[2] / L * r * s[i], p[0] / L, p[1] / L, p[2] / L, { mat: SURF.mud, ao: 1, wear: 0.5, flex: 0 }); }); g.i.push(...f); return g;
};
/** mud round a shaft that stands in soft ground, radius 0.2. The side it fell towards is rammed up against the wood; the other side
 *  is torn open and has begun to fall in. No two sectors match. lod 0 for the last two metres */
export function collar(seed: number, lod: 0 | 1 = 0) {
  const g = new Geo(), R = rng(seed * 97 + 5), ln = 0.35 + 0.65 * R(), gape = 0.010 + 0.034 * ln * (0.6 + 0.6 * R()), H = 0.024 + 0.022 * R(), rad = 0.13 + 0.06 * R(), skew = (R() - 0.5) * 0.9, cr = Array.from({ length: 6 }, () => R() * TAU), gone = Array.from({ length: 2 }, () => [Math.PI + (R() - 0.5) * 3.6, 0.25 + 0.35 * R()]);
  const h = (x: number, z: number) => { const r = Math.hypot(x, z), a = Math.atan2(z, x), side = 0.5 + 0.5 * Math.cos(a - skew), c1 = Math.cos(a), s1 = Math.sin(a), big = vnoise(c1 * 1.9 + seed * 5, s1 * 1.9 + seed), lump = vnoise(x * 38 + seed * 3, z * 38), fine = vnoise(x * 95, z * 95 + seed);
    // the void: a slot dragged out behind the shaft, ragged
    const sx = x + gape, wide = 0.021 + 0.006 * vnoise(x * 60 + seed, 1.7), hole = Math.hypot(Math.max(0, Math.abs(sx) - gape), z * (1 + 0.25 * s1)) + 0.006 * vnoise(a * 2.4 + seed, r * 30);
    let cut = 1; for (const [at, w] of gone) { let d = Math.abs(a - at); d = Math.min(d, TAU - d); cut = Math.min(cut, 0.25 + 0.75 * sstep(w * 0.6, w * 1.3, d + 0.2 * lump)); }
    const near = 0.030 + 0.012 * big, wall = Math.exp(-(((r - near * mix(1, 0.72, side)) / (0.020 + 0.034 * side)) ** 2)); let y = H * wall * (0.22 + 0.62 * side + 0.22 * big) * cut; // rammed lip
    y += H * 0.42 * sstep(rad, 0.035, r) * (0.55 + 0.9 * side) * (0.75 + 0.8 * big) * mix(1, cut, 0.6); y += (Math.max(0, lump) * 0.013 + fine * 0.0032) * sstep(rad * 1.05, rad * 0.4, r) * (0.4 + 0.8 * side);
    y = 0.040 * (1 - Math.exp(-Math.max(0, y) / 0.040)) + Math.min(0, y); // wet mud will not stand higher than this
    let c = 1; for (const k of cr) { let d = Math.abs(a - k - 0.9 * vnoise(r * 30, k * 9)); d = Math.min(d, TAU - d) * r; c = Math.min(c, sstep(0.0008, 0.0060, d + Math.max(0, r - 0.10) * 0.12)); } y -= (1 - c) * 0.013 * sstep(0.02, 0.045, r);
    y -= 0.080 * sstep(wide + 0.008, wide - 0.008, hole); return y - 0.016 * sstep(rad * 0.70, rad * 1.12, r); };
  const f = (u: number, v: number): V3 => { const a = u * TAU, r = mix(0.012, rad * 1.18, Math.pow(Math.max(0, v), 1.5)) * (1 + 0.16 * v * vnoise(Math.cos(a) * 2 + seed, Math.sin(a) * 2)), x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, h(x, z), z]; };
  g.add(sheet(f, lod ? 15 : 40, lod ? 7 : 19, { mat: SURF.mud, two: false })); const nb = lod ? 4 : 5 + Math.floor(R() * 6); for (let i = 0; i < nb; i++) { const a = skew + (R() - 0.5) * 3.2 * (R() < 0.75 ? 1 : 1.9), r = 0.066 + 0.105 * Math.pow(R(), 0.8), x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.005 + 0.017 * R() * R(); g.add(clod(R, s), M([x, h(x, z) - s * 0.22, z], [(R() - 0.5) * 0.9, R() * 6, (R() - 0.5) * 0.9])); }
  return contactGeo(g, (x, y, z) => { const r = Math.hypot(x, z); return [sstep(rad * (1.02 + 0.16 * vnoise(x * 24 + seed, z * 24)), rad * 0.52, r), mix(0.22, 1, sstep(-0.030, 0.004, y)) * mix(0.55, 1, sstep(0.018, 0.05, r)), 0]; });
}
/** the skin of still water round a shaft: it climbs the wood a few millimetres, rocks in rings, and holds what floats by */
export function pool(seed: number) {
  const y = (r: number) => 0.0016 * Math.exp(-(r - 0.018) / 0.0040) + 0.00016 * Math.cos(r * TAU / 0.031) * Math.exp(-r * 11) * sstep(0.26, 0.16, r);
  const g = sheet((u, v) => { const a = u * TAU, r = 0.012 + 0.25 * Math.pow(Math.max(0, v), 1.6); return [Math.cos(a) * r, y(r), Math.sin(a) * r]; }, 18, 11, { mat: SURF.mud, two: false });
  return contactGeo(g, (x, _y, z) => { const r = Math.hypot(x, z), a = Math.atan2(z, x), k = 0.5 + 0.5 * vnoise(Math.cos(a) * 1.4 + seed * 7, Math.sin(a) * 1.4), reach = 0.03 + 0.17 * k * k + 0.03 * vnoise(x * 40 + seed, z * 40); return [0.4, 1, 0.95 * sstep(reach, reach * 0.55, r)]; });
}
/** what drifted against a shaft and stayed: stalks laid side by side by the wind, a folded leaf or two, crumbs. Half of it lies in the water */
export function snag(seed: number): Geo {
  const g = new Geo(), R = rng(seed * 41 + 3), n = 7 + Math.floor(R() * 7), back = Math.PI + (R() - 0.5) * 0.8, lie = back + Math.PI / 2; let off = 0.020;
  for (let i = 0; i < n; i++) { off += 0.0025 + 0.008 * R() * R(); const l = 0.07 + 0.20 * R() * R() + (i < 2 ? 0.08 : 0), t = lie + (R() - 0.5) * (0.35 + i * 0.06), sh = (R() - 0.5) * 0.06, x = Math.cos(back) * off + Math.cos(t) * sh, z = Math.sin(back) * off + Math.sin(t) * sh, y = 0.0035 * R() - 0.0015 + 0.0022 * (i % 3), k = (R() - 0.5) * 0.05 / (l + 0.05), kn = R() < 0.4 ? 0.2 + 0.5 * R() : 9, ka = (R() - 0.5) * 1.3, flat = R() < 0.55, w = flat ? 0.0024 + 0.0022 * R() : 0.0013 + 0.0009 * R(), tone = 0.02 + 0.45 * R() * R(), b = g.verts, seg = 5;
    let a = t, px = x - Math.cos(t) * l / 2, pz = z - Math.sin(t) * l / 2; for (let s = 0; s <= seg; s++) { const u = s / seg, ww = w * (flat ? Math.sin(Math.PI * (0.12 + 0.8 * u)) : 1), sx = -Math.sin(a), sz = Math.cos(a), yy = y + 0.006 * Math.abs(u - 0.5) * (R() - 0.3); for (const [e, h] of [[-1, 0], [0, 1], [1, 0]] as const) g.v(px + sx * ww * e, yy + h * (flat ? 0.0012 : w * 0.9), pz + sz * ww * e, sx * e * 0.7, 0.75, sz * e * 0.7, { mat: SURF.grass, ao: 0.55 + 0.35 * R(), wear: tone, flex: 0 }, e * 0.01 + i, u * l, tone);
      a += k * 4 * l / seg * 6; if (u < kn && u + 1 / seg >= kn) a += ka; px += Math.cos(a) * l / seg; pz += Math.sin(a) * l / seg; }
    for (let s = 0; s < seg; s++) for (const e of [0, 1]) { const v = b + s * 3 + e; g.quad(v, v + 1, v + 4, v + 3); } }
  return g;
}
