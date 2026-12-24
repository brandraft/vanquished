// UPL1 contains only immutable buffers. Each numeric section is aligned
// for a direct typed view of the HTTP response, with no JSON number arrays.
import { Matrix4 } from 'three';
import type { Plan } from './plan.ts';
import { circles } from './collide.ts';

type Table = Record<string,[number,number]>;
const magic = 0x314c5055;
const align = (n:number) => (n+3)&~3;
export function encode(plan:Plan) {
  const entries: Table = {}, chunks: Uint8Array[] = [];
  let n = 0;
  function add(key:string, values:ArrayBufferView) {
    const bytes = new Uint8Array(values.buffer,values.byteOffset,values.byteLength);
    entries[key] = [n,values.byteLength]; chunks.push(bytes); n += align(bytes.length);
  }
  const { survey:s, soil, noise, ranks, horizon } = plan;
  const {count,places,trees} = s;
  const {position,index,start}=plan.grid;
  const cells=Int8Array.from(position);
  if(!cells.every((v,i)=>v===position[i]))throw Error('Terrain lattice out of range');
  const delta=index.slice();
  for(let i=delta.length-1;i>0;i--)delta[i]-=delta[i-1];
  add('grid',cells);add('wedges',delta);
  for(const [k,a] of Object.entries(soil)) add(k,a);
  add('noise',noise.d); add('slope',noise.s2); add('ranks',ranks); add('far',horizon);
  function matrices(key:string, rows:Matrix4[]) {
    // The last row is affine (0 0 0 1). The other 12 coordinates
    // go to WebGL as Float32 in both the live and prepared paths.
    const block=new Float32Array(rows.length*12);
    let o=0;
    for(const m of rows) for(let i=0;i<16;i++){
      if(i%4===3) { if(m.elements[i]!==+(i===15)) throw Error('Non-affine '+key); continue; }
      const x=m.elements[i];
      block[o]=x;
      if(!(Math.abs(block[o++]-x)<=.000008)) throw Error('Outside 8 µm tolerance: '+key);
    }
    add(key,block);
  }
  const groups = ['lists','g','lips','pools','snags'] as const;
  for(const k of groups) s[k].forEach((rows,i)=>matrices(k+i,rows));
  add('reed',s.reed);
  for(const [k,rows] of Object.entries(s.put)) matrices('put/'+k,rows);
  const seats=s.seats.flat(), packed=Float32Array.from(seats);
  if (!packed.every((v,i)=>Math.abs(v-seats[i])<=.000008)) throw Error('Seat exceeds 8 µm tolerance');
  add('seats',packed);
  const json=new TextEncoder().encode(JSON.stringify({entries,count,places,trees,circles,start}));
  const base=8+align(json.length);
  const buf=new Uint8Array(base+n);
  new Uint32Array(buf.buffer,0,2).set([magic,json.length]);
  buf.set(json,8);
  let at=base;
  for(const c of chunks){buf.set(c,at);at+=align(c.length)}
  return buf;
}
export async function decode(buf:ArrayBuffer):Promise<Plan> {
  const [tag,len]=new Uint32Array(buf,0,2);
  if(tag!==magic) throw Error('Invalid survey');
  const base=8+align(len);
  const header=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,8,len)));
  const entries:Table=header.entries;
  if (JSON.stringify(circles)!==JSON.stringify(header.circles)) throw Error('Collision layout changed');
  const u8=(k:string)=>new Uint8Array(buf,base+entries[k][0],entries[k][1]);
  const u16=(k:string)=>new Uint16Array(buf,base+entries[k][0],entries[k][1]/2);
  const f32=(k:string)=>new Float32Array(buf,base+entries[k][0],entries[k][1]/4);
  let deadline = performance.now()+4;
  const pause=async()=>{await new Promise<void>(r=>setTimeout(r,0));deadline=performance.now()+4};
  async function matrices(key:string) {
    const v=f32(key),rows:Matrix4[]=[];
    for(let i=0;i<v.length;i+=12){
      const m=new Matrix4();
      m.set(v[i],v[i+3],v[i+6],v[i+9],v[i+1],v[i+4],v[i+7],v[i+10],v[i+2],v[i+5],v[i+8],v[i+11],0,0,0,1);
      rows.push(m);
      if((i%1536===0)&&performance.now()>deadline)await pause();
    }
    return rows;
  }
  async function group(key:string){
    const out:Matrix4[][]=[];
    for(let i=0;entries[key+i];i++)out.push(await matrices(key+i));
    return out;
  }
  const put:Record<string, Matrix4[]>={};
  for(const key of Object.keys(entries)) if(key.startsWith('put/')) put[key.slice(4)]=await matrices(key);
  const {count,places,trees,start}=header;
  const position=Float32Array.from(new Int8Array(buf,base+entries.grid[0],entries.grid[1]));
  const index=new Uint32Array(buf,base+entries.wedges[0],entries.wedges[1]/4);
  for(let i=1;i<index.length;i++){
    index[i]+=index[i-1];
    if(i%32768===0&&performance.now()>deadline)await pause();
  }
  const survey = {count,places,trees,put,lists:await group('lists'),reed:f32('reed'),
    g:await group('g'),lips:await group('lips'),snags:await group('snags'),pools:await group('pools'),
    // Used only by diagnostics. Avoid constructing thousands of rows at startup.
    get seats() {
      const v=f32('seats'),rows:number[][]=[];
      for(let i=0;i<v.length;i+=5)rows.push([v[i],v[i+1],v[i+2],v[i+3],v[i+4]]);
      return rows;
    }};
  return {grid:{position,index,start},survey,noise:{d:u8('noise'),s2:u8('slope')},ranks:f32('ranks'),horizon:u16('far'),
    soil:{base:u16('base'),heaps:f32('heaps'),prints:f32('prints'),p:f32('p'),a:f32('a'),
      i:new Uint32Array(buf,base+entries.i[0],entries.i[1]/4)}};
}
