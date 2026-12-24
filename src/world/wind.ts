// The wind as one thing. A gust is a front with a tail; it walks across the marsh and everything it meets answers in its own time.
// What a stalk does when a gust passes depends only on where the gust is and on the stalk's own frequency, so the answer of three kinds of
// stalk is worked out once, along the line of the wind, and the whole table simply travels. No simulation runs in the game.
import * as THREE from 'three';
import { rng } from './kit.ts';

/** the table: metres along the wind, metres across, texels */
export const LONG = 128, WIDE = 64, NU = 512, NV = 64, SPEED = 6.5;
export const WINDDIR = new THREE.Vector2(0.864, 0.503);
export const BLOWS = 6;
export const windU = {
  uGust: { value: null as THREE.Texture | null }, /** metres the gusts have walked */ uRoll: { value: 0 },
  /** a blow that went through the field: x, z, when, how hard. The second: which way (0,0 = outwards in a ring), how wide */
  uBlowA: { value: Array.from({ length: BLOWS }, () => new THREE.Vector4(0, 0, -99, 0)) }, uBlowB: { value: Array.from({ length: BLOWS }, () => new THREE.Vector4()) }, uBlows: { value: 0 },
};
/** r how hard it blows, g b a the bend of a slow, a middling and a quick stalk */
export function gustTable() {
  const g = new Float32Array(NU * NV), R = rng(88), D = new Uint8Array(NU * NV * 4);
  for (let k = 0; k < 26; k++) { const u0 = R() * NU, v0 = R() * NV, w = 4 + R() * 9, tail = 24 + R() * 46, front = 3.5 + R() * 3, p = 0.45 + 0.55 * R(), slant = (R() - 0.5) * 1.6; // the front arrives at once, the rest dies away behind it
    for (let j = -26; j <= 26; j++) for (let i = -260; i < 24; i++) { const v = ((Math.round(v0) + j) % NV + NV) % NV, uu = i - slant * j - 0.02 * j * j, a = Math.exp(-(j * j) / (w * w)) * (uu > 0 ? Math.exp(-(uu * uu) / (front * front)) : Math.exp(uu / tail)) * p, u = ((Math.round(u0) + i) % NU + NU) % NU, q = v * NU + u; g[q] = Math.max(g[q], g[q] * 0.5 + a); } }
  const dt = LONG / NU / SPEED;
  for (let v = 0; v < NV; v++) { const x = [0, 0, 0], s = [0, 0, 0], om = [2.6, 4.3, 7.2], z = [0.16, 0.13, 0.11];
    // as the table travels, a man standing still meets it from its front to its tail: time runs against u
    for (let n = NU * 2 - 1; n >= 0; n--) { const u = n % NU, f = Math.min(1, g[v * NU + u]), o = (v * NU + u) * 4; for (let k = 0; k < 3; k++) for (let q = 0; q < 2; q++) { s[k] += ((f - x[k]) * om[k] * om[k] - 2 * z[k] * om[k] * s[k]) * dt / 2; x[k] += s[k] * dt / 2; }
      D[o] = f * 255; for (let k = 0; k < 3; k++) D[o + 1 + k] = Math.max(0, Math.min(255, (x[k] * 0.5 + 0.25) * 255)); } }
  return D;
}
export function initWind() {
  if (windU.uGust.value) return; const t = new THREE.DataTexture(gustTable(), NU, NV, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; windU.uGust.value = t;
}
export const GLSL_GUST = /* glsl */`
#ifndef GUST
#define GUST
uniform sampler2D uGust; uniform float uRoll;
/** r how hard it blows here now, gba the bend of a slow, a middling and a quick stalk (1 = laid well over) */
vec4 gustAt(vec2 p){ vec2 d=vec2(${WINDDIR.x},${WINDDIR.y}); vec2 uv=vec2((dot(p,d)-uRoll)/${LONG}.,dot(p,vec2(-d.y,d.x))/${WIDE}.); vec4 g=textureLod(uGust,uv,0.); return vec4(g.r,g.gba*2.-.5); }
#endif
`;
/** needs unkTime. The push of every blow still felt at p, metres at the tip; om = the stalk's own frequency, rad/s */
export const GLSL_BLOW = /* glsl */`
uniform vec4 uBlowA[${BLOWS}],uBlowB[${BLOWS}]; uniform int uBlows;
vec2 blowAt(vec2 p,float om,float ph){ vec2 b=vec2(0.); for(int i=0;i<${BLOWS};i++){ if(i>=uBlows) break; vec4 A=uBlowA[i],B=uBlowB[i]; vec2 q=p-A.xy; float d=length(q); bool ring=dot(B.xy,B.xy)<.01;
    float t=unkTime-A.z-(ring?d/15.:d/22.)-ph*.05; if(t<=0.||t>4.) continue; vec2 to=ring?q/max(d,.1):B.xy; float k=A.w*(ring?exp(-d/B.z)*smoothstep(0.,1.5,d):exp(-d*d/(B.z*B.z))); b+=to*k*sin(om*t)*exp(-1.35*t); } return b; }
`;
let head = 0;
/** power: metres a tall reed's tip is thrown. dir omitted = a ring that runs outwards; reach in metres */
export function blow(x: number, z: number, time: number, power: number, reach: number, dx = 0, dz = 0) { windU.uBlowA.value[head].set(x, z, time, power); windU.uBlowB.value[head].set(dx, dz, reach, 0); head = (head + 1) % BLOWS; windU.uBlows.value = BLOWS; }
export function stepWind(dt: number, time: number, wind: number) {
  windU.uRoll.value = (windU.uRoll.value + dt * SPEED * (0.75 + 0.25 * wind)) % LONG;
  if (windU.uBlows.value) { let live = false; for (const a of windU.uBlowA.value) if (time - a.z < 7 && time >= a.z - 0.1) live = true; if (!live) windU.uBlows.value = 0; }
}
