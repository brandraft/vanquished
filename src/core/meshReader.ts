import {unpackModel,unpackWorld} from './unpack.ts';
type Model=ReturnType<typeof unpackModel>;
type World=ReturnType<typeof unpackWorld>;
let worker:Worker|undefined,seq=0;
const pending=new Map<number,{resolve:(value:Model|World)=>void; reject:(err:Error)=>void;name:string}>();
export function stopReader(){
  worker?.terminate(); worker=undefined;
}
function read(buf:ArrayBuffer,world:boolean,name:string):Promise<Model|World>{
  if (!import.meta.env.PROD || !globalThis.Worker) return Promise.resolve(world?unpackWorld(buf):unpackModel(buf));
  if (!worker) {
    worker=new Worker(new URL('./mesh.worker.ts',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      const task=pending.get(data.id)!;
      pending.delete(data.id);
      if(data.error)task.reject(Error(data.error));
      else {
        performance.mark('mesh:'+task.name,{detail:Math.round(data.elapsed)});
        task.resolve(data.value);
      }
    };
    worker.onerror=e=>{
      for(const p of pending.values())p.reject(Error(e.message));
      pending.clear(); stopReader();
    };
  }
  return new Promise((resolve,reject)=>{
    const id=++seq;
    pending.set(id,{resolve,reject,name});
    worker!.postMessage({id,buf,world},[buf]);
  });
}
export const readModel=(buf:ArrayBuffer,name:string)=>read(buf,false,name) as Promise<Model>;
export const readWorld=(buf:ArrayBuffer)=>read(buf,true,'world') as Promise<World>;
