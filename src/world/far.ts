// The far country: what lies beyond the host, one thing to a side, and each with its reason.
//   toward the sun   nothing but land. The marsh goes on under the stone king's hands to the edge of the world.
//   right of it      the aqueduct. The flood came down from the north-east and went through it: the bays it broke are gone, the rest walk on.
//   behind           the road the host marched in on, on low arches. The water took it in three places. Nobody goes back.
//   left             the king's own camp, on the only dry hill. He struck it and left; the fires still smoke, because here no hour ends.
// Every side has three depths: a mud bank close behind the last ranks, the thing itself, and a line of land behind it. Each is paler than the one
// before: a piece keeps `air` of its own dark, and loses more of it with every metre. Nothing here is taller than seven degrees from the ring, so it
// never stands behind his head. A scene may move any piece: world.far.place('camp', { at: 300, r: 180 }), and world.far.reset() puts all back.
import * as THREE from 'three';
import { rng, sstep, vnoise } from './kit.ts';
import { W } from './material.ts';

export interface FarPiece {
  id: string; kind: 'land' | 'arches' | 'camp' | 'smoke';
  /** compass bearing from the middle (0 toward the sun, 90 to its right), metres from the middle */ at: number; r: number;
  /** scale; 1 = as built, in metres */ size: number; /** degrees, 0 = its face to the middle */ turn: number;
  /** 0..1, what the air leaves of its dark at the distance it stands */ air: number; on: boolean;
}
const piece = (id: string, kind: FarPiece['kind'], at: number, r: number, air: number, turn = 0, size = 1): FarPiece => ({ id, kind, at, r, size, turn, air, on: true });
export const FAR_COUNTRY: readonly FarPiece[] = [
  piece('sun-bank', 'land', 352, 104, 0.50, 8), piece('sun-land', 'land', 356, 420, 0.30),
  piece('aqueduct', 'arches', 68, 150, 0.52, -18), piece('east-bank', 'land', 93, 112, 0.56, -14), piece('east-land', 'land', 104, 470, 0.19, 6),
  piece('road', 'arches', 224, 128, 0.66, -146), piece('road-bank', 'land', 199, 108, 0.56, 10), piece('road-land', 'land', 203, 430, 0.21, -8),
  piece('camp', 'camp', 267, 215, 0.44, 4), piece('camp-smoke', 'smoke', 267, 215, 0.85), piece('camp-bank', 'land', 279, 108, 0.56, -8), piece('camp-land', 'land', 286, 480, 0.17),
];

// ── shapes, in metres, foot at y = 0, seen from +z ─────────────────────────────────────────────────────────────────────────────
class Shape {
  p: number[] = []; n: number[] = []; i: number[] = []; /** paler or darker than wet mud and stone */ c: number[] = []; tone = 1;
  v(x: number, y: number, z: number, a: number, b: number, c: number) { this.p.push(x, y, z); this.n.push(a, b, c); this.c.push(this.tone); return this.p.length / 3 - 1; }
  quad(a: number[], b: number[], c: number[], d: number[], n: number[]) { const k = this.p.length / 3; for (const q of [a, b, c, d]) this.v(q[0], q[1], q[2], n[0], n[1], n[2]); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  box(x: number, y: number, z: number, w: number, h: number, d: number, lean = 0) { const X = w / 2, Z = d / 2, s = lean * h, A = [x - X, y, z + Z], B = [x + X, y, z + Z], C = [x + X + s, y + h, z + Z], D = [x - X + s, y + h, z + Z], b = (q: number[]) => [q[0], q[1], q[2] - d]; this.quad(A, B, C, D, [0, 0, 1]); this.quad(b(B), b(A), b(D), b(C), [0, 0, -1]); this.quad(B, b(B), b(C), C, [1, 0, 0]); this.quad(b(A), A, D, b(D), [-1, 0, 0]); this.quad(D, C, b(C), b(D), [0, 1, 0]); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('tone', new THREE.BufferAttribute(new Float32Array(this.c), 1)); g.setIndex(this.i); return g; }
}
/** a line of land from its outline: [metres along, height]. rough = how far tussock and stones break the edge */
function land(line: [number, number][], rough: number, seed: number, step: number): THREE.BufferGeometry {
  const s = new Shape(), x0 = line[0][0], x1 = line[line.length - 1][0], n = Math.ceil((x1 - x0) / step);
  for (let i = 0, k = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n; while (k < line.length - 2 && line[k + 1][0] < x) k++;
    const a = line[k], b = line[k + 1], h = a[1] + (b[1] - a[1]) * sstep(0, 1, (x - a[0]) / (b[0] - a[0])), ends = Math.min(1, 8 * Math.min(i, n - i) / n);
    const y = Math.max(-0.4, h + rough * ends * (vnoise(x / step * 0.11, seed) * 1.0 + vnoise(x / step * 0.37, seed + 7) * 0.7 + Math.max(0, vnoise(x / step * 0.9, seed + 3)) * 0.8));
    const j = s.v(x, -1.5, 0.35 * h, 0, 0.3, 0.95); s.v(x, y * 0.55, 0.2 * h, 0, 0.45, 0.89); s.v(x, y, 0, 0, 0.9, 0.44); if (i) s.i.push(j - 3, j, j + 1, j - 3, j + 1, j - 2, j - 2, j + 1, j + 2, j - 2, j + 2, j - 1);
  }
  return s.build();
}
/** a row of arches walking off along +x. Each bay is told what the water left of it:
 *  1 whole, 0 gone, 0.05..0.95 the pier alone broken off at that height, 2 the arch hangs on without its keystone, from this side only */
function arches(o: { bay: number; pier: number; spring: number; top: number; deep: number; ledge: number; left: readonly number[]; seed: number; cuts: number; tone?: number }): THREE.BufferGeometry {
  const s = new Shape(), R = rng(o.seed), Z = o.deep / 2, r = (o.bay - o.pier) / 2; s.tone = o.tone ?? 1;
  const slab = (c: [number, number, number][]) => { // columns [x, low, high], front, back, under, over, ends
    for (let i = 1; i < c.length; i++) { const [xa, la, ha] = c[i - 1], [xb, lb, hb] = c[i]; if (xb - xa < 1e-6) continue; s.quad([xa, la, Z], [xb, lb, Z], [xb, hb, Z], [xa, ha, Z], [0, 0, 1]); s.quad([xb, lb, -Z], [xa, la, -Z], [xa, ha, -Z], [xb, hb, -Z], [0, 0, -1]);
      const l = Math.hypot(xb - xa, lb - la) || 1, m = Math.hypot(xb - xa, hb - ha) || 1; s.quad([xa, la, -Z], [xb, lb, -Z], [xb, lb, Z], [xa, la, Z], [(lb - la) / l, -(xb - xa) / l, 0]); s.quad([xa, ha, Z], [xb, hb, Z], [xb, hb, -Z], [xa, ha, -Z], [(ha - hb) / m, (xb - xa) / m, 0]); }
    const a = c[0], b = c[c.length - 1]; s.quad([a[0], a[1], -Z], [a[0], a[1], Z], [a[0], a[2], Z], [a[0], a[2], -Z], [-1, 0, 0]); s.quad([b[0], b[1], Z], [b[0], b[1], -Z], [b[0], b[2], -Z], [b[0], b[2], Z], [1, 0, 0]); };
  const worn = (x: number) => o.top - Math.max(0, vnoise(x * 0.21, o.seed) - 0.12) * 0.13 * o.top - 0.05 * R();
  o.left.forEach((l, i) => { const x = i * o.bay, h = o.pier / 2, next = o.left[i + 1] ?? 0;
    if (l <= 0) { if (R() < 0.7) s.box(x + (R() - 0.5) * o.bay, -0.6, (R() - 0.3) * o.bay, 1 + 1.6 * R(), 0.9 + 1.5 * R(), 1.6, R() - 0.5); return; }
    if (l < 1) { const H = l * o.spring, k = 4, c: [number, number, number][] = []; for (let j = 0; j <= k; j++) c.push([x - h + o.pier * j / k, -1.5, H * (0.80 + 0.2 * R()) + (j === 1 ? 0.6 : 0)]); slab(c); return; }
    // the pier, its ledge, and the wall it carries
    const prev = o.left[i - 1] ?? 0, openL = prev < 1 || prev === 2, openR = l === 2 || next < 1, wall = o.top - o.spring, dropL = openL ? wall * (0.30 + 0.55 * R()) : 0, dropR = openR ? wall * (0.25 + 0.60 * R()) : 0;
    { const c: [number, number, number][] = []; for (let j = 0; j <= 4; j++) { const u = j / 4; c.push([x - h + o.pier * u, -1.5, worn(x) - dropL * (1 - u) ** 1.4 - dropR * u ** 1.4 - (openL || openR ? 0.10 * wall * R() : 0)]); } slab(c); } s.box(x, o.spring - o.ledge, 0, o.pier + 2 * o.ledge, o.ledge, o.deep + 2 * o.ledge);
    const span = (a: number, b: number, bite: number, drop = 0) => { const c: [number, number, number][] = [], n = o.cuts; for (let j = 0; j <= n; j++) { const u = a + (b - a) * j / n, q = -Math.cos(u * Math.PI), X = x + h + r + q * r, lo = o.spring + Math.sqrt(Math.max(0, 1 - q * q)) * r; c.push([X, lo, Math.max(lo + 0.25 * (1 - drop / wall), worn(X) - drop - bite * (j / n) * (0.4 + 1.2 * R()))]); } slab(c); };
    if (!openR) span(0, 1, 0); else span(0, 0.07 + 0.26 * R(), wall * 0.2, dropR); // a springer that lost its other half still holds out its stump
    if (openL) { const n = 3, c: [number, number, number][] = [], reach = 0.06 + 0.24 * R(); for (let j = 0; j <= n; j++) { const u = 1 - reach * (1 - j / n), q = -Math.cos(u * Math.PI), X = x - h - r + q * r, lo = o.spring + Math.sqrt(Math.max(0, 1 - q * q)) * r; c.push([X, lo, Math.max(lo + 0.25 * (1 - dropL / wall), worn(X) - dropL - 0.2 * wall * ((n - j) / n) * (0.4 + 1.2 * R()))]); } slab(c); } });
  return s.build();
}
/** the king's camp: a hill, a broken fence of stakes along its brow, what is left of the tents, one pole that lost its colours */
function camp(step: number): THREE.BufferGeometry {
  const line: [number, number][] = [[-95, -0.6], [-66, 1.2], [-40, 5.4], [-14, 9.2], [10, 10.2], [30, 8.2], [44, 4.2], [70, 1.6], [105, -0.6]], s = new Shape(), R = rng(77), g = land(line, 0.35, 12, step);
  const y = (x: number) => { let k = 0; while (k < line.length - 2 && line[k + 1][0] < x) k++; const a = line[k], b = line[k + 1]; return a[1] + (b[1] - a[1]) * sstep(0, 1, (x - a[0]) / (b[0] - a[0])); };
  s.p.push(...(g.getAttribute('position').array as Float32Array)); s.n.push(...(g.getAttribute('normal').array as Float32Array)); s.c.push(...(g.getAttribute('tone').array as Float32Array)); s.i.push(...(g.index!.array as Uint16Array)); g.dispose();
  // what he left of his tents: [middle, half length at the foot, half length of the ridge, height left, height right, sag, shift]. One is down over its own pole
  for (const [x, w, k, hl, hr, sag, off] of [[-31, 4.4, 2.6, 2.7, 3.3, 0.8, 0.3], [-19, 5.6, 3.3, 4.6, 4.2, 1.3, -0.4], [-1.5, 8.2, 4.6, 6.4, 7.0, 1.7, 0.3], [16.5, 5.4, 3.0, 4.2, 1.7, 0.6, -0.8], [26.5, 3.8, 1.2, 1.5, 2.9, 0.2, 0.9]]) { const n = 12; s.tone = 1.3;
    for (let j = 0; j <= n; j++) { const u = j / n * 2 - 1, e = Math.max(0, (Math.abs(u) * w - k) / (w - k)), X = x + u * w + off * (1 - e), top = (hl + (hr - hl) * (u + 1) / 2) * (1 - e) ** 0.86 - sag * Math.max(0, 1 - (u * w / k) ** 2) - 0.10 * R(), b = y(x + u * w) - 0.7, a = s.v(X, b, 1.6, 0, 0.35, 0.94); s.v(X, b + 0.7 + Math.max(0, top), 0.1, 0, 0.8, 0.6); if (j) s.i.push(a - 2, a, a + 1, a - 2, a + 1, a - 1); }
    s.tone = 0.5; const dx = x + k * 0.25, b = y(dx), H = Math.min(hl, hr) * 0.72; s.quad([dx - 0.9, b, 1.5], [dx + 0.8, b, 1.5], [dx + 0.12, b + H, 0.7], [dx - 0.05, b + H, 0.7], [0, 0.2, 0.98]); s.tone = 1; } // its door, left open
  for (let x = -46; x < 50; x += 1.05 + 0.5 * R()) if (vnoise(x * 0.09, 4) > -0.22) s.box(x, y(x) - 0.6, 2.2, 0.42, 1.9 + 1.0 * R(), 0.42, (R() - 0.5) * 0.35);
  { const b = y(8.5) - 0.5; s.box(8.5, b, 0, 0.44, 11.6, 0.44, 0.17); // and one pole, leaning, a rag of his colours still on it
    const top = (q: number) => 8.5 + 0.17 * q, rag: [number, number, number][] = [[0, 11.4, 8.3], [0.9, 11.0, 8.5], [1.8, 10.2, 7.4], [2.6, 9.2, 7.6], [3.2, 8.2, 6.2], [3.7, 7.0, 6.4]]; for (let j = 1; j < rag.length; j++) { const [xa, ha, la] = rag[j - 1], [xb, hb, lb] = rag[j]; s.quad([top(la) + xa, b + la, 0], [top(lb) + xb, b + lb, 0], [top(hb) + xb, b + hb, 0], [top(ha) + xa, b + ha, 0], [0, 0.3, 0.95]); } } return s.build();
}
const BANKS: Record<string, [[number, number][], number, number]> = { // outline, roughness, seed
  'sun-bank': [[[-62, -0.6], [-44, 1.0], [-22, 1.9], [-6, 0.9], [4, -0.3], [16, -0.4], [28, 1.0], [46, 1.5], [66, -0.6]], 0.42, 3],
  'sun-land': [[[-330, -1], [-250, 7], [-170, 10], [-95, 8.4], [-40, 5.2], [40, 3.4], [120, 6.2], [190, 5.0], [270, -1]], 0.55, 5],
  'east-bank': [[[-52, -0.6], [-34, 1.6], [-20, 2.7], [-4, 1.7], [8, 0.4], [20, -0.5], [34, 0.7], [58, -0.6]], 0.46, 8],
  'east-land': [[[-360, -1], [-270, 9], [-190, 13], [-120, 20], [-60, 23], [-10, 15], [70, 9], [180, 12], [260, 7], [340, -1]], 0.8, 9],
  'road-bank': [[[-56, -0.6], [-30, 1.1], [-10, 2.2], [6, 1.2], [22, -0.4], [40, 1.3], [58, -0.6]], 0.44, 11],
  'road-land': [[[-300, -1], [-220, 6], [-130, 10], [-60, 19], [-14, 26], [18, 24], [60, 13], [130, 8.5], [230, 5], [320, -1]], 0.8, 13],
  'camp-bank': [[[-50, -0.6], [-28, 1.9], [-14, 1.1], [0, -0.4], [18, 0.8], [36, 2.0], [54, -0.6]], 0.44, 15],
  'camp-land': [[[-400, -1], [-280, 7], [-180, 9], [-60, 8], [40, 13], [130, 21], [190, 17], [260, 8], [380, -1]], 0.8, 17],
};
function shape(p: FarPiece, fine: boolean): THREE.BufferGeometry {
  if (p.kind === 'camp') return camp(fine ? 1.2 : 2.4);
  if (p.id === 'road') return arches({ bay: 11, pier: 2.7, spring: 3.7, top: 8.8, deep: 6, ledge: 0.3, tone: 0.42, seed: 31, cuts: fine ? 10 : 6, left: [1, 1, 1, 2, 0, 0.7, 0, 1, 1, 1, 2, 0, 0, 0.5, 1, 1, 1, 1, 2, 0, 0.8, 1, 1, 1] });
  if (p.kind === 'arches') return arches({ bay: 11, pier: 3.0, spring: 12.6, top: 19.4, deep: 3.4, ledge: 0.42, seed: 21, cuts: fine ? 12 : 7, left: [0.35, 0.9, 1, 1, 1, 1, 2, 0.7, 0, 0, 0.25, 0, 0.8, 1, 1, 1, 2, 1, 1, 0.6, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
  const [line, rough, seed] = BANKS[p.id], wide = line[line.length - 1][0] - line[0][0]; return land(line, rough, seed, wide / (fine ? 260 : 130));
}

// ── how it is seen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Only two things reach the eye from out there: how much of the dark is left, and the sky it stands in front of. So it is mixed into the very
// sky behind it and can never be a hard cut-out. Its foot goes under in the mist that lies on the water.
const material = (air: { value: number }, r: { value: number }) => new THREE.ShaderMaterial({ uniforms: { uAir: air, uR: r },
  vertexShader: `varying vec3 vW; attribute float tone; varying mediump vec3 vN; varying mediump float vT; void main(){ vT=tone; vec4 p=modelMatrix*vec4(position,1.); vW=p.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*p; }`,
  fragmentShader: `uniform float uAir,uR; uniform vec3 unkLight; varying vec3 vW; varying mediump vec3 vN; varying mediump float vT;\n#include <unk_sky>\n#include <unk_fill>
    void main(){ vec3 d=vW-cameraPosition; float t=length(d); d/=t; vec3 n=normalize(vN); vec3 gold=unkSolar;
      vec3 lit=vT*vec3(.150,.140,.128)*(unkIrradiance(n)*.60+gold*max(0.,dot(unkLight,n))*.62);
      float keep=uAir*exp(-max(t-uR,0.)*.0032)*(1.-.82*exp(-max(vW.y,0.)*max(.20,70./t)));
      gl_FragColor=vec4(mix(unkSkyR(vec3(d.x,max(d.y,.0),d.z)),lit,keep),1.); }` });
/** three fires, one wind: each column rises, bends over and is gone before it is tall */
const smoke = (air: { value: number }) => { const N = 14, p: number[] = [], ix: number[] = []; for (let k = 0; k < 3; k++) for (let i = 0; i <= N; i++) for (const s of [-1, 1]) p.push(s, i / N, k); for (let k = 0; k < 3; k++) for (let i = 0; i < N; i++) { const a = (k * (N + 1) + i) * 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uAir: air, uNoise: W.uNoise, uWind: W.uWind }, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `uniform float unkTime,uWind; varying vec3 vP; varying float vZ; varying mediump vec3 vU;
      void main(){ float k=position.z,y=position.y; vec3 foot=vec3(k<.5?-15.:k<1.5?1.5:17.,k<.5?9.4:k<1.5?10.4:9.,-3.); vec3 o=(modelMatrix*vec4(foot,1.)).xyz; float S=length(modelMatrix[1].xyz), tall=(k<.5?11.:k<1.5?23.:7.)*S;
        float t=unkTime*.05; vec3 c=o+vec3(0.,tall*(1.-exp(-1.7*y))*1.22,0.)+vec3(.864,0.,.503)*(y*y*(20.+9.*uWind)+sin(y*7.-t*9.+k*2.)*.9*y)*S; vec3 f=normalize(vec3(cameraPosition.x-c.x,0.,cameraPosition.z-c.z)); vec3 r=vec3(f.z,0.,-f.x); float w=(.55+y*5.2+y*y*3.)*S;
        vP=c+(r*.8+vec3(0.,.6,0.)*y)*position.x*w; vU=vec3(position.x,y,k); vec4 v=viewMatrix*vec4(vP,1.); vZ=-v.z; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `uniform float unkTime,uAir; uniform sampler2D uNoise; varying vec3 vP; varying float vZ; varying mediump vec3 vU;\n#include <unk_sky>\n#include <unk_depth>
      void main(){ float y=vU.y; vec2 q=vec2(vU.x*(.10+.16*y)+vU.z*.37,y*.95-unkTime*.012); float n=texture2D(uNoise,q).r*.62+texture2D(uNoise,q*2.7+.3).g*.45; float e=1.-vU.x*vU.x; float a=e*smoothstep(.22,.74,n+.30*(1.-y))*smoothstep(0.,.05,y)*pow(1.-y,1.3)*uAir*(vU.z<.5?.45:vU.z<1.5?1.:.22); a*=smoothstep(-6.,4.,unkSceneZ(gl_FragCoord.xy)-vZ); if(a<.003) discard;
        vec3 d=normalize(vP-cameraPosition); gl_FragColor=vec4(unkSkyR(vec3(d.x,max(d.y,0.),d.z))*.52*a,a); }` })); };

export class FarCountry {
  /** the solid pieces, and the smoke, which belongs to the layer of mist and fire */
  readonly root = new THREE.Group(); readonly haze = new THREE.Group(); readonly pieces: FarPiece[] = FAR_COUNTRY.map(p => ({ ...p }));
  private own: { mesh: THREE.Mesh; air: { value: number }; r: { value: number } }[] = [];
  constructor(fine: boolean) { this.root.name = 'far-country'; this.haze.name = 'far-smoke';
    for (const p of this.pieces) { const air = { value: p.air }, r = { value: p.r }, mesh = p.kind === 'smoke' ? smoke(air) : new THREE.Mesh(shape(p, fine), material(air, r)); mesh.name = 'far-' + p.id; mesh.matrixAutoUpdate = false; mesh.frustumCulled = p.kind !== 'smoke'; if (p.kind === 'smoke') { mesh.renderOrder = 4; this.haze.add(mesh); } else { mesh.layers.enable(1); this.root.add(mesh); } this.own.push({ mesh, air, r }); this.lay(this.own.length - 1); } }
  private lay(i: number) { const p = this.pieces[i], o = this.own[i], a = p.at / 180 * Math.PI, m = o.mesh; m.position.set(Math.sin(a) * p.r, 0, -Math.cos(a) * p.r); m.rotation.y = -a - p.turn / 180 * Math.PI; m.scale.setScalar(p.size); m.updateMatrix(); m.matrixWorldNeedsUpdate = true; m.visible = p.on; o.air.value = p.air; o.r.value = p.r; }
  /** move, turn, scale, thin out or hide one piece. May be called every frame */
  place(id: string, change: Partial<Omit<FarPiece, 'id' | 'kind'>>) { const i = this.pieces.findIndex(p => p.id === id); if (i < 0) return; Object.assign(this.pieces[i], change); this.lay(i); }
  /** as it lies in the fight */
  reset() { for (let i = 0; i < this.pieces.length; i++) { Object.assign(this.pieces[i], FAR_COUNTRY[i]); this.lay(i); } }
}
