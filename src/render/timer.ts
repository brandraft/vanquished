// Bounded asynchronous timer queue. No query waits, no per-frame objects.
// When a driver falls behind, drop samples. Disjoint invalidates ALL outstanding queries.
export class GpuTimer {
  private gl: WebGL2RenderingContext;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private slots: { query: WebGLQuery; label: string; frame: number; valid: boolean }[] = [];
  private skipFrame = -1; private head = 0; private size = 0;
  private active = false; private total = 0; private partial = 0;
  readonly passes: Record<string, number> = {};
  ms = 0;
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (this.ext) for (let i = 0; i < 64; i++) {
      const query = gl.createQuery(); if (!query) break;
      this.slots.push({ query, label: '', frame: 0, valid: false });
    }
  }
  start(label: string, frame: number) {
    if (!this.ext || this.size === this.slots.length || frame === this.skipFrame) return;
    // A partially timed frame understates total cost. Reserve the entire
    // pass sequence at sky, or skip that sample if the GPU is behind.
    if (label === 'sky' && this.slots.length - this.size < 10) { this.skipFrame = frame; return; }
    const slot = this.slots[(this.head + this.size++) % this.slots.length];
    slot.label = label; slot.frame = frame; slot.valid = true;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, slot.query); this.active = true;
  }
  end() {
    if (!this.active) return;
    this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT); this.active = false;
  }
  poll(onTime?: (id: number, ms: number) => void) {
    if (!this.ext || !this.size) return;
    const gl = this.gl;
    if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      for (const s of this.slots) s.valid = false;
      this.ms = this.partial = this.total = 0;
    }
    while (this.size) {
      const s = this.slots[this.head];
      if (!gl.getQueryParameter(s.query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.head = (this.head + 1) % this.slots.length; this.size--;
      if (!s.valid) continue;
      let ms = gl.getQueryParameter(s.query, gl.QUERY_RESULT) / 1e6;
      if (s.label !== 'frame') {
        this.passes[s.label] = (this.passes[s.label] ?? ms) * .85 + .15 * ms;
        if (this.partial !== s.frame) { this.partial = s.frame; this.total = 0; }
        this.total += ms;
        if (s.label !== 'final') continue;
        ms = this.total;
      }
      this.ms = this.ms ? this.ms * .75 + .25 * ms : ms;
      onTime?.(s.frame, ms);
    }
  }
  dispose() { for (const s of this.slots) this.gl.deleteQuery(s.query); }
}
