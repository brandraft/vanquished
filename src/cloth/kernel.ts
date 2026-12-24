// ABI for tools/cloth/solve.rs. Bind once at construction. Grow over the
// end of Rust's data/stack pages and never grow again while views are live.
export let wasmCloth = false;
export async function compileCloth(): Promise<WebAssembly.Module | undefined> {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') return;
  try {
    const res = await fetch(new URL('./solve.wasm', import.meta.url));
    if (res.ok) {
      const module = await WebAssembly.compile(await res.arrayBuffer());
      if (!WebAssembly.Module.exports(module).some(e => e.name === 'integrate')) return;
      wasmCloth = true; return module;
    }
  } catch { /* SIMD unavailable or WebAssembly disabled. Use scalar ClothSim. */ }
}

export function bindCloth(module: WebAssembly.Module, arrays: ArrayBufferView[], counts: number[]) {
  const { memory, integrate } = new WebAssembly.Instance(module).exports as {
    memory: WebAssembly.Memory; integrate: (panel: number, frame: number) => void;
  };
  const align = (n: number) => Math.ceil(n / 8) * 8;
  const base = memory.buffer.byteLength;
  const header = align(4 * (arrays.length + counts.length));
  const size = arrays.reduce((s, a) => s + align(a.byteLength), header);
  memory.grow(Math.ceil((size + 13 * 8) / 65536));
  const table = new Uint32Array(memory.buffer, base, header / 4);
  let cursor = base + header;
  arrays.forEach((a, i) => {
    table[i] = cursor;
    new Uint8Array(memory.buffer, cursor, a.byteLength).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    cursor += align(a.byteLength);
  });
  table.set(counts, arrays.length);
  const view = (i: number) => new Float64Array(memory.buffer, table[i], arrays[i].byteLength / 8);
  // Consecutive frame parameters share the same memory as the panel.
  const frame = new Float64Array(memory.buffer, cursor, 13);
  return { base, integrate, frame, x: view(0), p: view(1), v: view(2), ap: view(3), ap0: view(4), coW: view(5), kc: view(14), ra: view(18), rb: view(19), walls: view(24) };
}
