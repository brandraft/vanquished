// Delta-coded RGBA16F scanlines preserve the exact prefiltered radiance,
// including the border texels between roughness levels.
import * as THREE from 'three';
import {hasAsset,requestAsset} from '../core/assets.ts';

export let environment: THREE.CompressedCubeTexture|undefined;
export function unpackProbe(buf:ArrayBuffer) {
  const [size,levels]=new Uint32Array(buf,0,2);
  const data=new Uint16Array(buf,8);
  for(let i=4;i<data.length;i++)data[i]+=data[i-4];
  let offset=0;
  const faces=Array.from({length:6},()=>({
    width:size,height:size,mipmaps:Array.from({length:levels},(_,i)=>{
      const width=size>>i,start=offset;
      offset+=4*width*width;
      return {width,height:width,data:data.subarray(start,offset)};
    })
  }));
  if(offset!==data.length)throw Error('Invalid PMREM pyramid');
  // Three's prefiltered cubemap loader accepts raw RGBA alongside block
  // formats. Its mip array includes the sharp base level for each face.
  const map=new THREE.CompressedCubeTexture(faces,undefined,THREE.HalfFloatType);
  Object.assign(map,{format:THREE.RGBAFormat,isPMREMTexture:true});
  map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
  map.colorSpace=THREE.LinearSRGBColorSpace;
  map.needsUpdate=true;
  return map;
}
export async function loadEnvironment(tier:string) {
  const key='assets/world/probe-'+(tier==='low'?'low':'high')+'.bin';
  if(!hasAsset(key))return;
  const res=await requestAsset(key);
  if(!res.ok)throw Error('Missing environment');
  environment=unpackProbe(await res.arrayBuffer());
  performance.mark('environment');
}
