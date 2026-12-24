// Procedural dusk. The expensive cloud painting goes into a warped panorama a few rows per frame; the visible sky
// cross-fades between two finished paintings, so the clouds evolve without ever costing anything noticeable.
import * as THREE from 'three';
import { Pass, U, SUN_DIR } from './shared.ts';

const PAINT = /* glsl */`
#include <unk_noise>
uniform float uT,uStorm;
uniform vec3 unkSun;
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
float fbm(vec3 p,int n){ float a=.5,s=0.,w=0.; for(int i=0;i<n;i++){ s+=a*unkN3(p); w+=a; p.xy=mat2(1.62,1.18,-1.18,1.62)*p.xy+3.7; p.z=p.z*1.4+1.3; a*=.52; } return s/w; }
float ridge(vec3 p,int n){ float a=.5,s=0.,w=0.; for(int i=0;i<n;i++){ s+=a*(1.-abs(unkN3(p)*2.-1.)); w+=a; p.xy=mat2(1.62,1.18,-1.18,1.62)*p.xy+3.7; p.z=p.z*1.4+1.3; a*=.5; } return s/w; }
// low cloud deck density at plane position p
float deck(vec2 p,float t,float cov,out float body){
  vec2 q=vec2(fbm(vec3(p*.55,t),4),fbm(vec3(p*.55+9.1,t+3.),4))-.5;
  vec2 r=vec2(fbm(vec3(p*1.1+q*1.3+1.7,t*1.3),4),fbm(vec3(p*1.1+q*1.3+8.3,t*1.3),4))-.5;
  float n=fbm(vec3(p*.8+r*1.15,t),7); body=n;
  float w=fbm(vec3(p*3.6+r*1.6,t*1.5),5); float w2=ridge(vec3(p*1.9+r*.8,t*1.2),4);
  n=n*.70+w*.17+w2*.13;
  return smoothstep(cov,cov+.19,n);
}
float barsAt(float bx,float y,float t){ return fbm(vec3(bx+t*2.,y*62.+fbm(vec3(bx*1.7,y*9.,t),3)*2.6,t),5); }
void main(){
  float x=vUv.x*2.-1.; float az=x/(2.-abs(x)); az*=3.14159265; float e=pow(clamp((vUv.y-.002)/.996,0.,1.),1./.6)*1.5707963;
  az+=${Math.atan2(SUN_DIR.x, -SUN_DIR.z).toFixed(5)};
  vec3 d=vec3(sin(az)*cos(e),sin(e),-cos(az)*cos(e));
  float s=max(dot(d,unkSun),0.); vec2 sh=normalize(unkSun.xz); float sa=dot(normalize(d.xz+1e-5),sh)*.5+.5; float sa2=sa*sa, sa6=sa2*sa2*sa2;
  float t=uT*.012;
  // air behind the clouds
  float h=exp(-d.y*5.2);
  vec3 gold=mix(vec3(.27,.215,.20),vec3(.86,.49,.20),sa6);
  gold*=mix(vec3(1.),vec3(1.06,.70,.36),uStorm);
  vec3 air=mix(mix(vec3(.085,.092,.125),vec3(.082,.066,.070),uStorm),gold*(.55+.75*sa6),h);
  air+=mix(vec3(1.,.70,.36),vec3(1.,.52,.17),uStorm)*(pow(s,10.)*.35+pow(s,60.)*.9)+mix(vec3(1.,.82,.55),vec3(1.,.70,.34),uStorm)*pow(s,420.)*1.6;
  // high thin veils, long and combed by wind
  vec2 pv=d.xz/(d.y+.22); pv=rot(.5)*pv; vec2 pw=vec2(pv.x*.55,pv.y*2.1);
  float veil=fbm(vec3(pw+fbm(vec3(pw*.7,t),3)*1.5,t*.6),6); veil=smoothstep(.42,.80,veil);
  vec3 col=mix(air,mix(vec3(.16,.15,.17),vec3(.95,.66,.36)*(.45+pow(s,6.)*1.2),h*.8*sa2+.1),veil*.55);
  float trans=1.-veil*.45;
  // main deck, torn open toward the horizon under the sun
  vec2 p=d.xz/(d.y+.105); p=rot(-.22)*p*1.25; p=mix(p,rot(-.5)*(rot(.5)*p*vec2(.62,1.75)),uStorm); vec2 toSun=rot(-.22)*sh;
  float open=mix(.03,.117,sa2);
  float cov=mix(.70,.329,smoothstep(open,open+.184,d.y))-.05*(1.-sa)-.02*uStorm;
  float b,b2; float dn=deck(p,t,cov,b);
  float ds=deck(p+toSun*.22,t,cov,b2);                       // toward the light: self shadow
  float edge=dn*(1.-dn)*4.;
  float thick=smoothstep(cov+.02,cov+.30,b);
  vec3 cold=mix(vec3(.115,.115,.145),vec3(.026,.029,.041),thick);
  cold*=mix(vec3(1.),vec3(.98,.70,.62),uStorm); cold*=mix(.72,1.1,smoothstep(.0,.5,b2-b+.25));
  float reach=exp(-d.y*3.1)*mix(.10,1.,sa6)+pow(s,14.)*.5;
  vec3 lit=mix(vec3(.66,.31,.14),vec3(1.,.69,.36),reach)*reach; lit*=mix(vec3(1.),vec3(1.22,.74,.40),uStorm);
  vec3 cloud=cold+lit*(edge*1.0+.42*exp(-ds*2.6)+.10*(1.-thick));
  cloud+=mix(vec3(1.,.72,.40),vec3(1.,.54,.20),uStorm)*edge*pow(s,26.)*2.2;
  cloud*=1.-.37*sa2*smoothstep(.16,.33,d.y)*dn;
  col=mix(col,cloud,dn*.97); trans*=1.-dn*.93;
  // dark torn bars low across the glow
  float bx=az*3.4; float bars=barsAt(bx,d.y,t);
  // the panorama closes behind the viewer: both ends run into one mean there, so no edge stands in the sky
  float az0=az-(${Math.atan2(SUN_DIR.x, -SUN_DIR.z).toFixed(5)}), sw=.5*smoothstep(2.3,3.14159265,abs(az0));
  if(sw>0.) bars=mix(bars,barsAt((az-sign(az0)*6.2831853)*3.4,d.y,t),sw)*(1.+.12*sw);
  float bz=smoothstep(.0,.05,d.y)*smoothstep(.34,.10,d.y);
  float bd=smoothstep(.54,.74,bars)*bz;
  vec3 barc=mix(vec3(.10,.095,.115),vec3(.50,.30,.15),sa6*.55+pow(s,12.)*.45);
  barc*=mix(vec3(1.),vec3(.8,.55,.42),uStorm); col=mix(col,barc,bd*.72); col+=vec3(1.,.68,.34)*bd*(1.-bd)*pow(s,10.)*1.1; trans*=1.-bd*.72;
  // A break in the high cloud opposite the sunset. It is part of the sky
  // painting, so looking up, viewing it on steel and integrating it agree.
  float opening=max(0.,dot(d,vec3(-.565,.735,.375)));
  col+=vec3(.67,.76,.92)*pow(opening,10.)*(.40+.60*trans)*(1.-.34*uStorm);
  gl_FragColor=vec4(max(col,0.),clamp(trans,0.,1.));
}`;

// Integrate a small diffuse probe directly from the two current sky paintings.
// Fixed equal-area directions keep the result stable when the camera turns.
// A wet, dark lower hemisphere returns a little more sky near grazing angles.
const DOME = /* glsl */`
#include <unk_sky>
uniform vec3 ray[96];
void main() {
  vec2 p=vUv*2.-1.;
  vec3 n=vec3(p.x,1.-abs(p.x)-abs(p.y),p.y);
  n.xz-=sign(n.xz)*max(-n.y,0.); n=normalize(n);
  vec3 sum=vec3(0.), above=vec3(0.); float weight=0., peat=0.;
  for(int i=0;i<96;i++){
    vec3 d=ray[i]; float w=max(0.,dot(d,n)); weight+=w;
    vec3 L=unkSkyR(vec3(d.x,abs(d.y),d.z));
    above+=L*max(d.y,0.);
    if(d.y<0.){ float f=unkWet(-d.y); peat+=w*(1.-f); L*=f; }
    sum+=L*w;
  }
  gl_FragColor=vec4((sum+unkPeat(above*(4./96.))*peat)/weight,1.);
}`;

export class Sky {
  private dome = new THREE.WebGLRenderTarget(20,20,{type:THREE.HalfFloatType,depthBuffer:false});
  private gather: Pass;
  private age = 1;
  irradiance(dt: number) {
    this.age += dt;
    if (this.age < (this.turn >= 0 || this.low >= 0 ? .08 : .25)) return;
    this.age = 0; this.gather.run(this.r,this.dome); U.unkDome.value = this.dome.texture;
  }
  private t: THREE.WebGLRenderTarget[]; private pass: Pass; private row = 0; private clock = 0;
  readonly mesh: THREE.Mesh; static readonly PERIOD = 14;
  private copy: Pass; private r: THREE.WebGLRenderer; private h: number;
  constructor(r: THREE.WebGLRenderer, w = 2560, h = 768) {
    this.r = r; this.h = h;
    const rays = new Float32Array(96*3);
    for (let i=0;i<96;i++) {
      const y=(i+.5)/48-1, a=i*2.39996323, k=Math.sqrt(1-y*y);
      rays[i*3]=Math.cos(a)*k; rays[i*3+1]=y; rays[i*3+2]=Math.sin(a)*k;
    }
    this.gather = new Pass(DOME,{ray:{value:rays}});
    this.t = [0, 1, 2, 3].map(() => { const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false }); t.texture.wrapS = THREE.RepeatWrapping; return t; });
    this.pass = new Pass(PAINT, { uT: { value: 0 }, uStorm: { value: 0 } });
    this.copy = new Pass('uniform sampler2D uA,uB; uniform float uM; void main(){ gl_FragColor=mix(texture2D(uA,vUv),texture2D(uB,vUv),uM); }', { uA: { value: null }, uB: { value: null }, uM: { value: 0 } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: `varying vec3 vD; void main(){ vec4 v=inverse(projectionMatrix)*vec4(position.xy,1.,1.); vD=(vec4(v.xyz/v.w,0.)*viewMatrix).xyz; gl_Position=vec4(position.xy,1.,1.); }`,
      fragmentShader: `varying vec3 vD;\n#include <unk_sky>\n void main(){ gl_FragColor=vec4(unkSky(normalize(vD)),1.); }`,
      depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1000; this.mesh.name = 'sky'; this.mesh.layers.enable(3);
  }
  // Two skies on screen, one being painted, one complete sky of the other mood.
  // Keep the previous target on every turn, even on a cut halfway through a fade.
  private a = 0; private b = 1; private w = 2; private T = Sky.PERIOD * 2; private mood = 0; private turn = -1; private spare = 3;
  private times = new Float64Array(4);
  private workSlot() {
    let k = 0;
    while (k === this.a || k === this.b || k === this.spare) k++;
    return k;
  }
  private paint(k: number, t: number, storm: number, y0: number, y1: number) {
    this.times[k] = t; const T = this.t[k]; this.pass.u.uT.value = t; this.pass.u.uStorm.value = storm; T.scissorTest = true; T.scissor.set(0, y0, T.width, y1 - y0); this.pass.run(this.r, T); T.scissorTest = false;
  }
  init() { for (let k = 0; k < 2; k++) this.paint(k, k * Sky.PERIOD, 0, 0, this.h); this.paint(3, Sky.PERIOD, 1, 0, this.h); this.a = 0; this.b = 1; this.w = 2; this.clock = 0; this.row = 0; this.bind(); this.irradiance(0); }
  warm() {
    // Compile the weather transition while the loading screen is up.
    const u = this.copy.u;
    u.uA.value = this.t[0].texture; u.uB.value = this.t[1].texture;
    this.copy.run(this.r, this.t[2]); this.row = 0;
  }
  private bind() { this.age=1; U.unkSkyA.value = this.t[this.a].texture; U.unkSkyB.value = this.t[this.b].texture; }
  /** freeze what is shown now into the working slot, then fade from it to the sky of the new mood */
  setMood(m: number) {
    if (m === this.mood) return; const w = this.workSlot(), c = this.copy.u;
    c.uM.value = U.unkSkyMix.value; c.uA.value = this.t[this.a].texture; c.uB.value = this.t[this.b].texture; this.copy.run(this.r, this.t[w]); this.a = w;
    const old = this.b; this.b = this.spare; this.spare = old; this.mood = m; this.turn = 0; this.bind(); U.unkSkyMix.value = 0;
  }
  hurry() { if (this.turn >= 0) this.turn = 1; }
  // ── the one sunset: the sky on screen is held still, and a last one is painted in spare time with the sun where it will go down
  private low = -1; private lowRow = 0; private dawn = [0, 0]; private at = new THREE.Vector3();
  /** `to` = where the sun stands in the last painting; null puts the long dusk back at once (behind a black screen) */
  evening(to: THREE.Vector3 | null) {
    if (!to) { if (this.low < 0) return; this.low = -1; this.a = this.b = this.dawn[0]; this.spare = this.dawn[1]; this.mood = 0; this.turn = -1; this.w = this.workSlot(); this.T = this.times[this.b] + Sky.PERIOD; this.clock = this.row = 0; this.bind(); U.unkSkyMix.value = 0; return; }
    if (this.low >= 0) return; const w = this.workSlot(), c = this.copy.u, a = this.a, b = this.b;
    c.uM.value = U.unkSkyMix.value; c.uA.value = this.t[a].texture; c.uB.value = this.t[b].texture; this.copy.run(this.r, this.t[w]);
    this.dawn[0] = this.mood ? this.spare : b; this.dawn[1] = this.mood ? b : this.spare; this.low = a === b ? 6 - w - b - this.spare : a; this.lowRow = 0; this.at.copy(to); this.a = this.b = w; this.turn = -1; this.bind(); U.unkSkyMix.value = 0;
  }
  /** 0 = the held sky, 1 = the last one */
  sink(k: number) { if (this.low < 0) return; if (k > 0 && this.lowRow < this.h) this.last(this.h); if (k > 0 && this.b !== this.low) { this.b = this.low; this.bind(); } U.unkSkyMix.value = k; }
  private last(y: number) { const s = SUN_DIR.x, u = SUN_DIR.y, v = SUN_DIR.z; SUN_DIR.copy(this.at); this.paint(this.low, this.times[this.dawn[1]] + 9, 1, this.lowRow, y); SUN_DIR.set(s, u, v); this.lowRow = y; }
  update(dt: number) {
    if (this.low >= 0) { this.clock += dt; const y = Math.min(this.h, this.lowRow + Math.max(4, Math.ceil(this.h * dt / (Sky.PERIOD * 0.9)))); if (this.lowRow < this.h) this.last(y); return; }
    if (this.turn >= 0) { this.turn = Math.min(1, this.turn + dt / 4); const k = this.turn; U.unkSkyMix.value = k * k * (3 - 2 * k); if (k < 1) return; this.turn = -1; this.a = this.b; this.w = this.workSlot(); this.T = this.times[this.b] + Sky.PERIOD; this.clock = 0; this.row = 0; this.bind(); }
    this.clock += dt;
    if (this.clock >= Sky.PERIOD) {
      if (this.row < this.h) this.paint(this.w, this.T, this.mood, this.row, this.h);
      this.a = this.b; this.b = this.w; this.w = this.workSlot();
      this.T += Sky.PERIOD * (this.mood ? 1.7 : 1); this.clock = 0; this.row = 0; this.bind();
    }
    U.unkSkyMix.value = this.a === this.b ? 0 : this.clock / Sky.PERIOD;
    const want = Math.min(this.h, Math.ceil(this.h * this.clock / (Sky.PERIOD * 0.9)));
    if (want - this.row >= 4) { this.paint(this.w, this.T, this.mood, this.row, want); this.row = want; }
  }
}
