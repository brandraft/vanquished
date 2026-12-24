import type { Quality } from '../core/types.ts';

/** Picks a starting tier from the GPU name and a short fill-rate test. The dynamic resolution controller handles the rest. */
export function autoDetect(): { quality: Quality; gpu: string; score: number } {
  const c = document.createElement('canvas'); c.width = c.height = 4; const gl = c.getContext('webgl2', { powerPreference: 'high-performance', antialias: false });
  if (!gl) return { quality: 'low', gpu: 'none', score: 0 };
  const ext = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const phone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  if (phone) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { quality: 'low', gpu, score: 0 };
  }
  let score = 0;
  try {
    const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); return o; }, p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 v=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(v,0.,1.); }'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; out vec4 o; void main(){ vec3 a=vec3(gl_FragCoord.xy*.01,1.3); for(int i=0;i<96;i++){ a=fract(a*1.37+a.yzx*.71)+a.zxy*.01; } o=vec4(a,1.); }'));
    gl.linkProgram(p); gl.useProgram(p); const S = 1024, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.viewport(0, 0, S, S);
    const px = new Uint8Array(4), run = (n: number) => { const t0 = performance.now(); for (let i = 0; i < n; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t0; };
    // Some browsers round the clock to whole milliseconds and hide the name of the card: keep doubling the work until it takes long enough to measure.
    run(2); let n = 4, ms = run(n); while (ms < 24 && n < 2048) { n = Math.min(2048, n * (ms < 3 ? 6 : 2)); ms = run(n); } score = n / Math.max(ms, 1); // full-screen megapixel passes per ms
  } catch { /* keep 0 */ }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  let q: Quality = score > 5 ? 'ultra' : score > 1 ? 'high' : score > 0.72 ? 'medium' : 'low';
  if (/SwiftShader|llvmpipe|Software/i.test(gpu)) q = 'low';
  return { quality: q, gpu, score };
}
