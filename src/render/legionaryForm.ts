// One UMSH for a complete soldier, including joint landmarks, both grip
// poses and two short takes. The phone reads only the smaller file.
import * as T from 'three'
import './detail.ts'
import './skin.ts'
import {U} from './shared.ts'
import {readGeometry} from '../core/assets.ts'
import type {BoneDef} from '../rig/skeleton.ts'

type Grip = {wrist:number[], hand:number[], relaxed:number[][], open:number[][], closed:number[][]}
type Rig = {bones:BoneDef[], grip:Record<'L'|'R',Grip>}
export const STRIDE = 3+14*4+6
export async function loadBearer(small:boolean) {
  const path = import.meta.env.BASE_URL + 'assets/models/bearer' + (small?'_lod1':'') + '.umsh'
  const {header,buf,base,pos,index} = await readGeometry(path)
  const {rig,walk,stand}=header as typeof header & {rig:Rig,walk:number,stand:number}
  const {verts,buffers}=header
  const offset=base+(buffers as typeof buffers & {walk:number}).walk
  const takes=new Float32Array(buf,offset,(walk+stand)*STRIDE)
  const g=new T.BufferGeometry()
  const normal=new T.InterleavedBuffer(new Int8Array(buf,base+buffers.nrm,verts*4),4)
  const colour=new T.InterleavedBuffer(new Uint8Array(buf,base+buffers.surf,verts*4),4)
  g.setAttribute('position',new T.BufferAttribute(pos,3))
  g.setAttribute('normal',new T.InterleavedBufferAttribute(normal,3,0,true))
  g.setAttribute('color',new T.InterleavedBufferAttribute(colour,3,0,true))
  g.setAttribute('finish',new T.InterleavedBufferAttribute(colour,1,3))
  g.setAttribute('course',new T.BufferAttribute(new Uint16Array(buf,base+buffers.uv,2*verts),2,true))
  g.setAttribute('skinIndex',new T.BufferAttribute(new Uint8Array(buf,base+buffers.skinIndex,4*verts),4))
  g.setAttribute('skinWeight',new T.BufferAttribute(new Uint8Array(buf,base+buffers.skinWeight,4*verts),4,true))
  g.setIndex(new T.BufferAttribute(index,1))
  return {rig,walk,stand,takes,g,small}
}

export function pigment(show:{value:number}, shadow:boolean, small=false) {
  const mat=shadow ? new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking}) :
    new T.MeshStandardMaterial({vertexColors:true,roughness:.8,metalness:0})
  mat.side=T.DoubleSide
  mat.defines={...mat.defines, BEARER:'', ...(small?{UNK_MOBILE:''}:{}), ...(shadow?{BEARER_SHADOW:''}:{})}
  mat.onBeforeCompile=s=>{
    s.uniforms.bearerShow=show
    const vary='varying vec3 vRestNormal; varying vec3 vBearer; varying float vFinish; varying vec2 vCourse;\n'
    s.vertexShader='attribute vec2 course; attribute float finish;\n'+vary+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vRestNormal=normal; vBearer=position; vFinish=finish; vCourse=course*2.;')
    s.fragmentShader=vary+'uniform float bearerShow;\n#include <unk_noise>\n'+s.fragmentShader
    s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
      float bearerEdge=1.;
      if(bearerShow<1.) {
        float f=.34*unkN3(vBearer*11.)+.26*unkN3(vBearer*52.)+.40*unkN3(vBearer*260.);
        f=clamp((f-.27)/.46,0.,1.);
        bearerEdge=f*.74+(1.-clamp(vBearer.y/1.8,0.,1.))*.26-((1.-bearerShow)*1.02-.02);
        if(bearerEdge<0.) discard;
      }
      #include <alphatest_fragment>`)
    if(shadow)return
    const detail=U as typeof U & Record<'unkDetA'|'unkDetB',{value:T.Texture}>
    s.uniforms.unkDetA=detail.unkDetA
    s.uniforms.unkDetB=detail.unkDetB
    s.fragmentShader=s.fragmentShader
      .replace('#include <common>', '#include <common>\n#include <unk_detail>\n#include <unk_skin>')
      .replace('#include <lights_fragment_maps>',`
        #if NUM_DIR_LIGHTS > 0 && !defined(UNK_MOBILE)
          if(vFinish<1.5) reflectedLight.directDiffuse+=unkSkinLight(
            directLight.color,material.diffuseColor,geometryNormal,directLight.direction,geometryViewDir,.46);
        #endif
        #include <lights_fragment_maps>`)
      .replace('#include <opaque_fragment>',`
        if(bearerShow<1.) {
          float rim=1.-smoothstep(0.,.035,bearerEdge), char=1.-smoothstep(0.,.2,bearerEdge), on=min(1.,(1.-bearerShow)*9.);
          outgoingLight*=mix(1.,.16,char*on);
          outgoingLight+=(vec3(1.,.66,.3)*rim*rim*.2+vec3(1.,.45,.12)*char*char*.03)*on;
        }
        #include <opaque_fragment>`)
      .replace('#include <roughnessmap_fragment>',`
        vec3 bp=vBearer, skinDn=vec3(0.);
        diffuseColor.rgb*=diffuseColor.rgb;
        float large=unkN3(bp*14.), tooth=unkN3(bp*141.);
        float grain=unkN3(bp*498.);
        float roughnessFactor=.81, metalnessFactor=0.;
        float relief=.00033*tooth+.000095*grain;
        float occlusion=(.71+.54*large)*(.75+.45*tooth);
        if(vFinish<2.5) {
          UnkSkin skin=unkSkin(bp,normalize(vRestNormal),diffuseColor.rgb,.32);
          diffuseColor.rgb=skin.albedo;
          // Tint the brow ridge directly. Raised ribbons disappear into
          // the changing slope of the forehead near the temples.
          if(bp.z>.1 && bp.y>1.63 && bp.y<1.653 && abs(bp.x)<.062) {
            float u=(abs(bp.x)-.012)/.047;
            float y=bp.y-1.64-.0048*sin(3.14159*u)+.0015*u-.00065*sign(bp.x);
            float width=.0031-.0017*u;
            float hair=sin(3870.*bp.x-2350.*y*sign(bp.x)+3.*tooth);
            float arch=1.-smoothstep(width*.32,width+.0013,abs(y+.00058*hair+.001*(grain-.5)));
            arch*=smoothstep(-.04,.09,u)*(1.-smoothstep(.79,1.,u));
            diffuseColor.rgb*=1.-arch*(.76+.09*hair+.18*(grain-.5));
          }
          roughnessFactor=skin.rough;
          skinDn=skin.dn;
          occlusion=mix(occlusion,1.,.43);
          relief=.00009*tooth;
          if(vFinish>1.5){roughnessFactor=.42;skinDn*=.22;}
        } else if(vFinish<3.5) {
          float yarn=sin(1760.*bp.y+7.*tooth)*sin(1350.*(bp.x+bp.z)+4.*large);
          roughnessFactor=.89;
          relief+=.000095*yarn;
          occlusion*=1.+.12*yarn;
        } else if(vFinish<4.5) {
          float oxide=smoothstep(.566,.82,.23*tooth+.26*grain+.51*large);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.91,.44,.24),oxide);
          metalnessFactor=.76-.47*oxide;
          roughnessFactor=.36+.19*tooth+.17*oxide;
          relief*=.66+.7*oxide;
        } else if(vFinish<5.5) {
          // Offset courses of overlapping wire. Fade to the mean before
          // a link is smaller than a pixel, including on the short sleeves.
          vec2 pt=vCourse*vec2(98.,145.)+.13*vec2(large,tooth);
          float fade=smoothstep(.002,.008,length(fwidth(vCourse)));
          float ring=0.;
          for(int j=0;j<2;j++) {
            float row=floor(pt.y)-float(j);
            vec2 d=vec2(fract(pt.x+.5*mod(row,2.))-.5,pt.y-row-1.);
            d.x+=.13*d.y;
            float h=length(d*vec2(1.,.535))-.383;
            float wire=1.-smoothstep(.032,.118,abs(h));
            ring=max(wire*(.51+1.75*smoothstep(-.08,.075,h)*(.48-d.y*.51)),ring);
          }
          occlusion*=mix(.18+ring,.73,fade);
          roughnessFactor=.55+.14*fade-.11*ring;
          metalnessFactor=.49;relief+=.00053*ring*(1.-fade);
        } else if(vFinish<6.5) {
          roughnessFactor=.48+.25*large;
        } else {
          vec2 delta=vec2(abs(bp.x)-.0331,bp.y-1.6235);
          float d=length(delta);
          diffuseColor.rgb*=.17+.83*smoothstep(.0045,.006,d);
          diffuseColor.rgb*=.13+.87*smoothstep(.0018,.0023,d);
          roughnessFactor=.29;relief=0.;
        }
        float water=1.-smoothstep(.08,.33,bp.y+.05*large);
        roughnessFactor*=1.-.33*water;
        diffuseColor.rgb*=occlusion*(1.-.46*water);
      `).replace('#include <metalnessmap_fragment>','')
      .replace('#include <normal_fragment_maps>',`
        vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition);
        vec3 r1=cross(dp2,normal),r2=cross(normal,dp1);
        float vol=dot(dp1,r1);
        // Project the rest-space skin grain through the deformed surface.
        vec3 grad=((dFdx(relief)-dot(skinDn,dFdx(bp)))*r1+
                   (dFdy(relief)-dot(skinDn,dFdy(bp)))*r2)*sign(vol);
        normal=normalize(normal-grad/max(abs(vol),1.e-8));
      `)
  }
  return mat
}
