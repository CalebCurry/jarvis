// The conversation panel: the Jarvis session as text, plus a box that types into it.
// The box goes to the server (/api/ask), which types it into the Claude Code session in
// your terminal, exactly as if you had typed it there. The log is that session's
// transcript, so it shows what you type in either place. Exposes window.Term.
//
// AUTO-SEND: text that arrives in one go (a paste, or a dictation device "typing" it)
// is sent by itself a moment later. Normal typing waits for Enter.
window.Term = (() => {
  'use strict';
  const token = new URLSearchParams(location.search).get('t') || '';
  let on = {}, logEl, input, sendBtn, stopBtn, autoBtn, statusEl;
  let running = true, working = false, workingSince = 0, replyAt = null, lastSig = '', pending = '';
  let local = [], logLen = 0;   // rows the page adds itself (Term.addLocal), kept where they happened
  let auto = localStorage.getItem('jarvis.autosend') !== 'off', autoTimer = null, burst = [];

  async function call(path, body) {
    const res = await fetch(`${path}?t=${encodeURIComponent(token)}`, body === undefined ? { cache: 'no-store' } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    return out;
  }

  function row(role, text) {
    const el = document.createElement('div');
    el.className = 'msg ' + role;
    const who = document.createElement('b');
    who.textContent = role === 'user' ? 'YOU' : role === 'assistant' ? 'JARVIS' : '·';
    const body = document.createElement('span');
    body.textContent = role === 'assistant' ? text.replace(/\*\*|__|`/g, '') : text;
    el.append(who, body);
    return el;
  }

  let fetchSeq = 0;
  async function refresh() {
    let log;
    const mine = ++fetchSeq;
    try { ({ log } = await call('/api/log')); } catch (e) { return; }
    if (mine !== fetchSeq) return;   // a newer refresh is on its way
    const sig = `${local.length}:${log.length}:${log.length ? log[log.length - 1].text.length : 0}:${pending}:${working}:${running}`;
    if (sig === lastSig) return;
    lastSig = sig;
    const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 60;
    logLen = log.length;
    const rows = [];
    log.forEach((m, i) => {
      local.filter(l => l.at === i).forEach(l => rows.push(row(l.role, l.text)));
      rows.push(row(m.role, m.text));
    });
    local.filter(l => l.at >= log.length).forEach(l => rows.push(row(l.role, l.text)));
    if (pending && !log.some(m => m.role === 'user' && m.text.includes(pending.slice(0, 40)))) rows.push(row('user', pending));
    else pending = '';
    if (working) rows.push(row('note', 'Jarvis is working…'));
    if (!rows.length) rows.push(row('note', running ? 'Say something below, or type in your terminal.' : 'Jarvis is not running. Start it in a terminal with: jarvis'));
    logEl.replaceChildren(...rows);
    if (atBottom || working) logEl.scrollTop = logEl.scrollHeight;
  }

  function paint() {
    input.disabled = !running;
    stopBtn.disabled = !running; sendBtn.disabled = !running;
    autoBtn.textContent = auto ? 'AUTO ✓' : 'AUTO'; autoBtn.classList.toggle('on', auto);
    input.placeholder = !running ? 'Jarvis is not running. Start it in a terminal with: jarvis'
      : auto ? 'Talk to Jarvis… paste or dictate and it sends; or type and press Enter'
      : 'Talk to Jarvis… (Enter sends, Shift+Enter for a new line)';
    statusEl.textContent = !running ? 'OFFLINE' : working ? 'WORKING' : '';
  }

  function setWorking(value) {
    working = value; workingSince = value ? Date.now() : 0;
    on.busy(value); paint(); lastSig = ''; refresh();
  }

  async function submit() {
    clearTimeout(autoTimer); burst = [];
    const text = input.value.trim();
    if (!text || !running) return;
    if (api.intercept && api.intercept(text)) { input.value = ''; return; }   // handled by a personal me/hud.js
    input.value = ''; pending = text.startsWith('/') ? '' : text;   // slash commands stay out of the log
    try {
      await call('/api/ask', { text });
      setWorking(true);
    } catch (e) {
      pending = '';
      if (!input.value) input.value = text;
      logEl.append(row('note', `Not sent: ${e.message}`));
      logEl.scrollTop = logEl.scrollHeight;
    }
  }

  // Text that lands in one go (paste, dictation) sends itself after a short pause.
  function arrived(chars) {
    if (!auto) return;
    const now = Date.now();
    burst = burst.filter(b => now - b.t < 400); burst.push({ t: now, n: chars });
    const recent = burst.reduce((sum, b) => sum + b.n, 0);
    if (chars >= 4 || recent >= 12) {   // more than a person types in that time
      clearTimeout(autoTimer);
      autoTimer = setTimeout(submit, 900);
    } else if (autoTimer) {             // they kept typing by hand: let them finish
      clearTimeout(autoTimer); autoTimer = null;
    }
  }

  function init(el, handlers) {
    on = handlers;
    el.classList.add('convo');
    logEl = document.createElement('div'); logEl.id = 'log';
    const bar = document.createElement('div'); bar.id = 'say';
    input = document.createElement('textarea');
    input.rows = 2; input.spellcheck = true;
    input.addEventListener('keydown', e => {
      e.stopPropagation();   // typing here never triggers page shortcuts
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
      else on.typing();
    });
    input.addEventListener('input', e => {
      const n = e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop' ? 99 : (e.data || '').length;
      if (n) arrived(n);
    });
    const button = (label, title, fn) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title;
      b.addEventListener('click', fn); return b;
    };
    sendBtn = button('SEND', 'Send (Enter)', submit);
    stopBtn = button('STOP', 'Interrupt Jarvis (sends Esc to the session)', async () => {
      try { await call('/api/stop', {}); } catch (e) { /* not running */ }
      setWorking(false);
    });
    autoBtn = button('AUTO', 'Send pasted or dictated text by itself', () => {
      auto = !auto; localStorage.setItem('jarvis.autosend', auto ? 'on' : 'off'); paint(); input.focus();
    });
    statusEl = document.createElement('small'); statusEl.id = 'saystatus';
    const side = document.createElement('div'); side.className = 'saybuttons';
    side.append(sendBtn, stopBtn, autoBtn, statusEl);
    bar.append(input, side);
    el.append(logEl, bar);
    paint(); refresh();
    setInterval(refresh, 1200);
  }

  // Called with each /api/state poll.
  function update(data) {
    if (!data || !input) return;
    const id = data.reply && data.reply.id;
    if (replyAt === null) replyAt = id || 0;
    else if (id && id !== replyAt) { replyAt = id; if (working) setWorking(false); }   // the reply is in
    if (working && Date.now() - workingSince > 20 * 60 * 1000) setWorking(false);
    const was = running; running = data.running !== false;
    if (running !== was) { lastSig = ''; paint(); refresh(); }
  }

  function addLocal(role, text) { local.push({ role, text, at: logLen }); lastSig = ''; refresh(); }

  // intercept(text): set by a personal me/hud.js; return true to keep text from the session.
  const api = { init, update, addLocal, poke: () => refresh(), intercept: null, setTheme: () => {}, fit: () => {},
           focus: () => input && !input.disabled && input.focus(),
           inside: target => !!(logEl && (logEl.contains(target) || target.closest('#say'))) };
  return api;
})();
