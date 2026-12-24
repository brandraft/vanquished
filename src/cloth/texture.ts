// Paints each cloth once at start-up: dye wear, emblem, seams, patches, stains, holes and frayed edges.
//   mask  r = paint, g = stain (0.5 clean, 0 soaked black, 1 sun-bleached), b = thickness, a = cut-out as signed distance (0.5 = edge, +-2 cm)
//   nrm   rg = height slope across / down, b = cavity
import * as THREE from 'three';
import { Pass } from '../render/shared.ts';
import type { Panel } from './panels.ts';

// A split down the bias of the player's cloak has been darned with
// short irregular bars. Only the deepest part has a backing of new wool.
const DARN = /* glsl */`
  vec2 seam=p-uS*vec2(.706,.425);
  float t=seam.y+.31*seam.x;
  float gap=seam.x-.43*t+.008*sin(31.*t)+.011*(mid-.5);
  float tail=1.-smoothstep(.051,.094,abs(t));
  float bar=abs(fract(74.*t+5.*gap+.21*mid)-.5);
  float patch_=tail*(1.-smoothstep(.006,.031,abs(gap)))*(.41+.37*mid);
  st=max(st,tail*sm(abs(gap)-(.014+.011*fine),.0018)*sm(bar-.119,.044));
`;
const REPAIRS = /* glsl */`  float patch_=0., pe=0.; for(float i=0.;i<3.;i++){ vec2 c=vec2(mix(.16,.84,unkH1(i*5.1+uSeed*1.7)),mix(.18,.62,unkH1(i*2.7+uSeed*2.9)))*uS; if(uEmblem>.5&&i<.5) c=vec2(.235,1.17); if(uEmblem>.5&&i>.5&&i<1.5) c=vec2(1.31,.34); if(uEmblem>.5&&i>1.5) break; float an=(unkH1(i+uSeed)-.5)*.7; vec2 w=p-c; w=mat2(cos(an),-sin(an),sin(an),cos(an))*w; float b=bx(w,vec2(.052,.066)*(.8+.5*unkH1(i*8.+uSeed)))+(mid-.5)*.012; patch_=max(patch_,sm(b,.0015)); st=max(st,sm(abs(b+.006)-.0016,.0008)*step(.45,fract((w.x+w.y*1.01)*70.))); }`;
const patternSource = (stitches: string) => /* glsl */`
#include <unk_noise>
uniform vec2 uS; uniform vec3 uTear; uniform float uSeed, uHoles, uEmblem, uStain; uniform vec4 uT[12]; uniform int uNT; uniform vec4 uE[12]; uniform int uNE;
float bx(vec2 p, vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 q=p-a,r=b-a; return length(q-r*clamp(dot(q,r)/dot(r,r),0.,1.)); }
float sm(float d, float w){ return 1.-smoothstep(-w,w,d); }
float fb(vec2 p){ return unkFbm2(p+uSeed*7.13); }
/* empty throne inside a ring of spears. p centred, metres, y down. returns signed distance */
float ogive(vec2 p, float w, float y0, float H){ float R=(w*w+H*H)/(2.*w); return p.y<y0?length(vec2(p.x+R-w,p.y-y0))-R:p.x-w; }
float throne(vec2 p){ p.x=abs(p.x); float d=1.;
  // high back: a pointed arch with an open window, one mullion and an eye
  float o=max(ogive(p,.090,-.165,.165),p.y-.02), i=max(ogive(p,.075,-.165,.140),p.y-.004); float win=max(i,-(p.x-.0032)); win=max(win,-(length(p-vec2(0.,-.205))-.0245)); win=max(win,-(abs(p.y+.055)-.0036)); d=max(o,-win);
  d=max(d,-(length(p-vec2(0.,-.205))-.0165));
  // posts with spear finials
  d=min(d,bx(p-vec2(.1085,-.085),vec2(.0072,.105))); vec2 f=p-vec2(.1085,-.222); d=min(d,max(p.x-.1085<0.?.1085-p.x-.0125*smoothstep(-.036,.012,f.y):p.x-.1085-.0125*smoothstep(-.036,.012,f.y),abs(f.y+.010)-.026)); d=min(d,bx(p-vec2(.1085,-.190),vec2(.0125,.0036)));
  vec2 t=p-vec2(0.,-.355); d=min(d,max(p.x-.012*smoothstep(-.036,.014,t.y),abs(t.y+.008)-.028));
  // arms come toward us, then drop to the dais
  d=min(d,seg(p,vec2(.112,-.052),vec2(.166,-.020))-.0078); d=min(d,length(p-vec2(.172,-.018))-.0150); d=min(d,bx(p-vec2(.166,.098),vec2(.0085,.112))); d=max(d,-(length(p-vec2(.172,-.018))-.0055));
  // seat, and the panel under it with three blind arches
  float se=max(abs(p.y-.036)-.0145,p.x-mix(.106,.158,clamp((p.y-.02)/.032,0.,1.))); d=min(d,se); d=min(d,bx(p-vec2(0.,.066),vec2(.154,.0085)));
  float pa=bx(p-vec2(0.,.143),vec2(.151,.062)); float h1=max(ogive(p,.031,.125,.032),p.y-.192), h2_=max(ogive(vec2(abs(p.x-.092),p.y),.031,.125,.032),p.y-.192); d=min(d,max(pa,-min(h1,h2_)));
  d=min(d,bx(p-vec2(0.,.2245),vec2(.196,.0090))); d=min(d,bx(p-vec2(0.,.2520),vec2(.238,.0105))); return d; }
/* eleven spears laid shaft over shaft into a ring */
float spear(vec2 q, float id){ float br=(id==3.||id==8.)?1.:0.; float d=max(abs(q.y)-.0072,abs(q.x+.004)-.180); if(br>.5) d=max(d,q.x-.085-unkN2(q*130.)*.022);
  float x=q.x-.178, w=.0245*smoothstep(-.004,.026,x)*smoothstep(.116,.026,x); float h=max(abs(q.y)-w,abs(x-.056)-.058); h=max(h,-(abs(q.y)-.0011)*step(.018,x)); h=min(h,bx(q-vec2(.166,0.),vec2(.0045,.0165))); if(br<.5) d=min(d,h); d=min(d,length(q+vec2(.184,0.))-.0080); return d; }
float spears(vec2 p){ const float n=11., k=6.2831853/n; float a=atan(p.y,p.x), id=floor(a/k+.5), d=1.; float ds[5];
  for(int j=0;j<5;j++){ float m=id+float(j)-2.; float t=m*k; vec2 r=vec2(cos(t),sin(t)); ds[j]=spear(vec2(dot(p,vec2(-r.y,r.x)),dot(p,r)-.405),mod(m,n)); }
  for(int j=0;j<5;j++){ float e=ds[j]; if(j<4) e=max(e,-(ds[j+1]-.0050)); d=min(d,e); } return d; }
// The legion number was worked into the cloth before the old paint.
// Lettering is cut in panel space, so the back shows reversed stitches.
float numeral(vec2 p){
  float y=abs(p.y), flare=smoothstep(.043,.068,y);
  float d=min(abs(p.x+.189-.81*p.y)-.016,abs(p.x+.189+.81*p.y)-.0095);
  d=min(d,abs(p.x+.012+.42*(.069-p.y))-.015);
  d=min(d,abs(p.x+.012-.42*(.069-p.y))-.0095);
  d=min(d,abs(abs(p.x-.183)-.05)-.012);
  d=max(d-.005*flare*flare,y-.069);
  float feet=min(abs(abs(p.x+.189)-.054),abs(abs(p.x-.183)-.05));
  if(p.y<0.)feet=min(feet,abs(abs(p.x+.012)-.058));
  return min(d,max(feet-.032,abs(y-.068)-.0048));
}
float cutout(vec2 p, out float loose){
  float n=fb(p*9.)-.5, f=unkN2(p*vec2(260.,34.))-.5, g=unkN2(p*vec2(40.,230.))-.5; vec2 q=p+vec2(n*.018,0.);
  float d=min(p.x,uS.x-p.x)+(fb(p*vec2(3.,14.))-.52)*.030*smoothstep(.05,.5,p.y/uS.y)+g*.004+.004; d=min(d,p.y+.02);
  for(int i=0;i<uNT;i++){ vec4 t=uT[i]; float y=p.y-t.y, x=q.x-t.x-sin(p.y*7.+t.z*9.)*.006*smoothstep(0.,.2,y); float hw=t.w*smoothstep(-.02,.55,y)*(.55+.9*fb(vec2(p.y*5.,t.z*31.)));
    float e=y<0.?length(vec2(x,y)):abs(x)-hw; d=min(d,e+g*.007); }
  for(int i=0;i<uNE;i++){ vec4 e=uE[i]; if(p.x<e.x||p.x>=e.y) continue; float c=(p.x-e.x)/(e.y-e.x)*2.-1., s=unkH1(float(i)*3.7+uSeed); c+=(s-.5)*.9;
    float yE=e.z-c*c*.10-(fb(vec2(p.x*13.,float(i)*5.))-.35)*.34; float th=(yE-p.y); float thr=unkN2(vec2(p.x*420.,float(i)))*.055+unkN2(vec2(p.x*130.,9.+float(i)))*.05; d=min(d,(th-thr)*.32); }
  for(float i=0.;i<uHoles;i++){ vec2 c=vec2(unkH1(i*7.3+uSeed*3.1),unkH1(i*3.9+uSeed*5.7)); c.y=mix(.38,.95,sqrt(c.y)); vec2 v=(p-c*uS); v.x*=1.5; float r=.008+.034*pow(unkH1(i*9.1+uSeed),2.); d=min(d,length(v*vec2(1.,.75))*(1.+1.5*(fb(p*19.)-.5))-r-f*.012+g*.006); }
  // slits that never reached the seam: they split the ribbons into strands
  for(float i=-1.;i<2.;i++){ float c=floor(p.x/.043)+i, k=unkH1(c*3.3+uSeed*2.); if(k<.25) continue; float yS=uS.y*(.97-.42*k*k*unkH1(c*5.9+uSeed)); float y=p.y-yS, xl=(c+.2+.6*unkH1(c*8.1))*.043+(fb(vec2(p.y*5.,c))-.5)*.022; float e=y<0.?length(vec2(p.x-xl,y)):abs(p.x-xl)-.010*k*smoothstep(-.03,.45,y); d=min(d,e+g*.005); }
  float moth=fb(p*23.+4.); d=min(d,(.86-.15*smoothstep(.40,1.,p.y/uS.y)-moth)*.10+.002);
  if(uTear.z>0.) {
    vec2 t=(p-uS*uTear.xy)/uTear.z;
    t.x+=t.y*.39;
    // The point separated the warp, then the broken shaft pulled down.
    float lip=length(t*vec2(1.28,.71))-.85+.32*n+.24*f;
    float slit=seg(t,vec2(-.39,-1.89),vec2(.15,1.55))-.14+.13*g;
    float spur=seg(t,vec2(.06,.28),vec2(-.96,1.29))-.086+.08*f;
    d=min(d,min(lip,min(slit,spur))*uTear.z);
  }
  loose=smoothstep(.055,0.,d); return d+f*.0035; }
struct Pn { float paint, stain, thick, a, h; };
Pn panel(vec2 p){
  Pn o; float loose; float d=cutout(p,loose); o.a=d; float v=p.y/uS.y;
  float big=fb(p*2.3), mid=fb(p*8.+3.), fine=fb(p*43.);
  float warp=unkN2(vec2(p.x*330.,p.y*3.))*.6+unkN2(vec2(p.x*110.,p.y*2.))*.4, weft=unkN2(vec2(p.x*3.,p.y*330.))*.6+unkN2(vec2(p.x*2.,p.y*95.))*.4;
  // folds pressed in by years of hanging: long, mostly vertical ridges and a few slack diagonals
  vec2 q=p+vec2(fb(p*vec2(3.,1.2))*.16,0.); float r1=abs(unkN2(vec2(q.x*13.+uSeed,q.y*1.5))*2.-1.), r2=abs(unkN2(vec2(q.x*27.+q.y*6.,q.y*4.-q.x*5.))*2.-1.), r3=abs(unkN2(vec2(q.x*8.-q.y*9.,q.y*6.+q.x*8.)+3.)*2.-1.);
  float crease=(1.-smoothstep(0.,.5,r1))*.55+(1.-smoothstep(0.,.35,r2))*.35*mid+(1.-smoothstep(0.,.22,r3))*.35*smoothstep(.4,.6,big);
  // sewing
  float side=min(p.x,uS.x-p.x), hem=sm(side-.030,.0015)*(1.-loose*.7), top=sm(p.y-.075,.002); float st=0.;
  st=max(st,sm(abs(side-.0265)-.0016,.0008)*step(.42,fract(p.y*62.))*(1.-smoothstep(.55,.8,v)*.8)); st=max(st,sm(abs(p.y-.069)-.0017,.0008)*step(.42,fract(p.x*62.)));
${stitches}
  // paint: a pale size-bound ochre, worn off the ridges and flaking along the threads
  float yarn=0.;
  o.paint=0.; if(uEmblem>.5){ vec2 e=p-vec2(uS.x*.5,.775); e+=(vec2(fb(p*5.),fb(p*5.+9.))-.5)*.010; float s=min(throne(e-vec2(0.,-.015)),spears(e)); float im=sm(s,.0016);
    float bl=min(abs(side-.062)-.0055,abs(side-.078)-.0018); bl=max(bl,-(p.y-.10)); im=max(im,sm(bl,.0014)*step(p.y,uS.y*.93)); 
    float wear=.66*fb(p*5.5+1.)+.34*fine+.22*warp*weft*2.+crease*.34+smoothstep(.55,1.,v)*.35; o.paint=im*(1.-smoothstep(.56,.86,wear)*.90)*(.58+.34*fine);
    if(p.y>.082 && p.y<.27 && abs(e.x)<.32){
      vec2 numberPoint=vec2(e.x,p.y-.173+.007*(mid-.5)+.006*e.x);
      float ink=numeral(numberPoint)+.004*(fine-.51)+.0017*(warp-weft);
      float loss=.51*fb(p*18.+13.)+.28*fine+.21*weft+.14*crease;
      float stitch=.76+.24*sin(894.*p.y+172.*p.x+mid*7.);
      yarn=sm(ink,.0014)*(1.-.97*smoothstep(.477,.648,loss));
      o.paint=max(o.paint,yarn*(.77+.23*stitch));
      yarn*=stitch;
    }
  }
  // stains
  float s=.50+(big-.5)*.42+(mid-.5)*.16; s+=.16*crease*(1.-v); float run=unkN2(vec2(p.x*24.,p.y*.9))*unkN2(vec2(p.x*70.,p.y*1.7+3.)); s-=smoothstep(.22,.62,run)*.40*(.45+.55*v);
  float tide=v+(fb(p*vec2(6.,2.))-.5)*.22; s-=smoothstep(.62,.98,tide)*.36; s-=smoothstep(.03,0.,abs(tide-.70))*.10; s-=smoothstep(.62,.78,fb(p*3.1+20.))*.30; s-=loose*.10+top*.05; if(uEmblem>.5){ // ages of weather: rain runs from the yard, a silt tide at the foot, soot and old blotches
      float rn=fb(vec2(p.x*9.,p.y*.55+4.)); s-=smoothstep(.50,.74,rn)*.34*(1.-.45*v); float bl=fb(p*1.7+vec2(5.,41.)); s-=smoothstep(.52,.70,bl)*.30; float rg=abs(bl-.52); s-=smoothstep(.018,.0,rg)*.13; s+=smoothstep(.56,.78,fb(p*vec2(5.,2.2)+60.))*.20*(1.-v); s-=smoothstep(.55,1.,v+(mid-.5)*.3)*.22; }
  // Heavy madder. Bleached ridges, rain streaks, then a tide of silt broken by the folds.
  if(uStain>0. && uTear.z==0.){
    float water=v+.15*(big-.5)+.068*(mid-.5)+.028*(warp-.5);
    float soak=smoothstep(.49,.76,water)*.30+.19*(1.-smoothstep(.008,.043,abs(water-.582)));
    // The belt tensions the folds towards one hip. Wear breaks
    // over the high points, with dirt in the diagonal troughs.
    float gather=1.-smoothstep(.16,.73,v);
    float pull=p.y+.76*p.x+.12*sin(4.*p.x+1.4*p.y)+.093*(big-.5)+.017*(mid-.5);
    float pleat=2.*unkN2(vec2(13.*pull+big*2.7,uSeed+p.x*5.))-1.;
    float pressed=gather*(.35*pleat+.072*sin(pull*92.8+6.1*mid));
    float marks=smoothstep(.52,.72,fb(p*vec2(3.1,1.75)+18.))*.36+smoothstep(.32,.67,run)*.1;
    s+=uStain*(pressed*.44-.11*gather+.13*(mid-.5));
    crease=mix(crease,crease*.49+pressed+.17,uStain*gather);
    s+=uStain*(.29*crease*(1.-smoothstep(.18,.61,v))+.15*(weft-.5)+.19*(warp-.5)-marks-soak);
  }
  if(uTear.z>0.) {
    // The player's cloak is fulled wool. Broad folds come from the
    // simulated surface. Break short fibres across the bias so neither
    // albedo nor the normal map trails along a whole column of cloth.
    vec2 w=mat2(.96,.28,-.28,.96)*p;
    w+=.0025*(vec2(fine,mid)-.5);
    warp=unkN2(w*vec2(198.,31.));
    weft=unkN2(w*vec2(30.,217.)+11.);
    float nap=fb(w*vec2(41.,34.)+6.);
    float rub=fb(w*vec2(18.,23.)+10.);
    float water=v+.18*(big-.5)+.052*(mid-.5)+.036*(nap-.5);
    // Pale tufts on the wind-scoured lower half. Vary them over a few
    // centimetres so the pattern survives filtering in a fight.
    float tuft=unkN2(w*vec2(29.,22.)+3.1)-.5;
    s=.473+.22*(mid-.5)+.39*(nap-.5)+.15*(warp+weft-1.)+.23*(rub-.5);
    s+=smoothstep(.23,.69,v)*(.037+.21*tuft);
    s+=.074*patch_+.16*st+.09*hem-.085*loose-.08*top;
    s-=uStain*(.58*smoothstep(.52,.89,water)+.19*(1.-smoothstep(.008,.035,abs(water-.637))));
    // Short compressions between the belt, the back seam and each stay.
    // They only perturb the normal, never the dye.
    float draw=unkN2(vec2(w.x*18.+w.y*24.,w.y*15.-w.x*12.));
    crease=.48*(rub-.5)+.26*(nap-.5)+.37*(.34-abs(2.*draw-1.))+.16*tuft;
    vec2 t=(p-uS*uTear.xy)/uTear.z;
    t.x+=t.y*.39;
    float mark=length(t*vec2(.77,.54))+.56*(mid-.5)+.21*(warp-.5);
    s-=.54*(1.-smoothstep(.55,1.73,mark));
    crease+=.56*exp(-abs(mark-.84)*8.);
    float bleed=abs(t.x+.34-.15*t.y+.5*(warp-.5));
    s-=.35*(1.-smoothstep(.08,.86,bleed))*smoothstep(.32,.97,t.y)*(1.-smoothstep(1.1,2.2,t.y));
  }
  o.stain=clamp(s,0.,1.);
  // What the sun shines through: single threads and places worn thin. Nothing in between, or the lattice of the noise shows as a check
  vec2 wp=mat2(.80,-.60,.60,.80)*p; wp+=(vec2(fb(wp*3.7+11.),fb(wp.yx*3.7+23.))-.5)*.16; float worn=1.-smoothstep(.30,.62,fb(wp*vec2(4.6,3.1)+31.));
  float th=.60+(unkN2(vec2(p.x*330.+unkN2(p*7.)*2.,p.y*9.))-.5)*.24+(unkN2(vec2(p.x*9.,p.y*330.+unkN2(p*7.+5.)*2.))-.5)*.18+(fine-.5)*.16-worn*.30; if(uTear.z>0.) th=.61+.15*(warp+weft-1.)+.12*(fine-.5)-worn*.22; th-=loose*.22; th+=hem*.42+top*.50+patch_*.42+st*.3+o.paint*.38+(1.-o.stain)*.16; o.thick=clamp(th*.72,0.04,1.);
  o.h=yarn*.00165+crease*.0040+hem*.0012+top*.0014+patch_*.0014-st*.0014+(mid-.5)*.0040+(fine-.5)*.0012+(warp+weft-1.)*.0004+o.paint*.0002-loose*.0006; return o; }
`;
// Keep continuous strips of warp at a wet hem. The long ragged cuts
// follow the simulated splits. Small tufts recede smoothly in the mips.
const WOOL_EDGE = /* glsl */`
float cutout(vec2 p, out float loose) {
  float v=p.y/uS.y, n=fb(p*9.)-.5, f=unkN2(p*vec2(147.,29.))-.5;
  float d=min(p.x,uS.x-p.x)-.007+(.018*n+.004*f)*smoothstep(.05,.5,v);
  for(int i=0;i<uNT;i++){
    vec4 t=uT[i]; float y=p.y-t.y;
    float x=p.x-t.x+.013*n+.004*f;
    x+=.009*sin(y*38.+t.z*28.)*smoothstep(.01,.15,y);
    float gap=(.011+.014*t.z+.005*n)*smoothstep(0.,.33,y);
    d=min(d,y<0.?length(vec2(x,y)):abs(x)-gap);
  }
  for(int i=0;i<uNE;i++){
    vec4 e=uE[i]; if(p.x<e.x||p.x>=e.y) continue;
    float a=(p.x-e.x)/(e.y-e.x)*2.-1., side=unkH1(float(i)+uSeed)-.5;
    float longCut=.113*pow(abs(a+.47*side),2.)+.093*(fb(vec2(p.x*18.,side))-.4);
    longCut+=.086*smoothstep(.57,.89,unkN2(vec2(p.x*31.,side*13.)));
    float tuft=.042*unkN2(vec2(p.x*77.,side))+.013*unkN2(vec2(p.x*168.,2.));
    d=min(d,(e.z-.016-longCut-tuft-p.y)*.47);
  }
  for(float i=0.;i<uHoles;i++){
    vec2 c=vec2(.16+.68*unkH1(i*7.3+uSeed*3.1),.32+.37*unkH1(i*3.9+uSeed*5.7));
    vec2 q=p-uS*c;
    q.x+=.18*q.y+.014*n+.005*f+.002*sin(q.y*109.+i);
    d=min(d,length(q*vec2(1.7,.53))-.008-.007*unkH1(i+uSeed)+.003*f+.006*n);
  }
  vec2 t=(p-uS*uTear.xy)/uTear.z; t.x+=t.y*.39;
  float scar=unkN2(p*vec2(78.,52.))-.5;
  t.x+=scar*.22+.4*n;
  float lip=length(t*vec2(1.42,.72))-.69+.41*n+.21*f+.24*scar;
  float slit=seg(t,vec2(-.39,-1.89),vec2(.15,1.55))-.16+.13*f+.13*scar;
  d=min(d,min(lip,slit)*uTear.z);
  loose=1.-smoothstep(0.,.047,d);
  return d;
}`;
const WEAVE = /* glsl */`
#include <unk_noise>
float hw(vec2 u){ const float N=32.; vec2 p=u*N,i=mod(floor(p),N),f=fract(p)-.5; float tw=mod(i.x+i.y,4.)<2.?1.:0.; vec2 q=tw>.5?f:f.yx; float a=sqrt(max(0.,1.-q.x*q.x*3.6)); float l=.62+.38*cos(q.y*3.14159); float id=tw>.5?i.x:i.y+50.; return a*l*(.8+.4*unkH1(id))+.16*unkN2(u*N*8.); }
void main(){ float e=1./256.; float h=hw(vUv); gl_FragColor=vec4((hw(fract(vUv+vec2(e,0.)))-h)*1.4+.5,(hw(fract(vUv+vec2(0.,e)))-h)*1.4+.5,h*.8,1.); }`;

const rt = (w: number, h: number) => { const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8 }); return t; };
let weave: THREE.Texture | null = null; const cache = new Map<string, { mask: THREE.Texture; nrm: THREE.Texture }>();
export function weaveTexture(r: THREE.WebGLRenderer) { if (weave) return weave; const t = rt(256, 256); t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; const p = new Pass(WEAVE); p.run(r, t); r.setRenderTarget(null); p.mat.dispose(); return weave = t.texture; }
/** ribbons = [x0, x1, y end] in metres, tears = [x, y start] */
export function paint(r: THREE.WebGLRenderer, { def, look }: Panel) {
  const stain = (look.hem ?? 1) < 1 ? look.stain ?? 0.84 : 0;
  const key = [look.seed, look.w, look.h, stain, look.tear].join(':'); const had = cache.get(key); if (had) return had;
  const dx = look.w / (def.nx - 1), dy = look.h / (def.ny - 1), T: THREE.Vector4[] = [], E: THREE.Vector4[] = [];
  def.tears.forEach(([c, row], i) => T.push(new THREE.Vector4((c + 0.5) * dx, (row + 0.1) * dy, ((i * 0.618 + look.seed * 0.37) % 1), Math.min(0.022, dx * 0.24))));
  for (let i = 0, a = 0; i < def.nx; i++) if (i === def.nx - 1 || def.tears.some(t => t[0] === i)) { E.push(new THREE.Vector4(a ? (a - 0.5) * dx : -1, i === def.nx - 1 ? look.w + 1 : (i + 0.5) * dx, (def.ends[i] - 0.15) * dy, 0)); a = i + 1; }
  // clamp the outermost ribbons to the cloth so that their tips are shaped like the others
  E[0].x = -0.001; E[E.length - 1].y = look.w + 0.001;
  const nt = T.length, ne = E.length; while (T.length < 12) T.push(new THREE.Vector4()); while (E.length < 12) E.push(new THREE.Vector4());
  const px = Math.min(1024, Math.max(512, Math.ceil(look.w * 680 / 64) * 64)), py = Math.ceil(px * look.h / look.w / 64) * 64, u = { uS: { value: new THREE.Vector2(look.w, look.h) }, uSeed: { value: look.seed }, uTear: { value: new THREE.Vector3(...(look.tear ?? [0, 0, 0])) }, uHoles: { value: look.holes }, uStain: { value: stain }, uEmblem: { value: look.emblem ? 1 : 0 }, uT: { value: T }, uNT: { value: nt }, uE: { value: E }, uNE: { value: ne } };
  const source = patternSource(look.fold ? DARN : REPAIRS);
  const pattern = look.fold ? source.slice(0, source.indexOf('float cutout(')) + WOOL_EDGE + source.slice(source.indexOf('struct Pn')) : source;
  const a = rt(px, py), b = rt(px, py), head = pattern + 'vec2 at(){ return vec2(vUv.x,1.-vUv.y)*uS; }\n';
  const pa = new Pass(head + 'void main(){ Pn o=panel(at()); gl_FragColor=vec4(o.paint,o.stain,o.thick,clamp(.5+o.a/.04,0.,1.)); }', u); pa.run(r, a);
  const pb = new Pass(head + `void main(){ vec2 p=at(); float e=${(look.w / px).toFixed(6)}; Pn o=panel(p); float x=panel(p+vec2(e,0.)).h-o.h,y=panel(p+vec2(0.,e)).h-o.h; gl_FragColor=vec4(clamp(vec2(x,y)/e*.9+.5,0.,1.),clamp(o.h/.009+.35,0.,1.),1.); }`, u); pb.run(r, b);
  r.setRenderTarget(null); pa.mat.dispose(); pb.mat.dispose(); const o = { mask: a.texture, nrm: b.texture }; cache.set(key, o); return o;
}
