import {locate} from './locate.ts';
self.onmessage=({data:{id,x,sr,mark}})=>{
  self.postMessage({id,off:locate(x,sr,mark)});
};
