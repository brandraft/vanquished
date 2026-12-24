// Chooses the resolution step from what the player gets: the time between two frames.
// The aim is the rhythm of the screen, up to 120 a second. A late frame does not say whose fault it is, so a step down is an
// experiment: if fewer pixels did not bring more frames, somebody else holds the machine up, and the pixels come back.
const BINS = 80, WIDTH = .5;
export class Pacing {
  index = 0;
  /** ms between two pictures of this screen: the quickest rhythm seen. Never slower than 60 a second */
  beat = 1000 / 60;
  /** fewer pixels were tried and did not help */
  futile = 0;
  private hist = new Float32Array(BINS); private seen = 0;
  private debt = 0; private stable = 0; private retry = 4500; private probing = false; private guard = 0;
  private sum = 0; private n = 0; private before = 0; private from = -1; private patience = 15000;

  /** `soft`: the window changed a little (a sidebar); what was learned about the machine still holds */
  reset(soft = false) {
    this.debt = this.stable = this.sum = this.n = 0; this.from = -1; this.guard = 250;
    if (soft) return;
    this.index = 0; this.retry = 4500; this.probing = false; this.futile = 0; this.patience = 15000;
  }
  get goal() { return this.beat > 14 ? this.beat : Math.max(this.beat, 1000 / 120); }
  private rhythm(ms: number) {
    const h = this.hist; if (ms < 3.5 || ms >= BINS * WIDTH) return;
    h[ms / WIDTH | 0]++;
    if (++this.seen < 180) return;
    // a tenth of the frames came at least this quickly
    let c = 0, i = 0; for (; i < BINS && (c += h[i]) < this.seen * .1; i++);
    this.beat = Math.min(this.beat, (i + .75) * WIDTH); this.seen = 0; h.fill(0);
  }
  /** true when the step changed */
  sample(ms: number, gpu: number, limit: number) {
    if (!(ms > 0 && ms < 250)) return false;
    this.rhythm(ms);
    if (this.guard > 0) { this.guard -= ms; return false; }
    const goal = this.goal, fast = goal < 14, late = ms > goal * (fast ? 1.4 : 1.17);
    if (this.futile > 0) this.futile -= ms;
    this.sum += ms; this.n++;
    if (this.from >= 0) {
      // the experiment runs for a good second
      if (this.sum < 1300) return false;
      const mean = this.sum / this.n, helped = mean < this.before * .94, back = this.from;
      this.from = -1; this.sum = this.n = this.debt = this.stable = 0;
      if (helped) { this.patience = 15000; return false; }
      this.index = back; this.futile = this.patience; this.patience = Math.min(120000, this.patience * 2); this.guard = 65;
      return true;
    }
    this.debt = Math.min(120, Math.max(0, this.debt + (late ? Math.min(ms, 48) : -ms * .7)));
    if (this.debt > 55 || gpu > goal * .73) this.stable = 0; else this.stable += ms;
    // Above 60 a second a sharp picture is worth more than the last frames: only the two mild steps are spent on that.
    const most = ms > 19.5 ? limit : Math.min(limit, 2);
    if (this.debt >= 88 && this.index < most && this.futile <= 0 && this.sum > 600) {
      if (this.probing) this.retry = Math.min(60000, this.retry * 2);
      this.probing = false; this.before = this.sum / this.n; this.from = this.index;
      this.index = Math.min(most, this.index + (this.before > goal * 1.6 || gpu > goal * 1.5 ? 2 : 1));
    } else if (this.index && this.stable >= this.retry) {
      this.index--; this.probing = true;
    } else {
      if (this.stable > 2000 && this.probing) { this.probing = false; this.retry = 4500; }
      if (this.sum > 2500) { this.sum *= .5; this.n *= .5; }
      return false;
    }
    this.debt = this.stable = this.sum = this.n = 0; this.guard = 65;
    return true;
  }
}
