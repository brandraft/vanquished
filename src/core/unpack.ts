import type { UmshHeader } from '../render/model.ts';

// CPU-only reads shared by the worker and the synchronous fallback.
export function unpackModel(buf:ArrayBuffer) {
  const dv=new DataView(buf);
  if(dv.getUint32(0,true)!==0x48534d55) throw Error('Invalid UMSH');
  const base=8+dv.getUint32(4,true);
  const header:UmshHeader=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,8,base-8)));
  const {min,verts:V,buffers:b}=header, ext=header.max.map((x,i)=>x-min[i]);
  const q=new Uint16Array(buf,base+b.pos,V*4), pos=new Float32Array(V*3);
  for(let i=0;i<V;i++)for(let k=0;k<3;k++)pos[i*3+k]=min[k]+q[i*4+k]/65535*ext[k];
  const index=new Uint32Array(buf,base+b.index,header.tris*3).slice();
  return {buf,base,header,pos,index};
}
export function unpackWorld(buf:ArrayBuffer) {
  const base=8+new Uint32Array(buf,0,2)[1];
  const {dir,meta}=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,8,base-8)));
  const parts:Record<string,{position:Float32Array;loc:Float32Array;sphere:number[]}>={};
  for(const name in dir) {
    const d=dir[name], n=d[0];
    const vec=(o:number)=>{
      const q=new Uint16Array(buf,base+d[o],n*3),f=new Float32Array(n*3);
      const [x,y,z,a,b,c]=d.slice(o+1,o+7);
      for(let i=0;i<f.length;i+=3){f[i]=x+q[i]*a;f[i+1]=y+q[i+1]*b;f[i+2]=z+q[i+2]*c}
      return f;
    };
    const position=vec(2),loc=vec(9);
    const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<position.length;i++){
      const k=i%3;lo[k]=Math.min(lo[k],position[i]);hi[k]=Math.max(hi[k],position[i]);
    }
    const sphere=lo.map((v,i)=>(v+hi[i])/2);
    let radius2=0;
    for(let i=0;i<position.length;i+=3) {
      const x=position[i]-sphere[0],y=position[i+1]-sphere[1],z=position[i+2]-sphere[2];
      radius2=Math.max(radius2,x*x+y*y+z*z);
    }
    sphere.push(Math.sqrt(radius2));
    parts[name]={position,loc,sphere};
  }
  return {buf,base,dir,meta,parts};
}
