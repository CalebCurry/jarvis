// Jarvis HUD: state panels, themes, the spoken reply, and the glue around the
// terminal panel (term.js), which is the real Jarvis session.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const TOKEN = params.get('t') || '', DEMO = params.get('demo');
  const VIEW = ['core', 'left', 'right', 'side'].includes(params.get('view')) ? params.get('view') : 'all';
  const SIDE = VIEW !== 'all' && VIEW !== 'core';   // a side view only renders what the core window sends
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const synth = window.speechSynthesis;
  const STATUS = { idle: 'STANDING BY', listening: 'LISTENING', thinking: 'THINKING', speaking: 'SPEAKING' };
  const BOOT = [
    'JARVIS BIOS v42.0 // localhost only, obviously',
    'Spinning up delegation core ............ OK',
    'Calibrating sarcasm matrix ............. OK',
    'Polishing holographic rings ............ OK',
    'Counting your projects ................. OK',
    'Waking connected agents ................ OK',
    'Hiding the unfinished to-do list ....... FAILED',
    'Attaching to the live session .......... OK',
  ];

  let theme = 'core', themeHold = 0, voiceHold = 0, themeSaved = null;   // themeSaved: set while the theme list previews
  let muted = localStorage.getItem('jarvis.mute') === 'on';   // this page only; me/voice-on stays as it is
  let data = null, mode = 'idle', engaged = false, linkLost = false, nodesKey = '';
  let voice = null, audio = null, playing = null, serverTts = null, speakRun = 0, talking = false, micStream = null;
  let asking = false, lastKey = 0, thinkingSince = 0, replySeen;   // for the orb's state

  // ---------- helpers ----------
  async function api(path, body) {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: Object.assign({ 'X-Jarvis-Token': TOKEN }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json;
  }

  const hint = text => { $('hint').textContent = text; };
  const defaultHint = () => hint('Your Jarvis session · type, paste or dictate below, or use the terminal · X stops speech · V voice · Ctrl+Shift+S spans screens · Option+T theme'
);

  // ---------- themes ----------
  function paint() {   // the accent colour follows the theme and what Jarvis is doing
    const preset = Themes.get(theme), c = preset.colors[mode].join(','), root = document.documentElement.style;
    root.setProperty('--c', `rgb(${c})`); root.setProperty('--c-dim', `rgba(${c},.55)`); root.setProperty('--c-faint', `rgba(${c},.16)`);
    if (!SIDE) Term.setTheme(preset.css['--text'], preset.colors.idle.join(','));
  }

  function applyTheme(name, instant) {
    if (!Themes.list.includes(name) || name === theme) return;
    theme = name;
    const swap = () => {
      const preset = Themes.get(theme);
      for (const [key, value] of Object.entries(preset.css)) document.documentElement.style.setProperty(key, value);
      document.body.dataset.theme = theme; Orb.setTheme(preset); paint();
      $('theme').textContent = `THEME · ${theme.toUpperCase()}`;
      $('fade').classList.remove('on');
    };
    if (instant || reduced || DEMO) return swap();
    $('fade').classList.add('on'); setTimeout(swap, 400);   // dip to black, swap, come back
  }

  function chooseTheme(name, instant) {
    applyTheme(name, instant);
    themeHold = Date.now() + 4000;   // don't let a poll that was already in flight undo it
    Span.post({ type: 'theme', theme });
    hint(`Theme: ${theme} · ${Themes.get(theme).vibe}`);
    api('/api/theme', { theme }).catch(e => hint(`Theme not saved: ${e.message}`));
  }

  const nextTheme = () => chooseTheme(Themes.list[(Themes.list.indexOf(theme) + 1) % Themes.list.length]);

  // The theme list: hovering one previews it live, moving off puts the saved one back, a click keeps it.
  function themeList(open) {
    const box = $('themelist');
    if (open === !box.hidden) return;
    if (!open) { if (themeSaved) applyTheme(themeSaved, true); themeSaved = null; }
    else {
      themeSaved = theme; box.textContent = '';
      for (const name of Themes.list) {
        const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'option');
        b.textContent = name; b.classList.toggle('on', name === theme);
        b.append(Object.assign(document.createElement('small'), { textContent: Themes.get(name).vibe }));
        b.addEventListener('mouseenter', () => applyTheme(name, true));
        b.addEventListener('focus', () => applyTheme(name, true));
        b.addEventListener('click', e => { e.stopPropagation(); themeSaved = null; themeList(false); chooseTheme(name, true); Term.focus(); });
        box.append(b);
      }
    }
    box.hidden = !open; $('theme').classList.toggle('on', open); $('theme').setAttribute('aria-expanded', String(open));
  }

  function setMode(next) {
    if (next === mode) return;
    mode = next; paint();
    if (next === 'thinking') thinkingSince = Date.now();
    document.body.dataset.mode = next;
    $('status').textContent = STATUS[next];
    Orb.setState(next);
    if (!SIDE) Span.post({ type: 'mode', mode: next });
  }

  // "[App] Fix it" -> tag + text, built with DOM nodes (never innerHTML)
  function itemInto(el, text) {
    el.textContent = '';
    const m = /^\[([^\]]+)\]\s*(.*)$/.exec(text);
    if (m) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = m[1]; el.append(tag); }
    el.append(m ? m[2] : text);
  }

  function fill(id, items, empty) {
    const ul = $(id); ul.textContent = '';
    for (const text of items.length ? items : [empty]) {
      const li = document.createElement('li');
      if (items.length) itemInto(li, text); else { li.className = 'empty'; li.textContent = text; }
      ul.append(li);
    }
  }

  function ago(seconds) {
    if (seconds < 90) return 'just now';
    if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
    if (seconds < 172800) return `${Math.round(seconds / 3600)} h ago`;
    return `${Math.round(seconds / 86400)} days ago`;
  }

  // ---------- state ----------
  function showVoice() {
    if (!data) return;
    $('voice').textContent = data.voice ? 'VOICE ON' : 'VOICE OFF'; $('voice').classList.toggle('on', !!data.voice);
    $('speed').value = data.voice_speed; $('speedval').textContent = `${Number(data.voice_speed).toFixed(2)}x`;
  }

  // ---------- overlay: me/overlay.html stays loaded (hidden); touching me/overlay-show plays it ----------
  let overlayLoaded = null, overlayShown, overlayOpenUntil = 0;
  function overlayFrame() { return document.getElementById('overlay'); }
  function loadOverlay(stamp) {
    const old = overlayFrame(); if (old) old.remove();
    overlayLoaded = stamp; if (!stamp) return;
    const f = document.createElement('iframe');
    f.id = 'overlay'; f.src = `/overlay?t=${encodeURIComponent(TOKEN)}&v=${stamp}`;
    f.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:99999;background:#000;visibility:hidden';
    f.addEventListener('load', () => { f.dataset.ready = '1'; if (f.dataset.play) showOverlay(); });
    document.body.appendChild(f);
  }
  function showOverlay() {
    const f = overlayFrame(); if (!f) return;
    f.style.visibility = 'visible'; overlayOpenUntil = Date.now() + 60000;
    if (!f.dataset.ready) { f.dataset.play = '1'; return; }   // starts as soon as it has loaded
    try { f.contentWindow.postMessage('jarvis-overlay-start', location.origin); f.contentWindow.focus(); } catch (e) {}
  }
  function hideOverlay() {
    if (!overlayFrame() || overlayFrame().style.visibility !== 'visible') return;
    overlayOpenUntil = Date.now() + 3000; loadOverlay(overlayLoaded);   // reload: ready to play again
  }
  // One cheap check four times a second: a new reply, new conversation text or an overlay
  // shows up at once instead of waiting for the slower full refresh.
  let tickReply, tickLog, ticking = false;
  async function tick() {
    if (SIDE || ticking) return;
    ticking = true;
    try {
      const o = await api('/api/tick');
      if (o.overlay !== overlayLoaded) loadOverlay(o.overlay);
      if (overlayShown !== undefined && o.overlay_show && o.overlay_show !== overlayShown) showOverlay();
      overlayShown = o.overlay_show || null;
      if (tickLog !== undefined && o.log !== tickLog) Term.poke();
      tickLog = o.log;
      if (tickReply !== undefined && o.reply !== tickReply) refresh();
      tickReply = o.reply;
    } catch (e) { /* server gone: the slow refresh reports it */ }
    ticking = false;
  }
  setInterval(tick, 250); tick();
  window.Jarvis = { showOverlay };   // for a personal me/hud.js
  addEventListener('message', e => { if (e.origin === location.origin && e.data === 'jarvis-overlay-close') hideOverlay(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') hideOverlay(); });

  function render() {
    if (data && data.theme && Date.now() > themeHold && !themeSaved) applyTheme(data.theme);
    $('private').textContent = data && data.private ? 'HIDDEN · ON' : 'HIDDEN · OFF'; $('private').classList.toggle('on', !!(data && data.private));
    if (!SIDE && data) {
      Term.update(data);
      const id = data.reply && data.reply.id;
      if (replySeen !== undefined && id && id !== replySeen) onReply(data.reply.text);   // a reply in the terminal
      if (replySeen === undefined || id) replySeen = id || null;
    }
    if (Date.now() > voiceHold) showVoice();
    const s = (data && data.sections) || {};
    const fire = s.on_fire || [], wait = s.waiting_on_you || [], next = s.next || [];
    fill('l-fire', fire, 'Nothing is on fire. Suspicious.');
    fill('l-wait', wait, 'Nobody is waiting on you.');
    fill('l-run', s.running || [], 'Nothing running.');
    fill('l-focus', s.focus_today || [], 'No focus set.');
    fill('l-queue', next.slice(1), 'Queue is empty.');
    if (next[0]) itemInto($('next'), next[0]); else $('next').textContent = 'Nothing queued. Take a walk.';
    $('n-fire').textContent = fire.length ? `${fire.length} ALERT${fire.length > 1 ? 'S' : ''}` : 'ALL CLEAR';
    $('n-wait').textContent = wait.length || '';
    $('p-fire').classList.toggle('hot', fire.length > 0);
    Orb.setAlert(fire.length > 0);
    $('updated').textContent = data && data.age_seconds != null ? `STATE ${ago(data.age_seconds).toUpperCase()}` : '';

    const key = JSON.stringify([data && data.projects, data && data.agents]);
    if (key !== nodesKey) { nodesKey = key; Orb.setNodes(data && data.projects, data && data.agents); }

    const banner = $('banner');
    let text = '';
    if (linkLost) text = 'Link to server lost · run jarvis again';
    else if (!data) text = '';
    else if (data.missing) text = 'No state page yet · Jarvis will offer to set up';
    else if (data.stale) text = `State is stale · updated ${ago(data.age_seconds)}`;
    banner.textContent = text; banner.hidden = !text;
    banner.classList.toggle('bad', linkLost);
  }

  async function refresh() {
    const before = data && data.permission_mode;
    try { data = await api('/api/state'); linkLost = false; } catch (e) { linkLost = true; }
    render();
    if (!SIDE && data) Span.post({ type: 'state', data });
    if (data && data.permission_mode !== before) defaultHint();
  }

  // ---------- voice out ----------
  // A finished reply arrives from the session's Stop hook. It is synthesised by the server
  // (/api/speak) and played through an AnalyserNode so the orb follows the real voice.
  function audioContext() {
    if (!audio) { const Ctx = window.AudioContext || window.webkitAudioContext; if (Ctx) audio = new Ctx(); }
    if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
    return audio;
  }

  function pickVoice() {
    const all = synth ? synth.getVoices() : [];
    voice = all.find(v => /en.GB/.test(v.lang) && v.localService) || all.find(v => /en.GB/.test(v.lang))
      || all.find(v => /^en/.test(v.lang)) || null;
  }

  const forSpeech = text => text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]/g, '$1:')
    .replace(/```[\s\S]*?```/g, ' code block. ').replace(/https?:\/\/\S+/g, 'a link').replace(/[*_`#>|]/g, '');

  async function serverVoice(text) {
    const ctx = audioContext();
    if (!ctx || serverTts === false) throw new Error('no server voice');
    const res = await fetch('/api/speak', {
      method: 'POST', headers: { 'X-Jarvis-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
    });
    if (res.status === 501) serverTts = false;   // no TTS on this machine: stop asking
    if (!res.ok) throw new Error(`speak ${res.status}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }

  function playBuffer(buffer, done) {
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512; analyser.smoothingTimeConstant = .6;
    playing = audio.createBufferSource();
    playing.buffer = buffer; playing.connect(analyser); analyser.connect(audio.destination);
    playing.onended = () => { Orb.setVoice(null); done(); };
    Orb.setVoice(analyser);
    playing.start();
  }

  function browserVoice(spoken, done) {
    const parts = (spoken.match(/[^.!?\n]+[.!?]*/g) || [spoken]).map(p => p.trim()).filter(Boolean);
    let left = parts.length;   // sentence-sized utterances: Chrome cuts long ones off
    for (const part of parts) {
      const u = new SpeechSynthesisUtterance(part);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-GB';
      u.rate = (data && data.voice_speed) || 1;
      u.onend = u.onerror = () => { if (--left <= 0) done(); };
      synth.speak(u);
    }
  }

  async function speak(text) {
    hush();
    const run = ++speakRun;
    const done = () => { if (run === speakRun) { talking = false; settle(); } };
    let spoken = forSpeech(text).trim();
    if (spoken.length > 900) spoken = spoken.slice(0, 900).replace(/\s\S*$/, '') + '. The rest is on screen.';
    if (!spoken) return;
    // The first sentence is made and played on its own, so the voice starts at once;
    // the rest is made while it plays.
    const cut = spoken.search(/[.!?](\s|$)/);
    const first = cut > 0 && cut < spoken.length - 2 ? spoken.slice(0, cut + 1) : spoken;
    const rest = spoken.slice(first.length).trim();
    let buffer = null;
    try { buffer = await serverVoice(first); } catch (e) { /* fall back below */ }
    if (run !== speakRun) return;   // hushed or replaced while the audio was being made
    talking = true; settle();
    if (!buffer) {
      if (synth) browserVoice(spoken, done);
      else setTimeout(done, Math.min(9000, 900 + spoken.length * 45));
      return;
    }
    const next = rest ? serverVoice(rest).catch(() => null) : Promise.resolve(null);
    playBuffer(buffer, async () => {
      const more = await next;
      if (run !== speakRun) return;
      if (more) playBuffer(more, done); else done();
    });
  }

  function hush() {
    speakRun++; talking = false;
    if (playing) { playing.onended = null; try { playing.stop(); } catch (e) { /* already stopped */ } playing = null; Orb.setVoice(null); }
    if (synth) synth.cancel();
  }

  function onReply(text) {
    $('reply').textContent = text.replace(/\*\*|__|`|^#+\s*/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    Span.post({ type: 'reply', reply: $('reply').textContent });
    if (data && data.voice && !muted && Date.now() > overlayOpenUntil) speak(text); else settle();   // an overlay brings its own sound
  }

  async function setVoice(change) {
    voiceHold = Date.now() + 4000;
    try { Object.assign(data || (data = {}), await api('/api/voice', change)); showVoice(); }
    catch (e) { hint(`Voice setting not saved: ${e.message}`); }
    if (data && !data.voice) hush();
    settle();
  }

  function mute(on) {   // silences this page now without touching the voice setting
    muted = on; localStorage.setItem('jarvis.mute', on ? 'on' : 'off');
    $('mute').textContent = on ? 'MUTED' : 'MUTE'; $('mute').classList.toggle('on', on);
    if (on) hush();
    settle();
  }

  async function setPrivate(on) {   // hidden mode: writes me/private, which the agent reads too
    try { await api('/api/private', { on }); } catch (e) { hint(`Hidden mode not saved: ${e.message}`); }
    await refresh(); inventory();
  }

  // ---------- what the orb shows ----------
  // Speaking while audio plays; thinking while the session keeps printing (its spinner and
  // tool output) without you typing; listening while you type or dictate.
  function settle() {
    const now = Date.now();
    setMode(talking ? 'speaking' : asking ? 'thinking' : now - lastKey < 1500 ? 'listening' : 'idle');
    if (mode === 'thinking') {
      const sec = Math.floor((now - thinkingSince) / 1000);
      $('status').textContent = sec >= 3 ? `THINKING ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : 'THINKING';
    }
  }

  function startTerminal() {
    Term.init($('xterm'), {
      busy: on => { asking = on; if (on && talking) hush(); settle(); },
      typing: () => { lastKey = Date.now(); if (talking) hush(); settle(); },
    });
    setInterval(settle, 250);
    setInterval(() => { if (mode !== 'idle') Span.post({ type: 'levels', levels: Orb.levels() }); }, 33);
  }

  function layout() {   // the orb lives in the band between the header and the terminal
    if (SIDE) return;
    const box = $('terminal').getBoundingClientRect();
    Orb.setStage({ x: box.left, y: 78, w: box.width, h: Math.max(60, box.top - 78) });
    Term.fit();
  }

  // ---------- microphone visuals ----------
  async function micVisuals(on) {
    if (!on) {
      if (micStream) micStream.getTracks().forEach(tr => tr.stop());
      micStream = null; Orb.setAnalyser(null);
    } else if (!micStream && navigator.mediaDevices) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const ctx = audioContext(), analyser = ctx.createAnalyser();
        analyser.fftSize = 512; analyser.smoothingTimeConstant = .72;
        ctx.createMediaStreamSource(micStream).connect(analyser);
        Orb.setAnalyser(analyser);
      } catch (e) { hint('Microphone unavailable for visuals'); }
    }
    $('vis').classList.toggle('on', !!micStream);
  }

  // ---------- several screens ----------
  async function spanScreens() {
    hint(await Span.span()); Term.focus();
  }

  function onSpanChange(spanning) {   // with side views open this window shows only the core
    const view = spanning ? 'core' : VIEW;
    document.body.dataset.view = view; Orb.setView(view); layout();
    $('span').classList.toggle('on', spanning);
    if (!spanning) defaultHint();
  }

  function sync() {
    if (!SIDE) {
      Span.guard(onSpanChange);
      Span.listen(msg => {   // a side view just opened: bring it up to date
        if (msg.type !== 'hello') return;
        Span.post({ type: 'mode', mode }); Span.post({ type: 'theme', theme });
        if (data) Span.post({ type: 'state', data });
        Span.post({ type: 'reply', reply: $('reply').textContent });
      });
      return;
    }
    Span.listen(msg => {
      if (msg.type === 'mode') setMode(msg.mode);
      else if (msg.type === 'levels') Orb.setLevels(msg.levels);
      else if (msg.type === 'theme') { themeHold = Date.now() + 4000; applyTheme(msg.theme); }
      else if (msg.type === 'state') { data = msg.data; linkLost = false; render(); }
      else if (msg.type === 'reply') $('reply').textContent = msg.reply;
      else if (msg.type === 'close') window.close();
    });
    Span.post({ type: 'hello' });
    $('engage').textContent = '▷ CLICK TO GO FULL SCREEN';
    const fitted = () => document.body.classList.toggle('engaged', !!document.fullscreenElement || !!DEMO);
    document.addEventListener('fullscreenchange', () => { engaged = !!document.fullscreenElement; fitted(); });
    addEventListener('pointerdown', engage); addEventListener('keydown', engage);
  }

  // ---------- engage, boot, chrome ----------
  const fullscreen = () => { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {}); };

  function engage() {   // browsers want a click or key before full screen and sound
    if (engaged) return;
    engaged = true; document.body.classList.add('engaged');
    fullscreen();
    if (!SIDE) { audioContext(); Term.focus(); }
  }

  function boot() {
    const el = $('boot'), log = $('bootlog');
    const finish = () => { el.classList.add('online'); setTimeout(() => el.classList.add('done'), reduced ? 0 : 1100); };
    if (reduced || DEMO) { el.hidden = true; return; }
    BOOT.forEach((line, i) => setTimeout(() => { log.textContent += line + '\n'; if (i === BOOT.length - 1) setTimeout(finish, 280); }, 160 + i * 210));
  }

  function clock() {
    const now = new Date();
    $('time').textContent = now.toLocaleTimeString([], { hour12: false });
    $('date').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }

  // ---------- diagnostics and the drawer: real numbers, real files ----------
  let inv = null, openId = '';
  const big = n => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : String(n || 0);
  const span = s => s == null ? '--' : s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(1)}h`;

  function diagnostics() {
    const m = (inv && inv.metrics) || {}, c = (inv && inv.counts) || {}, box = $('diag');
    const rows = [
      ['Tokens in / out', m.tracked ? `${big(m.tokens_in)} / ${big(m.tokens_out)}` : 'no transcript yet'],
      ['Cache read', big(m.cache_read)], ['Context now', big(m.context)],
      ['Turns · tools · helpers', `${m.turns || 0} · ${m.tool_calls || 0} · ${m.helpers || 0}`],
      ['Uptime · last reply', `${span(m.uptime)} · ${span(m.reply_age)}`],
      ['Projects · agents', `${c.projects || 0} · ${c.agents || 0}`],
      ['Skills J / user / proj', `${c.skills_jarvis || 0} / ${c.skills_user || 0} / ${c.skills_project || 0}`],
      ['Memories · playbooks', `${c.memories || 0} · ${c.playbooks || 0}`],
      ['Voice', `${m.voice_backend || '--'}`.replace(/\s*\(.*/, '') + (data ? ` ${Number(data.voice_speed).toFixed(2)}x` : '')],
    ];
    box.textContent = '';
    for (const [name, value] of rows) {
      const row = document.createElement('div'); row.className = 'row read';
      row.append(Object.assign(document.createElement('span'), { textContent: name.toUpperCase() }), Object.assign(document.createElement('span'), { textContent: value }));
      box.append(row);
    }
  }

  function listItems() {
    const box = $('items'), q = $('find').value.trim().toLowerCase();
    box.textContent = '';
    for (const group of (inv && inv.groups) || []) {
      const items = inv.items.filter(it => it.group === group.key && (!q || `${it.title} ${it.sub} ${it.tag} ${group.label}`.toLowerCase().includes(q)));
      if (!items.length) continue;
      const head = document.createElement('h4'); head.textContent = group.label;
      head.append(Object.assign(document.createElement('span'), { textContent: items.length })); box.append(head);
      for (const it of items) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = it.title; b.classList.toggle('on', it.id === openId);
        if (it.tag) b.append(Object.assign(document.createElement('em'), { textContent: it.tag }));
        if (it.sub) b.append(Object.assign(document.createElement('small'), { textContent: it.sub }));
        b.addEventListener('click', e => { e.stopPropagation(); showItem(it.id); });
        box.append(b);
      }
    }
  }

  async function showItem(id) {   // file text only ever goes in through textContent
    openId = id; listItems();
    let it; try { it = await api(`/api/item?id=${encodeURIComponent(id)}`); } catch (e) { it = { title: id, body: `Could not load: ${e.message}` }; }
    $('viewtitle').textContent = it.title || id;
    const meta = $('viewmeta'); meta.textContent = '';
    for (const [k, v] of [...(it.fields || []), ...(it.meta || []), ...(it.file ? [['file', it.file]] : [])]) {
      const line = document.createElement('div'); line.append(Object.assign(document.createElement('b'), { textContent: k }), v); meta.append(line);
    }
    $('viewbody').textContent = (it.body || '') + (it.truncated ? '\n\n[... cut here; open the file for the rest]' : '');
    $('view').hidden = false; $('view').scrollTop = 0;
  }

  async function inventory() {
    try { inv = await api('/api/inventory'); } catch (e) { return; }
    diagnostics(); if (!$('drawer').hidden) listItems();
    if (!SIDE) Span.post({ type: 'inventory', inv });
  }

  function browse(on) {
    $('drawer').hidden = !on; $('browse').classList.toggle('on', on);
    if (on) { listItems(); $('find').focus(); } else { $('view').hidden = true; openId = ''; Term.focus(); }
  }

  function wire() {
    if (SIDE) return;
    // Keys belong to the terminal: it keeps focus, so a dictation device's text lands in the session.
    addEventListener('pointerdown', engage);
    addEventListener('click', e => { if (!e.target.closest('input, #drawer') && !Term.inside(e.target)) Term.focus(); });
    addEventListener('focus', () => Term.focus());
    addEventListener('resize', layout);
    document.addEventListener('fullscreenchange', () => setTimeout(layout, 120));
    addEventListener('keydown', e => {   // capture phase: our two hotkeys never reach the session
      engage();
      const span = e.ctrlKey && e.shiftKey && e.code === 'KeyS', next = e.altKey && e.code === 'KeyT' && !e.metaKey && !e.ctrlKey;
      if (e.key === 'Escape' && !$('drawer').hidden && e.target.closest('#drawer')) { e.preventDefault(); e.stopPropagation(); return browse(false); }
      if (e.key === 'Escape' && !$('themelist').hidden) { e.preventDefault(); e.stopPropagation(); return themeList(false); }
      // X stops the voice, V flips VOICE: plain key presses only, never while text is being typed
      // (the talk box keeps focus, so an empty talk box still counts as not typing).
      const field = e.target.closest('input, textarea, [contenteditable]');
      const free = !field || (field.closest('#say') && !field.value);
      if (free && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat && (e.code === 'KeyX' || e.code === 'KeyV')) {
        e.preventDefault(); e.stopPropagation();
        if (e.code === 'KeyX') { hush(); settle(); hint('Voice stopped'); } else $('voice').click();
        return;
      }
      if (!span && !next) { if (!e.target.closest('input')) Term.focus(); return; }
      e.preventDefault(); e.stopPropagation();
      if (span) spanScreens(); else nextTheme();
    }, true);

    $('voice').addEventListener('click', () => { audioContext(); setVoice({ on: !(data && data.voice) }); });
    $('speed').addEventListener('input', e => { $('speedval').textContent = `${Number(e.target.value).toFixed(2)}x`; voiceHold = Date.now() + 4000; });
    $('speed').addEventListener('change', e => { setVoice({ speed: Number(e.target.value) }); Term.focus(); });
    $('browse').addEventListener('click', () => browse($('drawer').hidden));
    $('find').addEventListener('input', listItems);
    $('viewclose').addEventListener('click', () => { $('view').hidden = true; openId = ''; listItems(); });
    $('vis').addEventListener('click', () => micVisuals(!micStream));
    $('span').addEventListener('click', spanScreens);
    $('theme').addEventListener('click', e => { e.stopPropagation(); themeList($('themelist').hidden); });
    $('themelist').addEventListener('mouseleave', () => { if (themeSaved) applyTheme(themeSaved, true); });
    addEventListener('click', e => { if (!e.target.closest('.pick')) themeList(false); });
    $('mute').addEventListener('click', () => mute(!muted));
    $('private').addEventListener('click', () => setPrivate(!(data && data.private)));
    $('full').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else fullscreen(); });
  }

  document.body.dataset.view = VIEW;
  Orb.init($('orb'), Themes.get(theme)); Orb.setView(VIEW);
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
  if (!SIDE) { startTerminal(); layout(); }
  paint(); wire(); sync(); boot(); defaultHint(); if (!SIDE) mute(muted);
  clock(); setInterval(clock, 1000);
  diagnostics(); if (SIDE) Span.listen(msg => { if (msg.type === 'inventory') { inv = msg.inv; diagnostics(); } }); else { inventory(); setInterval(inventory, 5000); }
  if (params.get('demo_open')) setTimeout(() => { browse(true); showItem(params.get('demo_open')); }, 600);   // for screenshots
  refresh(); setInterval(refresh, 5000);

  if (params.get('demo_pointer')) Orb.setPointer(...params.get('demo_pointer').split(',').map(Number));   // for screenshots
  if (STATUS[DEMO]) {   // ?demo=idle|thinking|speaking|listening: freeze a state for screenshots
    document.body.classList.add('engaged', 'still');
    if (SIDE) setMode(DEMO); else { talking = DEMO === 'speaking'; asking = DEMO === 'thinking'; lastKey = DEMO === 'listening' ? 4e12 : 0; settle(); }
    $('reply').textContent = DEMO === 'speaking' ? 'Review the signup fix. It is the only thing between you and lunch.' : '';
  }
})();
