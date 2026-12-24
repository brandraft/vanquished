// Far set pieces. Silhouette first: they are only ever seen through mist, against the light.
import * as THREE from 'three';
import { Geo, M, lathe, SURF, type V3, box, cap, clamp, ell, mix, n3, rng, sdfMesh, sheet, smin, sstep, strut, tube, vnoise, beam } from './kit.ts';
import { wheel, tatter, blade, plate } from './arms.ts';

/** The stone king, face down. Local +X runs toward the crown and the reaching hand, y = 0 is the waterline. */
export function king(cell = 0.62): Geo {
  // head frame: origin mid-skull, U to the crown
  const hx = 10.5, hy = 8.2, ux = 0.58, uy = 0.8146, PI2 = Math.PI * 2;
  const fingers: V3[][] = [ // base, knuckle, middle, tip. hand opens toward the viewer, fingers slightly spread
    [[41.6, 16.9, 2.3], [43.4, 20.0, 2.8], [45.2, 22.6, 2.6], [47.2, 24.0, 2.0]],
    [[40.2, 17.7, 0.9], [41.6, 21.4, 1.1], [43.0, 24.5, 0.8], [45.0, 26.4, 0.2]],
    [[38.6, 17.8, -0.6], [39.3, 21.5, -0.7], [40.4, 24.5, -1.0], [42.2, 26.2, -1.6]],
    [[37.1, 17.1, -1.9], [36.9, 20.0, -2.3]], // snapped
  ];
  const thumb: V3[] = [[41.3, 12.6, 2.4], [44.4, 14.6, 4.0], [46.6, 17.2, 4.2]];
  const f = (x: number, y: number, z: number) => {
    let d = ell(x + 27, y + 1.5, z, 25, 9.2, 11.5); // back and hips under a long mantle
    if (x < 6 && y < 14) d += 0.42 * Math.sin((z * 0.8 + x * 0.16 + 1.6 * Math.sin(x * 0.11)) * 1.25) * sstep(-2, -14, x) + 0.25 * Math.sin(x * 0.55 + z * 0.3) * sstep(-8, -20, x);
    // near shoulder: a great stepped pauldron; far shoulder behind
    const px = x + 4.2, py = y - 4.8, pz = z - 6.2; let p = ell(px, py, pz, 8.4, 7.0, 6.6); const lame = Math.sqrt(px * px * 0.8 + py * py + pz * pz); p += 0.30 * Math.max(0, Math.sin(lame * 2.1)) ; d = smin(d, p, 0.9);
    d = smin(d, ell(x + 3, y - 3.4, z + 8, 7.6, 6.4, 6), 1.5);
    d = smin(d, cap(x, y, z, [0, 5.2, 0], [8.4, 6.0, 0], 5.2, 3.9), 1.6); // neck
    const rx = x - hx, ry = y - hy, h = rx * ux + ry * uy, a = rx * uy - ry * ux, q = Math.hypot(a, z); // h along the skull axis, a toward the face (down)
    let head = ell(h, a * 0.93, z, 6.0, 5.0, 4.6); head += 0.24 * Math.sin(Math.atan2(z, -a) * 15 + h * 0.4) * sstep(3.2, 0, h) * sstep(1.5, -1.5, a); // hair strands
    head = smin(head, ell(h - 0.2, a - 4.4, z, 2.4, 1.6, 0.9), 0.7); // brow and nose, just above the water
    d = smin(d, head, 0.6);
    if (x > 6) { // the arm: sunk at the elbow, rising to an open hand
      d = smin(d, cap(x, y, z, [2, 1.5, -5.5], [26, -2.6, -2], 4.6, 3.6), 1); const t = clamp((x - 26) / 11, 0, 1); let arm = cap(x, y, z, [26, -3, -2], [37.4, 10.4, 0], 3.7, 2.05); const sl = cap(x, y, z, [25, -4, -2], [32.6, 5.0, -0.8], 5.2, 4.0) + 0.3 * Math.sin(Math.atan2(z + 1, y - x * 0.9 + 26) * 6 + x) ; arm = Math.min(arm, sl); d = smin(d, arm, 0.4);
      if (x > 32) { d = Math.min(d, cap(x, y, z, [36.2, 9.0, -0.1], [36.9, 9.8, -0.05], 2.65)); d = smin(d, box((x - 39.3) * 0.94 + (y - 14.4) * -0.34, (x - 39.3) * 0.34 + (y - 14.4) * 0.94, z - 0.2 - (x - 39.3) * 0.55, 2.35, 3.2, 1.15, 1.0), 1.1);
        for (const g of fingers) for (let i = 0; i < g.length - 1; i++) d = smin(d, cap(x, y, z, g[i], g[i + 1], 1.02 - i * 0.12, 0.93 - i * 0.15), 0.22); for (let i = 0; i < 2; i++) d = smin(d, cap(x, y, z, thumb[i], thumb[i + 1], 1.2 - i * 0.2, 1.0 - i * 0.2), 0.4); }
      void t; }
    const cr = Math.abs(n3(x * 0.13, y * 0.13, z * 0.13)); return d + 0.32 * n3(x * 0.42, y * 0.42, z * 0.42) + (cr < 0.02 ? (0.02 - cr) * 9 : 0);
  };
  const body = sdfMesh(f, [-54, -3, -16], [49, 28.5, 15], cell, { mat: SURF.stone, wear: 0.35, aoDist: 2.6 });
  // the crown is cut stone, not flesh: hard edges, tall points, some snapped
  const c = new Geo(), st = { mat: SURF.stone, wear: 0.5 }, n = 11; c.add(lathe([[4.7, 1.2], [5.35, 1.2], [5.35, 1.2], [5.45, 2.0], [5.45, 2.0], [5.05, 2.1], [5.3, 4.1], [5.3, 4.1], [5.75, 4.2], [5.8, 5.0], [5.8, 5.0], [4.9, 5.0], [4.9, 5.0], [4.6, 2.0]], 44, st));
  for (let i = 0; i < n; i++) { const a = i / n * PI2 + 0.12, tall = i % 2 === 0, cut = i === 3 || i === 8, h = tall ? 6.4 : 4.2, w = tall ? 1.35 : 1.0; const poly: [number, number][] = cut ? [[-w, 0], [w, 0], [w * 0.8, h * 0.3], [w * 0.2, h * 0.22], [-w * 0.5, h * 0.42]] : [[-w, 0], [w, 0], [w * 0.62, h * 0.4], [w * 0.95, h * 0.52], [w * 0.5, h * 0.62], [0, h], [-w * 0.5, h * 0.62], [-w * 0.95, h * 0.52], [-w * 0.62, h * 0.4]]; c.add(plate(poly, 1.0, 0.22, { mat: SURF.stone }), M([Math.cos(a) * 5.35, 4.8, Math.sin(a) * 5.35], [0.1, Math.PI / 2 - a, 0], 1, 'YXZ')); c.add(lathe([[0.0, -0.5], [0.6, 0], [0, 0.5]], 6, st), M([Math.cos(a) * 5.4, 3.1, Math.sin(a) * 5.4], [0, -a, 0], [0.7, 1.3, 1.3])); }
  body.add(c, new THREE.Matrix4().makeBasis(new THREE.Vector3(uy, -ux, 0), new THREE.Vector3(ux, uy, 0), new THREE.Vector3(0, 0, 1)).setPosition(hx, hy, 0)); return body;
}
/** a sawn board along +Y with four hard edges: what is left of a beam from forty metres away */
function slab(w: number, d: number, l: number, o: { segs?: number; bend?: number; broken?: boolean; taper?: number; seed?: number; wear?: number; ao?: number } = {}): Geo {
  const g = new Geo(), R = rng((o.seed ?? 1) + Math.round(l * 1000)), n = o.segs ?? 1, q = { mat: SURF.wood, ao: o.ao ?? 1, wear: o.wear ?? 0.35, flex: 0 }, X = w / 2, Z = d / 2, bx = (o.bend ?? 0) * (R() * 2 - 1), bz = (o.bend ?? 0) * (R() * 2 - 1), jag = [0, 1, 2, 3].map(() => o.broken ? R() * Math.min(l * 0.3, 1.6 * w) : 0);
  const c = [[X, -Z], [X, Z], [-X, Z], [-X, -Z]], N = [[1, 0], [0, 1], [-1, 0], [0, -1]], at = (j: number, i: number): V3 => { const t = i / n, k = 1 - (o.taper ?? 0) * t, b = Math.sin(t * Math.PI); return [c[j][0] * k + bx * b, t * l - (i === n ? jag[j] : 0), c[j][1] * k + bz * b]; };
  for (let e = 0; e < 4; e++) { const f = (e + 1) % 4, b = g.verts; for (let i = 0; i <= n; i++) for (const j of [e, f]) { const p = at(j, i); g.v(p[0], p[1], p[2], N[e][0], 0, N[e][1], q, c[j][0], p[1], c[j][1]); } for (let i = 0; i < n; i++) g.quad(b + i * 2, b + i * 2 + 2, b + i * 2 + 3, b + i * 2 + 1); }
  for (const i of [0, n]) { const b = g.verts; for (let j = 0; j < 4; j++) { const p = at(j, i); g.v(p[0], p[1], p[2], 0, i ? 1 : -1, 0, { ...q, wear: o.broken && i ? 0.9 : q.wear }, p[0] * 3, 0, p[2] * 3); } i ? g.quad(b, b + 3, b + 2, b + 1) : g.quad(b, b + 1, b + 2, b + 3); }
  return g;
}
function spar(a: V3, b: V3, w: number, d: number, o?: Parameters<typeof slab>[3]): Geo { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length(); return new Geo().add(slab(w, d, l, o), new THREE.Matrix4().compose(A, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize()), new THREE.Vector3(1, 1, 1))); }
/** A siege tower as a carpenter leaves it: four raking posts, a ring of beams at each floor, braces, and upright boards nailed over three sides.
 *  The army cut the wood green, so every board shrank from its neighbour. The flood took boards at the foot, the wind in runs from the top, a few hang by one nail. */
export function siegeTower(seed: number, H = 15, hi = true): Geo {
  const g = new Geo(), R = rng(seed), W = 2.9, D = 2.6, T = 1.7, lv = 5, at = (sx: number, sz: number, t: number): V3 => [sx * mix(W, T, t), t * H, sz * mix(D, T * 0.9, t)], S = hi ? 3 : 1, B5 = hi ? 5 : 2;
  const cut = [1, 0.82, 0.6, 0.93], cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  cs.forEach(([a, b], i) => g.add(spar(at(a, b, 0), at(a, b, cut[i]), 0.40, 0.40, { broken: cut[i] < 1, segs: B5, taper: 0.2, seed: i + seed, wear: 0.42 })));
  for (let l = 0; l <= lv; l++) { const t = 0.07 + l / lv * 0.88;
    cs.forEach((c, i) => { const j = (i + 1) % 4, n = cs[j], A = at(c[0], c[1], t), B = at(n[0], n[1], t);
      if (Math.max(t - cut[i], t - cut[j]) > 0) { if (R() < 0.6 && t < cut[i]) g.add(spar(A, [mix(A[0], B[0], 0.5), A[1] - 0.7, mix(A[2], B[2], 0.5)], 0.24, 0.24, { broken: true, segs: hi ? 4 : 1, wear: 0.3 })); return; }
      g.add(spar(A, B, 0.26, 0.30, { segs: S, bend: 0.05, seed: l * 7 + i, wear: 0.45 }));
      if (l >= lv || t + 0.17 >= Math.min(cut[i], cut[j])) return; const C = at(n[0], n[1], t + 0.17), up = at(c[0], c[1], t + 0.176); if (R() < 0.75) g.add(spar(A, C, 0.16, 0.18, { segs: S, wear: 0.3 })); if (i === 2) return;
      const wide = Math.hypot(B[0] - A[0], B[2] - A[2]), np = Math.round(wide / (hi ? 0.37 : 0.72)), out: V3 = [(A[0] + B[0]) / wide * 0.16, 0, (A[2] + B[2]) / wide * 0.16];
      for (let k = 0; k < np; k++) { const s = (k + 0.5) / np, lost = vnoise(s * 4.2 + seed * 3.1 + i * 9, l * 1.3 + i * 5 + seed) * 0.62 + 0.42 + (l === 0 ? 0.20 : l === lv - 1 ? 0.12 : -0.05), q = R(), r1 = R(), r2 = R(), r3 = R(); if (q < lost) continue;
        const w = wide / np, br = r1 < 0.26, len = H * 0.176 * (br ? 0.30 + 0.45 * r2 : 0.99 + 0.05 * r2), tone = 0.04 + 0.60 * r3 * r3, ao = 0.72 + 0.28 * R(), foot: V3 = [mix(A[0], B[0], s) + out[0], A[1] - 0.14 + 0.16 * R(), mix(A[2], B[2], s) + out[2]], top: V3 = [mix(up[0], at(n[0], n[1], t + 0.176)[0], s) + out[0], up[1], mix(up[2], at(n[0], n[1], t + 0.176)[2], s) + out[2]], hang = r1 > 0.93, d = new THREE.Vector3(top[0] - foot[0], top[1] - foot[1], top[2] - foot[2]).normalize(), side = new THREE.Vector3(B[0] - A[0], 0, B[2] - A[2]).normalize();
        const from = hang || br && r2 > 0.55 ? top : foot; if (from === top) d.negate(); d.addScaledVector(side, hang ? (R() - 0.5) * 1.7 : (R() - 0.5) * 0.035).normalize(); // nailed above, or nailed below
        const m = new THREE.Matrix4().makeBasis(side, d, new THREE.Vector3().crossVectors(side, d).normalize()).setPosition(from[0], from[1], from[2]); g.add(slab(w * (0.80 + 0.13 * R()), 0.055, len, { broken: br, segs: S, bend: 0.05, seed: k + l * 19 + i * 71, wear: tone, ao }), m); } });
    if (l > 0 && l < 5) for (let k = 0; k < 9; k++) if (R() < 0.62) { const w = mix(W, T, t) * 0.98, d = mix(D, T, t) * 0.9; g.add(spar([-w, t * H + 0.18, mix(-d, d, k / 8)], [w * (R() < 0.3 ? -0.2 : 1), t * H + 0.18, mix(-d, d, k / 8)], 0.44, 0.08, { segs: S, wear: 0.12 + 0.3 * R() })); } }
  for (const [a, b] of cs) if (R() < (hi ? 0.8 : 0.45)) g.add(wheel(1.5, false, R() < 0.3 ? 1.4 : 0, seed), M([a * (W + 0.5), 1.0, b * 1.8], [0, Math.PI / 2, R() * 6], [1, 1, 2.2]));
  // the boarding bridge, fallen half open: two bearers and what is left of its planks
  const P0: V3 = [-T * 0.9, H * 0.7, T], P1: V3 = [-T * 1.2, H * 0.44, T + 6.2], Q0: V3 = [T * 0.9, H * 0.7, T], Q1: V3 = [T * 1.1, H * 0.48, T + 5]; g.add(spar(P0, P1, 0.26, 0.2, { broken: true, segs: hi ? 4 : 1, wear: 0.4 })); g.add(spar(Q0, Q1, 0.26, 0.2, { segs: S, wear: 0.4 }));
  for (let k = 0; k < 13; k++) { const u = (k + 0.6) / 15, a = [0, 1, 2].map(j => mix(P0[j], P1[j], u * 0.86)), b = [0, 1, 2].map(j => mix(Q0[j], Q1[j], u)); if (k === 5 || k === 6 || k === 10 || R() < 0.16) continue; const over = 0.12 + 0.2 * R(), br = R() < 0.3 ? 0.35 + 0.3 * R() : 1, q = (s: number): V3 => [mix(a[0], b[0], s), mix(a[1], b[1], s) + 0.14, mix(a[2], b[2], s)]; g.add(spar(q(-over * 0.3), q(br + over * 0.3 * br), 0.36, 0.07, { segs: S, broken: br < 1, bend: 0.04, seed: k, wear: 0.05 + 0.45 * R() * R(), ao: 0.75 + 0.25 * R() })); }
  for (let k = 0; k < 4; k++) g.add(tatter(2.2 + R(), 3 + 2 * R(), seed + k, hi ? 9 : 5, hi ? 9 : 5, { mat: SURF.canvas, strips: hi ? 4 : 2 }), M([(R() - 0.5) * 2 * W, H * (0.4 + 0.42 * R()), (R() < 0.5 ? -1 : 1) * D * 0.9], [0, R(), 0]), { flex: 0.25 });
  return g;
}
export function pavilion(seed: number, r = 3.2, h = 5.4): Geo { // round war tent, pole still up, cloth sagging between ropes, side torn open
  const g = new Geo(), R = rng(seed), lean = (R() - 0.5) * 0.35, sag = 0.25 + R() * 0.35, tear = R() * 6.28; const S = 10, wall = 2.0;
  const f = (u: number, v: number): V3 => { const a = u * Math.PI * 2, rib = Math.pow(Math.abs(Math.sin(a * S / 2)), 0.6), col = Math.max(0, Math.cos(a - tear)) ** 2 * sag; let rr: number, y: number;
    if (v < 0.6) { const t = Math.max(0, v / 0.6); rr = mix(0.08, r, Math.pow(t, 1.25)) - rib * 0.2 * t; y = mix(h, wall, t) - rib * 0.25 * t * (1 + sag) - Math.sin(t * Math.PI) * 0.35 - col * 2.1 * t; } else { const t = (v - 0.6) / 0.4; rr = r + 0.12 * t - rib * 0.16 + 0.1 * vnoise(a * 3, v * 5 + seed); y = Math.max(-0.2, wall * (1 - t) - rib * 0.3 * (1 - t) - col * 2.1 * (1 - t)); }
    return [Math.cos(a) * rr + lean * y * 0.6, y, -Math.sin(a) * rr]; };
  g.add(sheet(f, 40, 12, { mat: SURF.canvas, thick: 0.03, wear: 0.4, cut: (u, v) => v > 0.22 && vnoise(u * 13 + seed, v * 6) > 0.42 - 0.25 * Math.max(0, Math.cos(u * 6.283 - tear)), aof: (u, v) => 0.6 + 0.4 * Math.pow(Math.abs(Math.cos(u * Math.PI * S)), 0.5) }));
  g.add(tube([[lean * 0, -0.2, 0], [lean * h * 0.6, h + 0.6, 0]], 0.07, 5, { mat: SURF.wood })); g.add(tatter(0.8, 0.5, seed, 5, 5), M([lean * h * 0.6, h + 0.6, 0])); return g;
}
/** A tall war standard with a torn banner, leaning out of the water */
export function drownedStandard(seed: number, h = 6.5): Geo { const g = new Geo(), R = rng(seed); g.add(tube([[0, -0.6, 0], [0.03, h * 0.5, 0], [0, h, 0]], 0.045, 5, { mat: SURF.wood })); g.add(blade([[h, -0.03, 0.03, 0.02], [h + 0.16, -0.08, 0.08, 0.02], [h + 0.55, -0.003, 0.003, 0.003]])); g.add(tube([[-0.75, h - 0.45, 0], [0.75, h - 0.4 + (R() - 0.5) * 0.3, 0]], 0.03, 5, { mat: SURF.wood })); g.add(tatter(1.4, 2.3 + R(), seed + 3, 14, 12, { strips: 5, mat: SURF.rag }), M([-0.7, h - 0.46, 0.03])); return g; }
void beam; void n3;
