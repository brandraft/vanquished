// Character and prop surfaces. Everything is lit by three's physically based model; we only supply better inputs.
import * as THREE from 'three';
import './detail.ts';
import { LAYERS, type Layer } from './detail.ts';
import { U } from './shared.ts';

export interface CharacterUniforms {
  /** 0..1 burns the body away with a gold edge */ uDissolve: { value: number };
  /** 0..1 turns the body into a spirit-gold apparition */ uGhost: { value: number };
  /** 0..1 embers in edges and engraving */ uHeat: { value: number };
  /** world height in metres below which the surface is wet */ uWetLine: { value: number };
  /** rest-pose height below which silt and water stains cling */ uSilt: { value: number };
}
export interface CharacterMaterial extends THREE.MeshStandardMaterial { u: CharacterUniforms }
export interface CharacterMaps { blade?: boolean; mobile?: boolean; normal?: THREE.Texture | null; mask?: THREE.Texture | null; silt?: number; wetLine?: number }

const COMMON_RIM = /* glsl */`
#if NUM_DIR_LIGHTS > 0
{ // light that wraps a silhouette when the sun is behind it, gated by the real shadow term
  #ifdef UNK_BLADE
    if(steel){ float open=mix(.60,1.,ground); reflectedLight.directSpecular*=open; reflectedLight.directDiffuse*=open; } // pitted planes scatter the low sun instead of mirroring it in one sheet; the stone's edge still shows it
  #endif
  // directLight is Three's last (directional) incident light, including the
  // shadow lookup. Only the narrow lobe facing the disc can catch its edge.
  vec3 Lk=directLight.direction;
  float nv=saturate(dot(geometryNormal,geometryViewDir)), nl=dot(geometryNormal,Lk);
  float back=smoothstep(.15,.95,dot(-geometryViewDir,Lk));
  float rim=pow(1.-nv,2.1)*smoothstep(-.027,.35,nl)*back;
  #ifdef UNK_ARM
    rim*=.35;
  #elif defined(UNK_EDGE)
    if(steel) rim*=.35;
  #endif
  reflectedLight.directSpecular+=directLight.color*rim*(material.specularColorBlended*1.25+.04)*unkAo*unkAo*unkGlint;
  float through=max(-nl,0.)*pow(saturate(dot(-geometryViewDir,Lk)*.5+.5),3.);
  reflectedLight.directDiffuse+=directLight.color*material.diffuseColor*unkCloth*through*.28;
  #ifdef UNK_FLESH_LIGHT
  #endif // skin.ts puts its light here
}
#endif`;
const AO_APPLY = /* glsl */`
{ float nv=saturate(dot(geometryNormal,geometryViewDir)); float so=saturate(pow(nv+unkAo,exp2(-16.*material.roughness-1.))-1.+unkAo);
  reflectedLight.indirectDiffuse*=unkAo; reflectedLight.indirectSpecular*=so*(.55+.45*unkMicro); float ds=mix(1.,unkAo,.55)*(.7+.3*unkMicro); reflectedLight.directDiffuse*=ds; reflectedLight.directSpecular*=ds; }`;

function hook(m: THREE.MeshStandardMaterial, o: { vPars: string; vNormal: string; fPars: string; fSurface: string; fEnd?: string; uniforms: Record<string, { value: unknown }>; }) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, o.uniforms, { unkDetA: (U as any).unkDetA, unkDetB: (U as any).unkDetB });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${o.vPars}`).replace('#include <fog_vertex>', `#include <fog_vertex>\n${o.vNormal}`);
    if (m.defines?.UNK_BLADE !== undefined) {
      // Blade thickness lies along local X. Add subpixel coverage only
      // above the guard. The point and the cutting edge stay tapered.
      s.vertexShader = 'uniform vec4 unkView;\n' + s.vertexShader.replace('#include <project_vertex>', `
        float footprint=-2.*(modelViewMatrix*vec4(transformed,1.)).z*unkView.y/projectionMatrix[1][1];
        transformed.x+=clamp(position.x*560.,-1.,1.)*clamp(footprint*.56-.0050,0.,.006)*smoothstep(.1,.24,position.y);
        #include <project_vertex>`);
    }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#include <unk_noise>\n#include <unk_detail>\n#include <unk_fill>\nuniform float unkTime;\nfloat unkAo=1.,unkMicro=1.,unkCloth=0.,unkGlint=1.;\n${o.fPars}`)
      .replace('#include <map_fragment>', o.fSurface).replace('#include <roughnessmap_fragment>', '').replace('#include <metalnessmap_fragment>', '')
      .replace('#include <normal_fragment_begin>', 'vec3 normal=unkN; vec3 nonPerturbedNormal=unkNg;').replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_fragment_maps>', `${COMMON_RIM}\n#include <lights_fragment_maps>`).replace('#include <aomap_fragment>', AO_APPLY)
      .replace('#include <opaque_fragment>', `{ float pk=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)), ov=max(pk-1.3,0.); outgoingLight*=(pk-ov+ov/(1.+ov*.62))/max(pk,1e-4); } // polished metal may glint, never blow out\n${o.fEnd ?? ''}\n\n#include <opaque_fragment>`);
  };
}

const BODY = /* glsl */`
  vec3 rn=normalize(vRestN); float restAo=vSurf.y; vec3 mk=vec3(1.,.5,0.);
  #ifdef UNK_MASK
    mk=texture2D(uMask,vMapUv0).rgb;
  #endif
  #ifdef UNK_NMAP
    rn=texture2D(uNormal,vMapUv0).rgb*2.-1.; float nlen=clamp(length(rn),.5,1.); rn=normalize(rn);
  #endif
  if(!gl_FrontFacing) rn=-rn;
  int L=int(vSurf.x+.5);
  #ifdef UNK_EDGE
    // Paint on a blade carries two things: about .45 where the stone has been (the ground edge), 1 where gold was laid.
    #ifdef UNK_BLADE
      float thick=abs(vRest.x); bool steel=vRest.y>.03;
    #else
      float thick=abs(vRest.z); bool steel=vRest.y>2.83; // the spear of the Standard
    #endif
    float ground=smoothstep(.10,.38,mk.b)*(1.-smoothstep(.58,.80,mk.b))*(1.-smoothstep(.0085,.0105,thick)); mk.b=smoothstep(.56,.92,mk.b);
    ground*=1.-.62*smoothstep(.0016,.0045,length(fwidth(vRest))); // an edge thinner than a pixel is a tint, not a line: a full bright one crawls in steps
  #endif
  float disN=0.; if(uDissolve>0.){ disN=unkN3(vRest*9.)*.60+unkN3(vRest*27.)*.29+unkN3(vRest*80.)*.11; disN=disN*.75+.25*(1.-clamp(vRest.y/uTall,0.,1.)); if(disN<uDissolve*1.06-.02) discard; }
  if(uGhost>0.){ float gf=1.-abs(dot(normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))),normalize(vViewPosition))); if(unkIGN(gl_FragCoord.xy)<uGhost*(.72-gf*.72)) discard; }
  UnkD d=unkDetail(vRest,rn,L,1.);
  #ifdef UNK_MOBILE
    mediump float big=unkN3(vRest*3.1+4.), fine=d.h;
  #else
    float big=unkN3(vRest*3.1+4.)*.6+unkN3(vRest*8.3)*.4, fine=unkN3(vRest*31.);
  #endif
  float cv=mk.g*2.-1.; float edge=smoothstep(.10,.55,cv+(d.h-.5)*.35+(fine-.5)*.25), cav=smoothstep(.02,.45,-cv+(.5-d.h)*.25);
  #if defined(UNK_ARM)||defined(UNK_EDGE)
    edge*=1.-.72*smoothstep(.0014,.0036,length(fwidth(vRest))); // rubbed edges narrower than a pixel would draw a pale outline
  #endif
  float occ=mk.r*mix(1.,restAo,.5); float grime=saturate(cav*.8+(1.-occ)*.75+(big-.55)*.7);
  vec3 alb=d.albedo; float ro=d.rough, me=d.metal;
  #ifdef UNK_BLADE
    float unkEdgeLine=1.;
  #endif
  bool metal=L==0||L==9||L==5||L==12||L==2;
  if(metal){
    float keep=L==2?.35:1.; vec3 bare=L==9?vec3(.66,.645,.62):L==5?vec3(.90,.64,.27):L==12?vec3(.72,.50,.23):vec3(.40,.385,.365);
    // recesses rust, edges are rubbed back to metal
    float rust=smoothstep(.42,.86,grime+(d.h-.5)*.5+(L==9?-.22:L==5?-.45:0.))*keep; vec3 rc=mix(vec3(.060,.025,.012),vec3(.235,.092,.030),fine*.6+d.h*.4);
    alb*=mix(1.12,.62,big); alb=mix(alb,rc,rust*.88); ro=mix(ro,.93,rust*.9); if(L==2){ float mr=smoothstep(.50,.72,big*.8+fine*.2+grime*.15)*d.h; alb=mix(alb,vec3(.12,.052,.022),mr*.75); me*=1.-mr*.7; ro=mix(ro,.85,mr); } me=mix(me,.10,rust*.9);
    float w=edge*(1.-rust*.55)*keep; alb=mix(alb,bare,w*.88); ro=mix(ro,.27,w*.85); me=mix(me,1.,w);
    // gilding survives only down in the engraved lines
    float g=mk.b*(L==0||L==9?1.:0.); float gw=g*smoothstep(.25,.6,g+(fine-.5)*.6-edge*.5-(big-.6)*.7); alb=mix(alb,vec3(.86,.575,.22),gw); ro=mix(ro,.32+.2*fine,gw); me=mix(me,1.,gw); alb*=1.-(g-gw)*.45;
    #ifdef UNK_EDGE
      // Dark faces, one bright line. The face keeps its history, the edge has been to the stone since.
      if(steel){ alb=mix(min(alb,vec3(.27,.255,.24))*
        #ifdef UNK_BLADE
          .43
        #else
          .62
        #endif
        ,alb,max(gw,w*.45)); me=mix(me,1.,.65*(1.-gw)); ro=mix(ro,.44,.5*(1.-gw)); 
        #ifdef UNK_BLADE
          // worn: the stone's line comes and goes along the blade
          float line=smoothstep(.34,.64,unkN3(vec3(sign(vRest.z)*2.3,vRest.y*9.,4.7))*.8+fine*.2); alb=mix(alb,mix(vec3(.20,.195,.187),vec3(.62,.605,.58),line),ground*.92); unkEdgeLine=mix(1.,.30+.70*line,ground);
        #else
          alb=mix(alb,vec3(.70,.685,.655),ground*.92);
        #endif
        ro=mix(ro,.27+.10*fine,ground*.92); me=mix(me,1.,ground); }
    #endif
    if(vBlack>.002){ alb*=mix(1.,.125,vBlack); ro=mix(ro,.69,vBlack*.65); me=mix(me,.72,vBlack*.35); } // blackened iron, painted per vertex in surf.w
  } else {
    if(L==6) alb*=1.-vBlack; // old wood, darkened per vertex
    if(L==8) alb*=mix(vec3(1.),vec3(.39,.57,.86),vBlack); // bone slot, cooled only where the model paints surf.w (the king's bare arm)
    unkCloth=(L==3||L==4||L==11||L==13)?1.:0.;
    alb*=mix(1.30,.58,smoothstep(.25,.75,big)); if(L==3) alb=mix(alb*vec3(.60,.72,.78),vec3(.022,.015,.011),smoothstep(.42,.72,big*.6+unkN3(vRest*vec3(9.,1.6,9.)+7.)*.5)*.72); /* madder gone brown where the rain ran */ if(unkCloth>.5){ float st=smoothstep(.52,.70,unkN3(vRest*vec3(6.,3.,6.)+11.)*.7+fine*.3); alb=mix(alb,alb*vec3(.52,.46,.42)+vec3(.006,.005,.004),st*.7); } alb=mix(alb,alb*vec3(.36,.33,.30),saturate(grime*1.05)); float w=edge*(unkCloth>.5?.55:.7); alb=mix(alb,(alb+dot(alb,vec3(.33)))*vec3(1.05,1.,.92)+.02,w); ro=mix(ro,L==1?.42:ro,w);
    if(unkCloth>.5){ alb=mix(alb,alb*.55+vec3(.018,.014,.010),mk.b*.8); } else alb*=1.-mk.b*.45;
    if(vBleach>.002) alb=min(mix(alb,vec3(dot(alb,vec3(.3,.59,.11)))*vec3(1.06,1.,.90),vBleach*.55)*(1.+4.*vBleach),vec3(.58)); // sun-bleached cloth, painted per vertex in surf.z
  }
  // silt, waterline and dried mud climbing from the ground
  float sl=max(uSilt*(1.+(big-.5)*.55+(fine-.5)*.12),1e-3); float silt=1.-smoothstep(sl*.62,sl,vRest.y); float tide=exp(-pow(abs(vRest.y-sl)/(.018*uTall*.5+.004),2.))*.6;
  float sk=saturate(silt*(.45+.55*smoothstep(.25,.7,d.h*.4+grime*.6+fine*.3)))*uSiltOn; alb=mix(alb,mix(vec3(.040,.032,.023),vec3(.085,.070,.050),fine),sk*.85+tide*.35*uSiltOn); ro=mix(ro,.88,sk*.8); me*=1.-sk*.85;
  // water
  float wt=1.-smoothstep(uWetLine-.02,uWetLine+.07+big*.06,vWorldY); alb*=1.-wt*(unkCloth>.5?.80:.45); ro=mix(ro,mix(unkCloth>.5?max(ro*.92,.74):ro*.42+.04,.66,sk*.85),wt); /* wet wool goes dark, not bright: the weave still breaks the light. Mud holds the water: wet silt is dark but stays dull */
  unkAo=saturate(occ); unkMicro=mix(1.,smoothstep(.0,.55,d.h),L==2?.95:.6);
  if(metal) unkGlint=mix(.62,1.,edge);
  #ifdef UNK_EDGE
    if(steel){ d.dn*=.45; unkGlint=mix(.30,1.,max(ground,edge*.6)); } // planes stay planes, and the key light finds the edge
    #ifdef UNK_BLADE
      // the stone leaves two bevels that lean away from each other: one of them finds the light, the other loses it
      if(steel){ rn=normalize(rn+vec3(0.,0.,sign(vRest.z)*1.5*ground)); unkGlint*=unkEdgeLine; }
    #endif
  #endif
  vec3 on=normalize(rn+d.dn*(1.-wt*(unkCloth>.5?0.:.4))*(1.-sk*.5)); vec3 unkNg=normalize(mat3(vB0,vB1,vB2)*normalize(vRestN)); if(!gl_FrontFacing) unkNg=-unkNg; vec3 unkN=normalize(mat3(vB0,vB1,vB2)*on);
  #ifdef UNK_BLADE
    // Specular antialiasing. Whatever the normals do inside one pixel widens
    // the lobe there and nowhere else, so ridge, plane and edge keep their own
    // light at any distance and still do not sparkle.
    float bladeAA=smoothstep(.002,.008,length(fwidth(vRest)))*smoothstep(.09,.2,vRest.y);
    unkN=normalize(mix(unkN,unkNg,.25*bladeAA));
    { vec3 nx=dFdx(unkN), ny=dFdy(unkN); float a2=ro*ro; a2=a2*a2+min(.5*(dot(nx,nx)+dot(ny,ny))+max(1./nlen-1.03,0.),.18); ro=max(sqrt(sqrt(min(a2,1.))),.35*bladeAA); }
  #endif
  diffuseColor.rgb=alb; float roughnessFactor=clamp(ro,.12,1.), metalnessFactor=me;`;
const BODY_END = /* glsl */`
  #ifdef UNK_BLADE
    // Seen along its edge a blade is a thread: half the light, and that broken along its length.
    float thread=(1.-smoothstep(.06,.34,abs(dot(normalize(vB0),normalize(vViewPosition)))))*smoothstep(.09,.2,vRest.y);
    outgoingLight*=1.-thread*(1.-mix(.14,.80,smoothstep(.40,.68,unkN3(vec3(3.7,vRest.y*17.,1.3)))));
    // An upward-facing ground edge reflects the sky even between nicks.
    vec3 edgeDir=normalize(vB2)*sign(vRest.z);
    float skySide=saturate(dot(edgeDir,viewMatrix[1].xyz));
    float bevel=1.-smoothstep(.001,.004,abs(vRest.x));
    vec3 skyBevel=unkIrradiance(edgeDir*mat3(viewMatrix));
    outgoingLight+=skyBevel*(.15*skySide*bevel*bladeAA*(1.-wt)*(1.-.6*thread)*unkAo);
  #endif
  if(uHeat>0.){ float hp=uHeat*(edge*.35+cav*.9+mk.b*1.2)*(.6+.4*unkN3(vRest*14.-vec3(0.,unkTime*1.4,0.))); outgoingLight+=vec3(1.,.42,.10)*hp*hp*3.; }
  if(uDissolve>0.){ float e=1.-smoothstep(0.,.042,disN-(uDissolve*1.06-.02)), e2=1.-smoothstep(0.,.22,disN-(uDissolve*1.06-.02)); outgoingLight=mix(outgoingLight,outgoingLight*.12,e2*min(1.,uDissolve*8.)); outgoingLight+=(vec3(1.,.68,.30)*e*e*.26+vec3(1.,.45,.12)*e2*e2*.05)*min(1.,uDissolve*12.); }
  if(uGhost>0.){ float fr=pow(1.-saturate(dot(normal,normalize(vViewPosition))),2.2); vec3 gh=vec3(1.,.66,.27)*(.05+.12*unkN3(vRest*5.+vec3(0.,-unkTime*.7,0.)));
    #if NUM_DIR_LIGHTS > 0
      gh+=directLight.color*fr*.38*smoothstep(-.027,.35,dot(geometryNormal,directLight.direction));
    #endif
    outgoingLight=mix(outgoingLight,gh,uGhost); }`;

export function createCharacterMaterial(maps: CharacterMaps = {}, tall = 1.8): CharacterMaterial {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }) as CharacterMaterial;
  m.u = { uDissolve: { value: 0 }, uGhost: { value: 0 }, uHeat: { value: 0 }, uWetLine: { value: maps.wetLine ?? 0.12 }, uSilt: { value: maps.silt ?? 0.3 } };
  m.defines = { ...m.defines, UNK_CAST: '', ...(maps.blade ? { UNK_BLADE: '', UNK_EDGE: '' } : {}), ...(maps.mobile ? { UNK_MOBILE: '' } : {}), ...(maps.mask ? { UNK_MASK: '' } : {}), ...(maps.normal ? { UNK_NMAP: '' } : {}) };
  const sample = maps.blade ? 'centroid varying' : 'varying';
  const varyings = `${sample} vec3 vRest,vRestN,vB0,vB1,vB2; ${sample} vec2 vMapUv0; varying float vWorldY,vBleach,vBlack; flat varying vec4 vSurf;`;
  hook(m, {
    vPars: 'attribute vec4 surf; attribute vec2 uv0; ' + varyings,
    vNormal: `vRest=position; vRestN=normal; vMapUv0=uv0; vSurf=vec4(surf.x*255.,surf.y,surf.zw); vBleach=surf.z; vBlack=surf.w; vWorldY=(modelMatrix*vec4(transformed,1.)).y;
      { mat3 B=normalMatrix;\n#ifdef USE_SKINNING\n B=B*mat3(skinMatrix);\n#endif\n vB0=B[0]; vB1=B[1]; vB2=B[2]; }`,
    fPars: 'uniform sampler2D uNormal,uMask; uniform float uDissolve,uGhost,uHeat,uWetLine,uSilt,uSiltOn,uTall; ' + varyings,
    fSurface: BODY, fEnd: BODY_END,
    uniforms: { ...m.u as any, uNormal: { value: maps.normal ?? null }, uMask: { value: maps.mask ?? null }, uSiltOn: { value: (maps.silt ?? 0.3) > 0 ? 1 : 0 }, uTall: { value: tall } },
  });
  return m;
}
/** shadow twin that burns away together with the body */
export function createCharacterDepth(m: CharacterMaterial, tall: number) {
  const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  d.onBeforeCompile = s => { s.uniforms.uDissolve = m.u.uDissolve; s.uniforms.uTall = { value: tall };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n#include <unk_noise>\nvarying vec3 vRest; uniform float uDissolve,uTall;').replace('#include <map_fragment>', 'if(uDissolve>0.){ float n=unkN3(vRest*9.)*.60+unkN3(vRest*27.)*.29+unkN3(vRest*80.)*.11; n=n*.75+.25*(1.-clamp(vRest.y/uTall,0.,1.)); if(n<uDissolve*1.06-.02) discard; }'); };
  return d;
}

// ── props
export type SurfaceKind = 'stone' | 'peat' | 'mud' | 'moss' | 'iron' | 'steel' | 'wood' | 'rag' | 'bone' | 'leather' | 'rope' | 'gilt' | 'root' | 'clothRed' | 'mail' | 'brass';
export interface SurfaceOpts {
  /** tint, multiplies the painted albedo (white = as painted) */ color?: THREE.ColorRepresentation;
  /** texture density multiplier (1 = real-world size) */ scale?: number;
  /** multiplies roughness / normal strength */ rough?: number; bump?: number; /** overrides metalness when given */ metal?: number;
  /** world y below which the surface is wet and dark, default 0.10. Set -1 for none */ wetLine?: number;
  /** 0..1 moss on upward faces */ moss?: number; /** 0..1 rust and grime */ grime?: number;
  /** cloth translucency against the sun, default on for rags */ through?: number;
  side?: THREE.Side; vertexColors?: boolean;
  /** GLSL run in the vertex shader after instancing, may move `transformed` (local space). Declare extra attributes/uniforms in vertexPars */
  vertex?: string; vertexPars?: string; uniforms?: Record<string, { value: unknown }>;
}
export function createSurfaceMaterial(kind: SurfaceKind, o: SurfaceOpts = {}): THREE.MeshStandardMaterial {
  const L = LAYERS.indexOf(kind as Layer), cloth = kind === 'rag' || kind === 'clothRed', m = new THREE.MeshStandardMaterial({ side: o.side ?? (cloth ? THREE.DoubleSide : THREE.FrontSide), vertexColors: o.vertexColors ?? false });
  m.defines = { ...m.defines, UNK_L: L, ...(o.metal !== undefined ? { UNK_METAL: o.metal.toFixed(3) } : {}) }; const tint = new THREE.Color(o.color ?? 0xffffff);
  hook(m, {
    vPars: 'varying vec3 vRest,vRestN,vB0,vB1,vB2,vWp; varying float vRnd; float unkI=0.;',
    vNormal: `{ mat3 B=normalMatrix; vec3 sc=vec3(1.); vec3 of=modelMatrix[3].xyz;\n#ifdef USE_INSTANCING\n mat3 im=mat3(instanceMatrix); sc=vec3(length(im[0]),length(im[1]),length(im[2])); B=B*mat3(im[0]/sc.x,im[1]/sc.y,im[2]/sc.z); of+=instanceMatrix[3].xyz;\n#else\n sc=vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));\n#endif
      vRnd=fract(sin(dot(of.xz,vec2(12.989,78.233)))*43758.5); vRest=position*sc+vec3(vRnd*7.1,vRnd*13.7,vRnd*3.3); vRestN=objectNormal; vB0=B[0]; vB1=B[1]; vB2=B[2]; vWp=(modelMatrix*\n#ifdef USE_INSTANCING\ninstanceMatrix*\n#endif\nvec4(transformed,1.)).xyz; }`,
    fPars: 'uniform vec3 uTint; uniform vec4 uP,uP2; varying vec3 vRest,vRestN,vB0,vB1,vB2,vWp; varying float vRnd;',
    fSurface: /* glsl */`
      vec3 rn=normalize(vRestN); if(!gl_FrontFacing) rn=-rn; UnkD d=unkDetail(vRest,rn,UNK_L,uP.x); mat3 B=mat3(vB0,vB1,vB2); vec3 unkNg=normalize(B*rn);
      float big=unkN3(vRest*1.7*uP.x)*.6+unkN3(vRest*5.1*uP.x)*.4, fine=unkN3(vRest*23.*uP.x); vec3 alb=d.albedo*uTint*(.80+.4*vRnd)*mix(1.25,.70,big); float ro=clamp(d.rough*uP.y,.05,1.), me=d.metal;
      #ifdef UNK_METAL
        me=UNK_METAL;
      #endif
      #if UNK_L==0 || UNK_L==9 || UNK_L==2 || UNK_L==12
        float ru=smoothstep(.35,.85,uP2.y*.75+big*.6-d.h*.35); alb=mix(alb,mix(vec3(.060,.025,.012),vec3(.20,.080,.028),fine),ru*.85); ro=mix(ro,.92,ru*.85); me*=1.-ru*.85;
      #else
        alb*=1.-uP2.y*.55*smoothstep(.3,.8,big+.2-d.h*.3);
      #endif
      vec3 wn=(vec4(unkNg,0.)*viewMatrix).xyz; float mo=uP2.x*smoothstep(.25,.75,wn.y*.7+(big-.5)*.9+(d.h-.5)*.4+.15); alb=mix(alb,mix(vec3(.016,.019,.007),vec3(.062,.068,.024),fine),mo); ro=mix(ro,.97,mo); me*=1.-mo;
      float wt=1.-smoothstep(uP2.z-.02,uP2.z+.10+big*.08,vWp.y); alb*=1.-wt*.5; ro=mix(ro,ro*.38+.03,wt);
      unkMicro=smoothstep(-.05,.5,d.h); unkAo=mix(1.,smoothstep(-.12,.35,vWp.y),.55); unkCloth=uP2.w; vec3 unkN=normalize(B*normalize(rn+d.dn*uP.z*(1.-wt*.35)));
      diffuseColor.rgb=alb; float roughnessFactor=ro, metalnessFactor=me;`,
    uniforms: { uTint: { value: tint }, uP: { value: new THREE.Vector4(o.scale ?? 1, o.rough ?? 1, o.bump ?? 1, 0) }, uP2: { value: new THREE.Vector4(o.moss ?? 0, o.grime ?? 0.4, o.wetLine ?? 0.1, o.through ?? (cloth ? 1 : 0)) }, ...o.uniforms },
  });
  if (o.vertex || o.vertexPars) { const f = m.onBeforeCompile as any; const base = f; m.onBeforeCompile = function (s, r) { base(s, r); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float unkTime;\n${o.vertexPars ?? ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertex ?? ''}`); }; }
  const key = `surf:${o.vertex ?? ''}|${o.vertexPars ?? ''}`; m.customProgramCacheKey = () => key;
  return m;
}
/** depth material for shadows that follow the same `vertex` motion */
export function createSurfaceDepth(o: Pick<SurfaceOpts, 'vertex' | 'vertexPars' | 'uniforms' | 'side'>) {
  const d = new THREE.MeshDepthMaterial({ side: o.side ?? THREE.DoubleSide }); d.onBeforeCompile = s => { Object.assign(s.uniforms, o.uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float unkTime;\n${o.vertexPars ?? ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertex ?? ''}`); };
  const key = `surfd:${o.vertex ?? ''}|${o.vertexPars ?? ''}`; d.customProgramCacheKey = () => key; return d;
}
