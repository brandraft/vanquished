// Living and dead skin, one look for everybody who shows some.
//   #include <unk_skin>   needs <unk_noise> and <unk_detail>
//   UnkSkin s = unkSkin(p, n, tone, age);     p, n: place and normal at rest, in metres of a real person (divide a giant's by his scale)
//                                             tone: linear colour of the person, age 0..1: young and fed .. old, dry, blotched
//   s.albedo  s.rough  s.dn (tilt to add to the rest normal)  s.h (height of the fine net, .5 = level)
//   reflectedLight.directDiffuse += unkSkinLight(directLight.color, albedo, N, L, V, blood);   after three's own lights: what light does under the surface
import * as THREE from 'three';
/** the slot of skin in the detail arrays and in a mesh's surf.x */
export const SKIN = 18;
export const GLSL_SKIN = /* glsl */`
#ifndef UNK_SKIN
#define UNK_SKIN
struct UnkSkin { vec3 albedo; float rough; vec3 dn; float h; };
UnkSkin unkSkin(vec3 p, vec3 n, vec3 tone, float age){
  UnkD d=unkDetail(p,n,${SKIN},1.); UnkSkin s; float grain=d.albedo.g*2.;
  #ifdef UNK_MOBILE
    float a=unkN3(p*19.+1.), b=a;
  #else
    float a=unkN3(p*17.+1.)*.65+unkN3(p*43.)*.35, b=unkN3(p*118.+3.);
  #endif
  vec3 c=tone*mix(1.12,.86,a); c=mix(c,c*vec3(.70,.66,.76),smoothstep(.50,.78,a)*.55*age); c=mix(c,c*vec3(1.08,.86,.74),smoothstep(.55,.80,b)*.30); // blood that settled, blood that stayed
  c*=mix(1.,grain,.45+.40*age)*mix(1.,.90+.20*b,age); s.albedo=c; s.rough=mix(.50,.60,age)+.16*(.5-d.h); s.dn=d.dn*mix(.55,1.,age); s.h=d.h; return s; }
/** Red travels furthest under the skin: it leaks over the edge of the light, and glows in what is thin against the sun. The light comes with its shadow */
vec3 unkSkinLight(vec3 light, vec3 albedo, vec3 N, vec3 L, vec3 V, float blood){
  float nl=dot(N,L), nv=saturate(dot(N,V)); vec3 w=vec3(.34,.14,.07)*blood; vec3 k=max((nl+w)/((1.+w)*(1.+w)),0.)-max(nl,0.); k*=smoothstep(-.06,.16,nl);
  float thin=pow(1.-nv,3.)*smoothstep(.2,.95,dot(-V,L))*smoothstep(-.05,.2,nl); return light*albedo*RECIPROCAL_PI*(k+vec3(1.3,.36,.14)*thin*blood); }
#endif
`;
(THREE.ShaderChunk as any).unk_skin = GLSL_SKIN;

/** The captain. His arm has a sheet of its own (colour and normals, laid on the body by tools/people/hands); the shoulder above it has only its vertices, and both wear the same fine net. */
export function wearSkin(s: { fragmentShader: string; vertexShader: string }) {
  const swap = (a: string, b: string) => { if (!s.fragmentShader.includes(a)) throw new Error('skin: the surface shader has changed: ' + a); s.fragmentShader = s.fragmentShader.replace(a, b); };
  swap('#include <unk_detail>', '#include <unk_detail>\n#include <unk_skin>\nfloat unkFlesh=0.; vec3 skinTone=vec3(.310,.262,.212);');
  swap('int L=int(vSurf.x+.5);', `int L=int(vSurf.x+.5); bool sheet=L==${SKIN} && !forged; if(sheet){ skinTone=mk*mk; mk=vec3(vFinish,.5,0.); restAo=1.; }`);
  swap('} else {\n    if(L==6)', `} else if(L==${SKIN}) {
    UnkSkin s=unkSkin(vRest*.518,rn,skinTone*.52,1.); alb=s.albedo; ro=s.rough; d.dn=s.dn*(sheet?.28:.6); d.h=mix(.6,s.h,.4); me=0.; unkFlesh=.4;
    #ifndef UNK_MOBILE
      { float run=unkN3(vRest*vec3(14.,3.1,14.)+5.)*.6+unkN3(vRest*39.)*.4; alb=mix(alb,vec3(.046,.036,.027),smoothstep(.50,.74,run)*(.40+.35*fine)); ro+=.06*run; } // rain ran down through the dirt of years
    #endif
    alb=mix(alb,alb*vec3(.34,.29,.25),saturate((1.-occ)*1.1+(big-.62)*.8)); if(vBleach>.02){ ro=mix(ro,.36,vBleach); d.dn*=1.-vBleach; }
  } else {\n    if(L==6)`);
  swap('#ifdef UNK_FLESH_LIGHT', '#ifndef UNK_MOBILE\nif(unkFlesh>0.) reflectedLight.directDiffuse+=unkSkinLight(directLight.color,material.diffuseColor,geometryNormal,Lk,geometryViewDir,unkFlesh);\n#endif\n#ifdef UNK_FLESH_LIGHT');
}
