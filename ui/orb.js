// The Jarvis core: a canvas orb with rings, particles, a radial voice
// visualizer and orbiting project/agent nodes. Exposes window.Orb.
// Looks and motion come from the active theme preset (see themes.js).
(() => {
  'use strict';
  const TAU = Math.PI * 2, BANDS = 96;
  const SPEED = { idle: 1, listening: 1.6, thinking: 4.5, speaking: 2 };
  const RINGS = [ // radius (x core), line width, spin, segments, gap share, alpha
    { r: 1.22, w: 2, sp: .5, segs: 3, gap: .28, a: .85 },
    { r: 1.34, w: 9, sp: -.8, segs: 6, gap: .55, a: .2 },
    { r: 1.47, w: 1.5, sp: 1.2, segs: 2, gap: .4, a: .75 },
    { r: 1.6, w: 4, sp: -.3, segs: 14, gap: .32, a: .38 },
    { r: 1.72, w: 1, sp: .2, segs: 1, gap: 0, a: .28 },
  ];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let cv, ctx, dpr = 1, W = 0, H = 0, cx = 0, cy = 0, R = 100, rx = 300, ry = 250;
  let state = 'idle', alert = false, analyser = null, freq = null, voice = null, voiceFreq = null;
  let t = 0, mt = 0, spin = 1.3, last = 0, energy = 0, speed = 1;
  let projects = [], agents = [], view = 'all', ns = 1, external = null, externalAt = 0;
  let theme = null, stage = null;
  const col = [80, 220, 255], levels = new Float32Array(BANDS), particles = [];
  // The mouse, eased: x/y trail the real position, a is the effect strength (fades ~2s after it stops).
  const TRAIL = 14;
  const ptr = { x: 0, y: 0, tx: 0, ty: 0, a: 0, moved: -1e9, hold: false, seen: false, trail: new Float32Array(TRAIL * 2), head: 0, tick: 0 };
  const g = { ctx: null, cv: null, dpr: 1, W: 0, H: 0, cx: 0, cy: 0, R: 0, mt: 0, energy: 0, rgba: null, reduced, ptr };

  const rgba = (a, c = col) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ns = 1;
    if (view === 'left') {                                  // the core spills in from the screen on the right
      cx = W * 1.02; cy = H * .5; R = H * .19;
    } else if (view === 'right' || view === 'side') {       // small core, big network
      cx = W * (view === 'side' ? .68 : .5); cy = H * .42; R = clamp(H * .065, 34, 90);
      rx = W * (view === 'side' ? .24 : .33); ry = H * .28; ns = clamp(H / 560, 1.2, 2.4);
    } else if (stage) {                                     // the orb sits in the band above the terminal
      cx = stage.x + stage.w / 2; cy = stage.y + stage.h * .5;
      R = clamp(stage.h * .14, 20, 90);
      rx = Math.min(stage.w / 2 - 70, R * 11); ry = stage.h * .37;
    } else {
      cx = W / 2; cy = H * .43; R = clamp(Math.min(W, H - 300) * .14, 46, 150);
      rx = Math.min(W / 2 - 70, R * 3.7); ry = Math.min((H - 380) / 2, R * 2.9);
    }
  }

  function seedParticles() {
    for (let i = 0; i < (reduced ? 90 : 260); i++) {
      particles.push({ a: Math.random() * TAU, d: Math.random(), z: .3 + Math.random() * .7, sp: (Math.random() - .3) * .05, ox: 0, oy: 0 });
    }
  }

  // --- audio levels: the real voice while speaking, the mic while listening, synthetic otherwise ---
  function sample(dt) {
    const fed = external && performance.now() - externalAt < 250;   // a side view: levels come from the core window
    const mic = analyser && (state === 'listening' || state === 'idle');
    if (mic) analyser.getByteFrequencyData(freq);
    const real = voice && state === 'speaking';
    if (real) voice.getByteFrequencyData(voiceFreq);
    const syllable = Math.pow(.5 + .5 * Math.sin(t * 11 + Math.sin(t * 3.1) * 2), 2) * (.55 + .45 * Math.sin(t * 1.7));
    let sum = 0;
    for (let i = 0; i < BANDS; i++) {
      const p = i / BANDS;
      let v = .05 + .04 * Math.sin(p * TAU * 2 + t * 1.5);
      if (mic) { const b = freq[2 + Math.floor(p * freq.length * .55)] / 255; v += b * b * 1.5; }
      if (real) { const b = voiceFreq[1 + Math.floor(p * 64)] / 255; v += b * b * 1.35; }   // speech lives below ~6 kHz
      else if (state === 'speaking') v += syllable * (.3 + .7 * Math.abs(Math.sin(i * .37 + t * 7) * Math.cos(i * .11 - t * 3))) * Math.exp(-p * 1.1) * 1.25;
      if (state === 'thinking') v += .22 + .22 * Math.sin(p * TAU * 3 - t * 7) + .12 * Math.sin(p * TAU * 7 + t * 11);
      if (state === 'listening' && !mic) v += .12 + .1 * Math.sin(p * TAU * 5 + t * 5);
      if (fed) v = external[i] / 255;
      levels[i] += (clamp(v, 0, 1) - levels[i]) * Math.min(1, dt * 14);
      sum += levels[i];
    }
    energy += (sum / BANDS - energy) * Math.min(1, dt * 10);
  }

  // --- pointer: each theme reacts to the mouse in its own way (theme.pointer) ---
  function watchPointer() {
    if (reduced) return;
    addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      ptr.tx = e.clientX; ptr.ty = e.clientY; ptr.moved = performance.now();
      if (!ptr.seen) { ptr.seen = true; ptr.x = ptr.tx; ptr.y = ptr.ty; ptr.trail.fill(-1); }
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { ptr.moved = -1e9; });
    addEventListener('blur', () => { ptr.moved = -1e9; });
  }

  function movePointer(dt, now) {
    const live = ptr.hold || now - ptr.moved < 2000;
    ptr.a += ((live ? 1 : 0) - ptr.a) * Math.min(1, dt * (live ? 6 : 1.6));
    if (ptr.hold) ptr.a = 1;
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 12); ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 12);
    if ((ptr.tick += dt) > .03) { ptr.tick = 0; ptr.head = (ptr.head + 1) % TRAIL; ptr.trail[ptr.head * 2] = ptr.x; ptr.trail[ptr.head * 2 + 1] = ptr.y; }
  }

  // Nudge one particle's offset (ox, oy) for the mouse; it springs back when the mouse is far or idle.
  function sway(p, i, x, y, dt) {
    const rule = theme.pointer, dx = x - ptr.x, dy = y - ptr.y;
    let tx = 0, ty = 0, quick = 3;
    if (ptr.a > .01 && Math.abs(dx) < rule.radius && Math.abs(dy) < rule.radius) {
      const d = Math.hypot(dx, dy) || 1, w = Math.max(0, 1 - d / rule.radius) * ptr.a;
      if (rule.mode === 'attract') {            // gather into a little ring circling the cursor
        tx = (ptr.x + Math.cos(i * 2.4 + t * 3) * (14 + i % 18) - x) * Math.min(1, w * 2.2);
        ty = (ptr.y + Math.sin(i * 2.4 + t * 3) * (14 + i % 18) - y) * Math.min(1, w * 2.2); quick = 5;
      } else if (rule.mode === 'drift') {       // lean gently toward it
        tx = -dx * w * .35; ty = -dy * w * .35; quick = 2;
      } else {                                  // repel, or flee with a twitch
        tx = dx / d * w * rule.force; ty = dy / d * w * rule.force; quick = rule.mode === 'flee' ? 14 : 7;
        if (rule.mode === 'flee') { tx += Math.sin(i * 12.9 + t * 45) * 5 * w; ty += Math.cos(i * 7.3 + t * 38) * 5 * w; }
      }
    }
    const k = ptr.hold ? 1 : Math.min(1, dt * quick);
    p.ox += (tx - p.ox) * k; p.oy += (ty - p.oy) * k;
  }

  function pointerGlow() {
    const rule = theme.pointer;
    if (ptr.a < .01) return;
    if (rule.bloom) {                           // a soft light that follows the cursor
      const glow = ctx.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, rule.bloom);
      glow.addColorStop(0, rgba(.2 * ptr.a)); glow.addColorStop(.4, rgba(.07 * ptr.a)); glow.addColorStop(1, rgba(0));
      ctx.fillStyle = glow; ctx.fillRect(ptr.x - rule.bloom, ptr.y - rule.bloom, rule.bloom * 2, rule.bloom * 2);
    }
    if (!rule.trail) return;
    ctx.lineCap = 'round';
    for (let k = 0; k < rule.trail - 1; k++) {  // newest segment first, fading back
      const i0 = (ptr.head - k + TRAIL * 2) % TRAIL, i1 = (ptr.head - k - 1 + TRAIL * 2) % TRAIL, f = 1 - k / rule.trail;
      if (ptr.trail[i0 * 2] < 0 || ptr.trail[i1 * 2] < 0) break;
      ctx.beginPath(); ctx.moveTo(ptr.trail[i0 * 2], ptr.trail[i0 * 2 + 1]); ctx.lineTo(ptr.trail[i1 * 2], ptr.trail[i1 * 2 + 1]);
      ctx.lineWidth = rule.width * f + 1; ctx.strokeStyle = rgba(rule.glow * f * ptr.a); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  // --- drawing ---
  function background() {
    ctx.globalCompositeOperation = 'source-over'; ctx.setLineDash([]);
    const fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * .7);
    fill.addColorStop(0, rgba(.1)); fill.addColorStop(.35, theme.base[0]); fill.addColorStop(1, theme.base[1]);
    ctx.fillStyle = fill; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    theme.backdrop(g);
  }

  function drawParticles(dt) {
    const kind = theme.particles, reach = Math.hypot(W, H) / 2;
    if (kind === 'none') return;
    let prev = null;
    particles.forEach((p, i) => {
      if (!reduced) { p.a += p.sp * dt * speed * (kind === 'swarm' ? 6 : 1); p.d += dt * .012 * p.z * speed; if (p.d > 1) p.d = 0; }
      const tw = .5 + .5 * Math.sin(t * 2 + p.a * 9), col01 = (i * .6180339) % 1;
      let x, y, s = p.z * 1.6, a = .12 + .45 * p.z * tw;
      if (kind === 'swarm') {                 // little agents circling the core, chattering to their neighbours
        const r = R * 2.1 + ((i * 37) % 100) / 100 * Math.min(W, H) * .4;
        x = cx + Math.cos(p.a) * r * 1.25; y = cy + Math.sin(p.a) * r * .78; s = 2 + p.z * 2.5;
        sway(p, i, x, y, dt); x += p.ox; y += p.oy;
        if (i % 5 === 0) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.lineWidth = 1; ctx.strokeStyle = rgba(.05); ctx.stroke(); }
        if (prev && Math.hypot(x - prev[0], y - prev[1]) < 130) { ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(x, y); ctx.lineWidth = 1; ctx.strokeStyle = rgba(.2); ctx.stroke(); }
        prev = [x, y];
        ctx.beginPath();
        for (let k = 0; k < 6; k++) ctx.lineTo(x + Math.cos(k * TAU / 6) * s, y + Math.sin(k * TAU / 6) * s);
        ctx.closePath(); ctx.fillStyle = rgba(a + .2); ctx.fill();
        return;
      }
      if (kind === 'stars') { x = col01 * W; y = p.z * p.z * Math.min(cy + R * .9, H * .7) * .95; s = p.z * 1.8; }
      else if (kind === 'embers' || kind === 'motes') {   // rising from the floor: fast sparks or slow dust
        const rise = kind === 'embers' ? 1 : .35;
        x = col01 * W + Math.sin(t * rise + i) * (kind === 'embers' ? 14 : 30); y = H - ((p.d * (kind === 'embers' ? 3 : 1) + col01) % 1) * H;
        s = kind === 'embers' ? p.z * 2.2 : p.z * 3.2; a *= kind === 'embers' ? 1.2 : .7;
      } else {                                              // drift: slow outward spiral
        const r = R * 1.1 + p.d * reach;
        x = cx + Math.cos(p.a) * r; y = cy + Math.sin(p.a) * r * .82; s = p.z * (1 + p.d) * 1.1; a *= Math.min(1, p.d * 6);
      }
      sway(p, i, x, y, dt); x += p.ox; y += p.oy;
      ctx.fillStyle = rgba(a);
      if (kind === 'motes') { ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill(); } else ctx.fillRect(x, y, s, s);
    });
  }

  function arc(r, a0, a1, w, alpha, c) {
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1);
    ctx.lineWidth = w + 6; ctx.strokeStyle = rgba(alpha * .12, c); ctx.stroke();
    ctx.lineWidth = w; ctx.strokeStyle = rgba(alpha, c); ctx.stroke();
  }

  function rings() {
    if (theme.dash) ctx.setLineDash(theme.dash);
    for (const ring of RINGS) {
      const rot = spin * ring.sp;
      if (theme.ring === 'hex') {             // nested, counter-rotating hexagons
        ctx.beginPath();
        for (let k = 0; k < 6; k++) ctx.lineTo(cx + Math.cos(rot + k * TAU / 6) * R * ring.r * 1.08, cy + Math.sin(rot + k * TAU / 6) * R * ring.r * 1.08);
        ctx.closePath(); ctx.lineWidth = Math.min(ring.w, 4); ctx.strokeStyle = rgba(ring.a); ctx.stroke();
        continue;
      }
      const segs = ring.segs * (theme.segs || 1), span = TAU / segs, gap = theme.gap != null ? Math.min(ring.gap, theme.gap) : ring.gap;
      for (let i = 0; i < segs; i++) arc(R * ring.r, rot + i * span, rot + i * span + span * (1 - gap), ring.w, ring.a);
    }
    ctx.setLineDash([]);
    // tick ring (takes the alert colour when something is on fire)
    const c = alert ? theme.alert : col, beat = alert ? .55 + .45 * Math.sin(t * 5) : 1;
    ctx.beginPath();
    for (let i = 0; i < 120; i++) {
      const a = i / 120 * TAU - spin * .12, r0 = R * 1.8, r1 = r0 + (i % 5 ? 4 : 10);
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    }
    ctx.lineWidth = 1.2; ctx.strokeStyle = rgba(.6 * beat, c); ctx.stroke();
    if (alert) for (let i = 0; i < 4; i++) arc(R * 1.8 - 6, spin * .6 + i * TAU / 4, spin * .6 + i * TAU / 4 + .9, 3, .8 * beat, theme.alert);
    if (ctx.createConicGradient) {            // radar sweep
      const g = ctx.createConicGradient(spin * 1.4, cx, cy);
      g.addColorStop(0, rgba(0)); g.addColorStop(.16, rgba(.2)); g.addColorStop(.161, rgba(0)); g.addColorStop(1, rgba(0));
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.78, 0, TAU); ctx.arc(cx, cy, R * 1.15, 0, TAU, true);
      ctx.fillStyle = g; ctx.fill();
    }
  }

  function waveform() {
    const n = BANDS * 2, r0 = R * 1.9, style = theme.wave;
    const level = k => levels[(k % n) < BANDS ? k % n : n - 1 - (k % n)];
    const point = (k, r) => { const a = k / n * TAU - Math.PI / 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
    const tip = k => point(k, r0 + R * (.03 + level(k) * .8));
    const bars = (width, alpha) => {
      ctx.beginPath();
      for (let k = 0; k < n; k++) { ctx.moveTo(...point(k, r0)); ctx.lineTo(...tip(k)); }
      ctx.lineWidth = width; ctx.strokeStyle = rgba(alpha); ctx.stroke();
    };
    const outline = (smooth) => {
      ctx.beginPath();
      for (let k = 0; k <= n; k++) {
        if (!smooth) { ctx.lineTo(...(style === 'spikes' && k % 2 ? point(k, r0) : tip(k))); continue; }
        const [x0, y0] = tip(k), [x1, y1] = tip(k + 1);
        if (k === 0) ctx.moveTo((x0 + x1) / 2, (y0 + y1) / 2); else ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      }
      ctx.closePath();
    };
    if (style === 'blocks') { ctx.setLineDash([4, 3]); bars(4, .85); ctx.setLineDash([]); }
    else if (style === 'spikes') { outline(false); ctx.fillStyle = rgba(.1); ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = rgba(.95); ctx.stroke(); }
    else if (style === 'petals') { outline(true); ctx.fillStyle = rgba(.1); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = rgba(.8); ctx.stroke(); }
    else if (style === 'dots') {
      bars(1, .3); ctx.fillStyle = rgba(.95);
      for (let k = 0; k < n; k += 2) { const [x, y] = tip(k); ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill(); }
    } else {
      ctx.lineCap = 'round'; bars(5, .13); bars(2, .9); ctx.lineCap = 'butt';
      if (style === 'neon') { outline(false); ctx.lineWidth = 1.5; ctx.strokeStyle = rgba(.8, [70, 230, 255]); ctx.stroke(); }
    }
    ctx.beginPath();                          // oscilloscope loop hugging the core
    for (let k = 0; k <= n; k++) ctx.lineTo(...point(k, R * (1.08 + level(k) * .1 * Math.sin(k * 1.9 + t * 9))));
    ctx.lineWidth = 1.4; ctx.strokeStyle = rgba(.85); ctx.stroke();
  }

  function core() {
    const pulse = 1 + energy * .55 + theme.pulse[1] * Math.sin((reduced ? 0 : t) * theme.pulse[0]);
    let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 3.2);
    g.addColorStop(0, rgba(.3 + energy * .4)); g.addColorStop(.4, rgba(.07)); g.addColorStop(1, rgba(0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 3.2, 0, TAU); ctx.fill();
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * pulse);
    g.addColorStop(0, 'rgba(255,255,255,.98)'); g.addColorStop(.2, rgba(.95)); g.addColorStop(.55, rgba(.34)); g.addColorStop(1, rgba(0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * pulse, 0, TAU); ctx.fill();
    ctx.lineWidth = 1.3;                      // gyroscope hoops and iris
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, R * .92, R * .92 * Math.abs(Math.cos(spin * .9 + i * 1.1)) + 1, spin * .35 + i * TAU / 8, 0, TAU);
      ctx.strokeStyle = rgba(.5); ctx.stroke();
    }
    const look = theme.pointer.eye ? R * .16 * ptr.a : 0, toward = Math.atan2(ptr.y - cy, ptr.x - cx);
    const hx = cx, hy = cy;                    // the iris; with an "eye" theme it leans toward the cursor
    cx += Math.cos(toward) * look; cy += Math.sin(toward) * look;
    for (let i = 0; i < 8; i++) arc(R * .6, -spin * 2 + i * TAU / 8, -spin * 2 + i * TAU / 8 + .5, 3, .55);
    if (look) arc(R * .3, 0, TAU, 2, .7 * ptr.a);
    cx = hx; cy = hy;
    arc(R * .99, 0, TAU, 1.5, .9);
  }

  function label(text, x, y, size, alpha) {
    ctx.font = `${size}px ui-monospace, Menlo, monospace`; ctx.textAlign = 'center';
    ctx.fillStyle = rgba(alpha, [235, 248, 255]); ctx.fillText(text.toUpperCase().slice(0, 30), x, y);
  }

  function link(x0, y0, x1, y1, i) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    ctx.lineWidth = 1; ctx.strokeStyle = rgba(.22); ctx.stroke();
    const f = (t * .35 * Math.min(speed, 2.5) + i * .37) % 1;   // data pulse running outward
    ctx.fillStyle = rgba(.9); ctx.fillRect(x0 + (x1 - x0) * f - 1.5, y0 + (y1 - y0) * f - 1.5, 3, 3);
  }

  function nodes() {
    const drift = spin * .06 - Math.PI / 2, placed = {};
    const at = (a, k) => [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
    const edge = (x, y) => { const d = Math.hypot(x - cx, y - cy) || 1; return [cx + (x - cx) / d * R * 1.95, cy + (y - cy) / d * R * 1.95]; };
    projects.forEach((p, i) => {
      const a = drift + (i + .5) / projects.length * TAU, [x, y] = at(a, .8);
      placed[p.name] = { a, x, y, kids: 0, total: agents.filter(g => g.project === p.name).length };
      link(...edge(x, y), x, y, i);
      ctx.beginPath(); ctx.arc(x, y, 5 * ns, 0, TAU); ctx.fillStyle = rgba(.9); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, (10 + 2 * Math.sin(t * 2 + i)) * ns, 0, TAU); ctx.lineWidth = 1; ctx.strokeStyle = rgba(.5); ctx.stroke();
      label(p.name, x, y + 26 * ns, 10 * ns, .8);
      if (ns > 1 && p.purpose) label(p.purpose, x, y + 35 * ns, 6.5 * ns, .45);
    });
    let loose = 0;
    const strays = agents.filter(g => !placed[g.project]).length, slots = Math.max(projects.length, strays, 1);
    agents.forEach((g, i) => {
      const home = placed[g.project];
      let a, from;
      if (home) { a = home.a + (home.kids++ - (home.total - 1) / 2) * .3; from = [home.x, home.y]; }
      else { a = drift + Math.floor(loose++ * slots / strays) / slots * TAU; }   // in a gap between projects
      const [x, y] = at(a, 1.06);
      link(...(from || edge(x, y)), x, y, i + 5);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(x + Math.cos(k * TAU / 6 + spin) * 9 * ns, y + Math.sin(k * TAU / 6 + spin) * 9 * ns);
      ctx.closePath(); ctx.fillStyle = rgba(.22); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = rgba(1); ctx.stroke();
      label(g.name, x, y + 24 * ns, 10 * ns, .95);
      if (ns > 1 && g.purpose) label(g.purpose, x, y + 33 * ns, 6.5 * ns, .5);
    });
  }

  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; t += dt;
    const target = theme.colors[state];
    for (let i = 0; i < 3; i++) col[i] += (target[i] - col[i]) * Math.min(1, dt * 5);
    speed += (SPEED[state] - speed) * Math.min(1, dt * 3);
    if (!reduced) { spin += dt * .5 * speed * theme.spin; mt += dt; }
    sample(dt);
    movePointer(dt, now);
    g.ctx = ctx; g.cv = cv; g.dpr = dpr; g.W = W; g.H = H; g.cx = cx; g.cy = cy; g.R = R; g.mt = mt; g.energy = energy; g.rgba = rgba;
    background(); drawParticles(dt); pointerGlow(); if (view !== 'left') nodes(); rings(); waveform(); core();
    if (theme.post) theme.post(g);
    requestAnimationFrame(frame);
  }

  const snap = () => { if (t < .2 && theme) theme.colors[state].forEach((v, i) => { col[i] = v; }); };   // no fade-in on the first frames

  window.Orb = {
    init(canvas, preset) {
      cv = canvas; ctx = cv.getContext('2d'); theme = preset;
      resize(); addEventListener('resize', resize);
      seedParticles(); snap(); watchPointer();
      requestAnimationFrame(frame);
    },
    setTheme(preset) { theme = preset; snap(); },
    setState(s) { if (SPEED[s]) { state = s; snap(); } },
    setAlert(on) { alert = !!on; },
    setView(v) { view = v; if (cv) resize(); },
    setStage(box) { stage = box; if (cv) resize(); },   // { x, y, w, h }: where the orb lives when a terminal fills the middle
    setNodes(p, a) { projects = (p || []).slice(0, 8); agents = (a || []).slice(0, 12); },
    setAnalyser(node) { analyser = node; freq = node ? new Uint8Array(node.frequencyBinCount) : null; },
    setVoice(node) { voice = node; voiceFreq = node ? new Uint8Array(node.frequencyBinCount) : null; },
    levels() { return Array.from(levels, v => Math.round(v * 255)); },
    setLevels(list) { external = list; externalAt = performance.now(); },
    setPointer(x, y) { ptr.x = ptr.tx = x; ptr.y = ptr.ty = y; ptr.hold = ptr.seen = true; for (let i = 0; i < TRAIL; i++) { ptr.trail[i * 2] = x - (TRAIL - i) * 9; ptr.trail[i * 2 + 1] = y + Math.sin(i * .7) * 14; } ptr.head = TRAIL - 1; },   // ?demo_pointer=x,y
  };
})();
