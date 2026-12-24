// The mouse, the Escape key and the full screen belong together. One place asks for them, so the game never runs with a camera nobody can turn.
// Rules of the browsers this is built around:
//   Chromium refuses the mouse for 1.25 s after the player pressed Escape. Wait for that moment, then ask.
//   It wants a click or a key, and Escape does not count. Without one, do not ask: too many refusals block the next good one.
//   When the game itself let go, it may take the mouse back at any time.
//   Full screen uses up the click. The mouse goes first.
//   In full screen over https, Chromium leaves Escape to the game (hold it to leave). Then a pause keeps the screen and needs no waiting at all.
import { fullScreen } from './screen.ts';
//   Ardia on Linux (Wayland) says it holds the mouse and does not: the real cursor walks on, reaches the edge and opens the sidebar. A page cannot see or mend that
//   (ardia-browser/ardia#12637). Started with ARDIA_OZONE_PLATFORM=x11 it holds.
type Keys = { lock?: (codes: string[]) => Promise<void>; unlock?: () => void };
const keys = () => (navigator as Navigator & { keyboard?: Keys }).keyboard;
const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export const canHold = () => typeof document.documentElement.requestPointerLock === 'function' && !/iPhone|iPad|Android/i.test(navigator.userAgent);
export const holds = (c: Element) => document.pointerLockElement === c;

/** one request. Old browsers answer with events only, new ones with a promise as well; whichever comes first counts */
function ask(c: HTMLElement, raw: boolean): Promise<'yes' | 'plain' | 'no'> {
  return new Promise(done => {
    const end = (r: 'yes' | 'plain' | 'no') => { document.removeEventListener('pointerlockchange', change); document.removeEventListener('pointerlockerror', refuse); clearTimeout(late); done(r); };
    const change = () => { if (holds(c)) end('yes'); }, refuse = () => { if (!promised) end('no'); }, late = setTimeout(() => end(holds(c) ? 'yes' : 'no'), 900);
    let promised = false;
    document.addEventListener('pointerlockchange', change); document.addEventListener('pointerlockerror', refuse);
    try {
      const p = (c as any).requestPointerLock(raw ? { unadjustedMovement: true } : undefined) as Promise<void> | undefined;
      if (p?.then) { promised = true; p.then(() => { if (holds(c)) end('yes'); }, e => { said = e?.name + ': ' + e?.message; end(raw && e?.name === 'NotSupportedError' ? 'plain' : 'no'); }); }
    } catch { end('no'); }
  });
}
/** full screen, and Escape stays with the game where the browser allows it */
export async function fillScreen() { await fullScreen(); if (document.fullscreenElement) void keys()?.lock?.(['Escape']).catch(() => {}); }
/** the last refusal, in the browser's words */
export let said = '';
let raw = true, asking: Promise<boolean> | null = null, ours = false, lostAt = -1e9;
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) ours = false; else if (!ours) lostAt = performance.now(); });
const pressed = () => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true;
/** Takes the mouse and, if wanted, the screen. True once the mouse is really held. Call it from a click or a key. */
export function hold(c: HTMLElement, full: boolean): Promise<boolean> {
  return asking ??= (async () => {
    for (let n = 0; !holds(c); n++) {
      if (n > 4 || document.hidden || !(ours || pressed())) return false;
      const wait = ours ? 0 : lostAt + 1300 - performance.now();
      if (wait > 0) { await pause(wait); if (!pressed()) return false; }
      const r = await ask(c, raw);
      if (r === 'yes') break;
      if (r === 'plain') { raw = false; continue; } // no raw mouse on Linux
      await pause(350);
    }
    if (full) {
      await Promise.race([fillScreen(), pause(1200)]); // never wait for a browser that does not answer
      // some browsers drop the mouse while the window grows
      if (!holds(c)) { await pause(150); if (!holds(c) && await ask(c, raw) !== 'yes') return holds(c); }
    }
    return true;
  })().finally(() => { asking = null; });
}
export function letGo() { if (document.pointerLockElement) { ours = true; document.exitPointerLock(); } }
export function leaveScreen() { keys()?.unlock?.(); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }
