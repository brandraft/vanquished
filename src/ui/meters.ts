import { field } from '../core/screen.ts';
// Continuous HUD animation must never invalidate document style or layout.
// Keep the static surrounds in CSS. Repaint just the changing pixels.
export function meter(canvas: HTMLCanvasElement, stamina = false) {
  const ctx = canvas.getContext('2d')!;
  canvas.width = 1024; canvas.height = 12;
  let fill = -1, trail = -1, accent = false;
  return (value: number, lag: number, special = false) => {
    const a = Math.round(value * 1024), b = Math.round(lag * 1024);
    if (fill === a && trail === b && special === accent) return;
    accent = special; fill = a; trail = b;
    ctx.clearRect(0,0,1024,12);
    ctx.fillStyle = stamina ? '#97977a' : '#c9b78d'; ctx.fillRect(a,0,Math.max(0,b-a),12);
    ctx.fillStyle = stamina ? '#5f6c41' : '#84201a'; ctx.fillRect(0,0,a,12);
    ctx.fillStyle = stamina ? '#7b8857' : special ? '#c99a55' : '#a23a2e'; ctx.fillRect(0,0,a,2);
    if (!stamina) { ctx.fillStyle = '#651510'; ctx.fillRect(0,10,a,2); }
  };
}

export function reticle(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  let x = -50, y = -50, r = 6, scale = 1, radius = 0, lit = 0;
  const resize = () => {
    scale = Math.min(1920 / field.width, devicePixelRatio);
    canvas.width = Math.round(field.width * scale); canvas.height = Math.round(field.height * scale);
    r = Math.max(6, field.height / 160) * scale; x = y = -50;
  };
  const diamond = new Path2D('M0 -1L1 0L0 1L-1 0Z');
  /** `open` 0..1: he is open to a riposte. The mark turns to gold, grows and beats. */
  const draw = (target: { x: number; y: number }, pulse: number, open = 0) => {
    const nx = Math.round(target.x * scale), ny = Math.round(target.y * scale);
    // The target settles into a small diamond as control returns.
    const size = open ? r * (1.7 + .5 * open) : pulse ? r * (1 + 1.6 * pulse * pulse) : r;
    if (nx === x && ny === y && size === radius && open === lit) return;
    const old = lit ? radius * 2.5 : radius;
    ctx.clearRect(x-old-1,y-old-1,2*old+2,2*old+2);
    x = nx; y = ny; radius = size; lit = open;
    if (open) {
      const g = ctx.createRadialGradient(x,y,0,x,y,size*2.4); g.addColorStop(0,`rgba(255,196,92,${.55+.3*open})`); g.addColorStop(1,'rgba(255,160,50,0)');
      ctx.fillStyle=g; ctx.fillRect(x-size*2.4,y-size*2.4,size*4.8,size*4.8);
    }
    ctx.setTransform(size,0,0,size,x,y); ctx.fillStyle='#0c0907cc'; ctx.fill(diamond);
    ctx.scale(.62,.62); ctx.fillStyle=open?'#ffd070':'#fff0cb'; ctx.fill(diamond); ctx.resetTransform();
  };
  resize(); const dispose = field.onResize(resize);
  return { draw, dispose };
}
