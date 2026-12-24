import { prepared } from './plan.ts';
// The marsh floor: rings of grid that follow the camera, lifted by the baked height map; per pixel it is peat, litter or still water.
import * as THREE from 'three';
import { LAYOUT } from '../core/types.ts';
import { W } from './material.ts';
import { F, FAR, GLSL_HEIGHT, WATER, groundH, groundU, type GroundBake } from './groundbake.ts';
import { GLSL_TRACE, SPAN, traceU } from './tread.ts';
import { GLSL_GUST, windU } from './wind.ts';
import type { Geo } from './kit.ts';
export { WATER, groundH } from './groundbake.ts';

/** nested grids around the eye. Index is ordered by compass sector, twice round, so one draw range covers any view */
const N = 104, C0 = 0.045, LEVELS = 8, SECT = 24;
export function rings(): { g: THREE.BufferGeometry; start: number[] } {
  if (prepared) {
    const {position,index,start}=prepared.grid;
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(position,3));
    g.setIndex(new THREE.BufferAttribute(index,1));
    return {g,start};
  }
  const p: number[] = [], sect: number[][] = Array.from({ length: SECT }, () => []); const h = N / 2;
  for (let l = 0; l < LEVELS; l++) { const base = p.length / 3, c = C0 * 2 ** l, q = N / 4 - 1; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) p.push(i - h, l, j - h);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i - h + 0.5, z = j - h + 0.5; if (l && Math.abs(x) < q && Math.abs(z) < q) continue; const a = base + j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1; const s = Math.floor((Math.atan2(z, x) / (Math.PI * 2) + 1) * SECT) % SECT; (i + j) & 1 ? sect[s].push(a, d, b, b, d, e) : sect[s].push(a, d, e, a, e, b); void c; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); const start = [0]; const all: number[] = []; for (let k = 0; k < SECT * 2; k++) { for (const v of sect[k % SECT]) all.push(v); start.push(all.length); } g.setIndex(new THREE.BufferAttribute(new Uint32Array(all), 1)); return { g, start };
}

/** what the floor looks like. `COLLAR` draws the mud heaped round things that stand close to the eye, `DISC` the water held by a shaft */
function groundMaterial(kind: 'floor' | 'collar' | 'disc') {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }); const collar = kind === 'collar', disc = kind === 'disc'; m.defines = { ...m.defines, [kind.toUpperCase()]: 1 };
  if (disc) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4; }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, groundU, W, traceU, windU);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vWp; varying mediump float vGust; uniform sampler2D uNoise; ${GLSL_HEIGHT}${GLSL_GUST}
      #ifndef FLOOR
      varying vec4 vC; attribute vec3 surf2;
      #endif
      #ifdef DISC
      varying vec4 vSh; varying float vRs;
      #endif`)
      .replace('#include <begin_vertex>', kind === 'floor' ? `
      float cell=${F(C0)}*exp2(position.y), snap=cell*2.; vec2 org=floor(cameraPosition.xz/snap+.5)*snap; vec2 g=position.xz;
      // the outer rows slide onto the next, coarser lattice, so rings meet without a crack
      vec2 e=abs(g); float mo=clamp((max(e.x,e.y)-${F(N / 2 - 12)})/8.,0.,1.); vec2 wp=org+g*cell; vec2 cs=floor(wp/snap+.5)*snap; wp=mix(wp,cs,mo);
      vec3 transformed=vec3(wp.x,max(gLod(wp,max(0.,position.y-.6+mo)),${WATER.toFixed(3)}),wp.y);` : `
      vec3 cp=instanceMatrix[3].xyz; float sc=length(instanceMatrix[0].xyz); mat3 iM=mat3(instanceMatrix);
      ${disc ? 'float enc=length(iM[1])/sc; iM[1]/=enc; vRs=.0228*sc; vSh=vec4(cp.xz,normalize(iM[0].xz)*(enc-.5));' : ''} vec3 lp=iM*position; vec2 wp=cp.xz+lp.xz; float near=1.-smoothstep(6.5,9.,distance(cameraPosition.xz,cp.xz)); float rr=length(position.xz)*5.; float gy=mix(gLod(wp,2.2),gLod(wp,0.),smoothstep(.55,1.,rr));
      vec3 transformed=vec3(wp.x,${disc ? `${WATER.toFixed(3)}+lp.y*near` : 'gy+mix(-.02,lp.y,near)'},wp.y); vC=vec4(surf2,near); `)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
      .replace('#include <project_vertex>', 'vec4 mvPosition=viewMatrix*vec4(transformed,1.); gl_Position=projectionMatrix*mvPosition; vWp=transformed; vGust=gustAt(transformed.xz).r;')
      .replace('#include <worldpos_vertex>', '#if defined(USE_ENVMAP)||defined(USE_SHADOWMAP)||NUM_SPOT_LIGHT_COORDS>0\n vec4 worldPosition=vec4(transformed,1.);\n#endif')
      .replace('#include <defaultnormal_vertex>', kind === 'floor' ? 'vec3 transformedNormal=normalMatrix*objectNormal;' : 'mat3 nM=mat3(instanceMatrix); nM[1]=normalize(nM[1])*length(nM[0]); vec3 transformedNormal=(viewMatrix*vec4(normalize(nM*normal),0.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `uniform float unkTime;
      #include <common>
      #include <unk_noise>
      #include <unk_sky>
      #include <unk_water>
      varying vec3 vWp; varying mediump float vGust; uniform sampler2D uS,uMud,uLit,uNoise,uNoiseN; uniform vec3 uFireP; uniform float uWind,uFire,uGhost; uniform vec4 unkFeet[4];
      #ifndef FLOOR
      varying vec4 vC;
      #endif
      #ifdef DISC
      varying vec4 vSh; varying float vRs;
      #endif
      ${GLSL_HEIGHT}${GLSL_TRACE}
      float footing(vec2 p){ float k=0.; for(int i=0;i<4;i++){ vec4 f=unkFeet[i]; if(f.w<=0.) continue; vec2 q=(p-f.xy)/f.w; k=max(k,exp(-dot(q,q)*.9)*(1.-smoothstep(0.,f.w*1.6,f.z))); } return k; }
      vec4 mirrorAt(vec3 p,vec3 n,vec3 wob,float riffle){ if(unkMirrorOn<.5) return vec4(0.); vec4 c=unkMirrorM*vec4(p.x,.045,p.z,1.); vec2 uv=c.xy/c.w; uv+=n.xz*vec2(${disc ? '.60' : '.17'},.9)*clamp(2.4/c.w,.02,.35); float q=texture2D(uNoise,mat2(.88,.47,-.47,.88)*p.xz*vec2(.83,.52)+vec2(unkTime*.015,-unkTime*.009),1.6).r-.5; uv+=vec2(q*.0055+wob.x*.0035,q*.006+wob.y*.008)*wob.z*clamp(3./c.w,.10,1.); /* two swells that never keep step: the broad one moves, the small one is where the bed and the scum lie. No fine grain here, it turns every shaft into a saw */ float k=.0038*(1.+1.6*riffle); vec4 m=vec4(0.); // still water smears a reflection along the line of sight, never sideways. Taps lie closer than two texels: wider ones turn a bright blade into a grainy bar
        for(int i=0;i<4;i++){ float o=float(i)-1.5; m+=texture2D(unkMirror,clamp(uv+vec2(0.,o*k),.004,.996))*(abs(o)<1.?.34:.16); } return vec4(m.rgb/max(m.a,.001),m.a); }
      const mat2 RT=mat2(.76,.65,-.65,.76);
      struct Soil{ vec3 alb; float rough; vec2 slope; float h; };
      /** everything below the surface of the picture: colour, slope and gloss of the bed at p, whose broad height is hb */
      Soil soil(vec2 p,float hb,float churn,vec4 n1,vec4 n2,float lod,float dist){
        Soil o; vec4 a=texture2D(uMud,p*.83+n1.rg*.05), b=texture2D(uMud,RT*p*2.63); vec2 sb=(b.rg-.5)*RT; // two sizes of the same clay
        float edge=exp(-pow((hb-.047)/.020,2.)); float h=(a.b-.35)*.017*(1.+.75*edge)+(b.b-.35)*.006*(1.+1.3*edge); o.h=hb+h*lod; vec2 sl=(a.rg-.5)*mix(1.8,1.0,smoothstep(.0,-.01,h+hb-.045))+sb*(1.5+.9*edge)*lod;
        float above=o.h-${WATER.toFixed(3)}; float film=1.-smoothstep(.0,.030,above+(n1.r-.5)*.03); float damp=max(1.-smoothstep(.004,.075,above+(n1.r-.5)*.050+(n2.g-.5)*.018),churn*.55);
        vec3 peat=mix(vec3(.0105,.0082,.0063),vec3(.040,.031,.022),clamp(a.a*.75+n2.r*.55-.2+(a.b-.35)*.55,0.,1.)); vec3 silt=vec3(.050,.043,.033)*(.75+.5*b.a); peat=mix(peat,silt,smoothstep(.50,.78,n1.g*.55+n2.r*.45+(.012-above)*4.)*.42*(1.-churn)); // pale silt where water stood
        // litter: single stalks, drifted into a wrack line just above the water and thinning uphill, trodden under where men walked
        float wrack=exp(-pow((above-.017-(n1.r-.5)*.02)/.013,2.)); float cov=smoothstep(.50,.74,n1.r*.62+n2.r*.38+(n1.b-.5)*.3)*.52+wrack*.46*smoothstep(.40,.62,n2.g*.6+n1.r*.5)+.05; cov*=1.-min(1.,churn*1.5); cov*=mix(1.,.42,smoothstep(.0,-.012,above)); cov*=mix(1.15,.45,smoothstep(.30,.62,a.b)); // stalks lie in the hollows and are pressed under the rises
        vec4 l=texture2D(uLit,p*1.08+.13), l2=texture2D(uLit,RT*p*1.37); float k1=smoothstep(1.-cov,1.-cov+.10,l.b), k2=smoothstep(1.-cov*.85,1.-cov*.85+.10,l2.b)*(1.-k1); float k=(k1+k2)*mix(.35,1.,lod); float tone=mix(l2.a,l.a,k1);
        vec3 st=mix(vec3(.020,.015,.010),vec3(.100,.077,.044),tone*tone*1.25); k*=smoothstep(-.25,.30,tone-a.b*.55+n2.g*.5-.10); // half of every stalk is in the clay
        st*=mix(1.,.40,damp); 
        float wetk=mix(1.,.40,damp)*(1.-.30*film); o.alb=mix(peat*wetk*(1.-.45*k*.0),st,k); vec2 l2s=(l2.rg-.5)*RT; o.slope=mix(sl,(l.rg-.5)*1.3*k1+l2s*1.3*k2,k*.85);
        o.alb*=1.-.35*smoothstep(1.-cov-.16,1.-cov,max(l.b,l2.b*.9))*(1.-k); // the stalk shades the clay beside it
        o.alb=mix(o.alb,vec3(.024,.030,.012)*(.6+.8*b.a),smoothstep(.62,.80,n1.g*.45+n2.r*.55+smoothstep(.04,.08,above)*.10)*.55*(1.-k)*(1.-churn)*smoothstep(-.030,.004,above)); // moss on what nobody trod
        float low=1.-smoothstep(.25,.62,a.b*.65+b.b*.35+(above-.004)*7.); float wetR=mix(.66,.30,low); o.rough=mix(mix(.96,.80,a.a),wetR,damp*(1.-.5*k)); o.rough=mix(o.rough,.16,film*low*.6); o.rough=mix(o.rough,max(o.rough,.62),(1.-lod)*.75); return o; }`)
      .replace('#include <color_fragment>', `
      vec2 P=vWp.xz; vec3 V=cameraPosition-vWp; float D=length(V); V/=D; float gk=gIn(P); vec2 GU=gUv(P); vec4 Sx=vec4(.5,.5,1.,1.); vec2 Hx=vec2(gFar(P),0.); if(gk>0.){ Sx=mix(Sx,texture2D(uS,GU),gk); Hx=mix(Hx,texture2D(uH,GU).rg,gk); }
      float lod=1.-smoothstep(9.,42.,D);
      #if defined(FLOOR)||defined(DISC)
        float hb=Hx.r, churn=clamp(Hx.g,0.,1.);
      #else
        float hb=vWp.y, churn=max(clamp(Hx.g,0.,1.),vC.x);
      #endif
      #if defined(COLLAR)||defined(DISC)
        const vec4 Tr=vec4(0.);
      #else
        vec4 Tr=vec4(0.); { vec2 tx=dFdx(P)/${SPAN}.,ty=dFdy(P)/${SPAN}.; if(D<34.&&dot(P,P)<${(SPAN*SPAN/4).toFixed(1)}){ Tr=traceAt(P,smoothstep(${(WATER+.002).toFixed(3)},${(WATER+.034).toFixed(3)},hb),tx,ty)*(1.-smoothstep(20.,34.,D)); hb+=Tr.z; Hx.r+=Tr.z; churn=max(churn,Tr.w*.9); } } // what the fight pressed into it
      #endif
      // look through the first centimetres of water: the bed shifts with the angle of view
      float dw=max(${WATER.toFixed(3)}-Hx.r,0.); vec2 Q=P-V.xz*min(dw/max(V.y,.12)*.72,.25);
      vec4 n1=texture2D(uNoise,Q*.31), n2=texture2D(uNoise,Q*1.13+n1.rg*.05); Soil S=soil(Q,hb,churn,n1,n2,lod,D);
      #ifdef DISC
        float water=1.; float depth=${WATER.toFixed(3)}-S.h; if(depth<0.) discard; depth=max(depth,.0005); /* same test as the floor, so the skin ends where the mud begins */
      #else
        float depth=${WATER.toFixed(3)}-S.h; float aa=max(fwidth(depth),.0008); float water=smoothstep(-aa*.5,aa,depth);
        #ifdef COLLAR
        water=0.;
        #endif
      #endif
      vec3 alb=S.alb*mix(.55,1.,Sx.a)*(1.-.45*smoothstep(-.012,-.060,Tr.z)); float rgh=S.rough;
      { float hd=length(P-uFireP.xz); if(hd<1.8){ float ch=1.-smoothstep(.55,1.55,hd+(n1.r-.5)*1.3+(n2.g-.5)*.30); alb=mix(alb,vec3(.0062,.0056,.0050),smoothstep(.05,.55,ch)*.93); alb=mix(alb,vec3(.125,.120,.112)*(.6+.6*n2.b),smoothstep(.42,.95,n2.g*.35+n1.g*.25+n1.r*.25+.45*smoothstep(1.0,.40,hd))*ch*.75); rgh=mix(rgh,.97,ch*(1.-smoothstep(-.005,.01,depth))); S.slope*=1.-.5*ch; } } // trodden cinders
      #ifdef COLLAR
        alb*=vC.y*mix(1.,.62,vC.x*(1.-smoothstep(.0,.05,vWp.y-${WATER.toFixed(3)}))); alb=mix(alb,vec3(.030,.0225,.0155)*(.55+.9*n2.r)*vC.y,.75*vC.x*smoothstep(.0,.03,vWp.y-.045)); rgh=mix(rgh,mix(.38,.8,n2.g),.6*vC.x); // clay from a hand down, not yet weathered
        
      #endif
      diffuseColor.rgb=alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(rgh,.5,water);')
      .replace('#include <normal_fragment_maps>', `
      { vec2 gr=(Sx.rg-.5)*3.;
        #ifdef COLLAR
          vec3 wn=normalize(vNormal)*mat3(viewMatrix); wn=normalize(wn); gr=mix(gr,-wn.xz/max(wn.y,.18),vC.w*smoothstep(.0,.35,vC.x)); S.slope*=1.+.5*vC.x; if(vC.x<.10+.22*n2.g) discard;
        #endif
        if(gk<1.&&D<160.){ vec2 e=vec2(.75,0.); vec2 g2=vec2(gFar(P+e.xy)-gFar(P-e.xy),gFar(P+e.yx)-gFar(P-e.yx))/1.5; gr=mix(g2,gr,gk); }
        gr=mix(gr,vec2(0.),smoothstep(.0,.02,depth)*.8); gr+=S.slope*(1.-smoothstep(16.,46.,D))+Tr.xy*(1.-.75*smoothstep(.0,.03,depth)); normal=normalize((viewMatrix*vec4(normalize(vec3(-gr.x,1.,-gr.y)),0.)).xyz); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { reflectedLight.indirectDiffuse*=Sx.a; reflectedLight.indirectSpecular*=Sx.a*Sx.a*.38; }`)
      .replace('#include <opaque_fragment>', `
      if(water>.003){
        // still water: long lazy swell, patches of wind riffle, contact ripples from the stage
        float t=unkTime; float gust=smoothstep(.16,.72,vGust*(.55+.45*uWind)); /* the same gust that lays the reeds over darkens the water on its way there */ float near=1.-smoothstep(6.,70.,D);
        vec2 w=(texture2D(uNoise,P*.11+vec2(t*.012,-t*.007),3.).rg-.5)*.010+(texture2D(uNoise,P*.19-vec2(t*.009,t*.012),3.).rg-.5)*.006;
        float fine=clamp(log2(D*.45),3.,4.); /* wavelets smaller than a pixel are not drawn, they blur the mirror instead */ vec2 r1=texture2D(uNoise,P*vec2(.62,.95)+vec2(-t*.085,t*.03),fine).rg-.5, r2=texture2D(uNoise,mat2(.82,.57,-.57,.82)*P*vec2(.37,.29)*1.9+vec2(-t*.10,-t*.05),fine).rg-.5; float shelter=smoothstep(.002,.035,depth); w+=(r1*smoothstep(.3,.7,n1.g)+r2)*gust*.060*mix(.35,1.,near)*(.7+.5*uWind)*shelter;
        vec2 mq=vec2(0.); float mr0=9.; vec3 rp=unkRippleAt(P+(n2.rg-.5)*.16+(n1.gb-.5)*.10); { float am=length(rp.xy); rp.xy*=am/(am+.030)*(.35+1.1*smoothstep(.30,.70,n1.b*.5+n2.r*.5)); } w+=rp.xy*1.25*(shelter*.9+.1); // stems and scum break a ring before it gets far
        #ifdef DISC
          { vec3 wn=normalize(vNormal)*mat3(viewMatrix); w+=wn.xz/max(wn.y,.2)*vC.w; // the skin climbs the wood: a bright thread that follows the slanted cut of the shaft
            vec2 o=P-vSh.xy; float tl=length(vSh.zw); vec2 e=tl>1e-3?vSh.zw/tl:vec2(1.,0.); float al=dot(o,e), k=1./sqrt(1.+tl*tl); vec2 q=o-e*al*(1.-k); float r=length(q); mq=q/max(r,1e-3); mr0=r-vRs; float dr=max(mr0,0.); w+=mq*(1.05*exp(-dr/.0038)+.26*exp(-dr/.024)+.060*sin(dr*210.-t*1.7+n2.r*2.)*exp(-dr/.050))*vC.w*(.65+.7*n2.r); }
        #else
          { float lip=1.-smoothstep(.0,.0045,depth); w-=(Sx.rg-.5)*3.*lip*.12; } // the skin of the water climbs the shore
        #endif
        vec3 N=normalize(vec3(w.x,1.,w.y)); vec3 R=reflect(-V,N); R.y=abs(R.y);
        vec3 sky=unkSkyR(R); float sd=max(dot(R,unkSun),0.); sky+=directLight.color*(pow(sd,260.)*.37+pow(sd,2600.)*1.36);
        vec4 mr=mirrorAt(vWp,N,vec3(n1.r-.5,n2.r-.5,(.22+.95*smoothstep(.34,.66,n1.r*.6+n2.r*.4))*mix(.12,1.,smoothstep(.006,.045,depth))),gust*shelter); vec3 refl=mix(sky,mr.rgb,mr.a);
        float fr=.02+.98*pow(1.-max(dot(N,V),0.),5.); fr=clamp(fr*1.12+.015,0.,1.);
        fr*=mix(.16,1.,smoothstep(.0,.026,depth)); // a film shows the mud, not the sky
        float path=max(depth,0.)*(1.+.6/max(V.y,.15)); vec3 bedL=(reflectedLight.directDiffuse+reflectedLight.indirectDiffuse)*mix(1.75,1.25,smoothstep(.0,.05,depth)); vec3 bed=bedL*exp(-path*vec3(9.5,13.,21.))+vec3(.0030,.0029,.0023)*(1.-exp(-path*30.));
        if(unkFireLight.r>.001){ vec3 L=uFireP-vWp; vec3 fN=normalize(vec3(w.x*2.5+(r1.x+r2.x)*.05,1.,w.y*2.5+(r1.y+r2.y)*.12)); vec3 H=normalize(normalize(L)+V); bed+=unkFireLight*pow(max(dot(fN,H),0.),420.)*(.17+.21*smoothstep(.4,.7,n1.g)); }
        #ifdef DISC
          { // the wood goes on under the skin of the water, bent towards the eye, and is lost within a hand
            vec2 q=V.xz/max(V.y,.10)*.72-vSh.zw, o=P-vSh.xy; float qq=dot(q,q), d=max(dot(o,q)/max(qq,1e-4),0.); float off=length(o-q*d); float px=max(fwidth(off),.0006); float rw=vRs*.97, bl=px+max(d-.03,0.)*.050; float on=(1.-smoothstep(rw-bl,rw+bl,off+(n2.g-.5)*.008*smoothstep(.03,.09,d)))*mix(1.,.62+.38*smoothstep(.35,.6,n1.r+n2.r-.5),smoothstep(.03,.10,d))*vC.w*smoothstep(.24,.13,length(o)); vec2 qd=q/max(sqrt(qq),1e-4); float across=o.x*qd.y-o.y*qd.x; float gn=texture2D(uNoise,vec2(across*8.5+vSh.x*3.1,d*1.1+vSh.y)).b, gn2=texture2D(uNoise,vec2(across*3.1+vSh.y,d*.5)).b;
            float pd=d*(1.+.6/max(V.y,.15)); vec3 ir=min((reflectedLight.directDiffuse+reflectedLight.indirectDiffuse)/max(alb,vec3(.012)),vec3(2.5)); float rd=1.-.60*pow(clamp(off/rw,0.,1.),3.); vec3 wd=mix(vec3(.036,.033,.028),vec3(.064,.059,.049),smoothstep(.0,.045,d))*(.50+.58*smoothstep(.26,.68,gn)+.40*gn2)*(1.-.34*smoothstep(.05,.0,abs(gn2-.47)))*rd*ir*exp(-pd*vec3(5.2,6.4,8.8));
            bed=mix(bed,wd,on); bed*=1.-.6*exp(-off*off*700.)*exp(-d*9.)*(1.-on)*vC.w; fr*=1.-vC.w*max(.95*on*exp(-d*3.5),.45*exp(-dot(o,o)*90.)); }
        #endif
        vec3 wc=mix(bed,refl,fr);
        #ifdef DISC
          { // where the skin meets the wood: a soaked dark line, then a thread of sky, broken, stronger on the side that faces the light
            float dr=max(mr0,0.), th=smoothstep(.0002,.0014,mr0)*exp(-max(dr-.0014,0.)/.0019), sd2=.5+.5*dot(mq,normalize(unkSun.xz)*.6+normalize(V.xz)*.75); wc*=1.-.55*exp(-pow((dr-.0065)/.0050,2.))*vC.w;
            wc+=unkSkyR(normalize(vec3(mq.x*.55,.9,mq.y*.55)))*th*(.10+.62*sd2*sd2)*smoothstep(-.35,.75,sin(atan(mq.y,mq.x)*2.+vSh.x*17.)*.6+sin(atan(mq.y,mq.x)*5.+vSh.y*23.)*.4)*vC.w; }
        #endif
        // what floats: reed scraps and scum the wind pushed against the shore and against whatever stands in the way
        float raft=smoothstep(.45,.75,texture2D(uNoise,P*.23+.4).r*.6+n2.g*.4-.02)*exp(-pow((depth-.008)/.011,2.))*.75;
        #ifdef DISC
          raft=max(raft,vC.z*vC.w);
        #endif
        if(raft>.02&&D<30.){ vec4 f=texture2D(uLit,P*1.08+.43); float k=smoothstep(1.-raft*.8,1.-raft*.8+.08,f.b); float sc=smoothstep(.75,.35,texture2D(uMud,P*1.9).b+(1.-raft)*.9)*.35; vec3 fl=mix(vec3(.022,.017,.010),vec3(.095,.070,.038),f.a*f.a); vec3 ir=(reflectedLight.directDiffuse+reflectedLight.indirectDiffuse)/max(alb,vec3(.012)); ir=min(ir,vec3(2.2)); float kk=max(k,sc*(1.-k)); wc=mix(wc,mix(vec3(.013,.013,.008),fl,k)*ir*.9+refl*fr*.10,kk); }
        outgoingLight=mix(outgoingLight,wc,water);
      }
      { float ft=footing(P); outgoingLight*=1.-ft*mix(.80,.62,water); }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'marsh33' + kind; return m;
}

export interface Ground { mesh: THREE.Mesh; collarMat: THREE.Material; discMat: THREE.Material; update(cam: THREE.PerspectiveCamera): void }
export function farHeights() {
  const { x0, z0, size, n } = FAR, H = new Uint16Array(n * n), half = THREE.DataUtils.toHalfFloat;
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++) H[k++] = half(groundH(x0 + (i + 0.5) / n * size, z0 + (j + 0.5) / n * size));
  return H;
}
export function createGround(bake: GroundBake, close: { mud: THREE.Texture; litter: THREE.Texture }, H = farHeights()): Ground {
  const n = FAR.n;
  const ht = new THREE.DataTexture(H, n, n, THREE.RedFormat, THREE.HalfFloatType); ht.magFilter = ht.minFilter = THREE.LinearFilter; ht.needsUpdate = true;
  groundU.uFarH.value = ht; groundU.uH.value = bake.height; groundU.uS.value = bake.shape; groundU.uMud.value = close.mud; groundU.uLit.value = close.litter;
  const { g, start } = rings(), mesh = new THREE.Mesh(g, groundMaterial('floor')); mesh.receiveShadow = true; mesh.name = 'marsh'; mesh.renderOrder = 900; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.onBeforeRender = (_r, _s, cam) => cull(g, start, cam);
  return { mesh, collarMat: groundMaterial('collar'), discMat: groundMaterial('disc'), update() {} };
}
/** draws only the wedges of the lattice that this very camera can see, whoever moved it last. Works for any lens, shift, pitch and roll */
function cull(g: THREE.BufferGeometry, start: number[], cam: THREE.Camera) {
  const e = cam.matrixWorld.elements, p = cam.projectionMatrix.elements, l = Math.hypot(e[8], e[10]), fx = -e[8] / l, fz = -e[10] / l; let lo = 0, hi = 0, all = l < 0.35 || e[13] > 7;
  for (let k = 0; k < 4 && !all; k++) { const x = ((k & 1 ? 1 : -1) + p[8]) / p[0], y = ((k & 2 ? 1 : -1) + p[9]) / p[5], wx = e[0] * x + e[4] * y - e[8], wz = e[2] * x + e[6] * y - e[10], ahead = wx * fx + wz * fz; if (ahead < 0.12) { all = true; break; } const a = Math.atan2(wz * fx - wx * fz, ahead); lo = Math.min(lo, a); hi = Math.max(hi, a); }
  if (all) { g.setDrawRange(0, start[SECT]); return; } const w = Math.PI * 2 / SECT, a = Math.atan2(fz, fx) + Math.PI * 2, s0 = Math.floor((a + lo - 0.16) / w - 0.6), s1 = Math.ceil((a + hi + 0.16) / w + 0.6), nS = Math.min(SECT, s1 - s0), b = ((s0 % SECT) + SECT) % SECT; g.setDrawRange(start[b], start[b + nS] - start[b]);
}
/** contact meshes carry [churn, shade, raft] */
export function contactGeo(g: Geo, f: (x: number, y: number, z: number) => [number, number, number]) { const b = g.build(), a = new Float32Array(g.verts * 3); for (let i = 0; i < g.verts; i++) a.set(f(g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]), i * 3); b.setAttribute('surf2', new THREE.BufferAttribute(a, 3)); return b; }
