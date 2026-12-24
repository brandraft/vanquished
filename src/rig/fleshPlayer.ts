// Only the Claimant uses this mix of the old UV atlas and the tailored
// vertex finish. The weave and weather move with the garment in rest space.
export function finishPlayer(shader: { vertexShader: string; fragmentShader: string }) {
  const varying = 'varying float vPolish;\n';
  shader.vertexShader = varying + shader.vertexShader.replace('vRest=position;', 'vPolish=surf.y; vRest=position;');
  shader.fragmentShader = varying + shader.fragmentShader
    .replace('if(!gl_FrontFacing) rn=-rn;', `
      bool cut=vMapUv0.x==0.;
      if(cut) { rn=normalize(vRestN); mk=vec3(vMapUv0.y,vPolish,0.); restAo=1.; }
      if(!gl_FrontFacing) rn=-rn;`)
    .replace('unkDetail(vRest,rn,L,1.)','unkDetail(vRest,rn,L,L==11?.31:L==13?.66:1.)')
    .replace('float occ=mk.r', 'edge*=.22; float occ=mk.r')
    // The player supplies the final iron and wool below. Skip the
    // general-purpose rust, gilding and dye that would be overwritten.
    .replace(/if\(metal\)\{\s*float keep=L==2[\s\S]*?(?=float sl=max\(uSilt)/, leather)
    .replace('float sl=max(uSilt', fabric + 'float sl=max(uSilt')
    .replace(')*uSiltOn; alb=mix', ')*uSiltOn*(1.-.81*calf); alb=mix')
    .replace('diffuseColor.rgb=alb;', gloss + 'diffuseColor.rgb=alb;')
    .replace('if(uHeat>0.)', sky + 'if(uHeat>0.)');
}

const leather = /* glsl */`
  unkCloth=(L==3||L==4||L==11||L==13)?1.:0.;
  if(L==1){
    alb*=mix(1.30,.58,smoothstep(.25,.75,big));
    alb=mix(alb,alb*vec3(.36,.33,.30),saturate(grime*1.05));
    alb=mix(alb,(alb+dot(alb,vec3(.33)))*vec3(1.05,1.,.92)+.02,edge*.7);
    alb*=1.-mk.b*.45;
    if(vBleach>.002) alb=min(mix(alb,vec3(dot(alb,vec3(.3,.59,.11)))*vec3(1.06,1.,.90),vBleach*.55)*(1.+4.*vBleach),vec3(.58));
  }
`;

const fabric = /* glsl */`
  vec3 p=vRest;
  float ax=abs(p.x);
  float brim=smoothstep(1.57,1.63,p.y)*(1.-smoothstep(1.668,1.706,p.y))
    *smoothstep(.139,.185,length(p.xz-vec2(0.,.01)));
  float crown=smoothstep(1.545,1.655,p.y);
  float cowl=L==11?smoothstep(1.26,1.35,p.y)*(1.-smoothstep(.241,.317,ax)):0.;
  float mud=1.-smoothstep(.31,.71,p.y-.13*(big-.5)-.081*(fine-.5)+.08*p.x);
  // The puttee stands proud of its leather backing. Keep dried mud
  // on the underside of the overlap and expose the wet splints.
  float calf=smoothstep(.13,.24,p.y)*(1.-smoothstep(.42,.56,p.y));
  mud*=1.-calf*(metal?.89:L==1?.87:.67);
  float drip=fine,grain=d.h;
  #ifndef UNK_MOBILE
    drip=unkN3(p*vec3(47.,6.,51.)+.34*fine);
    grain=unkN3(p*113.+fine*.29);
  #endif
  float rain=smoothstep(1.26,1.49,p.y+.089*(drip-.48)+.067*(big-.5));
  float hem=1.-smoothstep(.59,.83,p.y+.13*(fine-.45)+.06*(drip-.48));
  float soaked=saturate(.14+.69*hem+.51*rain+.26*drip+.31*(big-.46));
  if(metal) {
    // The helmet took a blow behind the broken brim. A long runoff
    // stain crosses the shoulder, and rust gathers at the old spear cut.
    float hatPatch=length((p.xz-vec2(-.069,-.051))*vec2(1.08,.81));
    float pauldron=abs(p.x-.316+.48*(p.y-1.414)+.39*p.z);
    float hole=abs(p.x-.053+.094*(p.y-1.3));
    float blemish=mix(hole+.021*(1.-smoothstep(.063,.148,abs(p.z))),pauldron,smoothstep(.16,.25,p.x));
    blemish=mix(blemish,hatPatch,crown);
    float bloom=1.-smoothstep(.029,.095,blemish+.032*(fine-.48)+.028*(big-.48)+.015*(grain-.5));
    float pits=smoothstep(.38,.77,.55*bloom+.18*drip+.22*grain+.25*(1.-d.h));
    float run=saturate(.73*bloom*drip+.42*pits+.33*cav);
    float scrape=abs(p.x+.045+.49*p.z+.002*grain);
    float nick=(1.-smoothstep(.001,.003,min(scrape,abs(scrape-.007)+.0008)))
      *crown*(1.-smoothstep(.026,.071,abs(p.z+.084)));
    float abrasion=saturate(.82*brim+.6*edge+.44*smoothstep(.51,.68,vPolish)+nick);
    vec3 scale=mix(vec3(.028,.027,.027),vec3(.074,.080,.088),.34+.5*big);
    vec3 oxide=mix(vec3(.027,.012,.006),vec3(.115,.045,.018),grain);
    alb=mix(scale,oxide,run*.88);
    alb=mix(alb,vec3(.177,.166,.136),abrasion*(.36+.39*fine));
    me=mix(.92,.43,run);
    ro=.301+.20*run+.057*fine-.063*brim-.047*nick;
    if(L==12 || L==5) { alb=vec3(.103,.061,.025)*(.69+.42*fine); ro=.53; }
    if(L==2){ alb=d.albedo*.31; ro=.49; }
    d.dn*=.19+.58*pits+.15*crown*grain;
    alb*=1.-.58*pits*smoothstep(.16,.42,.58-d.h);
  } else if(unkCloth>.5) {
    // Thick, worn twill. The broad streak under each crimp survives
    // minification, while the crossing threads disappear into the nap.
    float fleck=clamp((d.h-.44)*1.08,-.34,.51);
    float worn=clamp(vBleach*2.7,0.,.8);
    float nap=.79+.37*grain+.24*(drip-.42);
    float wick=cowl*smoothstep(.39,.93,vBlack+.31*(drip-.5)+.19*(grain-.52));
    soaked=mix(soaked,1.,wick);
    vec3 dye=mix(vec3(.029,.021,.015),vec3(.078,.062,.043),fine);
    if(L==11) {
      dye=mix(vec3(.020,.021,.023),vec3(.058,.059,.062),.77*big+.23*fine);
      // The loose skirt collects less clay than the trousers and boots.
      mud*=1.-.58*smoothstep(.47,.61,p.y);
    }
    dye=mix(dye,vec3(.076,.077,.080)*(.61+.68*big),cowl);
    dye=mix(dye,vec3(.135,.115,.089)*(.66+.6*fine),calf*.83);
    dye=mix(dye,vec3(.121,.100,.071),worn*.43);
    alb=dye*(1.+fleck)*nap*mix(1.,.31,soaked)*(.68+.32*occ)*(1.-.46*wick);
    ro=.97-.069*soaked;
    d.dn*=1.54-.65*soaked;
    unkCloth*=.74;
  } else if(L==1) {
    alb=mix(alb*vec3(.73,.59,.47),vec3(.019,.009,.004),.53*soaked);
    ro=.67-.19*soaked-.10*calf;
    d.dn*=.71;
  } else if(L==8) {
    alb=vec3(.131,.068,.037)*(.64+.66*big);
    ro=.69;
  }
  alb=mix(alb,vec3(.027,.019,.012)*(.51+fine),mud*.89);
  me*=1.-.87*mud;
  ro=mix(ro,.87,mud);
`;

const gloss = /* glsl */`
  vec3 dx=dFdx(unkN),dy=dFdy(unkN);
  float variance=min(.18,.41*(dot(dx,dx)+dot(dy,dy)));
  ro=sqrt(sqrt(min(1.,ro*ro*ro*ro+variance)));
  // Wet bands catch the sky. The soaked leather beneath them stays
  // dark even on the fire-facing side of the leg.
  if(L==1) alb*=1.-.32*calf;
  unkGlint*=metal?.56:unkCloth>.5?.12:.39;
`;
const sky = /* glsl */`
  if(metal) {
    float base=.86+.05*crown+.09*brim;
    outgoingLight=base*outgoingLight+(.88-base)*reflectedLight.directSpecular;
  } else if(unkCloth>.5) {
    outgoingLight*=.94+.06*cowl-.20*soaked-.21*cowl*smoothstep(.57,.95,vBlack);
  } else if(L==1) outgoingLight*=.34;
`;
