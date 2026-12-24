// Procedural close-up detail: every material layer is painted by a shader into two 2D texture arrays at start-up.
//   unkDetA: rgb = sqrt(albedo), a = height     unkDetB: rg = normal xy, b = roughness, a = metalness
import * as THREE from 'three';
import { Pass, U } from './shared.ts';

export const LAYERS = ['iron', 'leather', 'mail', 'clothRed', 'gambeson', 'gilt', 'wood', 'rope', 'bone', 'steel', 'root', 'clothGrey', 'brass', 'rag', 'stone', 'peat', 'mud', 'moss', 'skin', 'glove'] as const;
export type Layer = typeof LAYERS[number];
/** size of one tile in metres · normal strength */
export const TILE = [0.42, 0.12, 0.11, 0.085, 0.035, 0.22, 0.30, 0.055, 0.22, 0.34, 0.20, 0.028, 0.22, 0.045, 1.3, 1.5, 1.7, 0.5, 0.05, 0.045];
export const BUMP = [0.75, 0.8, 1.15, 0.6, 0.7, 0.45, 0.9, 1.1, 0.5, 0.4, 1.1, 0.65, 0.6, 0.9, 1.0, 1.1, 0.8, 1.0, 0.6, 0.7];

const LIB = /* glsl */`
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float pn(vec2 p,vec2 r){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); vec2 a=mod(i,r),b=mod(i+1.,r); return mix(mix(h2(a),h2(vec2(b.x,a.y)),f.x),mix(h2(vec2(a.x,b.y)),h2(b),f.x),f.y); }
float pf(vec2 u,vec2 r,int n){ float a=.5,s=0.,w=0.; for(int i=0;i<n;i++){ s+=a*pn(u*r+float(i)*17.,r); w+=a; r*=2.; a*=.5; } return s/w; }
// cellular: x = F1, y = F2, z = cell hash
vec3 pv(vec2 u,vec2 r){ vec2 p=u*r,i=floor(p),f=fract(p); float a=9.,b=9.,id=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),c=mod(i+g,r),o=h22(c+3.1); float d=length(g+o-f); if(d<a){ b=a; a=d; id=h2(c+9.7); } else if(d<b) b=d; } return vec3(a,b,id); }
// scratch field: sparse thin lines at an integer slope so that it tiles
float scr(vec2 u,vec2 k,float n,float w,float amt){ float c=dot(u,k)*n, i=floor(c), f=abs(fract(c)-.5); float t=dot(u,vec2(-k.y,k.x)); float id=h2(vec2(mod(i,n*8.),k.x*7.+k.y)); float a=pn(vec2(t*6.+id*40.,mod(i,n*8.)),vec2(6.*(k.x*k.x+k.y*k.y),n*8.)); return (1.-smoothstep(0.,w,f))*step(1.-amt,id)*smoothstep(.35,.75,a); }
float weave(vec2 u,float n,out float over,out vec2 cell){ vec2 p=u*n; vec2 i=floor(p),f=fract(p)-.5; float ck=mod(i.x+i.y,2.); over=ck; cell=i; vec2 q=ck>.5?f:f.yx; float across=1.-pow(abs(q.x)*2.,3.4); float along=cos(q.y*3.14159)*.42+.58; return max(across,0.)*along; }
`;
// one function per look: returns height, writes albedo, roughness, metalness
const LOOK = /* glsl */`
float look(int L,vec2 u,out vec3 c,out float r,out float m){
  c=vec3(.2); r=.6; m=0.; float h=.5;
  if(L==0||L==9||L==5||L==12){ // metals
    vec3 v=pv(u+pf(u,vec2(6.),3)*.05,vec2(9.)); float ham=smoothstep(0.,.9,v.x); float n=pf(u,vec2(4.),6), nf=pf(u+.31,vec2(40.),4);
    vec3 pt=pv(u,vec2(46.)); float pit=smoothstep(.34,.08,pt.x)*step(.62,pt.z)*smoothstep(.42,.62,pf(u+.7,vec2(5.),4)); vec3 pt2=pv(u+.37,vec2(110.)); float pit2=smoothstep(.4,.1,pt2.x)*step(.55,pt2.z);
    float s=max(max(scr(u,vec2(1.,3.),11.,.05,.35),scr(u,vec2(-2.,1.),13.,.05,.32)),max(scr(u,vec2(3.,-1.),9.,.045,.35),scr(u,vec2(1.,1.),23.,.06,.22)*.7));
    if(L==0){ float rust=smoothstep(.60,.80,n*.72+nf*.28+pit*.24);
      c=mix(vec3(.150,.145,.142),vec3(.082,.078,.077),smoothstep(.3,.7,pf(u+.13,vec2(7.),5))); c=mix(c,vec3(.30,.288,.275),s*.7); r=mix(.40,.60,nf)+pit*.2-s*.10; m=1.;
      vec3 rc=mix(vec3(.105,.042,.018),vec3(.25,.105,.036),pf(u+.5,vec2(24.),4)); c=mix(c,rc,rust*.9); r=mix(r,.92,rust); m=1.-rust*.88; c*=1.-pit*.55; c*=1.-pit2*.18;
      h=.55-ham*.16+n*.10+nf*.05-pit*.34-pit2*.09-s*.10+rust*(nf-.35)*.22; }
    if(L==9){ float g=pn(vec2(u.x*170.,u.y*5.),vec2(170.,5.))*.6+pn(vec2(u.x*340.,u.y*9.),vec2(340.,9.))*.4; float sp=smoothstep(.60,.74,n*.7+nf*.3);
      c=mix(vec3(.50,.49,.475),vec3(.34,.33,.32),smoothstep(.35,.7,n)); c*=.88+.24*g; c=mix(c,vec3(.20,.105,.05),sp*.8); r=mix(.25,.40,g)+sp*.4-s*.05; m=1.-sp*.8; h=.5+(g-.5)*.10-s*.16-sp*nf*.16-pit*.12+n*.06; }
    if(L==5){ float wn=smoothstep(.52,.70,n*.6+nf*.4); c=mix(vec3(.80,.545,.215),vec3(.60,.36,.12),pf(u+.2,vec2(9.),4)); c=mix(c,vec3(.13,.10,.075),wn*.85); r=mix(.30,.46,nf)+wn*.2; m=1.; h=.5+n*.12-s*.14-pit*.2-wn*.10; }
    if(L==12){ float tn=smoothstep(.40,.66,n*.7+nf*.3); c=mix(vec3(.62,.42,.18),vec3(.13,.095,.05),tn); c=mix(c,vec3(.10,.15,.11),smoothstep(.66,.8,n)*.7); r=mix(.32,.62,tn); m=1.-smoothstep(.66,.8,n)*.7; h=.5+n*.1-s*.12-pit*.2; }
  } else if(L==1){ vec2 w=u+vec2(pf(u,vec2(5.),4),pf(u+.4,vec2(5.),4))*.05; vec3 v=pv(w,vec2(34.)); float g=smoothstep(.02,.22,v.y-v.x); vec3 v2=pv(w+.2,vec2(6.,9.)); float cr=1.-smoothstep(.0,.07,v2.y-v2.x); cr*=smoothstep(.35,.65,pf(u+.8,vec2(4.),3)); float n=pf(u,vec2(4.),6);
    c=mix(vec3(.078,.043,.024),vec3(.032,.020,.014),n); c=mix(c,vec3(.17,.115,.072),smoothstep(.58,.78,pf(u+.3,vec2(11.),5))*.55); c*=.75+.25*g; c*=1.-cr*.5; r=mix(.62,.46,g*(1.-n))+cr*.2; h=.45+g*.16+n*.22-cr*.34; }
  else if(L==2){ // interlinked rings, staggered rows
    const float N=12.; vec2 p=u*vec2(N,N); h=0.; float best=-9.; float id=0.; vec2 bq=vec2(0.);
    for(int k=0;k<2;k++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float o=float(k)*.5; vec2 b=floor(p-vec2(o,o)); vec2 cc=b+vec2(x,y)+.5+vec2(o); vec2 q=p-cc; vec2 j=(h22(mod(cc,N)+2.)-.5)*.09; q-=j; float rr=length(q*vec2(1.,1.06)); float d=abs(rr-.47)/.135; if(d<1.){ float z=sqrt(1.-d*d)*.36+(k==0?q.y:-q.y)*.62; if(z>best){ best=z; id=h2(mod(cc,N)+5.); bq=q; } } }
    float on=step(-8.,best); float n=pf(u,vec2(5.),5); c=mix(vec3(.004),mix(vec3(.30,.29,.28),vec3(.16,.15,.145),id),on); float ru=smoothstep(.55,1.,id)*.45*on; c=mix(c,vec3(.10,.050,.024),ru); r=on>.5?mix(.34,.62,id):1.; m=on*(1.-ru*.6); h=on>.5?.5+best*.55:.05; }
  else if(L==3||L==4||L==11||L==13){ float N=L==3?30.:L==4?24.:L==11?34.:20.; vec2 w=u+(vec2(pf(u,vec2(6.),3),pf(u+.5,vec2(6.),3))-.5)*(L==13?.045:.018); float o; vec2 ce; 
    if(L==11){ vec2 q=w*N; float row=floor(q.y); q.x+=mod(row,4.)*.25*2.; }
    float t=weave(w,N,o,ce); vec2 cm=mod(ce,N); float th=h2(o>.5?vec2(cm.x,3.):vec2(cm.y,8.)); float fib=pn(vec2(w.x*N*6.,w.y*N*6.),vec2(N*6.)); float n=pf(u,vec2(3.),6), nm=pf(u+.4,vec2(12.),4); t*=.75+.4*th;
    vec3 a,b; if(L==3){ a=vec3(.142,.0155,.0098); b=vec3(.052,.0068,.0056); } else if(L==4){ a=vec3(.135,.108,.074); b=vec3(.055,.042,.029); } else if(L==11){ a=vec3(.047,.056,.072); b=vec3(.018,.022,.030); } else { a=vec3(.098,.080,.060); b=vec3(.032,.025,.019); }
    c=mix(b,a,clamp(t*.75+.2,0.,1.)); c*=mix(.86,1.12,n)*(.84+.32*th)*(.9+.2*fib); float fade=smoothstep(.55,.80,nm*.6+n*.4); c=mix(c,vec3(dot(c,vec3(.45,.4,.15)))*vec3(1.22,1.08,.95)+.008,fade*.15);
    float hole=L==13?.6*smoothstep(.70,.78,pf(u+.9,vec2(9.),4)):0.; c*=1.-hole*.85; r=.95-.1*t; h=.15+t*.62+fib*.13+n*.1-hole*.4; }
  else if(L==6){ float n=pf(u,vec2(3.),4); float x=u.x+ (pf(u*vec2(1.,1.),vec2(4.,2.),3)-.5)*.10; float ring=pn(vec2(x*22.,u.y*1.5+.0),vec2(22.,3.)); float fi=pn(vec2(u.x*150.,u.y*5.),vec2(150.,5.))*.6+pn(vec2(u.x*300.,u.y*11.),vec2(300.,11.))*.4; float ck=smoothstep(.80,.90,1.-abs(pn(vec2((x+.13)*24.,u.y*2.),vec2(24.,2.))*2.-1.))*smoothstep(.45,.7,pn(vec2(u.x*17.,u.y*3.),vec2(17.,3.)));
    c=mix(vec3(.092,.064,.042),vec3(.036,.025,.017),ring*.6+fi*.4); c=mix(c,vec3(.118,.106,.092),smoothstep(.45,.75,n)*.4); c*=1.-ck*.8; r=.86-fi*.12; h=.5+fi*.24+ring*.14-ck*.5; }
  else if(L==7){ float k=u.y*4.+u.x*4.; float s=fract(k); float st=sqrt(max(0.,1.-pow(s*2.-1.,2.))); float fb=pn(vec2((u.y-u.x*2.)*64.,(u.x*3.+u.y)*10.),vec2(64.,10.)); fb=pn(vec2(u.x*16.+u.y*48.,u.y*16.-u.x*48.),vec2(64.)); float n=pf(u,vec2(4.),4);
    c=mix(vec3(.055,.040,.026),vec3(.23,.175,.112),st*.7+fb*.3)*mix(.7,1.2,n); r=.93; h=st*.72+fb*.2; }
  else if(L==8){ float n=pf(u,vec2(4.),6); vec3 v=pv(u+n*.06,vec2(7.,4.)); float ck=(1.-smoothstep(0.,.035,v.y-v.x))*smoothstep(.45,.6,pf(u+.6,vec2(5.),3)); float po=step(.7,pv(u,vec2(70.)).z)*smoothstep(.3,.1,pv(u,vec2(70.)).x); c=mix(vec3(.30,.25,.175),vec3(.17,.125,.075),smoothstep(.30,.80,n)); c*=1.-ck*.7; c*=1.-po*.3; r=.58+n*.2; h=.5+n*.2-ck*.4-po*.15; }
  else if(L==10){ float n=pf(u,vec2(5.),5); float x=u.x+n*.10; float ri=1.-abs(pn(vec2(x*18.,u.y*5.),vec2(18.,5.))*2.-1.); float fi=pn(vec2(x*70.,u.y*9.),vec2(70.,9.)); c=mix(vec3(.022,.016,.011),vec3(.088,.066,.044),ri*.6+fi*.4); float mo=smoothstep(.55,.72,pf(u+.3,vec2(6.),5)); c=mix(c,vec3(.040,.048,.016)*(.6+fi),mo*.7); r=.9; h=ri*.55+fi*.2+mo*.2*pf(u,vec2(60.),2); }
  else if(L==14){ float n=pf(u,vec2(3.),7), g=pf(u+.3,vec2(48.),3); vec3 v=pv(u+n*.10,vec2(4.)); float ck=(1.-smoothstep(0.,.03,v.y-v.x))*smoothstep(.42,.6,pf(u+.2,vec2(4.),3)); vec3 p=pv(u,vec2(38.)); float pit=smoothstep(.35,.1,p.x)*step(.6,p.z);
    c=mix(vec3(.115,.110,.104),vec3(.050,.050,.052),n)*(.75+.5*g); float li=smoothstep(.60,.70,pf(u+.77,vec2(7.),6)); c=mix(c,vec3(.150,.148,.112),li*.5); c*=1.-ck*.75; c*=1.-pit*.35; r=.88; h=.3+n*.55+g*.10-ck*.35-pit*.16; }
  else if(L==15){ float n=pf(u,vec2(5.),7); vec3 v=pv(u+n*.05,vec2(26.)); float cr=smoothstep(.0,.5,v.x); float fb=max(scr(u,vec2(1.,2.),17.,.10,.30),max(scr(u,vec2(-3.,1.),11.,.10,.32),scr(u,vec2(2.,-3.),9.,.09,.30))); c=mix(vec3(.036,.027,.019),vec3(.014,.011,.009),n); c=mix(c,vec3(.115,.090,.055),fb*.6); c*=.7+.6*v.z; r=.93; h=n*.6+(1.-cr)*.25+fb*.2; }
  else if(L==16){ float n=pf(u,vec2(4.),5), s=pf(u+.4,vec2(30.),3); vec3 v=pv(u+n*.08,vec2(8.)); c=mix(vec3(.040,.031,.022),vec3(.020,.016,.012),n); r=mix(.24,.62,smoothstep(.35,.65,n*.7+s*.3)); h=smoothstep(.15,.85,n)*.65+s*.08+smoothstep(.0,.7,v.x)*.2; }
  else if(L==18){ // skin: a net of fine lines, coarser lines over it, pores. The colour is only light and dark round one half
    vec2 w=u+(vec2(pf(u,vec2(5.),3),pf(u+.4,vec2(5.),3))-.5)*.05; vec3 v=pv(w,vec2(44.,36.)), v2=pv(w+.31,vec2(15.,11.)); float n=pf(u,vec2(4.),5), nf=pf(u+.2,vec2(90.),3), live=smoothstep(.25,.65,pf(u+.7,vec2(6.),3));
    float l=(1.-smoothstep(.0,.16,v.y-v.x))*(.35+.65*live), l2=(1.-smoothstep(.0,.075,v2.y-v2.x))*smoothstep(.40,.62,pf(u+.5,vec2(7.),3)), po=smoothstep(.34,.10,v.x)*step(.80,v.z);
    h=.60+.10*(1.-v.x)-.24*l-.26*l2-.24*po+.12*(n-.5)+.10*(nf-.5); c=vec3(.5+.10*(n-.5)+.10*(v.z-.5)+.14*(nf-.5)-.09*l-.13*l2-.10*po); r=.58; }
  else if(L==19){ // thin leather of a glove: a fine pebbled grain, gone where it is worn, pulled into short lines. The colour is only light and dark round one half
    vec2 w=u+(vec2(pf(u,vec2(5.),3),pf(u+.4,vec2(5.),3))-.5)*.04; vec3 v=pv(w,vec2(54.,42.)), v2=pv(w+.31,vec2(17.,11.)); float n=pf(u,vec2(4.),5), nf=pf(u+.3,vec2(80.),3), worn=smoothstep(.42,.66,pf(u+.6,vec2(5.),4));
    float g=smoothstep(.02,.36,v.y-v.x)*(1.-.7*worn), l2=(1.-smoothstep(.0,.06,v2.y-v2.x))*smoothstep(.44,.64,pf(u+.2,vec2(6.),3));
    h=.52+.17*g+.16*(n-.5)+.08*(nf-.5)-.17*l2; c=vec3(.5+.10*(g-.5)+.18*(n-.5)+.10*(nf-.5)-.12*l2); r=.58; }
  else { float n=pf(u,vec2(5.),4), f=pf(u+.1,vec2(60.),3); vec3 v=pv(u+n*.03,vec2(20.)); c=mix(vec3(.018,.022,.008),vec3(.070,.078,.026),f)*(.6+.8*n); r=.97; h=(1.-v.x)*.5+f*.4; }
  return clamp(h,0.,1.);
}`;

export function buildDetail(r: THREE.WebGLRenderer, size = 512) {
  const n = LAYERS.length, mk = () => { const t = new THREE.WebGLArrayRenderTarget(size, size, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 }); return t; };
  const A = mk(), B = mk(); A.texture.generateMipmaps = B.texture.generateMipmaps = false;
  const p = new Pass(`${LIB}${LOOK} uniform int uL,uM; uniform float uB; void main(){ vec3 c; float r,m; float h=look(uL,vUv,c,r,m); if(uM==0){ gl_FragColor=vec4(sqrt(clamp(c,0.,1.)),h); return; }
    vec3 c2; float r2,m2; float e=${(1 / size).toFixed(7)}; float a=look(uL,fract(vUv+vec2(e,0.)),c2,r2,m2),b=look(uL,fract(vUv+vec2(0.,e)),c2,r2,m2); vec3 n=normalize(vec3(-(a-h)*uB,-(b-h)*uB,1.)); gl_FragColor=vec4(n.xy*.5+.5,clamp(r,.05,1.),m); }`,
    { uL: { value: 0 }, uM: { value: 0 }, uB: { value: 9 } });
  for (let m = 0; m < 2; m++) { const t = m ? B : A; p.u.uM.value = m; for (let i = 0; i < n; i++) { if (i === n - 1) t.texture.generateMipmaps = true; p.u.uL.value = i; p.u.uB.value = size / 512 * 9; p.run(r, t, i); } r.setRenderTarget(null); }
  A.texture.generateMipmaps = B.texture.generateMipmaps = false; p.mat.dispose(); (U as any).unkDetA = { value: A.texture }; (U as any).unkDetB = { value: B.texture };
}

/** Shared sampling code. detail(pos, normal, layer, scale) blends the two dominant projections. */
export const GLSL_DETAIL = /* glsl */`
#ifndef UNK_DETAIL
#define UNK_DETAIL
uniform highp sampler2DArray unkDetA, unkDetB;
const float unkTile[${LAYERS.length}]=float[](${TILE.map(v => (1 / v).toFixed(3)).join(',')});
const float unkBump[${LAYERS.length}]=float[](${BUMP.map(v => v.toFixed(2)).join(',')});
struct UnkD { vec3 albedo; float h; vec3 dn; float rough; float metal; };
UnkD unkDetail(vec3 p, vec3 n, int L, float scale){
  p*=unkTile[L]*scale; vec3 a=abs(n); a+=vec3(.001,.0,.002); vec3 dx=dFdx(p), dy=dFdy(p);
  ivec3 ma=(a.x>a.y&&a.x>a.z)?ivec3(0,2,1):(a.y>a.z)?ivec3(1,0,2):ivec3(2,0,1); // axis, u, v
  ivec3 mi=(a.x<a.y&&a.x<a.z)?ivec3(0,2,1):(a.y<a.z)?ivec3(1,0,2):ivec3(2,0,1);
  int me=3-ma.x-mi.x; ivec3 md=me==0?ivec3(0,2,1):me==1?ivec3(1,0,2):ivec3(2,0,1);
  float l=float(L); vec2 w=vec2(a[ma.x],a[md.x]); w=clamp((w-.5774)/(1.-.5774),0.,1.); w=pow(w,vec2(.5)); w/=max(w.x+w.y,1e-4); if(w.x+w.y<.5) w=vec2(1.,0.);
  #ifdef UNK_MOBILE
    w=vec2(1.,0.);
  #endif
  vec2 u1=vec2(p[ma.y],p[ma.z]); vec2 x1=vec2(dx[ma.y],dx[ma.z]), y1=vec2(dy[ma.y],dy[ma.z]);
  vec4 A=textureGrad(unkDetA,vec3(u1,l),x1,y1), B=textureGrad(unkDetB,vec3(u1,l),x1,y1); vec3 dn=vec3(0.); vec2 t=(B.rg*2.-1.)*w.x; dn[ma.y]+=t.x; dn[ma.z]+=t.y;
  if(w.y>.03){ vec2 u2=vec2(p[md.y],p[md.z])+.37, x2=vec2(dx[md.y],dx[md.z]), y2=vec2(dy[md.y],dy[md.z]); vec4 A2=textureGrad(unkDetA,vec3(u2,l),x2,y2), B2=textureGrad(unkDetB,vec3(u2,l),x2,y2); t=(B2.rg*2.-1.)*w.y; dn[md.y]+=t.x; dn[md.z]+=t.y; A=A*w.x+A2*w.y; B=B*w.x+B2*w.y; }
  UnkD d; d.albedo=A.rgb*A.rgb; d.h=A.a; d.dn=dn*unkBump[L]; d.rough=B.b; d.metal=B.a; return d; }
#endif
`;
(THREE.ShaderChunk as any).unk_detail = GLSL_DETAIL;
