// The ground is shaped once, on the GPU, while loading: peat shelves, ruts, prints and the mud pushed up by everything that was
// ever driven into it or fell on it, all in one height map of the walkable marsh. Two tiling close-up textures (mud, litter) go with it.
import * as THREE from 'three';
import { LAYOUT } from '../core/types.ts';
import { LIGHT_DIR, Pass } from '../render/shared.ts';
import { pathSD, walkSD } from './collide.ts';
import { shore } from './field.ts';
import { clamp, fbm, mix, sstep } from './kit.ts';

export const WATER = 0.045;
/** box covered by the fine map: x0, z0, width, depth (metres) */
export const GBOX = { x0: -27, z0: -27, w: 54, d: 106 };
/** Broad height in metres: islands and pools. Within +-0.075 where the player walks, hummocks and channels outside. */
export function groundH(x: number, z: number): number {
  const sd = walkSD(x, z), out = sstep(0.2, 5, sd), r = Math.hypot(x, z), pd = pathSD(x, z);
  const big = fbm(x * 0.115 + 3.1, z * 0.115 - 1.7, 3), med = fbm(x * 0.42 + 11, z * 0.42 + 5, 3);
  let h = 0.036 + big * 0.15 + med * 0.055;
  h += 0.018 * sstep(17, 23.5, r) * (r < 30 ? 1 : 0) - 0.03 * sstep(13, 3, r); // shallow bowl around the bearer
  if (pd < 1) h = mix(h, 0.088 + big * 0.06 + med * 0.09, sstep(1.5, -0.5, pd) * sstep(24, 30, z)); // the road was the highest ground there was
  h = clamp(h, -0.075, 0.115);
  if (out > 0) { const far = sstep(38, 75, r) * sstep(3, 16, sd); const hum = fbm(x * 0.07 - 8, z * 0.07 + 2, 4), bank = sstep(0.2, 1.6, sd) * sstep(7, 2.5, sd) * (0.05 + 0.2 * Math.max(0, big + 0.25)); h = mix(h, mix(0.05 + hum * 0.62 + med * 0.12, -0.05 + hum * 0.55, far) + bank, out); }
  h = shore(x, z, h, out, WATER); // the banks men trod and the gutters the flood cut
  if (z > 58 && z < 67) { const W = LAYOUT.weapons, cx = (W[0].x + W[2].x) / 2 + 0.75, d = Math.hypot(Math.max(0, Math.abs(x - cx) - (W[2].x - W[0].x) / 2 - 1.1), Math.max(0, Math.abs(z - W[1].z + 0.75) - 1.35)); h = mix(Math.max(h, 0.112 + med * 0.05), h, sstep(0, 1.3, d)); } // they chose a dry rise for the dead
  { const d = Math.hypot(x - LAYOUT.fire.x, z - LAYOUT.fire.z); if (d < 3) h = mix(Math.max(h, 0.100 + med * 0.04), h, sstep(1.4, 3, d)); }
  return Math.max(h, -0.35);
}

// ── the same surface, for shaders
export const FAR = { x0: -75, z0: -75, size: 150, n: 200 };
export const groundU = { uH: { value: null as THREE.Texture | null }, uS: { value: null as THREE.Texture | null }, uFarH: { value: null as THREE.Texture | null }, uMud: { value: null as THREE.Texture | null }, uLit: { value: null as THREE.Texture | null }, uFireP: { value: new THREE.Vector3(LAYOUT.fire.x, 0.5, LAYOUT.fire.z) } };
export const F = (x: number) => x.toFixed(4);
/** height of the marsh at world xz, metres. Needs uH, uFarH, uNoise */
export const GLSL_HEIGHT = /* glsl */`
#ifndef GROUND_H
#define GROUND_H
uniform highp sampler2D uH; uniform sampler2D uFarH;
vec2 gUv(vec2 p){ return (p-vec2(${F(GBOX.x0)},${F(GBOX.z0)}))/vec2(${F(GBOX.w)},${F(GBOX.d)}); }
float gIn(vec2 p){ vec2 e=abs(gUv(p)-.5)*2.; return 1.-smoothstep(.93,.985,max(e.x,e.y)); }
float gFar(vec2 p){ vec2 uv=(p-vec2(${F(FAR.x0)}))/${F(FAR.size)}; float h=textureLod(uFarH,uv,0.).r; vec2 e=abs(uv-.5)*2.; float k=smoothstep(.78,.99,max(e.x,e.y)); if(k>0.){ float q=textureLod(uNoise,p*.0021,0.).r+textureLod(uNoise,p*.0093+.3,0.).r*.5; h=mix(h,(q-.86)*.7,k); } return h; }
float gLod(vec2 p,float l){ float k=gIn(p); if(k<=0.) return gFar(p); float h=textureLod(uH,gUv(p),l).r; return k>=1.?h:mix(gFar(p),h,k); }
#endif
`;


// ── what presses into the ground ──────────────────────────────────────────────────────────────────────────────────────
/** 0 planted shaft, 1 thing lying in the mud, 2 tussock, 3 flat trampled ring */
export type Heap = 0 | 1 | 2 | 3 | /** a filled grave */ 4;
/** 0 boot, 1 hoof, 2 drag/scrape */
export type Print = 0 | 1 | 2;
const VERT = /* glsl */`attribute vec4 a; attribute vec4 b; uniform vec4 uBox; varying vec2 q; varying vec4 vB; varying vec2 vR; varying vec2 vW;
void main(){ float c=cos(b.x),s=sin(b.x); q=position.xy; vec2 l=position.xy*a.zw; vec2 w=a.xy+vec2(c*l.x-s*l.y,s*l.x+c*l.y); vB=b; vR=a.zw; vW=w; gl_Position=vec4(((w-uBox.xy)/uBox.zw)*2.-1.,0.,1.); }`;
const quads = (list: Float32Array, frag: string, blending: Partial<THREE.ShaderMaterialParameters>) => {
  const g = new THREE.InstancedBufferGeometry(), n = list.length / 8, buf = new THREE.InstancedInterleavedBuffer(list, 8);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('a', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('b', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: '#include <unk_noise>\nvarying vec2 q; varying vec4 vB; varying vec2 vR; varying vec2 vW;\n' + frag, uniforms: { uBox: { value: BOX } }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...blending })); m.frustumCulled = false; return m;
};
const BOX = new THREE.Vector4(GBOX.x0, GBOX.z0, GBOX.w, GBOX.d);
const RUTVERT = /* glsl */`attribute vec4 a; uniform vec4 uBox; varying vec4 vA; varying vec2 vW; void main(){ vA=a; vW=position.xy; gl_Position=vec4(((position.xy-uBox.xy)/uBox.zw)*2.-1.,0.,1.); }`;

const SHAPE = /* glsl */`
float tri(float x){ return abs(fract(x)-.5)*2.; }
/** steps with a steep, ragged riser: turf over cut peat */
float shelf(float s,float st,float wd){ float k=s/st,i=floor(k),f=k-i; return (i+smoothstep(.5-wd,.5+wd,f)+.16*(f-.5))*st; }
vec3 cells(vec2 p){ vec2 i=floor(p); float a=9.,b=9.,id=0.; for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){ vec2 c=i+vec2(x,y); vec2 o=c+.12+.76*unkH22(c)-p; float d=dot(o,o); if(d<a){ b=a; a=d; id=unkH2(c+7.7); } else if(d<b) b=d; } return vec3(sqrt(a),sqrt(b),id); }
`;
export interface Soil {
  base: Uint16Array<ArrayBuffer>; heaps: Float32Array; prints: Float32Array;
  p: Float32Array; a: Float32Array; i: Uint32Array;
}
export class GroundBake {
  private r: THREE.WebGLRenderer; private heaps: number[] = []; private prints: number[] = []; private strips: { p: number[]; a: number[]; i: number[] } = { p: [], a: [], i: [] };
  private base: Pass; private lo: THREE.DataTexture; private cpu!: Float32Array; private saved?: Soil; private cw = 432; private ch = 848; private W: number; private hw: number;
  height!: THREE.Texture; shape!: THREE.Texture;
  /** width in texels of the slope map and of the height map */
  constructor(r: THREE.WebGLRenderer, width = 3072, hw = 2048, saved?: Soil) {
    this.r = r; this.W = width; this.hw = hw;
    // broad shapes and distance to the walkable space, from the same functions the game uses
    const n = 220, m = 404, d = saved?.base ?? new Uint16Array(n * m * 4), hf = THREE.DataUtils.toHalfFloat; if (!saved) for (let j = 0, k = 0; j < m; j++) for (let i = 0; i < n; i++, k += 4) { const x = GBOX.x0 + (i + 0.5) / n * GBOX.w, z = GBOX.z0 + (j + 0.5) / m * GBOX.d; d[k] = hf(groundH(x, z)); d[k + 1] = hf(clamp(walkSD(x, z), -6, 12)); d[k + 2] = hf(clamp(pathSD(x, z), -6, 12)); }
    this.lo = new THREE.DataTexture(d, n, m, THREE.RGBAFormat, THREE.HalfFloatType); this.lo.magFilter = this.lo.minFilter = THREE.LinearFilter; this.lo.needsUpdate = true;
    const p = this.base = new Pass(/* glsl */`#include <unk_noise>
      uniform sampler2D uLo; uniform vec4 uBox,uAll; ${SHAPE}
      vec4 cubic(vec2 uv){ vec2 s=vec2(${n}.,${m}.); vec2 p=uv*s-.5,i=floor(p),f=p-i; f=f*f*(3.-2.*f); return texture2D(uLo,(i+f+.5)/s); }
      void main(){ vec2 p=uBox.xy+vUv*uBox.zw; vec4 L=cubic((p-uAll.xy)/uAll.zw); float sd=L.g; vec2 w=vec2(unkFbm2(p*.8),unkFbm2(p*.8+31.))-.5;
        float n1=unkFbm2(p*.62+w*1.1+5.)-.5, n2=unkFbm2(p*2.7+w*2.)-.5, n3=unkFbm2(p*8.3)-.5;
        // where men walked: low worn shelves, three centimetres a step
        float s=L.r+n1*.085+n2*.020; float in_=shelf(s,.030,.10+.22*unkN2(p*1.3+9.)); float beach=smoothstep(.34,.54,unkN2(p*.31+w*.6+7.)+n2*.25); in_=mix(s,in_,.86*(1.-.85*beach)); // some shores are cut, some simply go under
       
        // off the road the peat still stands as it was cut and slumped: a hand high, undercut, lobed
        float so=L.r+n1*.13+n2*.035; float ou=shelf(so,.115,.07+.10*unkN2(p*.9+3.)); float slump=smoothstep(.35,.75,unkN2(p*.7+40.)); ou=mix(mix(ou,so,.12),so-.015,slump*.55);
        float k=smoothstep(.0,1.3,sd+n2*.8); float h=mix(clamp(in_,-.085,.108),ou,k);
        { // the shore: turf ends in a broken riser, the foot of it has slid into the shallows in lumps
          float e=h-${WATER}, j=n2*.030+n3*.022; float lip=smoothstep(-.004,.010,e+j)-.5; float hold=smoothstep(.30,.70,unkN2(p*.75+17.)); float ex=exp(-pow(e/.032,2.));
          h+=lip*ex*mix(.002,.030,hold*hold)*(1.-beach); h-=e*.60*beach*exp(-pow(e/.040,2.)); h+=(n2*.022+n3*.016)*beach*exp(-pow(e/.03,2.)); vec3 pit=cells(p*1.9+w*2.2+11.); h-=smoothstep(.40,.08,pit.x+n3*.5+n2*.4)*step(.66,pit.z)*.042*smoothstep(.0,.012,e)*(1.-smoothstep(.030,.052,e)); // standing water left behind
           { float u=-e+n3*.016+n2*.012; float st=.024+.010*unkN2(p*.6+23.); float q=u/st, f=fract(q); float tr=-(floor(q)+smoothstep(.55,.98,f))*st; h=mix(h,${WATER}+tr,smoothstep(.004,.016,u)*(1.-smoothstep(.085,.11,u))*.62*(1.-.7*beach)); } // the bank goes down in old cuts, not in one step
           vec3 b=cells(p*vec2(3.1,4.3)+w*3.5+3.); float zone=smoothstep(-.050,-.026,e)*(1.-smoothstep(-.012,.004,e))*smoothstep(.52,.66,unkN2(p*.9+61.)); h+=zone*step(.45,b.z)*(1.-smoothstep(.10,.50,b.x+n3*.9+n2*.5))*(.022+.030*b.z+n3*.05); }
        float up=smoothstep(.030,.075,h); vec3 c=cells(p*5.3+w*2.), c2=cells(p*13.+w*3.);
        h+=(1.-smoothstep(.0,.42,c.x))*.0085*step(.62,c.z)*(.35+.65*up); h+=(1.-smoothstep(.0,.45,c2.x))*.0040*step(.5,c2.z); // clods
        h+=n3*.0075+(unkFbm2(p*21.)-.5)*.0030; h-=smoothstep(.10,.0,c.y-c.x)*.0040*smoothstep(.055,.08,h)*step(.55,unkN2(p*1.9));   // drying cracks on the highest treads
        gl_FragColor=vec4(h,0.,0.,1.); }`, { uLo: { value: this.lo }, uBox: { value: BOX.clone() }, uAll: { value: BOX } });
    if (saved) { this.saved = saved; return; }
    const keep = r.getRenderTarget();
    // a coarse copy comes back so that things can be set down on the real surface
    const small = this.rt(this.cw, this.ch, THREE.FloatType); p.run(r, small);
    const px = new Float32Array(this.cw * this.ch * 4); r.readRenderTargetPixels(small, 0, 0, this.cw, this.ch, px); this.cpu = new Float32Array(this.cw * this.ch); for (let i = 0; i < this.cpu.length; i++) this.cpu[i] = px[i * 4]; small.dispose(); r.setRenderTarget(keep);
  }
  private rt(w: number, h: number, type: THREE.TextureDataType, format: THREE.PixelFormat = THREE.RGBAFormat, mip = false) { return new THREE.WebGLRenderTarget(w, h, { type, format, depthBuffer: false, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: mip }); }
  snapshot(): Soil {
    return { base: this.lo.image.data as Uint16Array<ArrayBuffer>, heaps: Float32Array.from(this.heaps),
      prints: Float32Array.from(this.prints), p: Float32Array.from(this.strips.p),
      a: Float32Array.from(this.strips.a), i: Uint32Array.from(this.strips.i) };
  }
  /** real surface height before anything was planted */
  at(x: number, z: number) { const u = (x - GBOX.x0) / GBOX.w * this.cw - 0.5, v = (z - GBOX.z0) / GBOX.d * this.ch - 0.5; if (u < 0 || v < 0 || u >= this.cw - 1 || v >= this.ch - 1) return groundH(x, z); const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * this.cw + i, c = this.cpu; return (c[k] * (1 - a) + c[k + 1] * a) * (1 - b) + (c[k + this.cw] * (1 - a) + c[k + this.cw + 1] * a) * b; }
  /** mud heaped against something. rx, rz half sizes of the mark in metres, yaw turns local x to world, h height in metres, lean 0..1 opens the hole behind */
  heap(kind: Heap, x: number, z: number, rx: number, rz: number, yaw: number, h: number, lean = 0) { if (x < GBOX.x0 || z < GBOX.z0 || x > GBOX.x0 + GBOX.w || z > GBOX.z0 + GBOX.d) return; this.heaps.push(x, z, rx, rz, yaw, kind, h, lean); }
  print(kind: Print, x: number, z: number, yaw: number, depth: number, s = 1, flip = 1) { const r = kind === 1 ? 0.115 : kind === 2 ? 0.4 : 0.2; this.prints.push(x, z, r * s * flip, r * s, yaw, kind, depth, (x * 7.13 + z * 3.7) % 1); }
  /** a long mark along points. half width (m), kind 0 wheel rut, 1 trodden channel, 2 rill, 3 a cut pit, 4 where a loaded wheel was dragged through wet ground: broad, shallow, its edges trodden in since */
  strip(pts: [number, number][], half: number, kind: number, depth: number, seed: number) {
    const { p, a, i } = this.strips; let len = 0; const b = p.length / 3; pts.forEach(([x, z], k) => { const q = pts[Math.min(pts.length - 1, k + 1)], o = pts[Math.max(0, k - 1)], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1; if (k) len += Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]); for (const s of [-1, 1]) { p.push(x - dz / l * half * s, z + dx / l * half * s, 0); a.push(s * half, len + seed * 31, kind, depth * (kind === 3 ? 1 : sstep(0, 1.2, len) * sstep(0, 3, pts.length - 1 - k))); } if (k) { const n = b + k * 2; i.push(n - 2, n - 1, n + 1, n - 2, n + 1, n); } });
  }
  /** press everything in, then derive slope, self-shadow and occlusion */
  finish() {
    const {heaps, prints: bootprints, p, a, i} = this.saved ?? this.snapshot();
    const r = this.r, keep = r.getRenderTarget(), cam = new THREE.Camera(), sc = new THREE.Scene(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0, 0);
    const TILES = 4, H = Math.round(this.W * GBOX.d / GBOX.w / 16) * 16, th = H / TILES, A = this.rt(this.W, th, THREE.HalfFloatType), B = this.rt(this.W, th, THREE.HalfFloatType), C = this.rt(this.W, th, THREE.HalfFloatType, THREE.RedFormat), full = this.rt(this.W, H, THREE.HalfFloatType, THREE.RGFormat), all = BOX.clone();
    // heaps: r height, g hole, b churned mud, a sodden / silted
    const hp = quads(heaps, /* glsl */`${SHAPE}
        void main(){ float kind=vB.y,H=vB.z,ln=vB.w; vec2 m=q*vR; float an=atan(m.y,m.x); float wob=unkN2(vW*9.)*.5+unkN2(vW*23.)*.25+unkN2(vW*4.1+7.)*.45-.6; vec4 o=vec4(0.);
        if(kind<.5){ // shaft: mud squeezed up on the side it leans to, a slot torn open behind it
          float r=length(m*vec2(1.,1.+.25*ln)); float R=vR.x; float d=r/R+wob*.35; float side=.5+.5*cos(an); float ring=exp(-pow((r-.055)/(.045+.035*side),2.)); float skirt=1.-smoothstep(.15,.95,d);
          o.r=H*(ring*(.45+.75*side*ln+.35*wob)+skirt*.45); vec2 hq=m+vec2(.022*ln+.004,0.); o.g=(1.-smoothstep(.016+.012*ln,.034+.018*ln,length(hq*vec2(.75,1.))))*(.022+.022*ln); o.b=1.-smoothstep(.35,1.,d); o.a=1.-smoothstep(.2,1.,d+.1*wob);
        } else if(kind<1.5){ // a weight in the mud: it sank, mud rose round it and silt settled against it
          float d=length(q)+wob*.28; float t=1.-smoothstep(.42,1.,d); o.r=H*t*(.72+.75*wob); o.g=(1.-smoothstep(.25,.6,d))*ln*.05; o.b=1.-smoothstep(.55,1.,d); o.a=1.-smoothstep(.5,1.,d);
        } else if(kind<2.5){ float d=length(q)+wob*.35; float t=1.-smoothstep(.15,.95,d); o.r=H*(t*t*(1.+.5*wob)); o.b=0.; o.a=0.; // tussock
        } else if(kind>3.5){ // a filled grave: spadefuls thrown up, the edge still square in places
          float d=pow(pow(abs(q.x),2.6)+pow(abs(q.y),3.2),1./2.9)+wob*.10; vec3 c=cells(vW*7.5+wob*.5); float t=1.-smoothstep(.30,1.,d); vec3 c2=cells(vW*15.+wob); float dig=smoothstep(.80,.90,d)*(1.-smoothstep(.98,1.06,d)); o.r=H*pow(t,.8)*(.70+.55*wob)+(1.-smoothstep(.05,.62,c.x))*.020*smoothstep(1.,.72,d)*(.25+.75*c.z)*step(.25,c.z)+(1.-smoothstep(.05,.5,c2.x))*.020*smoothstep(1.02,.8,d)*step(.4,c2.z); o.g=dig*.034*(.55+wob+.4)*smoothstep(.50,.66,unkN2(vW*1.7+3.)); o.b=1.-smoothstep(.85,1.04,d); o.a=0.;
        } else { float d=length(q)+wob*.4; o.b=1.-smoothstep(.4,1.,d); o.g=(1.-smoothstep(.3,.95,d))*H; o.a=.4*o.b; }
        gl_FragColor=max(o,0.); }`, { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    // long marks, then prints on top of them. r displacement, g churn, a coverage: the later foot wins
    const over: Partial<THREE.ShaderMaterialParameters> = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    let ruts: THREE.Mesh | null = null, prints: THREE.Mesh | null = null;
    if (i.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('a', new THREE.BufferAttribute(a, 4)); g.setIndex(new THREE.BufferAttribute(i, 1));
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: RUTVERT, uniforms: { uBox: { value: BOX } }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...over, fragmentShader: /* glsl */`#include <unk_noise>
        varying vec4 vA; varying vec2 vW; void main(){ float x=vA.x,v=vA.y,D=vA.w; float w1=unkN2(vec2(v*.7,3.))-.5,w2=unkN2(vW*7.)-.5,w3=unkN2(vW*19.)-.5; vec3 o=vec3(0.); float a=0.;
          if(vA.z<.5){ x+=w1*.09; float keep=smoothstep(.22,.42,unkFbm2(vec2(v*.33,vA.z+11.))); float hw=${this.W < 2000 ? '.135' : '.115'}+.035*w1; float e=abs(x)+w2*.018+w3*.008; float cut=1.-smoothstep(hw*.18,hw*1.12,e); cut=cut*cut*(1.6-.6*cut); cut*=.80+.20*smoothstep(.2,.7,unkN2(vec2(v*4.,x*9.))); float berm=smoothstep(hw*.8,hw*1.35,e)*(1.-smoothstep(hw*1.4,hw*2.7,e)); float fall=smoothstep(.62,.78,unkN2(vec2(v*1.1,sign(x)*5.+2.)))*smoothstep(hw*1.5,hw*.2,e); o.r=(-cut*(.052+.02*w2)*(1.-.75*fall)+berm*(.018+.050*w2+.030*w3+.012*sign(x)*unkN2(vec2(v*.6,9.))))*D*keep; o.r-=(1.-smoothstep(hw*1.6,hw*3.2,e))*.010*D*keep; // a tyre slices, the walls lift and crumble
            o.g=1.-smoothstep(hw*1.6,hw*3.,e); a=(1.-smoothstep(hw*2.2,hw*3.2,e))*keep; o.g*=a; }
          else if(vA.z>3.5){ x+=w1*.16; float keep=smoothstep(.34,.56,unkFbm2(vec2(v*.21,vA.z+x*.4+5.))); float hw=.19+.10*w1+.05*w2; float e=abs(x)+w2*.075+w3*.030; float bed=1.-smoothstep(hw*.45,hw*1.25,e); float fill=smoothstep(.45,.75,unkN2(vec2(v*.55,x*2.+17.))); float lip=smoothstep(hw*.95,hw*1.35,e)*(1.-smoothstep(hw*1.5,hw*2.3,e));
            o.r=(-bed*(.046+.022*w2+.010*w3)*(1.-.70*fill)+lip*max(0.,.006+.034*w2+.020*w3))*D*keep; o.g=(1.-smoothstep(hw*1.2,hw*2.4,e))*.75; a=(1.-smoothstep(hw*1.7,hw*2.4,e))*keep; o.g*=a; }
          else if(vA.z>2.5){ float e=abs(x)+w2*.030+w3*.014; float hw=.36; float c=1.-smoothstep(hw-.05,hw+.012,e); o.r=-c*(D+.05*w1)+smoothstep(hw,hw+.03,e)*(1.-smoothstep(hw+.05,hw+.20,e))*(.018+.03*w2); o.g=1.-smoothstep(hw+.1,hw+.22,e); a=o.g; }
          else if(vA.z<1.5){ float e=abs(x+w1*.5)+w2*.22; float t=1.-smoothstep(.25,.85,e); o.r=-t*.017*D*(1.+w2); o.g=t*.8; a=t; }
          else { x+=w1*.35+w2*.06; float hw=.05+.05*unkN2(vec2(v*.4,8.)); float e=abs(x)+w3*.012; float c=1.-smoothstep(hw*.4,hw*1.3,e); o.r=-c*.040*D; o.g=c*.3; a=c; }
          gl_FragColor=vec4(o.rg,o.b,a); }` })); m.frustumCulled = false; ruts = m; }
    if (bootprints.length) { const m = quads(bootprints, /* glsl */`void main(){ vec2 m=q*abs(vR); float kind=vB.y,D=vB.z; float w=unkN2(vW*31.)-.5,w2=unkN2(vW*11.)-.5; float d,rim,a; float dis=0.;
          if(kind<.5){ // sole and heel, longer than wide, toe dug in, mud curling up behind the heel
            vec2 p=m+vec2(w2*.010,w2*.012); p.x+=.010*sin(p.y*16.); float slip=.020*(fract(vB.w*7.)-.5); p.x+=slip*smoothstep(-.05,.12,p.y); float so=length((p-vec2(.004,.050))*vec2(1./.047,1./.090)), he=length((p-vec2(0.,-.090))*vec2(1./.036,1./.041)), wa=length((p-vec2(.010,-.03))*vec2(1./.027,1./.07)); float s=min(min(so,he),wa+.08)+w*.20+w2*.16;
            float press=.55*smoothstep(-.03,.10,p.y)+.60*(1.-smoothstep(.2,1.,he))+.25; dis=-(1.-smoothstep(.34,1.08,s))*press; dis+=(1.-smoothstep(.3,.9,s))*.12*w; rim=smoothstep(.92,1.12,s)*(1.-smoothstep(1.12,1.80,s)); float out_=max(smoothstep(.02,.05,p.x*(slip>0.?1.:-1.)),smoothstep(-.10,-.15,p.y)); float bk=smoothstep(.42,.66,unkN2(vW*13.+vB.w*40.)); dis*=.70+.45*unkN2(vW*17.+3.); dis+=rim*bk*max(0.,.9*w+1.2*w2+.55*out_); a=1.-smoothstep(1.45,1.85,s); }
          else if(kind<1.5){ // shod hoof, frog left standing
            vec2 p=m*1.; float s=length(p*vec2(1./.058,1./.064))+w*.12; float shoe=smoothstep(.45,.62,s)*(1.-smoothstep(.86,1.05,s)); float open=smoothstep(-.2,-.7,p.y/.06)*(1.-smoothstep(.2,.45,abs(p.x)/.06)); dis=-(1.-smoothstep(.82,1.05,s))*(.62+.22*shoe*(1.-open)+.35*w2); rim=smoothstep(.95,1.15,s)*(1.-smoothstep(1.15,1.8,s)); dis+=rim*smoothstep(.45,.65,unkN2(vW*15.))*max(0.,.10+w+w2); a=1.-smoothstep(1.45,1.9,s); }
          else { float s=abs(q.x*3.)+w2*.6; float e=1.-smoothstep(.6,1.,abs(q.y)); dis=(-(1.-smoothstep(.5,1.,s))+smoothstep(.9,1.2,s)*(1.-smoothstep(1.2,1.9,s))*.6)*e; a=(1.-smoothstep(1.6,2.1,s))*e; }
          gl_FragColor=vec4(dis*D*a,.9*a,0.,a); }`, over); prints = m; }
    const join = new Pass(/* glsl */`uniform sampler2D uT,uA,uB; void main(){ float h=texture2D(uT,vUv).r; vec4 a=texture2D(uA,vUv),b=texture2D(uB,vUv); float mound=a.r; h=h+mound+b.r*(1.-smoothstep(.004,.02,mound))-a.g; float churn=clamp(a.b*.8+b.g,0.,1.); gl_FragColor=vec4(h,churn,0.,1.); }`, { uT: { value: C.texture }, uA: { value: A.texture }, uB: { value: B.texture } });
    const draw = (t: THREE.WebGLRenderTarget, m: (THREE.Mesh | null)[]) => { r.setRenderTarget(t); r.clear(); for (const o of m) if (o) { sc.add(o); r.render(sc, cam); sc.remove(o); } };
    for (let i = 0; i < TILES; i++) { BOX.set(all.x, all.y + all.w * i / TILES, all.z, all.w / TILES); this.base.u.uBox.value.copy(BOX); this.base.u.uAll.value = all; this.base.run(r, C); draw(A, [heaps.length ? hp : null]); draw(B, [ruts, prints]); full.viewport.set(0, th * i, this.W, th); join.run(r, full); }
    BOX.copy(all); full.viewport.set(0, 0, this.W, H); ruts?.geometry.dispose(); prints?.geometry.dispose();
    const Hm = this.rt(this.hw, Math.round(this.hw * GBOX.d / GBOX.w), THREE.HalfFloatType, THREE.RGFormat, true); new Pass('uniform sampler2D uT; void main(){ gl_FragColor=texture2D(uT,vUv); }', { uT: { value: full.texture } }).run(r, Hm);
    const Sh = this.rt(this.W, H, THREE.UnsignedByteType, THREE.RGBAFormat, true); Hm.texture.wrapS = Hm.texture.wrapT = Sh.texture.wrapS = Sh.texture.wrapT = THREE.ClampToEdgeWrapping;
    const lh = Math.hypot(LIGHT_DIR.x, LIGHT_DIR.z);
    new Pass(/* glsl */`uniform sampler2D uT; uniform vec2 uE; uniform vec3 uL; float H(vec2 o){ return textureLod(uT,vUv+o/vec2(${GBOX.w}.,${GBOX.d}.),0.).r; }
      void main(){ float e=uE.x; vec2 g=vec2(H(vec2(e,0.))-H(vec2(-e,0.)),H(vec2(0.,e))-H(vec2(0.,-e)))/(2.*e); float h=H(vec2(0.)); float occ=0.,d=e*.8;
        for(int i=0;i<32;i++){ float t=(max(H(uL.xy*d),0.)-h-d*uL.z)/(.0035+d*.045); occ=max(occ,t); d*=1.17; } // the sun is low: every lip throws a shadow
        float ao=0.; for(int i=0;i<8;i++){ float a=float(i)*.785+.3; vec2 v=vec2(cos(a),sin(a)); ao+=clamp((H(v*.045)-h)/.045,0.,1.2)+clamp((H(v*.12)-h)/.12,0.,1.)*.8; }
        gl_FragColor=vec4(clamp(g*.3333,-.5,.5)+.5,1.-clamp(occ,0.,1.),clamp(1.-ao*.17,0.,1.)); }`, { uT: { value: full.texture }, uE: { value: new THREE.Vector2(GBOX.w / this.W, GBOX.d / H) }, uL: { value: new THREE.Vector3(LIGHT_DIR.x / lh, LIGHT_DIR.z / lh, LIGHT_DIR.y / lh) } }).run(r, Sh);
    Sh.texture.anisotropy = 4; r.setRenderTarget(keep); r.setClearColor(cc, ca); for (const t of [A, B, C, full]) t.dispose(); this.lo.dispose(); this.height = Hm.texture; this.shape = Sh.texture; hp.geometry.dispose(); this.heaps = []; this.prints = [];
  }
}
/** Two tiling textures for the last metre. mud: slope xy, height, tone. litter: slope xy, rank (0 = bare, high = first to appear), tone */
export function closeUps(r: THREE.WebGLRenderer, big = 2048) {
  const keep = r.getRenderTarget(), mk = (frag: string, fmt: string, N: number) => { const t = new THREE.WebGLRenderTarget(N, N, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 }); t.texture.name = fmt;
    new Pass(`#include <unk_noise>\n
      float pn(vec2 p,float P){ vec2 i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(unkH2(mod(i,P)),unkH2(mod(i+vec2(1,0),P)),f.x),mix(unkH2(mod(i+vec2(0,1),P)),unkH2(mod(i+vec2(1,1),P)),f.x),f.y); }
      float pf(vec2 u,float P,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*pn(u*P+float(i)*3.,P); P*=2.; a*=.5; } return s; }
      vec3 pc(vec2 p,float P){ vec2 i=floor(p); float a=9.,b=9.,id=0.; for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){ vec2 c=i+vec2(x,y),m=mod(c,P); vec2 o=c+.1+.8*unkH22(m+3.)-p; float d=dot(o,o); if(d<a){ b=a; a=d; id=unkH2(m+5.5); } else if(d<b) b=d; } return vec3(sqrt(a),sqrt(b),id); }
      ${frag}`).run(r, t); return t.texture; };
  const mud = mk(/* glsl */`float hgt(vec2 u){ vec2 w=vec2(pf(u,5.,4),pf(u+.37,5.,4))-.5; vec2 q=u+w*.045; float h=pf(q,6.,6)*1.0; float b=1.-abs(pf(q+.2,9.,4)*2.-1.); h+=b*.22;
        vec3 c=pc(q*17.,17.),d=pc(q*41.,41.),e=pc(u*89.,89.); h+=max(0.,1.-c.x*c.x*5.)*.26*step(.55,c.z)+max(0.,1.-d.x*d.x*5.)*.13*step(.45,d.z)+max(0.,1.-e.x*e.x*5.)*.055*step(.4,e.z);
        float g=pn(vec2(u.x*11.+w.x*2.,u.y*64.),64.); h+=smoothstep(.72,.95,g)*.05; return h; }
      void main(){ float e=1./1024.; float h=hgt(vUv); vec2 g=vec2(hgt(vUv+vec2(e,0.))-hgt(vUv-vec2(e,0.)),hgt(vUv+vec2(0.,e))-hgt(vUv-vec2(0.,e)))/(2.*e)*.012; float t=pf(vUv+.61,7.,5); gl_FragColor=vec4(g*.5+.5,clamp(h*.62,0.,1.),t); }`, 'mud', 1024);
  const litter = mk(/* glsl */`void main(){ float best=0.,tone=.5; vec2 sl=vec2(0.);
      for(int L=0;L<12;L++){ float fl=float(L),K=fl<3.?5.:fl<7.?8.:13.; vec2 p=vUv*K,i=floor(p); for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){ vec2 c=i+vec2(x,y),m=mod(c,K)+fl*17.3; vec2 r1=unkH22(m),r2=unkH22(m+91.7),r3=unkH22(m+43.1);
          float an=(r2.x-.5)*2.6+(r3.y>.8?1.57:0.)+.4; vec2 dir=vec2(cos(an),sin(an)),o=p-(c+r1); float u=dot(o,dir),v=dot(o,vec2(-dir.y,dir.x)); float ln=.35+.62*r2.y; if(abs(u)>ln) continue; v+=(r3.x-.5)*.55*(u*u-ln*ln*.3)+(r1.x>.7?max(0.,u-ln*.35)*(r1.y-.5)*1.6:0.); // bent, some with a broken knee
          float wd=(.0019+.0030*r3.y*r3.y*r3.y)*K*(1.-.65*pow(abs(u)/ln,3.)); float e=v/wd; if(abs(e)>1.15) continue; float rk=.12+.88*fract(unkH2(m+7.)+fl*.111); if(rk<=best) continue;
          float edge=1.-smoothstep(.8,1.15,abs(e)); if(edge<.5) continue; best=rk; tone=.25+.6*r1.y+.15*sin(u*30.*r2.x+e*3.); float rib=abs(e)<.18?-.6*sign(e):0.; vec2 nn=vec2(-dir.y,dir.x)*(-e*1.1+rib)*.55; sl=nn; } }
      gl_FragColor=vec4(sl*.5+.5,best,tone); }`, 'litter', big);
  r.setRenderTarget(keep); return { mud, litter };
}
