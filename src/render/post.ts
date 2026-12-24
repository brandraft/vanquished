// Everything after the forward pass: ambient occlusion, volumetric sun, fog-aware composite, bloom, depth of field, grade, upscale.
import * as THREE from 'three';
import { GLSL_DEPTH, Pass, SUN_DIR, U } from './shared.ts';
import type { Targets } from './stage.ts';

// Do not chase a passing patch of sun on a close orbit. Both rates
// converge to the same exposure once the view settles.
export function adaptEye(eye: number, cam: THREE.PerspectiveCamera, dt: number) {
  const e = cam.matrixWorld.elements, look = -(e[8] * SUN_DIR.x + e[9] * SUN_DIR.y + e[10] * SUN_DIR.z);
  // The stop belongs to the two people in the picture. Against the sun they
  // are lit by the sky behind the camera; away from it by a low red sun, under
  // a storm: a stop more light brings mud and iron up to midtones. The composed
  // shots and the walk through the field keep the stop they were painted for.
  const sun = Math.max(0, Math.min(1, look * .62 + .38)), sight = cam.userData.sight, duel = sight && !sight.field;
  const target = duel ? 1.72 - .39 * sun * sun * (3 - 2 * sun) : 1.2 - .10 * sun;
  const rate = duel ? 2.8 - 1.2 * (sight.turn ?? 0) : 1.6;
  return eye + (target - eye) * Math.min(1, dt * rate);
}

export interface FrameIn {
  camera: THREE.PerspectiveCamera; near: THREE.DirectionalLight; far: THREE.DirectionalLight; tier: { ao: number; vol: number }; vol: { density: number; sun: number; ambient: number; noise: number; height: number };
  g: { exposure: number; saturation: number; vignette: number; fade: number; dof: number; focus: number; warmth: number; blur: number; flash: number; night?: number };
  time: number; dt: number; begin: (name: string) => void; end: () => void; fx: THREE.Scene;
}
const IGN = `float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }\n`;
const VP = `uniform vec2 uTan; vec3 vp(vec2 uv,float z){ return vec3((uv*2.-1.)*uTan*z,-z); }\n`;

const HALFZ = `uniform highp sampler2D uD; uniform vec2 uNF; uniform int uDiv; float lin(float z){ return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x)); }
void main(){ gl_FragColor=vec4(lin(texelFetch(uD,min(ivec2(gl_FragCoord.xy)*uDiv,textureSize(uD,0)-1),0).r),0.,0.,1.); }`;

// Horizon-based visibility with cosine weighting, one or two slices, rotated per pixel and cleaned by a depth-aware blur.
const GTAO = `${IGN}${VP}uniform sampler2D uZ; uniform vec2 uRes; uniform int uSlices;
float zAt(ivec2 p){ return texelFetch(uZ,clamp(p,ivec2(0),ivec2(uRes)-1),0).r; }
void main(){
  ivec2 ip=ivec2(gl_FragCoord.xy); float z=zAt(ip); if(z>90.){ gl_FragColor=vec4(1.,z,0.,1.); return; }
  vec2 tx=1./uRes; vec3 P=vp(vUv,z);
  float zl=zAt(ip-ivec2(1,0)),zr=zAt(ip+ivec2(1,0)),zd=zAt(ip-ivec2(0,1)),zu=zAt(ip+ivec2(0,1));
  vec3 dx=abs(zl-z)<abs(zr-z)?P-vp(vUv-vec2(tx.x,0.),zl):vp(vUv+vec2(tx.x,0.),zr)-P;
  vec3 dy=abs(zd-z)<abs(zu-z)?P-vp(vUv-vec2(0.,tx.y),zd):vp(vUv+vec2(0.,tx.y),zu)-P;
  vec3 N=normalize(cross(dx,dy)), V=normalize(-P);
  const float R=.85; float pr=clamp(R/z/uTan.y*.5*uRes.y,3.,uRes.y*.16);
  float n0=ign(gl_FragCoord.xy), n1=fract(n0*7.13+.37*float((ip.x&1)+(ip.y&1)*2)); float vis=0.,open=0.; // open: what the very same slices would see with nothing in the way. A flat floor seen edge on gives .2 or 1.5 by the luck of the slice
  for(int s=0;s<uSlices;s++){
    float a=(float(s)+n0)*3.14159265/float(uSlices); vec2 w=vec2(cos(a),sin(a)); vec3 D=vec3(w,0.);
    vec3 T=normalize(D-dot(D,V)*V), B=cross(T,V); vec3 pn=N-B*dot(N,B); float pl=length(pn)+1e-4; float cn=clamp(dot(pn,V)/pl,-1.,1.); float g=sign(dot(pn,T))*acos(cn);
    float h0=-1.,h1=-1.;
    for(int i=0;i<4;i++){ float t=(float(i)+.35+n1*.65)/4.; t*=t; vec2 o=w*(t*pr+1.2); ivec2 io=ivec2(round(o));
      float za=zAt(ip+io), zb=zAt(ip-io); vec3 A=vp(vUv+vec2(io)*tx,za)-P, C=vp(vUv-vec2(io)*tx,zb)-P; float la=length(A), lb=length(C);
      if(dot(A,N)>.045*la) h0=max(h0,mix(-1.,dot(A,V)/la-.045,clamp(1.6-la*1.6/R,0.,1.))); if(dot(C,N)>.045*lb) h1=max(h1,mix(-1.,dot(C,V)/lb-.045,clamp(1.6-lb*1.6/R,0.,1.))); } // a floor does not stand in its own light
    float a0=g+min(acos(clamp(h0,-1.,1.))-g,1.5708), a1=g+max(-acos(clamp(h1,-1.,1.))-g,-1.5708);
    vis+=pl*.25*((cn+2.*a0*sin(g)-cos(2.*a0-g))+(cn+2.*a1*sin(g)-cos(2.*a1-g))); open+=pl*(cn+g*sin(g)); }
  vis=clamp(vis/max(open,.05),0.,1.); gl_FragColor=vec4(vis,z,0.,1.);
}`;
const AOBLUR = `uniform sampler2D uA; uniform vec2 uDir; void main(){ ivec2 p=ivec2(gl_FragCoord.xy), m=textureSize(uA,0)-1; vec2 c=texelFetch(uA,p,0).rg; float s=c.r,w=1.;
 for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 t=texelFetch(uA,clamp(p+ivec2(uDir)*i,ivec2(0),m),0).rg; float k=exp(-float(i*i)*.12)*exp(-abs(t.g-c.g)*14./(c.g*.25+.6)); s+=t.r*k; w+=k; } gl_FragColor=vec4(s/w,c.g,0.,1.); }`;

function slab() { const N = 128, d = new Uint8Array(N * N * 4), r = new Uint8Array(N * N); let a = 77031; for (let i = 0; i < r.length; i++) { a = (a * 48271) % 2147483647; r[i] = a >> 9 & 255; } for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4; d[o] = r[y * N + x]; d[o + 1] = r[(y + 17) % N * N + (x + 37) % N]; d[o + 3] = 255; } const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
const VOL = `${IGN}#include <unk_fog>
uniform float unkStaticNear; uniform sampler2D uZ,uSlab; uniform highp sampler2DShadow uSN,uSF; uniform mat4 uMN,uMF,uInv; uniform vec3 uCam; uniform vec4 uV; uniform float uVH,uT,uJ; uniform int uSteps; uniform vec2 uTan; uniform vec3 uMote;
// smooth noise in space out of one flat tile: green is red one storey up, so a single look gives both floors
float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 s=textureLod(uSlab,(i.xz+f.xz+i.y*vec2(37.,17.)+.5)/128.,0.).rg; return mix(s.r,s.g,f.y); }
float sun(vec3 p){
  vec3 a=(uMN*vec4(p,1.)).xyz; float v=1.;
  if(all(lessThan(abs(a.xy-.5),vec2(.49)))){
    v=texture(uSN,vec3(a.xy,a.z-.00015));
    if(unkStaticNear<.5) return v;
  }
  a=(uMF*vec4(p,1.)).xyz;
  if(all(lessThan(abs(a.xy-.5),vec2(.49)))) v=min(v,texture(uSF,vec3(a.xy,a.z-.0004)));
  return v;
}
void main(){
  float z=texelFetch(uZ,ivec2(gl_FragCoord.xy),0).r; vec3 v=vec3((vUv*2.-1.)*uTan,-1.); float k=length(v); vec3 d=mat3(uInv)*(v/k); float far=min(z*k,62.);
  float c=dot(d,unkSun); float g=.72; float ph=(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.0796; g=.25; ph=ph*.72+(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.0796*.5;
  vec3 sunC=unkSolar*uV.y*ph*2.2, amb=unkFogColor(d)*uV.z*.4;
  float j=fract(ign(gl_FragCoord.xy)+uJ); vec3 L=vec3(0.); float Tr=1.; float inv=1./float(uSteps), pt=0.;
  for(int i=0;i<uSteps;i++){ float a=(float(i)+1.)*inv, am=(float(i)+j)*inv; float t1=far*a*a*.6+far*a*.4, tm=far*am*am*.6+far*am*.4; float dt=t1-pt; pt=t1;
    vec3 p=uCam+d*tm; float hy=max(p.y,0.);
    float n=n3(vec3(p.x*.16+uT*.10,p.y*.35-uT*.02,p.z*.16+uT*.045)); n=n*.65+.35*n3(vec3(p.x*.47-uT*.07,p.y*.9,p.z*.47+uT*.12)); n=smoothstep(.30,.78,n);
    float dens=uV.x*(.0022*exp(-hy*.13)+(.0125*mix(.6,n,uV.w))*exp(-hy/uVH)); dens*=mix(.12,1.,smoothstep(5.,24.,tm)); float od=dens*dt, tr=exp(-od);
    L+=Tr*(1.-tr)*(sunC*sun(p)+amb); Tr*=tr; }
  gl_FragColor=vec4(L,Tr);
}`;
// The haze remembers. One invalid pixel in its past would be blended into every
// later frame and spread until the picture is black, so nothing invalid gets in or out.
const SAFE = `vec4 safe(vec4 v,vec4 d){ return any(isnan(v))||any(isinf(v))||any(greaterThan(abs(v),vec4(4e3)))?d:v; }\n`;
const TEMPORAL = `${SAFE}uniform sampler2D uN,uH,uZ; uniform mat4 uInv,uPrev; uniform vec2 uTan; uniform vec3 uCam; uniform float uK; uniform vec2 uRes;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy), m=ivec2(uRes)-1; const vec4 none=vec4(0.,0.,0.,1.); vec4 c=safe(texelFetch(uN,p,0),none),a=c,b=c,s=c; 
 for(int i=0;i<4;i++){ ivec2 o=ivec2(i==0?1:i==1?-1:0,i==2?1:i==3?-1:0); vec4 t=safe(texelFetch(uN,clamp(p+o,ivec2(0),m),0),c); a=min(a,t); b=max(b,t); s+=t; t=safe(texelFetch(uN,clamp(p+o.yx+o,ivec2(0),m),0),c); a=min(a,t); b=max(b,t); s+=t; }
 s/=9.; float z=min(texelFetch(uZ,p,0).r,40.); vec3 w=uCam+mat3(uInv)*vec3((vUv*2.-1.)*uTan*z,-z); vec4 q=uPrev*vec4(w,1.); vec2 uv=q.xy/q.w*.5+.5;
 vec4 e=(b-a)*.35; bool seen=uK>0.&&q.w>1e-4&&all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.))); if(!seen){ gl_FragColor=s; return; }
 vec4 h=clamp(safe(texture2D(uH,uv),s),a-e,b+e); gl_FragColor=safe(mix(s,h,uK),s); }`;

const COMP = `${SAFE}#include <unk_fog>
uniform sampler2D uC,uAO,uVol,uZ; uniform highp sampler2D uD; uniform vec2 uNF,uTan,uHR; uniform mat4 uInv; uniform vec3 uCam; uniform float uHasVol;
void main(){ vec4 src=texture2D(uC,vUv); vec3 c=src.rgb; float zr=texelFetch(uD,ivec2(gl_FragCoord.xy),0).r; float z=uNF.x*uNF.y/(uNF.y-zr*(uNF.y-uNF.x));
  vec2 h=vUv*uHR-.5; ivec2 b=ivec2(floor(h)), m=ivec2(uHR)-1; vec2 f=fract(h); float ws=0.; float ao=0.; vec4 v=vec4(0.);
  for(int i=0;i<4;i++){ ivec2 o=ivec2(i&1,i>>1), q=clamp(b+o,ivec2(0),m); float hz=texelFetch(uZ,q,0).r; vec2 bw=mix(1.-f,f,vec2(o)); float w=bw.x*bw.y/(.0006+min(abs(hz-z)/z,1.)); ws+=w;
    #ifdef HAS_AO
      ao+=w*texelFetch(uAO,q,0).r;
    #endif
    v+=w*texelFetch(uVol,q,0);
  }
  ao/=ws; v/=ws;
  #ifdef HAS_AO
  if(zr<1.){ vec3 d=mat3(uInv)*vec3((vUv*2.-1.)*uTan,-1.); float l=length(d); float fa=unkFogAmount(uCam,d/l,l*z); float lum=dot(c,vec3(.3,.6,.1)); ao=mix(ao*ao*.55+ao*.45,1.,clamp(fa*1.15+smoothstep(.15,1.4,lum)*.75,0.,1.)); vec3 ta=mix(vec3(ao),vec3(1.),vec3(.10,.06,.05)*(1.-ao)); c*=ta; }
  #endif
  if(uHasVol>.5) c=c*v.a+v.rgb;
  gl_FragColor=vec4(max(safe(vec4(c,1.),vec4(0.,0.,0.,1.)).rgb,0.),clamp(src.a,0.,2.)); }` /* alpha carries what the scene marked as steel in motion, 0 his, 2 the player's: see smear.ts */;

const DOWN = `uniform sampler2D uC; uniform vec2 uT; uniform float uFirst; vec3 s(vec2 o){ return texture2D(uC,vUv+o*uT).rgb; }
vec3 pre(vec3 c){ if(uFirst<.5) return c; float m=max(c.r,max(c.g,c.b)); float k=clamp(m-.62,0.,.9); k=k*k/1.8; c*=max(k,m-1.05)/max(m,1e-4); return min(c,vec3(14.)); }
float kw(vec3 c){ return uFirst<.5?1.:1./(1.+max(c.r,max(c.g,c.b))); }
void main(){ vec3 a=s(vec2(-1,-1)),b=s(vec2(1,-1)),c=s(vec2(-1,1)),d=s(vec2(1,1)),e=s(vec2(0)); vec3 f=s(vec2(-2,-2)),g=s(vec2(0,-2)),h=s(vec2(2,-2)),i=s(vec2(-2,0)),j=s(vec2(2,0)),k=s(vec2(-2,2)),l=s(vec2(0,2)),m=s(vec2(2,2));
 vec3 A=(a+b+c+d)*.25,B=(f+g+i+e)*.25,C=(g+h+e+j)*.25,D=(i+e+k+l)*.25,E=(e+j+l+m)*.25; A=pre(A);B=pre(B);C=pre(C);D=pre(D);E=pre(E); float wa=.5*kw(A),wb=.125*kw(B),wc=.125*kw(C),wd=.125*kw(D),we=.125*kw(E);
 gl_FragColor=vec4((A*wa+B*wb+C*wc+D*wd+E*we)/(wa+wb+wc+wd+we),1.); }`;
const UP = `uniform sampler2D uC,uB; uniform vec2 uT; uniform float uW,uS; vec3 s(vec2 o){ return texture2D(uC,vUv+o*uT).rgb; }
void main(){ vec3 c=s(vec2(0))*4.+(s(vec2(1,0))+s(vec2(-1,0))+s(vec2(0,1))+s(vec2(0,-1)))*2.+s(vec2(1,1))+s(vec2(-1,1))+s(vec2(1,-1))+s(vec2(-1,-1)); gl_FragColor=vec4(texture2D(uB,vUv).rgb*uW+c/16.*uS,1.); }`;

const COC = `float coc(float z){ return uDof.w>.001?max(uDof.w,0.):clamp(abs(z-uDof.y)/z*uDof.y*uDof.x*.22-.02,0.,1.); }`;
const DOFPRE = `uniform sampler2D uC,uZ; uniform vec4 uDof; ${COC} void main(){ float z=texture2D(uZ,vUv).r; gl_FragColor=vec4(min(texture2D(uC,vUv).rgb,vec3(3.5)),coc(z)*(z<uDof.y?-1.:1.)); }`;
const DOF = `${IGN}uniform sampler2D uC; uniform vec2 uT; void main(){ vec4 c=texture2D(uC,vUv); float n=ign(gl_FragCoord.xy)*6.283; vec3 s=c.rgb; float w=1.; const float R=15.;
 for(int i=0;i<36;i++){ float r=sqrt((float(i)+.5)/36.), a=float(i)*2.39996+n; vec2 o=vec2(cos(a),sin(a))*r; vec4 t=texture2D(uC,vUv+o*R*uT); float tc=abs(t.a), cc=t.a>c.a+.05?min(tc,abs(c.a)*1.5):tc; float k=smoothstep(r-.12,r+.02,cc+.02); k*=1.+dot(t.rgb,vec3(.25)); s+=t.rgb*k; w+=k; }
 gl_FragColor=vec4(s/w,min(abs(c.a)+.0,1.)); }`;

const GRADE = /* glsl */`
uniform vec4 uG,uG2; // exposure saturation warmth flash · vignette fade night open
vec3 curve(vec3 x){ // soft toe, straight middle, long shoulder
  const float P=1.,a=1.02,m=.20,l=.32,c=1.04; float l0=((P-m)*l)/a, S0=m+l0, S1=m+a*l0, C2=(a*P)/(P-S1), CP=-C2/P;
  vec3 w0=1.-smoothstep(vec3(0.),vec3(m),x), w2=step(vec3(m+l0),x), w1=1.-w0-w2;
  vec3 T=m*pow(x/m,vec3(c)), L=m+a*(x-m), S=P-(P-S1)*exp(CP*(x-S0)); return T*w0+L*w1+S*w2; }
vec3 grade(vec3 c){
  c*=uG.x; float l=dot(c,vec3(.2126,.7152,.0722));
  // in the fight nobody may drown: light is let into the deep end only, hue and highlights stay
  { float k=1.+(.27+uG2.w*.77)*exp(-l*14.); c*=k; l*=k; }
  // split toning: cold low end, honeyed high end
  c*=mix(vec3(.90,.98,1.13),vec3(1.045,1.,.93),smoothstep(.02,.55,l)); c=mix(c,c*vec3(1.14,1.,.80),uG.z); c=mix(c,dot(c,vec3(.30,.55,.15))*vec3(.46,.66,1.08),uG2.z);
  vec3 pc=curve(c); float mx=max(c.r,max(c.g,c.b))+1e-5; vec3 cm=curve(vec3(mx)), hp=c/mx*cm; hp=mix(hp,cm,smoothstep(1.2,7.,mx)*.8);
  c=mix(pc,hp,.45); l=dot(c,vec3(.2126,.7152,.0722)); return max(mix(vec3(l),c,uG.y*.94),0.); }
vec3 toS(vec3 c){ return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c)); }
`;
const FINISH = `${IGN}${GRADE}uniform sampler2D uC,uB,uF; uniform highp sampler2D uZ; uniform vec2 uNF; uniform vec4 uDof; uniform float uAsp; ${COC}
void main(){ vec3 c=texture2D(uC,vUv).rgb;
  #ifdef DOF
  { vec2 px=1.4/vec2(textureSize(uF,0)); vec4 f=(texture2D(uF,vUv+px)+texture2D(uF,vUv-px)+texture2D(uF,vUv+px*vec2(1.,-1.))+texture2D(uF,vUv+px*vec2(-1.,1.)))*.25; 
    // Choose the blur at this surface. A neighbouring sky sample must never
    // pull an in-focus silhouette into the background blur.
    float z=texelFetch(uZ,ivec2(gl_FragCoord.xy),0).r;
    float k=smoothstep(.05,.28,coc(uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x))));
    c=mix(c,f.rgb,k); }
  #endif
  c+=texture2D(uB,vUv).rgb; c+=uG.w*vec3(1.,.86,.62)*1.6;
  vec2 q=(vUv-.5)*vec2(mix(1.,uAsp,.35),1.); float v=1.-uG2.x*mix(.52,.34,uG2.w)*smoothstep(.18,.95,length(q)*1.28); c*=v;
  c=toS(grade(c)); c*=1.-uG2.y; c+=(ign(gl_FragCoord.xy)+ign(gl_FragCoord.xy+61.7)-1.)/255.;
  gl_FragColor=vec4(c,dot(c,vec3(.299,.587,.114))); }`;
// Edge smoothing, upscaling and sharpening share the same taps.
const FINAL = `uniform sampler2D uC; uniform vec2 uT; uniform float uTime,uSharp,uGrain,uUpscale;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ vec4 m=texture2D(uC,vUv),n=texture2D(uC,vUv+vec2(0.,uT.y)),s=texture2D(uC,vUv-vec2(0.,uT.y)),e=texture2D(uC,vUv+vec2(uT.x,0.)),w=texture2D(uC,vUv-vec2(uT.x,0.));
  // Prefer the continuous diagonal when a silhouette crosses a source
  // texel. The two triangular interpolants agree on grid points and never
  // overshoot the four source colours, even across the disc of the sun.
  // Where the five taps agree there is no silhouette, and nothing to correct.
  float lo=min(m.a,min(min(n.a,s.a),min(e.a,w.a))), hi=max(m.a,max(max(n.a,s.a),max(e.a,w.a)));
  if(uUpscale>.5&&hi-lo>.03){
    vec2 q=vUv/uT-.5, f=fract(q), uv=(floor(q)+.5)*uT;
    vec4 a=texture2D(uC,uv),b=texture2D(uC,uv+vec2(uT.x,0.)),c=texture2D(uC,uv+vec2(0.,uT.y)),d=texture2D(uC,uv+uT);
    float diff=abs(b.a-c.a)-abs(a.a-d.a);
    float k=diff>0.?min(f.x,f.y)-f.x*f.y:max(0.,f.x+f.y-1.)-f.x*f.y;
    m+=(a+d-b-c)*k*smoothstep(.035,.22,abs(diff))*.72; lo=min(lo,m.a); hi=max(hi,m.a);
  }
  vec3 c=m.rgb;
  float con=hi-lo; if(con>max(.045,hi*.11)){ float ne=texture2D(uC,vUv+uT*.75).a, sw=texture2D(uC,vUv-uT*.75).a, nw=texture2D(uC,vUv+uT*vec2(-.75,.75)).a, se=texture2D(uC,vUv+uT*vec2(.75,-.75)).a; vec2 d=vec2(-((nw+ne)-(sw+se)),((nw+sw)-(ne+se))); d.x=-(nw+ne-sw-se); d.y=(nw+sw-ne-se); float r=max((nw+ne+sw+se)*.03,.008); d=clamp(d/(min(abs(d.x),abs(d.y))+r),-5.,5.)*uT;
    vec3 a=.5*(texture2D(uC,vUv-d*.1667).rgb+texture2D(uC,vUv+d*.1667).rgb), b=a*.5+.25*(texture2D(uC,vUv-d*.5).rgb+texture2D(uC,vUv+d*.5).rgb); float lb=dot(b,vec3(.299,.587,.114)); c=(lb<lo||lb>hi)?a:b; }
  vec3 mn=min(m.rgb,min(min(n.rgb,s.rgb),min(e.rgb,w.rgb))), mxx=max(m.rgb,max(max(n.rgb,s.rgb),max(e.rgb,w.rgb))); vec3 av=(n.rgb+s.rgb+e.rgb+w.rgb)*.25;
  vec3 sh=c+(m.rgb-av)*uSharp*(1.-smoothstep(.12,.5,con)*.7); c=clamp(sh,mn-.02,mxx+.02);
  float g=h(gl_FragCoord.xy+fract(uTime*7.13)*917.)+h(gl_FragCoord.xy*1.37+fract(uTime*3.7)*433.)-1.; float l=dot(c,vec3(.333)); c+=g*uGrain*(.35+.65*(1.-l))*smoothstep(-.02,.10,l);
  gl_FragColor=vec4(c,1.); }`;

const v2 = () => ({ value: new THREE.Vector2() }), v4 = () => ({ value: new THREE.Vector4() }), nil = () => ({ value: null as any });
const WEIGHTS = [0.09, 0.075, 0.06, 0.05, 0.05, 0.055];
export class Post {
  private r: THREE.WebGLRenderer; private frameNo = 0; private eye = 1.12; private open = 0; private histOk = false; private hist = 0; private z = { value: null as any }; 
  private inv = new THREE.Matrix4(); private prev = new THREE.Matrix4(); private tan = new THREE.Vector2(); private nf = new THREE.Vector2(); private hr = new THREE.Vector2(); private cam = new THREE.Vector3(); private dof = new THREE.Vector4();
  private g1 = new THREE.Vector4(1, 1, 0, 0); private g2 = new THREE.Vector4(1, 0, 0, 0);
  halfz: Pass; ao: Pass; aob: Pass; volp: Pass; temp: Pass; comp: Pass; compAO: Pass; down: Pass; up: Pass; dpre: Pass; dgat: Pass; fin: Pass; finD: Pass; last: Pass;
  constructor(r: THREE.WebGLRenderer) {
    this.r = r; 
    const t = { value: this.tan }, i = { value: this.inv }, nf = { value: this.nf }, hr = { value: this.hr }, c = { value: this.cam }, z = this.z, d = { value: this.dof }, g = { value: this.g1 }, h = { value: this.g2 };
    this.halfz = new Pass(HALFZ, { uD: nil(), uNF: nf, uDiv: { value: 2 } });
    this.ao = new Pass(GTAO, { uZ: z, uRes: hr, uTan: t, uSlices: { value: 2 } }); this.aob = new Pass(AOBLUR, { uA: nil(), uDir: v2() });
    this.volp = new Pass(VOL, { uZ: z, uSlab: { value: slab() }, uSN: nil(), uSF: nil(), uMN: { value: null }, uMF: { value: null }, uInv: i, uCam: c, uV: v4(), uVH: { value: 1.6 }, uT: { value: 0 }, uJ: { value: 0 }, uSteps: { value: 12 }, uTan: t });
    this.temp = new Pass(TEMPORAL, { uN: nil(), uH: nil(), uZ: z, uInv: i, uPrev: { value: this.prev }, uTan: t, uCam: c, uK: { value: 0 }, uRes: hr });
    this.comp = new Pass(COMP, { uC: nil(), uAO: nil(), uVol: nil(), uZ: z, uD: nil(), uNF: nf, uTan: t, uHR: hr, uInv: i, uCam: c, uHasVol: { value: 1 } });
    this.compAO = new Pass(COMP, this.comp.u, { defines: { HAS_AO: 1 } });
    this.down = new Pass(DOWN, { uC: nil(), uT: v2(), uFirst: { value: 0 } }); this.up = new Pass(UP, { uC: nil(), uB: nil(), uT: v2(), uW: { value: 1 }, uS: { value: 1 } });
    this.dpre = new Pass(DOFPRE, { uC: nil(), uZ: z, uDof: d }); this.dgat = new Pass(DOF, { uC: nil(), uT: v2() });
    const fu = () => ({ uC: nil(), uB: nil(), uF: nil(), uZ: this.halfz.u.uD, uNF: nf, uDof: d, uG: g, uG2: h, uAsp: { value: 1.7 } }); this.fin = new Pass(FINISH, fu()); this.finD = new Pass(FINISH, fu(), { defines: { DOF: '' } });
    this.last = new Pass(FINAL, { uC: nil(), uT: v2(), uTime: { value: 0 }, uUpscale: { value: 0 }, uSharp: { value: 0.22 }, uGrain: { value: 0.02 } });
  }
  resetHistory() { this.histOk = false; }
  async compile(_T: Targets) { for (const p of [this.halfz, this.ao, this.aob, this.volp, this.temp, this.comp, this.down, this.up, this.dpre, this.dgat, this.fin, this.finD, this.last]) await p.compile(this.r); }
  frame(T: Targets, f: FrameIn) {
    const r = this.r, cam = f.camera, hw = Math.ceil(T.w / 2), hh = Math.ceil(T.h / 2); this.frameNo++;
    this.z.value = T.hz.texture;
    this.hr.set(T.hz.width, T.hz.height); this.nf.set(cam.near, cam.far); this.tan.y = Math.tan(cam.fov * Math.PI / 360); this.tan.x = this.tan.y * cam.aspect; this.inv.copy(cam.matrixWorld); this.cam.setFromMatrixPosition(cam.matrixWorld);
    const depth = T.main.depthTexture; const useAO = T.ao.length > 0, useVol = T.vol.length > 0 && !!f.far.shadow.map;
    { f.begin('ao');
      this.halfz.u.uDiv.value = useAO ? 2 : 4; this.halfz.u.uD.value = depth; this.halfz.run(r, T.hz);
      if (useAO) { this.ao.u.uSlices.value = f.tier.ao; this.ao.run(r, T.ao[0]); this.aob.u.uA.value = T.ao[0].texture; this.aob.u.uDir.value.set(1, 0); this.aob.run(r, T.ao[1]); this.aob.u.uA.value = T.ao[1].texture; this.aob.u.uDir.value.set(0, 1); this.aob.run(r, T.ao[0]); }
      f.end();
    }
    if (useVol) { f.begin('vol');
      const u = this.volp.u; u.uSN.value = f.near.shadow.map!.depthTexture; u.uSF.value = f.far.shadow.map!.depthTexture; u.uMN.value = f.near.shadow.matrix; u.uMF.value = f.far.shadow.matrix;
      u.uV.value.set(f.vol.density, f.vol.sun, f.vol.ambient, f.vol.noise); u.uVH.value = f.vol.height; u.uT.value = f.time; u.uJ.value = (this.frameNo * 0.61803399) % 1; u.uSteps.value = f.tier.vol; this.volp.run(r, T.vol[0]);
      const a = 1 + this.hist, b = 2 - this.hist; this.temp.u.uN.value = T.vol[0].texture; this.temp.u.uH.value = T.vol[a].texture; this.temp.u.uK.value = this.histOk ? 0.88 : 0; this.temp.run(r, T.vol[b]); this.hist ^= 1; this.histOk = true;
      f.end();
    }
    this.prev.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    { f.begin('comp');
      const u = this.comp.u; u.uC.value = T.main.texture; u.uD.value = depth; u.uAO.value = useAO ? T.ao[0].texture : null; u.uVol.value = useVol ? T.vol[1 + this.hist].texture : T.hz.texture; u.uHasVol.value = +useVol; (useAO ? this.compAO : this.comp).run(r, T.comp);
      f.end();
    }
    { f.begin('fx'); f.fx.userData.before?.(r, T.comp, cam, T.ao.length > 0); if (f.fx.children.length) { r.setRenderTarget(T.comp); r.render(f.fx, cam); } f.end(); }
    { f.begin('bloom');
      let src: THREE.WebGLRenderTarget = T.comp; const n = T.bloom.length;
      for (let i = 0; i < n; i++) { this.down.u.uC.value = src.texture; this.down.u.uT.value.set(1 / src.width, 1 / src.height); this.down.u.uFirst.value = i ? 0 : 1; this.down.run(r, T.bloom[i]); src = T.bloom[i]; }
      const W = WEIGHTS; src = T.bloom[n - 1]; let s = W[n - 1];
      for (let i = n - 2; i >= 0; i--) { this.up.u.uC.value = src.texture; this.up.u.uB.value = T.bloom[i].texture; this.up.u.uT.value.set(1 / src.width, 1 / src.height); this.up.u.uW.value = W[i]; this.up.u.uS.value = s; this.up.run(r, T.up[i]); src = T.up[i]; s = 1; }
      f.end();
    }
    const blurring = f.g.dof > 0.004 || f.g.blur > 0.004; this.dof.set(f.g.dof, f.g.focus, 0, f.g.blur > 0.004 ? f.g.blur : 0);
    if (blurring) { f.begin('dof'); const D = T.dofTargets(); this.dpre.u.uC.value = T.comp.texture; this.dpre.run(r, D[0]); this.dgat.u.uC.value = D[0].texture; this.dgat.u.uT.value.set(1 / hw, 1 / hh).multiplyScalar(T.h / 810); this.dgat.run(r, D[1]); f.end(); }
    { f.begin('final');
      this.eye = adaptEye(this.eye, cam, f.dt); { const s = cam.userData.sight, d = s && !s.field ? 1 : 0; this.open += (d - this.open) * Math.min(1, f.dt * 2); }
      this.g1.set(f.g.exposure * this.eye, f.g.saturation, f.g.warmth, f.g.flash); this.g2.set(f.g.vignette, f.g.fade, f.g.night ?? 0, this.open);
      const p = blurring ? this.finD : this.fin; p.u.uC.value = T.comp.texture; p.u.uB.value = T.up[0].texture; p.u.uF.value = blurring ? T.dof[1].texture : null; p.u.uAsp.value = cam.aspect; p.run(r, T.ldr);
      const l = this.last.u; l.uUpscale.value = +(T.w < r.domElement.width); l.uSharp.value = useAO ? .30 : .19; l.uC.value = T.ldr.texture; l.uT.value.set(1 / T.w, 1 / T.h); l.uTime.value = f.time % 60; this.last.run(r, null);
      f.end();
    }
  }
}
void GLSL_DEPTH; void U;
