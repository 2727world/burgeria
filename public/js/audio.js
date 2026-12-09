/**
 * 全程序化音效（WebAudio 合成，不依赖任何音频文件）
 */
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.sizzle = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.28;
    this.master.connect(this.ctx.destination);
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.28 : 0;
  }

  _tone(freq, dur, { type = 'sine', gain = 0.5, slide = 0, delay = 0 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise(dur, { gain = 0.2, freq = 1200, q = 0.7, delay = 0, type = 'bandpass' } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  click() {
    this._tone(520, 0.06, { type: 'triangle', gain: 0.22, slide: 220 });
  }

  add() {
    this._tone(660, 0.08, { type: 'triangle', gain: 0.18, slide: 120 });
  }

  /** 从配料台「拿起」一份：短促上滑，和落位的 add() 区分开 */
  pick() {
    this._tone(392, 0.055, { type: 'triangle', gain: 0.16, slide: 160 });
  }

  /** 挤酱：闷一下的「噗叽」，靠高频噪声 + 下滑音做出黏稠感 */
  squirt() {
    this._noise(0.1, { gain: 0.09, freq: 780, q: 2.4 });
    this._tone(260, 0.08, { type: 'sine', gain: 0.07, slide: -70 });
  }

  flip() {
    this._noise(0.12, { gain: 0.1, freq: 2400, q: 1.2 });
    this._tone(300, 0.08, { type: 'square', gain: 0.08, slide: -80 });
  }

  ready() {
    this._tone(880, 0.1, { type: 'sine', gain: 0.2 });
    this._tone(1320, 0.16, { type: 'sine', gain: 0.14, delay: 0.07 });
  }

  /** 点单时的一句「说话」音：很短，只当节奏点 */
  talk() {
    this._tone(420 + Math.random() * 190, 0.05, { type: 'square', gain: 0.05 });
  }

  /** 炸篮到点：比肉饼的 ready() 更短更高，两个工位同时响也分得清 */
  fryReady() {
    this._tone(1175, 0.07, { type: 'sine', gain: 0.17 });
    this._tone(1568, 0.1, { type: 'sine', gain: 0.1, delay: 0.055 });
  }

  /** 点单台的呼叫铃 */
  bell() {
    this._tone(1568, 0.28, { type: 'sine', gain: 0.16 });
    this._tone(2093, 0.34, { type: 'sine', gain: 0.1, delay: 0.05 });
    this._tone(1046, 0.3, { type: 'sine', gain: 0.07, delay: 0.02 });
  }

  /** 顾客满意离开 / 入座 */
  seat() {
    this._tone(523, 0.12, { type: 'triangle', gain: 0.12 });
    this._tone(784, 0.16, { type: 'triangle', gain: 0.1, delay: 0.06 });
  }

  perfect() {
    [784, 988, 1319].forEach((f, i) => this._tone(f, 0.22, { type: 'triangle', gain: 0.2, delay: i * 0.07 }));
  }

  money() {
    this._tone(1046, 0.09, { type: 'square', gain: 0.13 });
    this._tone(1568, 0.12, { type: 'square', gain: 0.1, delay: 0.07 });
    this._tone(2093, 0.18, { type: 'triangle', gain: 0.08, delay: 0.14 });
  }

  error() {
    this._tone(200, 0.18, { type: 'sawtooth', gain: 0.16, slide: -70 });
    this._noise(0.2, { gain: 0.06, freq: 400, q: 0.5 });
  }

  burn() {
    this._noise(0.5, { gain: 0.14, freq: 700, q: 0.4 });
    this._tone(140, 0.4, { type: 'sawtooth', gain: 0.1, slide: -50 });
  }

  start() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.18, { type: 'triangle', gain: 0.18, delay: i * 0.09 }));
  }

  win() {
    [523, 659, 784, 1046, 1318].forEach((f, i) =>
      this._tone(f, 0.3, { type: 'triangle', gain: 0.2, delay: i * 0.11 })
    );
  }

  lose() {
    [523, 466, 392, 311].forEach((f, i) =>
      this._tone(f, 0.32, { type: 'sine', gain: 0.18, delay: i * 0.14 })
    );
  }

  /** 烤盘上的持续滋啦声，按热度调节音量 */
  setSizzle(level) {
    if (!this.ctx) return;
    if (!this.sizzle) {
      const len = Math.floor(this.ctx.sampleRate * 2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * 0.6;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(hp).connect(g).connect(this.master);
      src.start();
      this.sizzle = { g, src };
    }
    const target = Math.max(0, Math.min(0.16, level * 0.16));
    this.sizzle.g.gain.setTargetAtTime(this.enabled ? target : 0, this.ctx.currentTime, 0.2);
  }
}
