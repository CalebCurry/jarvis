// The conversation panel: your Jarvis conversation as text, plus a box to talk to it.
// Messages go to the server (/api/ask), which runs them through Claude Code on the shared
// conversation; the log is read from that conversation's transcript, so turns taken in a
// terminal (`jarvis`) show up here too. Exposes window.Term.
window.Term = (() => {
  'use strict';
  const token = new URLSearchParams(location.search).get('t') || '';
  let on = {}, logEl, input, sendBtn, stopBtn, newBtn, statusEl;
  let asking = false, terminal = false, lastSig = '', pending = '';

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
    who.textContent = role === 'user' ? 'YOU' : role === 'assistant' ? 'JARVIS' : role === 'note' ? '' : '·';
    const body = document.createElement('span');
    body.textContent = role === 'assistant' ? text.replace(/\*\*|__|`/g, '') : text;
    el.append(who, body);
    return el;
  }

  async function refresh() {
    let log;
    try { ({ log } = await call('/api/log')); } catch (e) { return; }
    const sig = `${log.length}:${log.length ? log[log.length - 1].text.length : 0}:${pending}:${asking}`;
    if (sig === lastSig) return;
    lastSig = sig;
    const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 60;
    const rows = log.map(m => row(m.role, m.text));
    // Show the message being worked on until the transcript has it.
    if (pending && !(log.length && log.some(m => m.role === 'user' && m.text.trim() === pending.trim()))) rows.push(row('user', pending));
    if (asking) rows.push(row('note', 'Jarvis is working…'));
    if (!rows.length) rows.push(row('note', 'No conversation yet. Say something below, or run jarvis in a terminal.'));
    logEl.replaceChildren(...rows);
    if (atBottom || asking) logEl.scrollTop = logEl.scrollHeight;
  }

  function paint() {
    input.disabled = terminal;
    sendBtn.hidden = asking; stopBtn.hidden = !asking;
    sendBtn.disabled = terminal; newBtn.disabled = asking || terminal;
    input.placeholder = terminal
      ? 'Jarvis is open in your terminal: type there (this log follows along). Quit it there to talk here.'
      : asking ? 'Jarvis is working… you can type your next message' : 'Talk to Jarvis… (Enter sends, Shift+Enter for a new line)';
    statusEl.textContent = terminal ? 'OPEN IN TERMINAL' : asking ? 'WORKING' : '';
  }

  async function submit() {
    const text = input.value.trim();
    if (!text || asking || terminal) return;
    asking = true; pending = text; input.value = '';
    paint(); refresh(); on.busy(true);
    try {
      const out = await call('/api/ask', { text });
      on.reply(out.reply);
    } catch (e) {
      logEl.append(row('note', `Not sent: ${e.message}`));
      if (!input.value) input.value = text;
    } finally {
      asking = false; pending = ''; lastSig = '';
      paint(); on.busy(false); refresh();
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
    const button = (label, title, fn) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title;
      b.addEventListener('click', fn); return b;
    };
    sendBtn = button('SEND', 'Send (Enter)', submit);
    stopBtn = button('STOP', 'Stop the message Jarvis is working on', () => call('/api/cancel', {}).catch(() => {}));
    newBtn = button('NEW', 'Start a fresh conversation', async () => {
      try { await call('/api/new', {}); lastSig = ''; refresh(); } catch (e) { logEl.append(row('note', e.message)); }
    });
    statusEl = document.createElement('small'); statusEl.id = 'saystatus';
    const side = document.createElement('div'); side.className = 'saybuttons';
    side.append(sendBtn, stopBtn, newBtn, statusEl);
    bar.append(input, side);
    el.append(logEl, bar);
    paint(); refresh();
    setInterval(refresh, 1500);
  }

  // Called with each /api/state poll.
  function update(data) {
    if (!data || !input) return;
    const was = terminal;
    terminal = !!data.terminal;
    if (terminal !== was) { lastSig = ''; paint(); refresh(); }
  }

  return { init, update, setTheme: () => {}, fit: () => {}, focus: () => input && !input.disabled && input.focus(),
           inside: target => !!(logEl && (logEl.contains(target) || target.closest('#say'))) };
})();
