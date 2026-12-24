// Allocation-free vector/quaternion helpers. Everything is a Float64Array: v = [x,y,z], q = [x,y,z,w].
export type F = Float64Array;
export const vec = (x = 0, y = 0, z = 0): F => Float64Array.of(x, y, z);
export const quat = (): F => Float64Array.of(0, 0, 0, 1);
export const DEG = Math.PI / 180;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const set3 = (o: F, x: number, y: number, z: number) => { o[0] = x; o[1] = y; o[2] = z; return o; };
export const copy = (o: F, a: F) => { for (let i = 0; i < a.length; i++) o[i] = a[i]; return o; };
export const add = (o: F, a: F, b: F) => set3(o, a[0] + b[0], a[1] + b[1], a[2] + b[2]);
export const sub = (o: F, a: F, b: F) => set3(o, a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const mad = (o: F, a: F, b: F, s: number) => set3(o, a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s);
export const dot = (a: F, b: F) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Keep the scaled sum used by Math.hypot without boxing every scalar at
// a variadic call site. Rig coordinates are finite. Correct the rounding
// of the first addition before accumulating the third component.
export function hypot2(x: number, y: number) {
  const m = Math.max(Math.abs(x), Math.abs(y));
  if (!m || m === Infinity) return m;
  x /= m; y /= m;
  return Math.sqrt(x * x + y * y) * m;
}
export function hypot3(x: number, y: number, z: number) {
  const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (!m || m === Infinity) return m;
  x /= m; y /= m; z /= m;
  const a = x * x, b = y * y, sum = a + b;
  return Math.sqrt(sum + (z * z - ((sum - a) - b))) * m;
}
// Quaternion normalization uses the same compensated sum with one
// more term. The components are already in a single pose buffer.
export function quatLength(p: F, at: number) {
  const m = Math.max(Math.abs(p[at]), Math.abs(p[at+1]), Math.abs(p[at+2]), Math.abs(p[at+3]));
  if (!m || m === Infinity) return m;
  const x = p[at] / m, y = p[at+1] / m, z = p[at+2] / m, w = p[at+3] / m;
  const a = x*x, b = y*y, ab = a + b;
  const c = z*z - ((ab - a) - b), abc = ab + c;
  return Math.sqrt(abc + (w*w - ((abc - ab) - c))) * m;
}
export const len = (a: F) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const cross = (o: F, a: F, b: F) => set3(o, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
export const norm = (o: F, a: F) => { const l = len(a) || 1; return set3(o, a[0] / l, a[1] / l, a[2] / l); };
/** a minus its component along unit n, normalised; falls back to f when degenerate */
export const perp = (o: F, a: F, n: F, f: F) => {
  let d = dot(a, n); set3(o, a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d);
  if (len(o) < 1e-5) { d = dot(f, n); set3(o, f[0] - n[0] * d, f[1] - n[1] * d, f[2] - n[2] * d); }
  return norm(o, o);
};
export const qmul = (o: F, a: F, b: F) => {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  o[0] = aw * bx + ax * bw + ay * bz - az * by; o[1] = aw * by - ax * bz + ay * bw + az * bx;
  o[2] = aw * bz + ax * by - ay * bx + az * bw; o[3] = aw * bw - ax * bx - ay * by - az * bz; return o;
};
export const qconj = (o: F, a: F) => { o[0] = -a[0]; o[1] = -a[1]; o[2] = -a[2]; o[3] = a[3]; return o; };
export const qnorm = (o: F, a: F) => { const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2] + a[3] * a[3]) || 1; o[0] = a[0] / l; o[1] = a[1] / l; o[2] = a[2] / l; o[3] = a[3] / l; return o; };
export const qrot = (o: F, q: F, v: F) => {
  const x = v[0], y = v[1], z = v[2], qx = q[0], qy = q[1], qz = q[2], w = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return set3(o, x + w * tx + qy * tz - qz * ty, y + w * ty + qz * tx - qx * tz, z + w * tz + qx * ty - qy * tx);
};
export const qaxis = (o: F, ax: F, ang: number) => { const s = Math.sin(ang / 2); o[0] = ax[0] * s; o[1] = ax[1] * s; o[2] = ax[2] * s; o[3] = Math.cos(ang / 2); return o; };
/** shortest-path normalised lerp; fine for the small steps we use it for */
export const qlerp = (o: F, a: F, b: F, t: number) => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -t : t, r = 1 - t;
  o[0] = a[0] * r + b[0] * s; o[1] = a[1] * r + b[1] * s; o[2] = a[2] * r + b[2] * s; o[3] = a[3] * r + b[3] * s; return qnorm(o, o);
};
/** yaw (about Y, + = to the character's left), pitch (about X, + = forward), roll (about Z, + = left side up). Radians. */
export const qypr = (o: F, y: number, p: number, r: number) => {
  const cy = Math.cos(y / 2), sy = Math.sin(y / 2), cp = Math.cos(p / 2), sp = Math.sin(p / 2), cr = Math.cos(r / 2), sr = Math.sin(r / 2);
  o[0] = cy * sp * cr + sy * cp * sr; o[1] = sy * cp * cr - cy * sp * sr; o[2] = cy * cp * sr - sy * sp * cr; o[3] = cy * cp * cr + sy * sp * sr; return o;
};
/** rotation whose columns are the orthonormal axes x, y, z */
export const qbasis = (o: F, x: F, y: F, z: F) => {
  const a = x[0], b = y[1], c = z[2], t = a + b + c;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; o[3] = s / 4; o[0] = (y[2] - z[1]) / s; o[1] = (z[0] - x[2]) / s; o[2] = (x[1] - y[0]) / s; }
  else if (a > b && a > c) { const s = Math.sqrt(1 + a - b - c) * 2; o[3] = (y[2] - z[1]) / s; o[0] = s / 4; o[1] = (y[0] + x[1]) / s; o[2] = (z[0] + x[2]) / s; }
  else if (b > c) { const s = Math.sqrt(1 + b - a - c) * 2; o[3] = (z[0] - x[2]) / s; o[0] = (y[0] + x[1]) / s; o[1] = s / 4; o[2] = (z[1] + y[2]) / s; }
  else { const s = Math.sqrt(1 + c - a - b) * 2; o[3] = (x[1] - y[0]) / s; o[0] = (z[0] + x[2]) / s; o[1] = (z[1] + y[2]) / s; o[2] = s / 4; }
  return qnorm(o, o);
};
const _x = vec(), _y = vec(), _z = vec(), UPZ = vec(0, 0.3, 1);
/** orientation of a weapon whose +Y points along `tip` and whose +Z (cutting edge) leans toward `edge` */
export const qweapon = (o: F, tip: F, edge: F) => { norm(_y, tip); perp(_z, edge, _y, UPZ); cross(_x, _y, _z); return qbasis(o, _x, _y, _z); };
