// What the ground remembers. One map, fixed to the king's ground, that nothing smooths out until the fight begins again: every foot that stood in
// the clay, every furrow the pole ploughed. Nothing here listens to the script; it watches the feet and the wood and works from where they are.
// From the same two things come the air a blow pushes through the reeds, and the stalks that lie down for good.
import * as THREE from 'three';
import { FEET } from '../render/model.ts';
import { WEAPONS } from '../rig/skeleton.ts';
import { blow } from './wind.ts';
import type { Reeds } from './reeds.ts';
import type { Fell } from './fell.ts';

/** metres the map covers, centred on the arena */
export const SPAN = 48;
export const traceU = { uTrace: { value: null as THREE.Texture | null }, uTraceT: { value: 1 / 1024 } };
/** xy slope, z metres the fight raised (+) or pressed (-) the mud here, w how fresh it is broken */
export const GLSL_TRACE = /* glsl */`
uniform sampler2D uTrace; uniform float uTraceT;
float traceH(vec2 t){ return t.g*.030*(1.-t.r)-t.r*.082; }
/** dry 0..1: under water nothing that was thrown up stays up */
vec4 traceAt(vec2 p,float dry,vec2 gx,vec2 gy){ vec2 up=vec2(1.,dry); vec2 uv=p/${SPAN}.+.5, e=abs(uv-.5); if(max(e.x,e.y)>.497) return vec4(0.); vec2 a=textureGrad(uTrace,uv,gx,gy).rg*up; float h=traceH(a);
  vec2 g=vec2(traceH(textureGrad(uTrace,uv+vec2(uTraceT,0.),gx,gy).rg*up),traceH(textureGrad(uTrace,uv+vec2(0.,uTraceT),gx,gy).rg*up))-h; return vec4(g/(uTraceT*${SPAN}.),h,max(a.r,a.g)); }
`;

const MAX = 72, SAMPLES = 9;
interface Step { x: number; z: number; y: number; down: boolean; ok: boolean }
interface Pole { name: 'standard' | 'bossSword'; obj: THREE.Object3D | null; a: number; b: number; r: number; p: Float32Array; ok: boolean; touch: boolean; tx: number; tz: number; hit: number; swung: number; deep: number }
/** how far wood at height y above the clay's level is in it, 0..1 */
const depth = (y: number) => Math.max(0, Math.min(1, (0.13 - y) / 0.15));

export class Tread {
  private rt: THREE.WebGLRenderTarget; private scene = new THREE.Scene(); private cam = new THREE.Camera(); private seg: THREE.InstancedBufferAttribute; private shape: THREE.InstancedBufferAttribute; private geo: THREE.InstancedBufferGeometry;
  private n = 0; private wait = 0; private stage: THREE.Scene; private r: THREE.WebGLRenderer; private beds: Reeds[]; private fell: Fell; private dirty = false; private boss: THREE.Object3D | null = null;
  private feet: Step[] = [0, 1, 2, 3].map(() => ({ x: 0, z: 0, y: 0, down: false, ok: false }));
  private poles: Pole[] = (['standard', 'bossSword'] as const).map(name => ({ name, obj: null, a: WEAPONS[name].pommel ?? 0, b: WEAPONS[name].tip, r: name === 'standard' ? 0.075 : 0.055, p: new Float32Array(SAMPLES * 3), ok: false, touch: false, tx: 0, tz: 0, hit: -9, swung: -9, deep: 0 }));
  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene, size: number, beds: Reeds[], fell: Fell) {
    this.r = r; this.stage = scene; this.beds = beds; this.fell = fell;
    this.rt = new THREE.WebGLRenderTarget(size, size, { format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: size > 1024 ? 2 : 1 });
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeg', this.seg = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aShape', this.shape = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.instanceCount = 0;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec4 aSeg,aShape; varying vec2 vP; varying vec4 vS,vH; void main(){ vec2 d=aSeg.zw-aSeg.xy; float l=length(d); d=l>1e-4?d/l:vec2(1.,0.); float R=max(aShape.x,aShape.y)*2.3; vec2 p=(aSeg.xy+aSeg.zw)*.5+d*position.x*(l*.5+R)+vec2(-d.y,d.x)*position.y*R; vP=p; vS=aSeg; vH=aShape; gl_Position=vec4(p/${(SPAN / 2).toFixed(1)},0.,1.); }`,
      // clay gives where it is pressed and wells up beside it, never evenly
      fragmentShader: `varying vec2 vP; varying vec4 vS,vH; float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+1.),f.x),f.y); }
        void main(){ vec2 d=vS.zw-vS.xy; float t=clamp(dot(vP-vS.xy,d)/max(dot(d,d),1e-6),0.,1.), deep=mix(vH.z,vH.w,t)*(.72+.42*vn(vP*3.1+11.)); // no clay is equally soft everywhere
          float r=mix(vH.x,vH.y,t)*sqrt(clamp(deep*1.25,.02,1.)), k=length(vP-vS.xy-d*t)/r+(vn(vP*17.+40.)-.5)*.50+(vn(vP*43.+90.)-.5)*.24; // round wood and round heels: the shallower, the narrower
          float dug=deep*smoothstep(1.25,.25,k), rim=deep*.9*exp(-pow((k-1.42)/.34,2.))*(.20+1.3*vn(vP*7.+7.)); gl_FragColor=vec4(dug,rim,0.,1.); }` }));
    m.frustumCulled = false; this.scene.add(m); this.clear(); traceU.uTrace.value = this.rt.texture; traceU.uTraceT.value = 1 / size;
  }
  /** a new morning: the water has closed over everything */
  clear() { const old = this.r.getRenderTarget(), a = this.r.getClearAlpha(), c = this.r.getClearColor(new THREE.Color()); this.r.setClearColor(0, 0); this.r.setRenderTarget(this.rt); this.r.clear(true, false, false); this.r.setRenderTarget(old); this.r.setClearColor(c, a); this.n = 0; this.dirty = false; for (const f of this.feet) f.ok = f.down = false; for (const p of this.poles) p.ok = p.touch = false; }
  /** press a capsule from a to b into the mud, da deep at a, db deep at b, 0..1 */
  private press(ax: number, az: number, bx: number, bz: number, ra: number, rb: number, da: number, db: number) { if (this.n >= MAX) return; const o = this.n++ * 4, s = this.seg.array as Float32Array, h = this.shape.array as Float32Array; s[o] = ax; s[o + 1] = az; s[o + 2] = bx; s[o + 3] = bz; h[o] = ra; h[o + 1] = rb; h[o + 2] = da; h[o + 3] = db; }
  update(dt: number, time: number) {
    if (dt <= 0 || dt > 0.5) return; this.walk(dt, time); this.boss ??= this.stage.getObjectByName('boss') ?? null; if (this.boss) for (const p of this.poles) this.plough(p, dt, time);
    if (++this.wait < 3 || !this.n) return; this.wait = 0; this.seg.needsUpdate = this.shape.needsUpdate = true; this.geo.instanceCount = this.n; this.n = 0; const old = this.r.getRenderTarget(), auto = this.r.autoClear; this.r.autoClear = false; this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(old); this.r.autoClear = auto; this.dirty = true;
  }
  private walk(dt: number, time: number) {
    for (let i = 0; i < 4; i++) { const F = FEET[i], f = this.feet[i]; if (!F) continue; if (!F.mesh.visible || !F.mesh.parent?.visible) { f.ok = false; continue; }
      const m = F.ankle.matrixWorld.elements, big = F.r > 0.25, d = Math.hypot(m[8], m[10]) || 1, dx = m[8] / d, dz = m[10] / d, x = m[12], z = m[14], y = m[13] - F.rest, fall = (f.y - y) / dt, was = f.down, lift = y / (big ? 1.85 : 1), gone = Math.hypot(x - f.x, z - f.z);
      if (!f.ok || gone > 1.2) { f.ok = true; f.down = false; f.x = x; f.z = z; f.y = y; continue; } f.y = y; f.down = lift < (was ? 0.055 : 0.032); if (!f.down || Math.hypot(x, z) > SPAN / 2 - 1) continue;
      if (!was) { if (big && fall > 3.2) { const p = Math.min(1.35, 0.10 * fall); blow(x, z, time, p, 7 + 20 * p * p); } /* a step stays where it is, the stamp that ends a world crosses it */ } else if (gone < 0.05) continue;
      const r = F.r, hard = big ? Math.min(1, 0.72 + 0.03 * Math.max(0, fall)) : 0.36; if (was) this.press(f.x + dx * r * 0.35, f.z + dz * r * 0.35, x + dx * r * 0.35, z + dz * r * 0.35, r * 0.42, r * 0.46, hard * 0.7, hard * 0.8); // he slid
      this.press(x - dx * r * 0.42, z - dz * r * 0.42, x + dx * r * 0.98, z + dz * r * 0.98, r * 0.46, r * 0.56, hard, hard * 0.85); for (const b of this.beds) b.mow(x, z, x + dx * r, z + dz * r, r * 0.7, 0.05, Math.atan2(dz, dx), time); f.x = x; f.z = z; }
  }
  private plough(p: Pole, dt: number, time: number) {
    p.obj ??= this.boss!.getObjectByName(p.name) ?? null; let seen = !!p.obj; for (let o = p.obj; o; o = o.parent) if (!o.visible) { seen = false; break; } if (!seen) { p.ok = p.touch = false; return; }
    const m = p.obj!.matrixWorld.elements, P = p.p, L = SAMPLES - 1, ox = P[L * 3], oy = P[L * 3 + 1], oz = P[L * 3 + 2], q = Math.round(L * 0.8) * 3, qx = P[q], qz = P[q + 2]; let lo = -1, hi = -1, low = 9, li = 0;
    for (let i = 0; i <= L; i++) { const s = p.a + (p.b - p.a) * i / L, x = m[4] * s + m[12], y = m[5] * s + m[13], z = m[6] * s + m[14]; P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; if (y < low) { low = y; li = i; } if (y < 0.13) { if (lo < 0) lo = i; hi = i; } }
    if (!p.ok) { p.ok = true; return; } const go = Math.hypot(P[L * 3] - ox, P[L * 3 + 1] - oy, P[L * 3 + 2] - oz); if (go > 3.2) { p.touch = false; return; }
    const X = P[li * 3], Z = P[li * 3 + 2], down = (oy - P[L * 3 + 1]) / dt, vx = (P[q] - qx) / dt, vz = (P[q + 2] - qz) / dt, sp = Math.hypot(vx, vz), here = Math.hypot(X, Z) < SPAN / 2 - 1;
    if (lo >= 0 && here) { const deep = depth(low); for (let i = lo; i < hi; i++) { const a = depth(P[i * 3 + 1]), b = depth(P[i * 3 + 4]); if (Math.max(a, b) > 0.1) this.press(P[i * 3], P[i * 3 + 2], P[i * 3 + 3], P[i * 3 + 5], p.r, p.r, a, b); } // it lies in the mud with as much of its length as is level
      if (p.touch && Math.hypot(X - p.tx, Z - p.tz) > 0.03) this.press(p.tx, p.tz, X, Z, p.r * 1.1, p.r * 1.1, p.deep, deep); if (!p.touch) this.press(X, Z, X, Z, p.r * 1.5, p.r * 1.5, deep, deep); p.deep = deep; p.tx = X; p.tz = Z;
      if (!p.touch && down > 5 && time - p.hit > 0.4) { p.hit = time; const f = Math.min(1.5, 0.45 + 0.055 * down); blow(X, Z, time, f, 6 + 11 * f * f); } p.touch = true; } else p.touch = false;
    if (sp > 11 && P[q + 1] < 2.8 && time - p.swung > 0.55) { p.swung = time; blow(P[q], P[q + 2], time, Math.min(1.5, sp * 0.06), 7.5, vx / sp, vz / sp); } // the air goes ahead of the wood
    if (go / dt > 6) { const dir = Math.atan2(vz, vx); for (let i = 2; i < L; i += 2) this.fell.strike(P[i * 3], P[i * 3 + 2], P[i * 3 + 6], P[i * 3 + 8], Math.min(0.6, go * 0.5) + 0.1, (P[i * 3 + 1] + P[i * 3 + 7]) / 2, dir, time); }
    if (go / dt > 6 && low < 1.3) { const dir = Math.atan2(vz, vx), w = Math.min(0.5, go * 0.5) + 0.08; for (let i = 2; i < L; i += 2) { const j = Math.min(L, i + 2), h = Math.min(P[i * 3 + 1], P[j * 3 + 1]); if (h < 1.5) for (const b of this.beds) b.mow(P[i * 3], P[i * 3 + 2], P[j * 3], P[j * 3 + 2], w, Math.max(0.05, h), dir, time); } }
  }
}
