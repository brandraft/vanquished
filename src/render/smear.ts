// A heavy thing that moves faster than the eye. The weapon stays where it is, and behind it lies its own picture, spread over the time the
// shutter was open: for a pixel it passed, ask when the shaft lay here, and take the colour from where that piece is now.
// Three rules. Only the weapon's own pixels are ever moved: each side's steel is marked apart, so one never takes the other's banner for its blade.
// Nothing is painted over what stands in front. And a thing that moves less than its own thickness is simply where it is.
import * as THREE from 'three';

const MAX = 3, F = 24;
const VS = /* glsl */`
attribute vec4 a0,b0,a1,b1,box,how; flat varying vec4 A0,B0,A1,B1,H; uniform vec4 uRes;
void main(){ A0=a0; B0=b0; A1=a1; B1=b1; H=how; vec2 q=mix(box.xy,box.zw,position.xy); gl_Position=vec4(q*uRes.xy*2.-1.,0.,1.); }`;
const FS = /* glsl */`
#include <unk_noise>
#include <unk_depth>
flat varying vec4 A0,B0,A1,B1,H; uniform sampler2D uHold; uniform vec4 uRes; uniform vec4 uTap,uBox; uniform vec2 uTan; // H: half thickness m, reach of its cloth m (0: none), pixels per metre at 1 m, strength (under 0: the player's)
vec3 seenAt(vec2 px, float z){ return vec3((px*uRes.xy*2.-1.)*uTan,-1.)*z; }
// what is this weapon in the held picture. The big tiers mark it while drawing, 0 his, 2 the player's; the small one asks how far from the shaft that place is
float isIt(vec4 s, vec2 px, float t){
  if(uTap.z>.5) return H.w<0.?clamp(s.a-1.,0.,1.):clamp(1.-s.a,0.,1.);
  if(H.w>0.&&t<.40) return 0.; /* his hands */ vec3 a=seenAt(A0.xy,A0.z), b=seenAt(B0.xy,B0.z)-a, p=seenAt(px,unkSceneZ(px)); vec3 d=p-a; d-=b*clamp(dot(d,b)/dot(b,b),0.,1.); float r=H.x*1.9; return (1.-smoothstep(r*.75,r,length(d)))*smoothstep(.08,.18,cameraPosition.y+dot(viewMatrix[1].xyz,p)); }
// where on the line this pixel was at moment u, and where that piece is drawn now. Returns the present pixel, the distance beside the line (m), the place along it and how far away it was
vec2 now(vec2 p, float u, out float off, out float t, out float w){
  vec3 A=mix(A0.xyz,A1.xyz,u), B=mix(B0.xyz,B1.xyz,u); vec2 d=B.xy-A.xy; float L=max(length(d),1.); d/=L; vec2 r=p-A.xy; float al=dot(r,d), s=clamp(al/L,0.,1.), over=al-s*L, o=dot(r,vec2(-d.y,d.x));
  t=s*A.z/max(s*A.z+(1.-s)*B.z,1e-4); w=mix(A.z,B.z,t); vec2 e=B0.xy-A0.xy; float M=max(length(e),1.); e/=M; float s0=t*B0.z/max(t*B0.z+(1.-t)*A0.z,1e-4), k=w/mix(A0.z,B0.z,t); off=o*w/H.z;
  return A0.xy+e*(s0*M+over*k)+vec2(-e.y,e.x)*o*k; }
bool out_(vec2 x){ return any(lessThan(x,uBox.xy))||any(greaterThan(x,uBox.zw)); }
void main(){
  vec2 p=gl_FragCoord.xy; float o0,o1,t,w,t0; now(p,1.,o1,t,w); vec2 q=now(p,0.,o0,t0,w); float sl=o1-o0, move=abs(sl)/(H.x*2.2), oa=min(abs(o0),abs(o1)); bool passed=o0*o1<=0.||oa<H.x;
  float go=smoothstep(1.1,2.6,move)*abs(H.w)*smoothstep(1.5,3.5,min(distance(A0.xy,B0.xy)*A0.z,distance(A1.xy,B1.xy)*A1.z)/(H.x*2.5*H.z)); // seen end on it has no way to go
  if(go<=.004||(!passed&&oa>H.y)) discard; if(!passed) go*=1.-smoothstep(.55,1.,oa/H.y); // cloth that hangs further out than this is left as it was, without a seam
  vec4 me=texelFetch(uHold,ivec2(p),0); float m0=isIt(me,p,t0), zp=unkSceneZ(p), jit=fract(unkIGN(p)+uTap.w); vec4 sum=vec4(0.);
  // the shaft: the moment it crossed this pixel is known, and so is how long it covered it. Only its colour is looked up, so there is no grain in it
  float uc=clamp(o0/(o0-o1+(sl==0.?1e-5:0.)),0.,1.), off; now(p,uc,off,t,w); if(abs(off)>1e-4&&uc>0.&&uc<1.){ float s2=uc>.5?(off-o0)/uc:(o1-off)/(1.-uc); uc=clamp(uc-off/(abs(s2)>1e-3?s2:sl),0.,1.); }
  if(passed){ float R=H.x*1.25, seen=0.; vec4 hit=vec4(0.); for(float j=0.;j<uTap.y;j++){ float u=uc+(j+.5-uTap.y*.5)/uTap.y*2.*R/abs(sl); if(u<0.||u>1.) continue; vec2 x=now(p,u,off,t,w); if(out_(x)) continue; vec4 s=texture2D(uHold,x*uRes.zw); float m=isIt(s,x,t); hit+=vec4(s.rgb*m,m); seen++; }
    if(hit.a>.05){ now(p,uc,off,t,w); float c=min(1.,hit.a/seen*2.*R/abs(sl)*2.2*(1.-uc))*smoothstep(-.34,-.12,zp-w); sum=vec4(hit.rgb/hit.a*c,c); } }
  // its cloth, and the world behind the shaft: look as often as this place is fast
  if(H.y>0.||m0>.01){ float way=distance(p,q), wide=clamp(ceil(max(way,distance(p,now(p,1.,off,t,w)))/4.),3.,uTap.x); vec4 far=vec4(0.), back=vec4(0.);
    for(float i=0.;i<wide;i++){ float u=(i+.5+(jit-.5)*.8)/wide; vec2 x=now(p,u,off,t,w); if(out_(x)) continue; vec4 s=texture2D(uHold,x*uRes.zw); float m=isIt(s,x,t); back+=vec4(s.rgb,1.)*(1.-m)/(.02+u*u); if(abs(off)>H.x*1.25&&abs(off)<H.y) far+=vec4(s.rgb*m,m)*(2.-2.*u)/wide*smoothstep(-1.1,-.7,zp-w); }
    sum+=far*(1.-sum.a);
    if(m0>.01&&back.a>.01){ vec3 under=back.rgb/back.a*(1.-sum.a)+sum.rgb; sum=mix(sum,vec4(mix(under,me.rgb,H.w<0.?.80:.62),1.),m0); } else if(m0>.01) sum=mix(sum,vec4(me.rgb,1.),m0); }
  gl_FragColor=sum*go; }`;

export interface Arm { on: boolean; boss: boolean; /** half its thickness, m */ core: number; /** how far its cloth hangs out, m */ reach: number; power: number; /** world: line ends now, line ends a moment ago */ a0: Float32Array; b0: Float32Array; a1: Float32Array; b1: Float32Array }
export class Smear {
  readonly mesh: THREE.Mesh; private hold: THREE.WebGLRenderTarget; private d = new Float32Array(MAX * F); private b: THREE.InstancedInterleavedBuffer; private u: Record<string, { value: any }>; private g: THREE.InstancedBufferGeometry;
  private box = new THREE.Box2(); private at = new THREE.Vector2(); private o = new Float32Array(3); private bound = new Float32Array(4); private turn = 0;
  constructor(mat: (v: string, f: string) => THREE.ShaderMaterial) {
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.b = new THREE.InstancedInterleavedBuffer(this.d, F, 1); this.b.setUsage(THREE.DynamicDrawUsage); ['a0', 'b0', 'a1', 'b1', 'box', 'how'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4))); g.instanceCount = 0;
    const m = mat(VS, FS); this.u = m.uniforms; Object.assign(m.uniforms, { uHold: { value: null }, uRes: { value: new THREE.Vector4(1, 1, 1, 1) }, uTap: { value: new THREE.Vector4(10, 5, 1, 0) }, uTan: { value: new THREE.Vector2(1, 1) }, uBox: { value: new THREE.Vector4() } });
    this.hold = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.u.uHold.value = this.hold.texture; this.mesh = new THREE.Mesh(g, m);
  }
  private view(e: ArrayLike<number>, x: number, y: number, z: number) { return -(e[2] * x + e[6] * y + e[10] * z + e[14]); }
  /** screen place (pixels) and distance of a world point */
  private put(cam: THREE.PerspectiveCamera, w: number, h: number, x: number, y: number, z: number, k: number, grow: number) {
    const e = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements, d = this.d, vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], q = Math.max(0.2, this.view(e, x, y, z));
    const X = (p[0] * vx / q * 0.5 + 0.5) * w, Y = (p[5] * vy / q * 0.5 + 0.5) * h, m = grow * p[5] * h * 0.5 / q, b = this.bound; d[k] = X; d[k + 1] = Y; d[k + 2] = q; b[0] = Math.min(b[0], X - m); b[1] = Math.min(b[1], Y - m); b[2] = Math.max(b[2], X + m); b[3] = Math.max(b[3], Y + m);
  }
  /** after the picture is composed and before anything transparent goes on top of it */
  before(r: THREE.WebGLRenderer, comp: THREE.WebGLRenderTarget, cam: THREE.PerspectiveCamera, arms: Arm[], marked: boolean, wide: number, core: number) {
    const w = comp.width, h = comp.height, H = this.hold; if (H.width < w || H.height < h) { H.setSize(Math.max(w, H.width), Math.max(h, H.height)); r.initRenderTarget(H); }
    let n = 0; const e = cam.matrixWorldInverse.elements, d = this.d, near = 0.35; let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const s of arms) { if (!s.on || n >= MAX) continue;
      // keep the part of the line that is in front of the lens at both moments
      let lo = 0, hi = 1; for (let i = 0; i < 2; i++) { const a = i ? s.a1 : s.a0, b = i ? s.b1 : s.b0, za = this.view(e, a[0], a[1], a[2]) - near, zb = this.view(e, b[0], b[1], b[2]) - near; if (za < 0 && zb < 0) hi = -1; else if (za < 0) lo = Math.max(lo, za / (za - zb)); else if (zb < 0) hi = Math.min(hi, za / (za - zb)); }
      if (hi - lo < 0.05) continue; const o = n * F, B = this.bound; B[0] = B[1] = 1e9; B[2] = B[3] = -1e9;
      for (let i = 0; i < 2; i++) { const a = i ? s.a1 : s.a0, b = i ? s.b1 : s.b0; for (let j = 0; j < 2; j++) { const f = j ? hi : lo; this.put(cam, w, h, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, o + i * 8 + j * 4, j ? Math.max(s.reach, s.core * 3) : s.core * 3); } }
      B[0] = Math.max(0, Math.floor(B[0])); B[1] = Math.max(0, Math.floor(B[1])); B[2] = Math.min(w, Math.ceil(B[2])); B[3] = Math.min(h, Math.ceil(B[3])); if (B[2] <= B[0] || B[3] <= B[1]) continue;
      // if nothing moves further than a few pixels there is nothing to smear
      if (Math.hypot(d[o + 4] - d[o + 12], d[o + 5] - d[o + 13]) < 3 && Math.hypot(d[o] - d[o + 8], d[o + 1] - d[o + 9]) < 3) continue;
      for (let i = 0; i < 4; i++) d[o + 16 + i] = B[i]; d[o + 20] = s.core; d[o + 21] = s.reach; d[o + 22] = cam.projectionMatrix.elements[5] * h * 0.5; d[o + 23] = s.boss ? s.power : -s.power; x0 = Math.min(x0, B[0]); y0 = Math.min(y0, B[1]); x1 = Math.max(x1, B[2]); y1 = Math.max(y1, B[3]); n++; }
    this.g.instanceCount = n; this.mesh.visible = n > 0; if (!n) return; this.b.clearUpdateRanges(); this.b.addUpdateRange(0, n * F); this.b.needsUpdate = true;
    this.u.uRes.value.set(1 / w, 1 / h, 1 / H.width, 1 / H.height); this.u.uTap.value.set(wide, core, +marked, this.turn = (this.turn + 0.618034) % 1); this.u.uTan.value.set(1 / cam.projectionMatrix.elements[0], 1 / cam.projectionMatrix.elements[5]);
    this.u.uBox.value.set(x0 + 1, y0 + 1, x1 - 1, y1 - 1); this.box.min.set(x0, y0); this.box.max.set(x1, y1); this.at.set(x0, y0); r.copyTextureToTexture(comp.texture, H.texture, this.box as any, this.at as any);
  }
}
