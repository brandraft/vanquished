import * as THREE from 'three';
import { Pass, U, WATER_Y } from './shared.ts';

/** Planar reflection at the water plane, drawing only objects on layer 1. Read it with unkMirrorAt() from <unk_water>. */
export class Mirror {
  readonly target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
  // Under sustained load a quiet pool can reuse the last projection.
  // A live weapon ribbon must meet its own reflection on the same tick.
  activeStrike = false;
  private cam = new THREE.PerspectiveCamera(); private scale = 0.5; enabled = true;
  private n = new THREE.Vector3(0, 1, 0); private plane = new THREE.Plane(); private clip = new THREE.Vector4(); private q = new THREE.Vector4(); private a = new THREE.Vector3(); private b = new THREE.Vector3();
  private r: THREE.WebGLRenderer; private scene: THREE.Scene;
  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene) { this.r = r; this.scene = scene; this.cam.layers.set(1); U.unkMirror.value = this.target.texture; }
  private discard = [0x8d00]; // DEPTH_ATTACHMENT, never sampled after reflection
  castOnly(on: boolean) { this.cam.layers.set(on ? 4 : 1); if (on) this.cam.layers.enable(7); }
  setScale(s: number) { this.scale = s; }
  render(c: THREE.PerspectiveCamera, w: number, h: number) {
    if (!this.enabled || c.matrixWorld.elements[13] < WATER_Y + 0.02) { U.unkMirrorOn.value = 0; return; }
    const tw = Math.max(1, Math.round(w * this.scale)), th = Math.max(1, Math.round(h * this.scale)); if (this.target.width !== tw || this.target.height !== th) this.target.setSize(tw, th);
    const v = this.cam, e = c.matrixWorld.elements;
    v.position.set(e[12], 2 * WATER_Y - e[13], e[14]);
    v.up.set(e[4], -e[5], e[6]); this.a.copy(v.position).add(this.b.set(-e[8], e[9], -e[10])); v.lookAt(this.a);
    v.near = c.near; v.far = c.far; v.updateMatrixWorld(); v.projectionMatrix.copy(c.projectionMatrix);
    U.unkMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // oblique near plane on the water surface
    this.plane.setFromNormalAndCoplanarPoint(this.n, this.a.set(0, WATER_Y - 0.01, 0)).applyMatrix4(v.matrixWorldInverse);
    const p = v.projectionMatrix.elements, k = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant), q = this.q;
    q.set((Math.sign(k.x) + p[8]) / p[0], (Math.sign(k.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]); k.multiplyScalar(2 / k.dot(q)); p[2] = k.x; p[6] = k.y; p[10] = k.z + 1; p[14] = k.w;
    v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    this.r.setRenderTarget(this.target); this.r.clear(true, true, false); U.unkMirror.value = null; this.r.render(this.scene, v);
    const gl = this.r.getContext() as WebGL2RenderingContext;
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, this.discard);
    U.unkMirror.value = this.target.texture; U.unkMirrorOn.value = 1;
  }
}

const N = 256, SIZE = 24, MAX = 16, GUSTS = 6, STIRS = 24, HOLD = 28;
/** where there is water at world xz: 0 bank .. 1 pool. The marsh floor hands over its height map (floor()) */
const WET = /* glsl */`uniform highp sampler2D uBed; uniform vec4 uBedBox; float wet(vec2 w){ return 1.-smoothstep(.036,.050,textureLod(uBed,(w-uBedBox.xy)/uBedBox.zw,0.).r); }`;

// One tile, made once at the start. rg: slope of a short confused sea. b: the net foam leaves behind when it tears. a: soft clouds.
const TILE = /* glsl */`
vec2 h2(vec2 p,float n){ p=mod(p,n); vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p,float n){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i,n).x,h2(i+vec2(1,0),n).x,f.x),mix(h2(i+vec2(0,1),n).x,h2(i+vec2(1,1),n).x,f.x),f.y); }
float net(vec2 p,float n){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y), o=g+h2(i+g,n)-f; float d=dot(o,o); if(d<a){ b=a; a=d; } else if(d<b) b=d; } return sqrt(b)-sqrt(a); }
void main(){ vec2 sl=vec2(0.); for(int i=0;i<34;i++){ vec2 r=h2(vec2(float(i)*3.+1.,7.),997.), q=h2(vec2(float(i)*5.+2.,31.),997.); float l=mix(3.,19.,r.x*r.x), a=q.x*6.2832; vec2 k=floor(l*vec2(cos(a),sin(a))+.5); float m=max(length(k),1.); sl+=k/m*cos(6.2832*(dot(k,vUv)+q.y))*pow(4./m,.55); }
  vec2 w=vec2(vn(vUv*8.,8.),vn(vUv*8.+3.,8.))-.5, w2=vec2(vn(vUv*32.,32.),vn(vUv*32.+9.,32.))-.5; vec2 p=vUv+w*.16+w2*.034;
  float g1=smoothstep(.30,.62,vn(vUv*17.+5.,17.)), g2=smoothstep(.34,.60,vn(vUv*37.+2.,37.)); // no mesh of it is whole
  float n=max((1.-smoothstep(.0,.36,net(p*9.,9.)))*g1,(1.-smoothstep(.0,.46,net(p*23.,23.)))*.86*g2); float c=vn(vUv*6.,6.)*.5+vn(vUv*13.,13.)*.3+vn(vUv*29.,29.)*.2; n=n*.55+c*.45+(vn(vUv*96.,96.)-.5)*.26;
  gl_FragColor=vec4(sl*.055+.5,clamp(n,0.,1.),c); }`;

/** What the fight does to the marsh. Two small maps that move with it.
 *  Waves (unkRipple): r,g the height of the skin now and a tick ago, b,a the wind of a blow, metres of bend for whatever stands in its way. Waves come back from the bank and break round legs.
 *  Memory: r clay stirred up from the bed, g foam, b,a the way the water is going, m/s. It outlives the waves: foam for seconds, clay for a quarter of a minute.
 *  The pool itself reads neither, but one picture of both (unkPool): r,g the slope of its skin, b clay, a foam. One look instead of six. */
export class Ripples {
  private t: THREE.WebGLRenderTarget[]; private p: Pass; private k = 0; private acc = 0; private n = 0; private quiet = 0; private gn = 0;
  private d = Array.from({ length: MAX }, () => new THREE.Vector4()); private e = Array.from({ length: GUSTS }, () => new THREE.Vector4()); private c = new THREE.Vector2();
  private m: THREE.WebGLRenderTarget[]; private q: Pass; private both: Pass; private sum: THREE.WebGLRenderTarget; private mk = 0; private mc = new THREE.Vector2(); private mn = 0; private rest = 1e9; private beat = 0; private M: number; private every: number;
  private s0 = Array.from({ length: STIRS }, () => new THREE.Vector4()); private s1 = Array.from({ length: STIRS }, () => new THREE.Vector4()); private bed: { value: THREE.Texture | null } | null = null;
  private r: THREE.WebGLRenderer;
  constructor(r: THREE.WebGLRenderer, small = false) {
    this.r = r; const M = this.M = small ? 144 : 256; this.every = small ? 3 : 2;
    const map = (n: number) => new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false });
    this.t = [map(N), map(N)]; this.m = [map(M), map(M)]; this.sum = map(N); const box = { value: new THREE.Vector4(0, 0, 1, 1) }, bed = { value: null as THREE.Texture | null }, at = { value: new THREE.Vector2() };
    this.p = new Pass(/* glsl */`uniform sampler2D uP; uniform vec2 uShift,uAt; uniform vec4 uD[${MAX}]; uniform vec4 uG[${GUSTS}]; uniform vec4 uFeet[4]; uniform int uN,uGN; uniform vec4 uRing; ${WET}
      void main(){ vec2 uv=vUv+uShift; float t=1./${N}.; if(any(lessThan(uv,vec2(t)))||any(greaterThan(uv,vec2(1.-t)))){ gl_FragColor=vec4(0.); return; }
        vec4 o=texture2D(uP,uv); vec2 c=o.rg;
        vec2 l=(texture2D(uP,uv+vec2(t,0.)).rg+texture2D(uP,uv-vec2(t,0.)).rg+texture2D(uP,uv+vec2(0.,t)).rg+texture2D(uP,uv-vec2(0.,t)).rg)*.2
              +(texture2D(uP,uv+vec2(t,t)).rg+texture2D(uP,uv-vec2(t,t)).rg+texture2D(uP,uv+vec2(-t,t)).rg+texture2D(uP,uv+vec2(t,-t)).rg)*.05-c;
        float v=c.r-c.g, h=c.r+v*.9965+.30*l.r+.016*(l.r-l.g); // short waves tire soon, long ones rock the pool
        for(int i=0;i<uN;i++){ vec2 q=(vUv-uD[i].xy)*${SIZE}.; float r=uD[i].z; float g=dot(q,q)/(r*r); h+=uD[i].w*(1.-g)*exp(-g); }
        if(uRing.w>0.){ vec2 q=(vUv-uRing.xy)*${SIZE}.; float g=(length(q)-uRing.z)/.34; h+=uRing.w*(1.-g*g)*exp(-g*g)*.5; }
        vec2 w=uAt+(vUv-.5)*${SIZE}.; h*=mix(.35,1.,wet(w)); for(int i=0;i<4;i++){ vec4 f=uFeet[i]; if(f.w<=0.||f.z>f.w) continue; vec2 q=(w-f.xy)/(f.w*.42); h*=1.-.75*exp(-dot(q,q)); } // the bank and every leg throw it back
        vec2 e=min(vUv,1.-vUv); h*=mix(.90,1.,smoothstep(0.,.06,min(e.x,e.y)));
        w=o.ba*.925; w*=step(.002,dot(abs(w),vec2(1.)));
        for(int i=0;i<uGN;i++){ vec2 q=(vUv-uG[i].xy)*${SIZE}.; float k=exp(-dot(q,q)*1.15); w+=(uG[i].zw-w)*k*.55; }
        gl_FragColor=vec4(clamp(h,-1.,1.),c.r,w); }`, { uP: { value: null }, uShift: { value: new THREE.Vector2() }, uAt: { value: this.c }, uD: { value: this.d }, uN: { value: 0 }, uG: { value: this.e }, uGN: { value: 0 }, uFeet: U.unkFeet, uRing: { value: new THREE.Vector4() }, uBed: bed, uBedBox: box });
    this.q = new Pass(/* glsl */`uniform sampler2D uP,uTile; uniform vec2 uShift,uAt; uniform vec4 uA[${STIRS}],uB[${STIRS}]; uniform int uN; uniform float uDt,uT; uniform vec4 uRing; ${WET}
      void main(){ const float t=1./${M}.; vec2 uv=vUv+uShift; if(any(lessThan(uv,vec2(t)))||any(greaterThan(uv,vec2(1.-t)))){ gl_FragColor=vec4(0.); return; }
        vec2 w=uAt+(vUv-.5)*${HOLD}.; vec4 o=texture2D(uP,uv); vec2 f=uv-o.ba*uDt/${HOLD}.; vec4 a=texture2D(uP,f);
        a=mix(a,(texture2D(uP,f+vec2(t,0.))+texture2D(uP,f-vec2(t,0.))+texture2D(uP,f+vec2(0.,t))+texture2D(uP,f-vec2(0.,t)))*.25,vec4(.035,.015,.05,.05));
        vec4 n=texture2D(uTile,w*.17+vec2(uT*.011,-uT*.007)); a.ba+=(n.rg-.5)*uDt*2.2*min(a.r,1.); // clay turns in clouds
        a.r-=uDt*(.075*a.r+.022); a.g-=uDt*(.17*a.g+.030); a.ba*=1.-.62*uDt;
        for(int i=0;i<uN;i++){ vec2 q=(vUv-uA[i].xy)*${HOLD}./uA[i].z; float d=dot(q,q); if(d>6.) continue; float g=exp(-d)*(.55+.9*n.a); a.r+=uA[i].w*g*max(1.25-a.r,0.); a.g+=uB[i].z*g*max(1.15-a.g,0.); a.ba+=(uB[i].xy+q*uB[i].w)*g; }
        if(uRing.w>0.){ vec2 q=(vUv-uRing.xy)*${HOLD}.; float l=max(length(q),.01), d=(l-uRing.z+.35)/.55, g=exp(-d*d)*(.35+1.1*n.a)*uRing.w; a.r+=g*.75*max(1.2-a.r,0.); a.g+=g*.95*max(1.1-a.g,0.); a.ba+=q/l*g*1.3; }
        float k=wet(w); a.r=clamp(a.r,0.,1.3)*mix(.90,1.,k); a.g=clamp(a.g,0.,1.2)*mix(.985,1.,k); a.ba=clamp(a.ba,-2.4,2.4)*mix(.5,1.,k);
        gl_FragColor=a; }`, { uP: { value: null }, uTile: { value: null }, uShift: { value: new THREE.Vector2() }, uAt: { value: this.mc }, uA: { value: this.s0 }, uB: { value: this.s1 }, uN: { value: 0 }, uDt: { value: 1 / 30 }, uT: { value: 0 }, uRing: { value: new THREE.Vector4() }, uBed: bed, uBedBox: box });
    this.both = new Pass(/* glsl */`uniform sampler2D uR,uM; uniform vec3 uBox; void main(){ const float t=1./${N}.; vec2 e=min(vUv,1.-vUv); float k=smoothstep(.01,.08,min(e.x,e.y));
      vec2 s=vec2(texture2D(uR,vUv-vec2(t,0.)).r-texture2D(uR,vUv+vec2(t,0.)).r,texture2D(uR,vUv-vec2(0.,t)).r-texture2D(uR,vUv+vec2(0.,t)).r); vec4 m=texture2D(uM,vUv*uBox.z+uBox.xy); 
      gl_FragColor=vec4(s,m.rg)*k; }`, { uR: { value: null }, uM: { value: null }, uBox: { value: new THREE.Vector3() } });
    const tile = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 }); const tp = new Pass(TILE); tp.run(r, tile); r.setRenderTarget(null); tp.mat.dispose(); U.unkTile.value = this.q.u.uTile.value = tile.texture;
    for (const t of [...this.t, ...this.m, this.sum]) { r.setRenderTarget(t); r.clear(); } U.unkRipple.value = this.t[0].texture; U.unkRippleBox.value.set(0, 0, SIZE, SIZE / N); U.unkPool.value = this.sum.texture; U.unkPoolBox.value.set(0, 0, SIZE, 0);
  }
  /** height map of the marsh and its place in the world: x, z, width, depth */
  floor(bed: { value: THREE.Texture | null }, x: number, z: number, w: number, d: number) { this.bed = bed; this.p.u.uBedBox.value.set(x, z, w, d); }
  /** radius in metres, power about 0..1 */
  drop(x: number, z: number, power: number, radius = 0.22) {
    const u = (x - this.c.x) / SIZE + 0.5, v = (z - this.c.y) / SIZE + 0.5; if (u < 0 || v < 0 || u > 1 || v > 1 || this.n >= MAX) return;
    this.d[this.n++].set(u, v, Math.max(0.13, radius), power * 0.5); this.quiet = 0;
  }
  /** something works in the water: clay and foam 0..1 at (x, z) within r metres, dragged along at (vx, vz) and pushed outward at out, m/s */
  stir(x: number, z: number, r: number, clay: number, foam: number, vx = 0, vz = 0, out = 0) {
    const u = (x - this.mc.x) / HOLD + 0.5, v = (z - this.mc.y) / HOLD + 0.5; if (u < 0 || v < 0 || u > 1 || v > 1 || this.mn >= STIRS) return;
    this.s0[this.mn].set(u, v, Math.max(HOLD / this.M * 1.2, r), clay); this.s1[this.mn++].set(vx, vz, foam, out); this.rest = 0;
  }
  /** the front of a round wave stands r metres from (x, z) now */
  ring(x: number, z: number, r: number, power: number) {
    this.p.u.uRing.value.set((x - this.c.x) / SIZE + 0.5, (z - this.c.y) / SIZE + 0.5, r, power); this.q.u.uRing.value.set((x - this.mc.x) / HOLD + 0.5, (z - this.mc.y) / HOLD + 0.5, r, power); this.quiet = this.rest = 0;
  }
  /** the air a heavy thing pushes before it: (gx, gz) = how far a reed tip is thrown over, metres */
  gust(x: number, z: number, gx: number, gz: number) {
    if (this.gn >= GUSTS) return; this.e[this.gn++].set((x - this.c.x) / SIZE + 0.5, (z - this.c.y) / SIZE + 0.5, gx, gz); this.quiet = 0;
  }
  update(dt: number, focus: THREE.Vector3) {
    U.unkPoolBox.value.w = U.unkTime.value % 512;
    this.acc = Math.min(this.acc + dt, 0.034); if (this.acc < 1 / 62) return; this.acc -= 1 / 60; this.p.u.uBed.value = this.bed?.value ?? null; if (++this.beat % this.every === 0) this.remember(focus); if ((this.quiet += 1) > 1800 && !this.n) return;
    const q = SIZE / N, cx = Math.round(focus.x / q) * q, cz = Math.round(focus.z / q) * q; const s = this.p.u.uShift.value; s.set((cx - this.c.x) / SIZE, (cz - this.c.y) / SIZE);
    for (let i = 0; i < this.n; i++) { this.d[i].x -= s.x; this.d[i].y -= s.y; } for (let i = 0; i < this.gn; i++) { this.e[i].x -= s.x; this.e[i].y -= s.y; }
    this.c.set(cx, cz); this.p.u.uP.value = this.t[this.k].texture; this.p.u.uN.value = this.n; this.p.u.uGN.value = this.gn; this.n = this.gn = 0; this.k ^= 1; { const w = this.p.u.uRing.value; w.x -= s.x; w.y -= s.y; } this.p.run(this.r, this.t[this.k]); this.p.u.uRing.value.w = 0;
    U.unkRipple.value = this.t[this.k].texture; U.unkRippleBox.value.x = U.unkPoolBox.value.x = cx; U.unkRippleBox.value.y = U.unkPoolBox.value.y = cz;
    const b = this.both.u; b.uR.value = this.t[this.k].texture; b.uM.value = this.m[this.mk].texture; b.uBox.value.set((cx - this.mc.x) / HOLD + 0.5 - 0.5 * SIZE / HOLD, (cz - this.mc.y) / HOLD + 0.5 - 0.5 * SIZE / HOLD, SIZE / HOLD); this.both.run(this.r, this.sum);
  }
  private remember(focus: THREE.Vector3) {
    const h = this.every / 60; if ((this.rest += h) > 45) return; // all of it has settled
    const q = HOLD / this.M, cx = Math.round(focus.x / q) * q, cz = Math.round(focus.z / q) * q, s = this.q.u.uShift.value; s.set((cx - this.mc.x) / HOLD, (cz - this.mc.y) / HOLD);
    for (let i = 0; i < this.mn; i++) { this.s0[i].x -= s.x; this.s0[i].y -= s.y; } this.mc.set(cx, cz); this.q.u.uP.value = this.m[this.mk].texture; this.q.u.uN.value = this.mn; this.q.u.uDt.value = h; this.q.u.uT.value = U.unkTime.value % 512; this.mn = 0; this.mk ^= 1; { const w = this.q.u.uRing.value; w.x -= s.x; w.y -= s.y; } this.q.run(this.r, this.m[this.mk]); this.q.u.uRing.value.w = 0;
  }
}
