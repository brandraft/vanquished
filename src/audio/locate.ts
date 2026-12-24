export function locate(x: Float32Array, sr:number, mark:number): number {   // locate the 900 Hz marker by correlation
    const h = Math.round(0.005 * sr), tpl = new Float32Array(2 * h + 1);
    for (let i = -h; i <= h; i++) tpl[i + h] = (0.5 + 0.5 * Math.cos(Math.PI * i / h)) * Math.cos(2 * Math.PI * 900 * i / sr);
    let best = 0, at = Math.round(mark * sr); const n = Math.min(x.length - h - 1, Math.round(0.14 * sr));
    for (let c = h; c < n; c++) { let s = 0; for (let i = -h; i <= h; i++) s += x[c + i] * tpl[i + h]; if (s > best) { best = s; at = c; } }
    return best > 1 ? at / sr : mark;
  }
