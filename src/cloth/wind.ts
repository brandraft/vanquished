// Gusty wind for cloth. Gusts roll across the field from the left of the sun, in the same direction as the reeds move.
const N = 1024, M = N - 1;
/** smooth periodic noise, -1..1, one lap = N entries, 8 entries per feature */
export const NOISE = new Float64Array(N + 1);
{ let s = 911; const R = () => (s = (s * 48271) % 2147483647) / 1073741823.5 - 1, k = Array.from({ length: N / 8 }, R);
  for (let i = 0; i <= N; i++) { const x = (i % N) / 8, a = Math.floor(x), f = x - a, h = f * f * f * (f * (f * 6 - 15) + 10); NOISE[i] = k[a] + (k[(a + 1) % k.length] - k[a]) * h; } }
export const noise1 = (x: number) => { x *= 8; const i = Math.floor(x), f = x - i; return NOISE[i & M] * (1 - f) + NOISE[(i & M) + 1] * f; };

export interface Wind {
  /** mean direction (unit, xz) and the world's wind level: 1 calm vigil, 1.25 phase one, 2.1 phase two */
  dx: number; dz: number; level: number;
  /** seconds, advanced by update() */
  t: number;
  /** current free-stream velocity in m/s at the origin, gusts included */
  x: number; y: number; z: number;
  /** strength of small eddies, m/s */
  eddy: number;
}
export type WindX = Wind & { update(dt: number): void };
export function createWind(level = 1): WindX {
  const w: WindX = { dx: 0.8645, dz: 0.5026, level, t: 0, x: 0, y: 0, z: 0, eddy: 0,
    update(dt) {
      const t = w.t += dt, g = 0.5 + 0.5 * noise1(t * 0.23), g2 = noise1(t * 0.71 + 40), sw = 0.42 * noise1(t * 0.17 + 80) + 0.16 * noise1(t * 0.6 + 11);
      const s = w.level * (1.0 + 2.9 * g * g + 0.75 * g2 * g), c = Math.cos(sw), n = Math.sin(sw);
      w.x = (w.dx * c - w.dz * n) * s; w.z = (w.dx * n + w.dz * c) * s; w.y = 0.12 * s * noise1(t * 0.4 + 23); w.eddy = 0.35 + s * 0.55;
    } };
  w.update(0); return w;
}
