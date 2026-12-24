// The renderer, input and HUD share one landscape coordinate system. Only the
// shell knows which way the browser is holding the glass.
type Point = Pick<PointerEvent, 'clientX' | 'clientY'>;
let shell: HTMLElement | null = null;
let left = 0, top = 0, frame = 0;
const changes = new EventTarget();
export const field = {
  width: typeof window === 'undefined' ? 1 : innerWidth,
  height: typeof window === 'undefined' ? 1 : innerHeight,
  turn: 0,
  flipped: false,
  get touch() { return navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches; },
  x(e: Point) { return this.turn > 0 ? e.clientY - top : this.turn < 0 ? this.width - e.clientY + top : e.clientX - left; },
  y(e: Point) { return this.turn > 0 ? this.height - e.clientX + left : this.turn < 0 ? e.clientX - left : e.clientY - top; },
  dx(x: number, y: number) { return this.turn ? this.turn * y : x; },
  dy(x: number, y: number) { return this.turn ? -this.turn * x : y; },
  fraction(e: Point, b: DOMRect) {
    return this.turn > 0 ? (e.clientY - b.top) / b.height : this.turn < 0 ? (b.bottom - e.clientY) / b.height : (e.clientX - b.left) / b.width;
  },
  onResize(fn: () => void) { changes.addEventListener('resize', fn); return () => changes.removeEventListener('resize', fn); },
  flip(value: boolean) { this.flipped = value; measure(); },
};
function measure() {
  if (!shell) return;
  const v = visualViewport;
  const w = Math.round(v?.width || innerWidth);
  // A translucent iPhone status bar overlays the standalone app, yet
  // visualViewport still excludes its height, leaving a strip at the foot.
  const fullPhone = standalone() && /iPhone|iPod/.test(navigator.userAgent) && innerHeight > innerWidth;
  const h = fullPhone ? Math.max(screen.height, screen.width) : Math.round(v?.height || innerHeight);
  // Fixed positioning clips the extra rows even with an explicit height.
  if (fullPhone || shell.style.position === 'absolute') {
    document.body.style.height = document.documentElement.style.height = fullPhone ? h + 'px' : '';
    shell.style.position = fullPhone ? 'absolute' : 'fixed';
  }
  const turn = h > w && field.touch ? field.flipped ? -1 : 1 : 0;
  const width = turn ? h : w, height = turn ? w : h;
  const changed = width !== field.width || height !== field.height || turn !== field.turn;
  left = v?.offsetLeft ?? 0; top = fullPhone ? 0 : v?.offsetTop ?? 0;
  Object.assign(field, { width, height, turn });
  shell.dataset.turn = String(turn);
  Object.assign(shell.style, {
    width: width + 'px', height: height + 'px',
    transform: `translate(${left + (turn > 0 ? w : 0)}px,${top + (turn < 0 ? h : 0)}px) rotate(${turn * 90}deg)`,
  });
  if (changed) changes.dispatchEvent(new Event('resize'));
}
export function fitScreen(canvas: HTMLCanvasElement, flipped = false) {
  if (shell) return;
  shell = document.createElement('div');
  shell.id = 'game-shell';
  shell.style.cssText = 'position:fixed;left:0;top:0;transform-origin:0 0;overflow:hidden';
  canvas.before(shell);
  shell.append(canvas, document.getElementById('ui')!);
  field.flip(flipped);
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
  for (const event of ['resize', 'orientationchange', 'pageshow', 'fullscreenchange', 'webkitfullscreenchange']) addEventListener(event, schedule);
  visualViewport?.addEventListener('resize', schedule);
  visualViewport?.addEventListener('scroll', schedule);
}

type AppleDocument = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element };
const standalone = () => (navigator as Navigator & { standalone?: boolean }).standalone ||
  matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
export const homeHint = () => /iPhone|iPod|iPad/.test(navigator.userAgent) && !standalone() &&
  !document.fullscreenElement && !(document as AppleDocument).webkitFullscreenElement;

export async function fullScreen() {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  const doc = document as AppleDocument;
  if (standalone() || doc.fullscreenElement || doc.webkitFullscreenElement) return;
  try {
    if (doc.fullscreenEnabled !== false && root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
    else if (doc.webkitFullscreenEnabled !== false && root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
    const orientation = screen.orientation as ScreenOrientation & { lock?: (axis: string) => Promise<void> };
    // Phones only, and never waited for: on a desk the answer may never come.
    if (field.touch) void orientation?.lock?.('landscape')?.catch(() => {});
  } catch { /* Safari and embedded pages can decline. The CSS rotation stays active. */ }
}

export function phoneSession() {
  let tapped = false, acquiring = false;
  let token: WakeLockSentinel | null = null;
  async function stayAwake() {
    if (!tapped || document.hidden || !navigator.wakeLock || acquiring || token) return;
    acquiring = true;
    try {
      token = await navigator.wakeLock.request('screen');
      token.addEventListener('release', () => { token = null; }, { once: true });
    } catch { /* Requires a secure context and is subject to power policy. */ }
    finally { acquiring = false; }
  }
  function tap(e: PointerEvent) {
    if (e.pointerType !== 'touch') return;
    if (!tapped) { tapped = true; void fullScreen(); }
    void stayAwake();
  }
  addEventListener('pointerup', tap, true);
  document.addEventListener('visibilitychange', stayAwake);
  addEventListener('pageshow', stayAwake);
}
