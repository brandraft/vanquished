/** How the air lies over the marsh: thick and pale on the water, thin at the height of a man's head. Shared by everything that stands out there */
export const GLSL_AIR = /* glsl */`
#ifndef UNK_AIR
#define UNK_AIR
#include <unk_fog>
uniform float uMist;
float airOver(vec3 p,vec3 d,float t){ float f=unkFogAmount(cameraPosition,d,t); float low=exp(-max(p.y,0.)*.80)*(1.-exp(-max(t-26.,0.)*.030)), deep=1.-exp(-max(t-34.,0.)*.013); return 1.-(1.-f*.88)*(1.-low*.52*uMist)*(1.-deep*.58*uMist); }
#endif
`;
export const airU = { uMist: { value: 1 } };
