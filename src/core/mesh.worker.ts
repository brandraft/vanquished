import { unpackModel,unpackWorld } from './unpack.ts';
self.onmessage=({data:{id,world,buf}})=>{
  try {
    const start=performance.now();
    const value=world?unpackWorld(buf):unpackModel(buf);
    const transfer:ArrayBufferLike[]=[value.buf];
    if ('parts' in value) for(const part of Object.values(value.parts)) transfer.push(part.position.buffer,part.loc.buffer);
    else transfer.push(value.pos.buffer,value.index.buffer);
    self.postMessage({id,value,elapsed:performance.now()-start},{transfer:transfer as ArrayBuffer[]});
  } catch(e) {self.postMessage({id,error:String(e)})}
};
