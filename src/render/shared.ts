// Global shader environment. Importing this module teaches every three.js material in the app about the
// stage: aerial fog that matches the sky, a second far shadow map, and `#include <unk_*>` chunks for custom shaders.
import * as THREE from 'three';
import { LAYOUT } from '../core/types.ts';

const dir = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]).normalize();
export const SUN_DIR = dir(LAYOUT.sunDir), LIGHT_DIR = SUN_DIR;
export const WATER_Y = 0.045;

/** Shared uniform objects (by reference). Available in every material under these names. */
export const U = {
  unkTime: { value: 0 },
  // XZ, clear radius and top of the vertical segment. Zero height disables it.
  unkSightP: { value: new THREE.Vector4() }, unkSightB: { value: new THREE.Vector4() },
  unkSun: { value: SUN_DIR },
  unkLight: { value: SUN_DIR },
  /** Radiance of the disc relative to the opening red channel. */
  unkSolar: { value: new THREE.Color(1,.735,.43) },
  unkSunMap: { value: null as THREE.Texture | null },
  unkSunMatrix: { value: new THREE.Matrix4() },
  unkFarMatrix: { value: new THREE.Matrix4() },
  /** x density at y = 0, y falloff height, z max distance contribution, w phase-2 gold amount */
  unkFogP: { value: new THREE.Vector4(0.0125, 11, 1, 0) },
  unkSkyA: { value: null as THREE.Texture | null },
  unkSkyB: { value: null as THREE.Texture | null },
  unkSkyMix: { value: 0 },
  unkStaticNear: { value: 0 },
  unkFarShadow: { value: null as THREE.Texture | null },
  /** near shadow uv -> far shadow uv: xyz * s + o */
  unkFarS: { value: new THREE.Vector3(1, 1, 1) },
  unkFarO: { value: new THREE.Vector3(9, 9, 9) },
  unkMirror: { value: null as THREE.Texture | null },
  unkMirrorOn: { value: 0 },
  unkMirrorM: { value: new THREE.Matrix4() },
  unkRipple: { value: null as THREE.Texture | null },
  /** x,z centre · size · texel size in metres */
  unkRippleBox: { value: new THREE.Vector4(0, 0, 24, 24 / 256) },
  /** the pool as its shader needs it (water.ts): r,g slope of the waves, b clay in the water, a foam */
  unkPool: { value: null as THREE.Texture | null }, /** x,z centre · size · time */ unkPoolBox: { value: new THREE.Vector4(0, 0, 32, 0) }, /** short sea, net of foam, clouds */ unkTile: { value: null as THREE.Texture | null },
  /** resolved scene depth + colour: valid only for objects in stage.fx */
  unkDepth: { value: null as THREE.Texture | null },
  unkScene: { value: null as THREE.Texture | null },
  /** 1/width, 1/height of the internal buffer · near · far */
  unkView: { value: new THREE.Vector4(1, 1, 0.1, 900) },
  unkWarm: { value: 0 },
  unkDome: { value: null as THREE.Texture | null },
  // Cinematic scripts still write these. No material uses a camera light.
  unkFill: { value: 1 }, unkLift: { value: 1 },
  /** feet of the characters: x, z, height of the ankle above its standing height, radius (0 = none) */
  unkFeet: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 9, 0)) },
};

/** Only the main view sees through foreground props. No change to the
 * light's depth pass, planar reflections or the simulation. */
export function bindSight(camera?: THREE.PerspectiveCamera) {
  const sight = camera?.userData.sight;
  const p = U.unkSightP.value, b = U.unkSightB.value;
  if (!sight) { p.w = b.w = 0; return; }
  p.set(sight.px, sight.pz, sight.field ? .62 : .76 + .59 * (sight.prone ?? 0), 1.96);
  if (sight.field) b.copy(p);
  else b.set(sight.bx, sight.bz, 1.21, sight.high);
}

// Extrude the line from the eye to each actor into a tapered corridor,
// ending at his feet and helmet. Only the planted and spectral shafts
// use this. The banner always retains its full silhouette.
const GLSL_SIGHT = /* glsl */`
uniform vec4 unkSightP, unkSightB;
// Move into the frame of the leaning shaft, so the entire line through
// its centre becomes a point. Include its rake across the actor's height.
float unkShaftGap(vec2 v, vec2 slope, float lean, vec4 end) {
  vec2 ray=end.xy-cameraPosition.xz+slope*(cameraPosition.y-.5*end.w);
  float t=clamp(dot(v,ray)/max(dot(ray,ray),.01),0.,1.);
  return length(v-t*ray)-mix(.52,end.z+.5*end.w*lean,t);
}
float unkShaft(vec3 base, vec3 axis, bool planted) {
  if(unkSightP.w<=0.) return 1.;
  vec2 v=base.xz-cameraPosition.xz;
  // Only the planted wall has an empty centre. Summons can rise anywhere.
  if(planted && dot(v,v)>100. && dot(unkSightB.xy,unkSightB.xy)<324.) return 1.;
  vec2 slope=axis.xz/max(axis.y,.05);
  v+=slope*(cameraPosition.y-base.y);
  float lean=length(slope);
  float gap=min(unkShaftGap(v,slope,lean,unkSightP),unkShaftGap(v,slope,lean,unkSightB));
  return smoothstep(.06,.69,gap);
}
`;

export const GLSL_NOISE = /* glsl */`
#ifndef UNK_NOISE
#define UNK_NOISE
float unkH1(float n){ n=fract(n*.1031); n*=n+33.33; n*=n+n; return fract(n); }
float unkH2(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float unkH3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec2 unkH22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float unkN2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(unkH2(i),unkH2(i+vec2(1,0)),f.x),mix(unkH2(i+vec2(0,1)),unkH2(i+vec2(1,1)),f.x),f.y); }
float unkN3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(unkH3(i),unkH3(i+vec3(1,0,0)),f.x),mix(unkH3(i+vec3(0,1,0)),unkH3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(unkH3(i+vec3(0,0,1)),unkH3(i+vec3(1,0,1)),f.x),mix(unkH3(i+vec3(0,1,1)),unkH3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float unkFbm2(vec2 p){ float a=.5,s=0.; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s+=a*unkN2(p); p=m*p+7.3; a*=.5; } return s; }
float unkIGN(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
#endif
`;

// Fog: colour is a function of view direction only, so geometry melts into the sky at the horizon.
export const GLSL_FOG = /* glsl */`
#ifndef UNK_FOG
#define UNK_FOG
uniform vec3 unkSun, unkSolar; uniform vec4 unkFogP;
vec3 unkFogColor(vec3 d){
  vec2 h=normalize(d.xz+vec2(1e-5)); vec2 sh=normalize(unkSun.xz);
  float sa=dot(h,sh)*.5+.5, s=max(dot(d,unkSun),0.);
  float sa4=sa*sa*sa*sa;
  vec3 c=mix(vec3(.118,.128,.152),vec3(.12,.094,.081)+unkSolar*.38,sa4*sa4*.85+sa4*.12);
  float s4=s*s*s*s, s16=s4*s4*s4*s4;
  c+=unkSolar*(.53*s16+1.1*s16*s16*s16);
  c*=mix(1.,.55,smoothstep(.0,.55,d.y));
  c*=1.-.25*unkFogP.w*(1.-sa4);
  return c;
}
float unkFogAmount(vec3 cam, vec3 d, float t){
  float H=unkFogP.y, k=d.y/H; k=abs(k)<1e-5?1e-5:k;
  float od=unkFogP.x*exp(-max(cam.y,0.)/H)*(1.-exp(-clamp(k*t,-8.,60.)))/k;
  od*=smoothstep(3.,34.,t)*.90+.10; // clear air close by: whoever stands near stays darker than what is behind
  return 1.-exp(-max(od,0.));
}
/** apply aerial perspective to a lit colour at world position p */
vec3 unkFog(vec3 col, vec3 p, vec3 cam){ vec3 v=p-cam; float t=length(v); v/=t; return mix(col,unkFogColor(v),unkFogAmount(cam,v,t)); }
#endif
`;

// Sky lookup: cheap. `unkSky(dir)` full sky incl. sun, `unkSkyR(dir, rough)` softer version without the sharp disc for water.
export const GLSL_SKY = /* glsl */`
#ifndef UNK_SKY
#define UNK_SKY
#include <unk_fog>
uniform sampler2D unkSkyA, unkSkyB; uniform float unkSkyMix;
vec2 unkSkyUv(vec3 d){
  float az=atan(d.x,-d.z)-${Math.atan2(SUN_DIR.x, -SUN_DIR.z).toFixed(5)}; az=mod(az/3.14159265+1.,2.)-1.;
  float u=az*2./(1.+abs(az)); float e=asin(clamp(d.y,0.,1.))/1.5707963;
  return vec2(u*.5+.5,pow(e,.6)*.996+.002);
}
vec4 unkSkyTex(vec3 d){ vec2 uv=unkSkyUv(d); return mix(textureLod(unkSkyA,uv,0.),textureLod(unkSkyB,uv,0.),unkSkyMix); }
vec3 unkSkyHaze(vec3 c, vec3 d){ float e=max(d.y,0.); // Open slate above and behind the viewer is also the source of the fill.
  float opposite=1.-smoothstep(-.65,.75,dot(d,unkSun));
  c*=1.+opposite*(1.12+smoothstep(.18,.73,e)*4.6);
  c*=mix(.40,1.,smoothstep(-.04,.05,unkSun.y));
  return mix(c,unkFogColor(d),d.y<0.?1.:exp(-e*17.)); }
vec3 unkSkyR(vec3 d){ return unkSkyHaze(unkSkyTex(d).rgb,d); }
// Hemispherical-average albedo of the wet clay. The diffuse return is
// proportional to the actual downwelling sky plus the projected low sun.
// In the low hollows, water returns the opposite sky at grazing incidence.
vec3 unkPeat(vec3 above){
  return vec3(.036,.031,.025)*(above+unkSolar*(6.4/3.141593)*max(unkSun.y,0.));
}
float unkWet(float cosine){ return .016+.52*pow(1.-cosine,5.); }
vec3 unkSky(vec3 d){
  vec4 t=unkSkyTex(d); float c=dot(d,unkSun);
  float ang=acos(clamp(c,-1.,1.));
  // A small bright core inside the wider aureole scattered by the veil.
  float core=1.-smoothstep(.0041,.0053,ang);
  float disc=core*.46+(1.-smoothstep(.0235,.030,ang))*(.75+.25*sqrt(max(0.,1.-ang*ang/(.03*.03))));
  float halo=exp(-ang*18.);
  vec3 s=unkSolar*(disc*5.5+halo*1.1)*t.a;
  return unkSkyHaze(t.rgb,d)+s;
}
#endif
`;

export const GLSL_DEPTH = /* glsl */`
#ifndef UNK_DEPTH
#define UNK_DEPTH
uniform highp sampler2D unkDepth; uniform sampler2D unkScene; uniform vec4 unkView;
float unkLin(float z){ return unkView.z*unkView.w/(unkView.w-z*(unkView.w-unkView.z)); }
/** scene distance along view axis at this pixel, metres */
float unkSceneZ(vec2 frag){ return unkLin(texelFetch(unkDepth,ivec2(frag),0).r); }
/** 0 when occluded, fades in over \`range\` metres in front of geometry. viewZ positive forward */
float unkSoft(vec2 frag, float viewZ, float range){ return clamp((unkSceneZ(frag)-viewZ)/range,0.,1.); }
#endif
`;

export const GLSL_WATER = /* glsl */`
#ifndef UNK_WATER
#define UNK_WATER
uniform sampler2D unkMirror; uniform mat4 unkMirrorM; uniform float unkMirrorOn; uniform sampler2D unkRipple; uniform vec4 unkRippleBox; uniform sampler2D unkPool, unkTile; uniform vec4 unkPoolBox;
vec2 unkP=vec2(0.), unkPw=vec2(0.), unkPs=vec2(0.); // what lies in the water here, the place and the slope of its skin: set by unkRippleAt, laid over the picture by unkPoolOver
/** planar reflection of layer-1 objects at world position p, distorted by surface normal n. rgb colour (fogged), a coverage */
vec4 unkMirrorAt(vec3 p, vec3 n){
  if(unkMirrorOn<.5) return vec4(0.);
  vec4 c=unkMirrorM*vec4(p.x,${WATER_Y.toFixed(3)},p.z,1.); vec2 uv=c.xy/c.w; uv+=n.xz*vec2(.35,.9)*clamp(2.4/c.w,.02,.35);
  vec2 e=smoothstep(vec2(0.),vec2(.02),uv)*smoothstep(vec2(0.),vec2(.02),1.-uv);
  vec4 m=texture2D(unkMirror,uv); return vec4(min(m.rgb/max(m.a,.001),vec3(1.1,.9,.62)),m.a*e.x*e.y);
}
/** xz slope of the waves at world xz. add it to the water normal */
vec3 unkRippleAt(vec2 xz){
  #ifdef STANDARD
  vec2 w=cameraPosition.xz-(vec4(vViewPosition,0.)*viewMatrix).xz; xz=w+(xz-w)*.22; // callers shake the place to break a ring; a whole sea would come apart
  #endif
  vec2 uv=(xz-unkPoolBox.xy)/unkPoolBox.z+.5; if(any(lessThan(uv,vec2(.01)))||any(greaterThan(uv,vec2(.99)))) return vec3(0.);
  vec4 m=texture2D(unkPool,uv); vec2 s=m.rg; unkPw=xz; unkP=m.ba; float go=min(m.a*.95+m.b*.10,1.), t=unkPoolBox.w; // a short, confused sea wherever foam and clay are fresh
  #ifdef UNK_SMALL
  if(go>.01) s+=(texture2D(unkTile,xz*.55+vec2(t*.083,-t*.051)).rg-.5)*go*.40;
  #else
  if(go>.01) s+=(texture2D(unkTile,xz*.41+vec2(t*.083,-t*.051)).rg+texture2D(unkTile,mat2(.80,.60,-.60,.80)*xz*.73-vec2(t*.107,t*.069)).rg-1.)*go*.32;
  #endif
  s/=1.+length(s)*5.2; unkPs=s; return vec3(s,0.); // knee-deep water breaks before it stands up: no slope beats one in five
}
/** clay and foam over the finished pool. flat light on level water: sun, sky · v: towards the eye, world */
vec3 unkPoolOver(vec3 c, vec3 sun, vec3 sky, vec3 v){
  float s=unkP.r, f=unkP.g; if(s+f<.008) return c; vec2 w=unkPw+unkPs*.35; vec4 a=texture2D(unkTile,w*.37);
  #ifdef UNK_SMALL
  vec4 b=a.gbra;
  #else
  vec4 b=texture2D(unkTile,w*1.13+.37);
  #endif
 
  vec3 n=normalize(vec3(unkPs.x*1.4,1.,unkPs.y*1.4)); float fr=.02+.98*pow(1.-clamp(dot(n,v),0.,1.),5.); vec3 ir=min(sun*(.55+.45*n.y),vec3(1.6))+min(sky,vec3(1.));
  float k=smoothstep(.0,.80,s*(.45+1.1*a.a)); c=mix(c,vec3(.098,.075,.050)*(sun*.40+min(sky,vec3(1.))*.95),k*(1.-fr*.8)*.86); // thick water still shines
  float q=a.b*.60+b.b*.40, h=smoothstep(1.02-f*.56,1.20-f*.40,q); return mix(c,vec3(.34,.33,.305)*ir*(.34+.9*b.a*(.5+a.g)),h*(.45+.35*b.b));
}
#endif
`;

// World normal -> octahedral lookup of the cosine-weighted painted sky and peat.
export const GLSL_FILL = /* glsl */`
#ifndef UNK_FILL
#define UNK_FILL
uniform sampler2D unkDome;
vec3 unkIrradiance(vec3 n) {
  vec2 p=n.xz/max(dot(abs(n),vec3(1.)),1e-5);
  if(n.y<0.) p=(1.-abs(p.yx))*mix(vec2(-1.),vec2(1.),step(vec2(0.),p));
  return textureLod(unkDome,p*.5+.5,0.).rgb;
}
#endif
`;

// Single hardware-filtered lookup for translucent ranks, spray and stems.
// Low stores static geometry only in the wide map, even near the player.
const VISIBILITY = /* glsl */`
#ifndef UNK_VISIBILITY
#define UNK_VISIBILITY
uniform highp sampler2DShadow unkSunMap, unkFarShadow;
uniform mat4 unkSunMatrix, unkFarMatrix;
uniform float unkStaticNear;
float unkVisibility(vec3 p){
  vec3 sc=(unkSunMatrix*vec4(p,1.)).xyz;
  float v=1.;
  if(all(lessThan(abs(sc-.5),vec3(.49)))){
    v=texture(unkSunMap,vec3(sc.xy,sc.z-.00022));
    if(unkStaticNear<.5) return v;
  }
  sc=(unkFarMatrix*vec4(p,1.)).xyz;
  if(all(lessThan(abs(sc-.5),vec3(.49)))) return min(v,texture(unkFarShadow,vec3(sc.xy,sc.z-.00044)));
  return v;
}
#endif
`;

const C = THREE.ShaderChunk as unknown as Record<string, string>;
let installed = false;
/** the small tier looks once where the others look twice. Before the first program is built */
export function smallPool() { C.unk_water = '#define UNK_SMALL\n' + GLSL_WATER; }
export function installChunks() {
  if (installed) return; installed = true;
  C.unk_visibility = VISIBILITY; C.unk_sight = GLSL_SIGHT; C.unk_noise = GLSL_NOISE; C.unk_fog = GLSL_FOG; C.unk_sky = GLSL_SKY; C.unk_depth = GLSL_DEPTH; C.unk_water = GLSL_WATER; C.unk_fill = GLSL_FILL;
  // Three still uses the prefiltered environment for glossy reflections.
  // Replace only its lowest (diffuse) mip, keeping the same Lambert units.
  C.envmap_physical_pars_fragment = '#include <unk_fill>\n' + C.envmap_physical_pars_fragment.replace(
    'textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD )',
    'vec4( unkIrradiance( worldNormal ), 1. )');
  // Keep the marsh at 16 fragment samplers. The pool already samples the
  // live painting for its own mirror. Rough soil shares the diffuse dome
  // and uses the analytic split-sum fit for the environment BRDF.
  C.envmap_physical_pars_fragment = C.envmap_physical_pars_fragment.replace(
    'vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );',
    `#ifdef UNK_WATER
      vec4 envMapColor = vec4(unkIrradiance(reflectVec), 1.);
    #else
      $&
    #endif`);
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    'material.dfg = textureLod( dfgLUT, vec2( material.roughness, dotNVms ), 0.0 ).rg;',
    `#ifdef UNK_WATER
      vec4 fit = vec4(1.,.0425,1.04,-.04) + material.roughness * vec4(-1.,-.0275,-.572,.022);
      float a = min(fit.x*fit.x,exp2(-9.28*dotNVms))*fit.x+fit.y;
      material.dfg = max(vec2(0.),fit.zw + vec2(-1.04,1.04)*a);
    #else
      $&
    #endif`);
  // Built-in materials with fog: true get the stage fog, evaluated per sample so thin edges stay clean under MSAA.
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vUnkV;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n vUnkV = mvPosition.xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vUnkV;\n#include <unk_fog>\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  { vec3 uv_ = ( vec4( vUnkV, 0. ) * viewMatrix ).xyz; float ut_ = length( uv_ ); uv_ /= ut_;
    float uf_ = unkFogAmount( cameraPosition, uv_, ut_ );
    #ifdef UNK_ADDITIVE
      gl_FragColor.rgb *= 1. - uf_;
    #else
      gl_FragColor.rgb = mix( gl_FragColor.rgb, unkFogColor( uv_ ), uf_ );
    #endif
  }\n#endif`;
  // The pool (ground.ts) asks for unkRippleAt; whatever that found in the water is laid over it here, at the end of its shader.
  C.opaque_fragment = `#ifdef UNK_WATER
  { vec3 up_ = viewMatrix[ 1 ].xyz, fu_ = directLight.color * RECIPROCAL_PI, be_ = max( diffuseColor.rgb, vec3( .012 ) ); // the bed's own bumps are taken out of the light, its shade stays
    float sh_ = clamp( dot( reflectedLight.directDiffuse / be_, vec3( 1. ) ) / ( dot( fu_, vec3( 1. ) ) * max( dot( normal, directLight.direction ), .04 ) + 1e-4 ), 0., 1. );
    outgoingLight = unkPoolOver( outgoingLight, fu_ * ( max( dot( directLight.direction, up_ ), 0. ) * sh_ ), reflectedLight.indirectDiffuse / be_, normalize( ( vec4( vViewPosition, 0. ) * viewMatrix ).xyz ) ); }
#endif\n` + C.opaque_fragment;
  // Far shadow map continues where the near one ends.
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment + /* glsl */`
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && defined( SHADOWMAP_TYPE_PCF )
  uniform float unkStaticNear; uniform sampler2DShadow unkFarShadow; uniform vec3 unkFarS, unkFarO;
  // Two nested blocker probes, in light-space metres. Expand the filter
  // only where casters are separated from the receiver. All final taps test
  // the receiver depth, so an intervening caster can never open a light leak.
  float unkPenumbra(highp sampler2DShadow map, vec3 p, vec2 uvPerM, float texel){
    vec3 m=p-vec3(0.,0.,1.6/220.), f=p-vec3(0.,0.,7./220.);
    vec3 delta=vec3(vec2(.014,.012)*uvPerM,0.);
    float b=2.-texture(map,m+delta)-texture(map,m-delta);
    delta=vec3(vec2(-.028,.032)*uvPerM,0.);
    float h=2.-texture(map,f+delta)-texture(map,f-delta);
    // The hard core subtends 4.7 mrad, plus a little forward scatter.
    // At 1, 5 and 13 m sample roughly 1, 4 and 8 cm, with a texel floor.
    vec2 r=max(uvPerM*(.012+.012*b+.024*h),vec2(texel*1.13));
    // Four stratified samples. A shaft is often only one texel wide.
    // Spread across both axes evenly so no tip dissolves into stipple.
    float n=interleavedGradientNoise(gl_FragCoord.xy);
    vec4 x=(vec4(-.75,-.25,.25,.75)+(n-.5)*.32)*r.x;
    vec4 y=(vec4(.25,-.75,.75,-.25)+(.5-n)*.32)*r.y*.86;
    return (texture(map,p+vec3(x.x,y.x,0.))+texture(map,p+vec3(x.y,y.y,0.))
           +texture(map,p+vec3(x.z,y.z,0.))+texture(map,p+vec3(x.w,y.w,0.)))*.25;
  }
  float unkSunShadow(vec4 sc){
    vec2 d=abs(sc.xy-.5)*2.; float k=smoothstep(.86,.98,max(d.x,d.y));
    float near=1.;
    if(k<1.) near=unkPenumbra(directionalShadowMap[0],sc.xyz+vec3(0.,0.,directionalLightShadows[0].shadowBias),
        1./vec2(28.,18.),1./directionalLightShadows[0].shadowMapSize.x);
    if(k<=0. && unkStaticNear<.5) return near;
    vec3 f=sc.xyz*unkFarS+unkFarO; vec2 g=abs(f.xy-.5)*2.; float o=smoothstep(.9,1.,max(g.x,g.y));
    float far=1.;
    if(o<1.) far=unkPenumbra(unkFarShadow,f-vec3(0.,0.,.0004),1./vec2(92.,56.),1./float(textureSize(unkFarShadow,0).x));
    far=mix(far,1.,o);
    return mix(unkStaticNear>.5?min(near,far):near,far,k);
  }
#endif`;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    /getShadow\( directionalShadowMap\[ i \][^?]*?vDirectionalShadowCoord\[ i \] \)/,
    (m) => `\n#if UNROLLED_LOOP_INDEX == 0 && defined( SHADOWMAP_TYPE_PCF )\n unkSunShadow( vDirectionalShadowCoord[ i ] )\n#else\n ${m}\n#endif\n`);

  // Keep the point light's incident colour *after* its cube lookup for the
  // fire's reflection. Apply baked soil relief to sunlight alone.
  C.lights_fragment_begin = C.lights_fragment_begin
    .replace('IncidentLight directLight;', 'IncidentLight directLight;\n#ifdef UNK_WATER\n vec3 unkFireLight=vec3(0.);\n#endif')
    .replace(/(getPointLightInfo\([\s\S]*?)(RE_Direct\( directLight,)/, '$1\n#ifdef UNK_WATER\n unkFireLight=directLight.color;\n#endif\n$2')
    .replace(/(getDirectionalLightInfo\([\s\S]*?)(RE_Direct\( directLight,)/, '$1\n#ifdef UNK_WATER\n directLight.color*=Sx.b;\n#endif\n$2');

  // Shared uniforms reach every material, including those with their own onBeforeCompile.
  const own = new WeakMap<THREE.Material, Function>();
  const proto = THREE.Material.prototype as any;
  Object.defineProperty(proto, 'onBeforeCompile', {
    configurable: true,
    get(this: THREE.Material) { const self = this; return function (sh: any, r: any) { for (const k in U) if (!(k in sh.uniforms)) sh.uniforms[k] = (U as any)[k]; own.get(self)?.call(self, sh, r); }; },
    set(this: THREE.Material, f: Function) { own.set(this, f); },
  });
  proto.customProgramCacheKey = function () { return own.get(this)?.toString() ?? ''; };
}
installChunks();

/** Fullscreen pass helper. */
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const passScene = new THREE.Scene(), passCam = new THREE.Camera(), passMesh = new THREE.Mesh(tri, undefined as any);
passMesh.frustumCulled = false; passScene.add(passMesh); passScene.matrixWorldAutoUpdate = false; passMesh.matrixAutoUpdate = false;
export class Pass {
  mat: THREE.ShaderMaterial; u: Record<string, { value: any }>;
  constructor(frag: string, uniforms: Record<string, { value: any }> = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,1.,1.); }',
      fragmentShader: 'varying vec2 vUv;\n' + frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...extra,
    });
    this.u = this.mat.uniforms;
  }
  run(r: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, layer = 0) { passMesh.material = this.mat; r.setRenderTarget(target, layer); r.render(passScene, passCam); }
  compile(r: THREE.WebGLRenderer) { passMesh.material = this.mat; return r.compileAsync(passScene, passCam); }
}
