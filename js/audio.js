// WebAudio sound effects — no audio files needed.
const Sfx = (() => {
  let ctx = null;
  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, vol, when, slide) {
    const c = ac();
    if (!c) return;
    const t = c.currentTime + (when || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol || 0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  function noise(dur, vol) {
    const c = ac();
    if (!c) return;
    const len = c.sampleRate * dur;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource();
    const g = c.createGain();
    g.gain.value = vol || 0.2;
    s.buffer = buf;
    s.connect(g).connect(c.destination);
    s.start();
  }

  return {
    unlock() { ac(); },
    correct() { tone(523, .12, 'square', .12); tone(659, .12, 'square', .12, .09); tone(784, .2, 'square', .12, .18); },
    wrong() { tone(180, .3, 'sawtooth', .12, 0, 120); },
    breakBlock() { noise(.12, .18); tone(160, .1, 'triangle', .15); },
    place() { tone(240, .08, 'triangle', .12); },
    jump() { tone(300, .12, 'square', .07, 0, 520); },
    hurt() { tone(200, .2, 'sawtooth', .16, 0, 90); },
    gem() { tone(880, .1, 'sine', .12); tone(1320, .15, 'sine', .1, .07); },
    gold() { [523, 659, 784, 1046].forEach((f, i) => tone(f, .18, 'square', .12, i * .12)); },
    splash() { noise(.25, .12); tone(400, .2, 'sine', .06, 0, 150); },
    zombie() { tone(120, .4, 'sawtooth', .09, 0, 80); },
    bark() { tone(500, .07, 'square', .14, 0, 300); tone(450, .08, 'square', .12, .1, 250); },
    night() { tone(220, .5, 'sine', .08, 0, 110); },
    win() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, .2, 'square', .12, i * .14)); },
    lose() { [400, 350, 300, 200].forEach((f, i) => tone(f, .25, 'sawtooth', .1, i * .18)); },
    guardian() { tone(60, .8, 'sawtooth', .18, 0, 45); },
  };
})();
