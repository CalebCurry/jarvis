// Theme presets for the Jarvis HUD. Each one sets CSS variables (palette, fonts,
// panel style) and the orb's behaviour (colours per state, backdrop effect,
// particle motion, waveform and ring shapes). The orb passes a geometry object
// g = { ctx, cv, dpr, W, H, cx, cy, R, mt, energy, rgba, reduced, ptr } to backdrop/post;
// g.ptr is the eased mouse { x, y, a } (a: 0..1 strength); `pointer` says how particles react to it.
// g.mt is motion time, which stands still under prefers-reduced-motion.
window.Themes = (() => {
  'use strict';
  const TAU = Math.PI * 2;
  const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const CUT_L = 'polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%)';
  const CUT_R = 'polygon(14px 0, 100% 0, 100% 100%, 0 100%, 0 14px)';

  // ---------- backdrops ----------
  function rings(g) {   // concentric range rings and spokes
    const { ctx, cx, cy, R, W, H } = g;
    ctx.strokeStyle = g.rgba(.045); ctx.lineWidth = 1;
    for (let r = R * 2.6; r < Math.max(W, H); r += R * .8) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke(); }
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * TAU + g.mt * .005;
      ctx.moveTo(cx + Math.cos(a) * R * 2.6, cy + Math.sin(a) * R * 2.6); ctx.lineTo(cx + Math.cos(a) * W, cy + Math.sin(a) * W);
    }
    ctx.stroke();
  }

  function rain(g) {   // falling columns of glyphs, thinned out around the core
    const { ctx, W, H } = g, size = 18, glyphs = '01<>[]{}/=+*#%&$@!?:;ΔΣΩλπφψ¦';
    ctx.font = `${size - 3}px ${MONO}`; ctx.textAlign = 'center';
    for (let c = 0; c * size < W; c++) {
      const len = 8 + Math.floor(hash(c, 2) * 16), rows = Math.ceil(H / size) + len;
      const head = Math.floor((g.mt * (3 + hash(c, 1) * 7) + hash(c, 3) * rows) % rows), x = c * size + size / 2;
      for (let k = 0; k < len; k++) {
        const row = head - k, y = row * size;
        if (row < 0 || y > H + size) continue;
        const near = clamp((Math.hypot(x - g.cx, y - g.cy) - g.R * 1.5) / (g.R * 2.2), .1, 1);
        const lit = g.ptr.a > .01 ? Math.max(0, 1 - Math.hypot(x - g.ptr.x, y - g.ptr.y) / 120) * g.ptr.a : 0;   // the rain parts around the cursor
        const px = x + (x < g.ptr.x ? -1 : 1) * lit * 24;
        const ch = glyphs[Math.floor(hash(c, row + Math.floor(g.mt * 1.5 + hash(c, row) * 4)) * glyphs.length)];
        ctx.fillStyle = k ? g.rgba(Math.min(1, (1 - k / len) * .5 * near + lit * .8)) : `rgba(225,255,235,${.85 * near})`;
        ctx.fillText(ch, px, y);
      }
    }
  }

  function grid(g) {   // dusk sky over a floor grid rushing to the horizon
    const { ctx, W, H, cx } = g, hz = Math.min(g.cy + g.R * .9, H * .7), cyan = [70, 230, 255];
    let sky = ctx.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, 'rgba(40,10,90,0)'); sky.addColorStop(.75, 'rgba(120,30,150,.16)'); sky.addColorStop(1, 'rgba(255,90,170,.3)');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, hz);
    ctx.lineWidth = 1.2; ctx.strokeStyle = g.rgba(.3, cyan);
    ctx.beginPath();
    for (let i = -16; i <= 16; i++) { ctx.moveTo(cx + i * 36, hz); ctx.lineTo(cx + i * W * .17, H); }
    ctx.stroke();
    for (let k = 0; k < 14; k++) {
      const f = (k + (g.mt * .45) % 1) / 14, y = hz + (H - hz) * f * f;
      const pull = g.ptr.a > .01 && Math.abs(g.ptr.y - y) < 150 ? (g.ptr.y - y) * (1 - Math.abs(g.ptr.y - y) / 150) * g.ptr.a : 0;
      ctx.beginPath(); ctx.moveTo(0, y);
      if (pull) for (let x = 0; x <= W; x += 24) { const w = Math.exp(-Math.pow((x - g.ptr.x) / 130, 2)); ctx.lineTo(x, y + pull * w * .9); }   // the floor ripples toward the cursor
      ctx.lineTo(W, y);
      ctx.strokeStyle = g.rgba(.08 + .5 * f + (pull ? .25 : 0), cyan); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, hz); ctx.lineTo(W, hz); ctx.lineWidth = 2; ctx.strokeStyle = g.rgba(.8); ctx.stroke();
  }

  function comb(g) {   // honeycomb with cells lighting up at random
    const { ctx, W, H } = g, s = 34, w = s * Math.sqrt(3);
    ctx.lineWidth = 1;
    for (let row = 0; row * s * 1.5 < H + s; row++) {
      for (let c = 0; c * w < W + w; c++) {
        const x = c * w + (row % 2 ? w / 2 : 0), y = row * s * 1.5;
        const lit = Math.pow(Math.max(0, Math.sin(g.mt * .9 + hash(c, row) * TAU)), 6);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) ctx.lineTo(x + Math.cos(k * TAU / 6 + TAU / 12) * s * .94, y + Math.sin(k * TAU / 6 + TAU / 12) * s * .94);
        ctx.closePath();
        ctx.strokeStyle = g.rgba(.035 + .16 * lit); ctx.stroke();
        if (lit > .5) { ctx.fillStyle = g.rgba(.05 * lit); ctx.fill(); }
      }
    }
  }

  function dread(g) {   // range rings under a slow dark heartbeat
    rings(g);
    const { ctx, W, H } = g, beat = .5 + .5 * Math.sin(g.mt * .9);
    const v = ctx.createRadialGradient(g.cx, g.cy, g.R * 2, g.cx, g.cy, Math.max(W, H) * .75);
    v.addColorStop(0, g.rgba(0)); v.addColorStop(1, g.rgba(.05 + .1 * beat));
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }

  function glitch(g) {   // now and then, tear a few horizontal slices sideways
    if (g.reduced || hash(Math.floor(g.mt * 5), 7) < .8) return;
    const { ctx, cv, dpr, W, H } = g, tick = Math.floor(g.mt * 5);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 4; i++) {
      const y = Math.floor(hash(tick, i) * H), h = 4 + Math.floor(hash(tick, i + 9) * 34), dx = (hash(tick, i + 20) - .5) * 90;
      ctx.drawImage(cv, 0, y * dpr, W * dpr, h * dpr, dx, y, W, h);
    }
  }

  function breath(g) {   // soft light breathing out from the core, with slow rays
    const { ctx, cx, cy, W, H } = g, swell = 1 + .07 * Math.sin(g.mt * .55), reach = Math.max(W, H) * .62 * swell;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach);
    glow.addColorStop(0, g.rgba(.2)); glow.addColorStop(.5, g.rgba(.06)); glow.addColorStop(1, g.rgba(0));
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + g.mt * .03, wide = .05 + .03 * Math.sin(g.mt * .4 + i);
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a - wide) * reach, cy + Math.sin(a - wide) * reach);
      ctx.lineTo(cx + Math.cos(a + wide) * reach, cy + Math.sin(a + wide) * reach);
      ctx.closePath(); ctx.fillStyle = g.rgba(.028); ctx.fill();
    }
  }

  // ---------- presets ----------
  const css = (o) => Object.assign({
    '--bg': '#02060c', '--text': '#d7f6ff', '--amber': '#ffb347', '--red': '#ff4d5e', '--mono': MONO,
    '--display': '"DIN Condensed", "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif',
    '--panel': 'linear-gradient(135deg, rgba(8, 26, 40, .74), rgba(3, 10, 18, .5))',
    '--clip-l': CUT_L, '--clip-r': CUT_R, '--radius': '0px', '--scan': '.5', '--track': '.3em',
  }, o);

  const presets = {
    core: {
      vibe: 'cool cyan hologram', css: css({}),
      colors: { idle: [80, 220, 255], listening: [90, 255, 190], thinking: [255, 176, 64], speaking: [150, 190, 255] },
      alert: [255, 70, 90], base: ['rgba(4,14,24,1)', 'rgba(1,3,7,1)'], backdrop: rings,
      particles: 'drift', wave: 'bars', ring: 'arc', spin: 1, pulse: [2.2, .03],
      pointer: { mode: 'repel', radius: 120, force: 46, trail: 12, width: 3, glow: .28 },
    },
    matrix: {
      vibe: 'green digital rain',
      css: css({ '--bg': '#000500', '--text': '#c9ffd6', '--amber': '#d8ff5a', '--red': '#ff5a4d', '--display': MONO,
        '--panel': 'linear-gradient(180deg, rgba(0, 26, 8, .82), rgba(0, 10, 3, .7))', '--clip-l': 'none', '--clip-r': 'none', '--scan': '.75', '--track': '.18em' }),
      colors: { idle: [60, 255, 110], listening: [190, 255, 120], thinking: [215, 255, 225], speaking: [110, 255, 170] },
      alert: [255, 90, 70], base: ['rgba(0,12,4,1)', 'rgba(0,2,0,1)'], backdrop: rain,
      particles: 'none', wave: 'blocks', ring: 'arc', dash: [3, 4], spin: .8, pulse: [3, .02],
      pointer: { mode: 'repel', radius: 120, force: 0 },
    },
    synthwave: {
      vibe: 'neon retro sunset',
      css: css({ '--bg': '#0a0216', '--text': '#ffe6fb', '--amber': '#ffd166', '--red': '#ff5470',
        '--display': 'Futura, "Avenir Next", "Trebuchet MS", "Century Gothic", sans-serif',
        '--panel': 'linear-gradient(135deg, rgba(48, 8, 70, .72), rgba(12, 4, 40, .55))', '--scan': '.6', '--track': '.24em' }),
      colors: { idle: [255, 70, 200], listening: [70, 230, 255], thinking: [255, 170, 60], speaking: [180, 120, 255] },
      alert: [255, 220, 80], base: ['rgba(26,6,48,1)', 'rgba(5,1,14,1)'], backdrop: grid,
      particles: 'stars', wave: 'neon', ring: 'arc', spin: 1.2, pulse: [2.6, .04],
      pointer: { mode: 'repel', radius: 90, force: 20, trail: 7, width: 5, glow: .7 },
    },
    hive: {
      vibe: 'busy agent swarm',
      css: css({ '--bg': '#070502', '--text': '#fff3cf', '--amber': '#ffd23c', '--red': '#ff5a3c',
        '--display': '"Avenir Next Condensed", "DIN Condensed", "Arial Narrow", sans-serif',
        '--panel': 'linear-gradient(135deg, rgba(40, 28, 4, .78), rgba(14, 9, 2, .55))',
        '--clip-l': 'polygon(12px 0, calc(100% - 12px) 0, 100% 12px, 100% calc(100% - 12px), calc(100% - 12px) 100%, 12px 100%, 0 calc(100% - 12px), 0 12px)',
        '--clip-r': 'polygon(12px 0, calc(100% - 12px) 0, 100% 12px, 100% calc(100% - 12px), calc(100% - 12px) 100%, 12px 100%, 0 calc(100% - 12px), 0 12px)',
        '--scan': '.35' }),
      colors: { idle: [255, 190, 40], listening: [255, 240, 140], thinking: [255, 130, 30], speaking: [255, 215, 90] },
      alert: [255, 80, 50], base: ['rgba(18,12,2,1)', 'rgba(4,3,1,1)'], backdrop: comb,
      particles: 'swarm', wave: 'dots', ring: 'hex', spin: 1.1, pulse: [3.4, .03],
      pointer: { mode: 'attract', radius: 190, force: 0 },
    },
    villain: {
      vibe: 'ominous red menace',
      css: css({ '--bg': '#080001', '--text': '#ffd9d9', '--amber': '#ff9a1f', '--red': '#ffe14d',
        '--display': 'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Narrow", sans-serif',
        '--panel': 'linear-gradient(135deg, rgba(44, 2, 6, .8), rgba(10, 0, 2, .62))',
        '--clip-l': 'polygon(0 0, calc(100% - 26px) 0, 100% 26px, 100% 100%, 26px 100%, 0 calc(100% - 26px))',
        '--clip-r': 'polygon(26px 0, 100% 0, 100% calc(100% - 26px), calc(100% - 26px) 100%, 0 100%, 0 26px)',
        '--scan': '.85', '--track': '.2em' }),
      colors: { idle: [255, 40, 50], listening: [255, 120, 60], thinking: [200, 40, 255], speaking: [255, 80, 80] },
      alert: [255, 225, 80], base: ['rgba(22,1,3,1)', 'rgba(3,0,0,1)'], backdrop: dread, post: glitch,
      particles: 'embers', wave: 'spikes', ring: 'arc', segs: 3, spin: .45, pulse: [.9, .1],
      pointer: { mode: 'flee', radius: 170, force: 110, eye: true },
    },
    halo: {
      vibe: 'calm golden light',
      css: css({ '--bg': '#0b0905', '--text': '#fff8e8', '--amber': '#ffc86b', '--red': '#ff8a7a',
        '--display': 'Optima, "Gill Sans", Avenir, Candara, sans-serif',
        '--panel': 'linear-gradient(160deg, rgba(60, 48, 24, .5), rgba(24, 19, 10, .38))',
        '--clip-l': 'none', '--clip-r': 'none', '--radius': '16px', '--scan': '.12', '--track': '.22em' }),
      colors: { idle: [255, 225, 160], listening: [200, 240, 255], thinking: [255, 200, 120], speaking: [255, 245, 220] },
      alert: [255, 140, 120], base: ['rgba(26,21,11,1)', 'rgba(6,5,3,1)'], backdrop: breath,
      particles: 'motes', wave: 'petals', ring: 'arc', gap: .15, spin: .3, pulse: [.8, .06],
      pointer: { mode: 'drift', radius: 260, force: 0, bloom: 190 },
    },
  };

  const list = Object.keys(presets);
  return { list, get: name => presets[name] || presets.core };
})();
