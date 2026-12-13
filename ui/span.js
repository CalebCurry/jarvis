// Multi-screen support: one core window drives side views on the other screens.
// Windows talk over a BroadcastChannel; only the core plays audio and calls the server.
window.Span = (() => {
  'use strict';
  const token = new URLSearchParams(location.search).get('t') || '';
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(`jarvis-hud-${token.slice(0, 8)}`) : null;
  const wins = {};          // view name -> popup window
  let lastOpen = 0, onChange = () => {};

  const post = msg => { if (channel) channel.postMessage(msg); };
  const listen = fn => { if (channel) channel.addEventListener('message', e => fn(e.data)); };
  const open = () => Object.keys(wins).filter(v => wins[v] && !wins[v].closed);

  function url(view) {
    const u = new URL(location.href);
    u.searchParams.set('view', view); u.searchParams.delete('demo');
    return u.href;
  }

  // Which view goes on which other screen, left to right.
  function plan(screens, here) {
    const others = screens.filter(s => s !== here).sort((a, b) => a.left - b.left);
    if (others.length === 1) return [['side', others[0]]];
    return others.map((s, i) => [i === 0 ? 'left' : i === others.length - 1 ? 'right' : `side${i}`, s]);
  }

  function place(view, s) {
    if (wins[view] && !wins[view].closed) return true;
    const features = `popup,fullscreen,left=${s.availLeft},top=${s.availTop},width=${s.availWidth},height=${s.availHeight}`;
    wins[view] = window.open(url(view.replace(/\d+$/, '')), `jarvis-${view}`, features);
    lastOpen = Date.now();
    return !!wins[view];
  }

  // Returns a short status line for the footer. Safe to call again: it opens whatever is still missing.
  async function span() {
    if (!('getScreenDetails' in window)) { manual('This browser cannot place windows itself.'); return 'Open the views by hand'; }
    let details;
    try { details = await window.getScreenDetails(); }
    catch (e) { manual('Window placement was not allowed.'); return 'Screen access was not allowed'; }
    const here = details.currentScreen, todo = plan([...details.screens], here);
    if (!todo.length) return 'Only one screen found';
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) root.requestFullscreen({ screen: here }).catch(() => {});
    const blocked = todo.filter(([view, s]) => !place(view, s)).length;
    onChange(open().length > 0);
    if (blocked) return `${blocked} screen${blocked > 1 ? 's' : ''} still to open · press Span Screens again (or allow pop-ups for this page)`;
    return `Spanning ${todo.length + 1} screens · Esc brings it all back`;
  }

  function closeAll() {
    post({ type: 'close' });
    for (const view of Object.keys(wins)) { try { wins[view].close(); } catch (e) { /* already gone */ } delete wins[view]; }
    onChange(false);
  }

  // Fallback: list the three view links to open and drag by hand.
  function manual(reason) {
    const box = document.getElementById('spanhelp');
    box.textContent = '';
    const add = (tag, text, parent = box) => { const el = document.createElement(tag); el.textContent = text; parent.append(el); return el; };
    add('h2', 'Span screens by hand');
    add('p', `${reason} Open each view, drag it to a screen, then make it full screen (Ctrl+Cmd+F on a Mac, F11 elsewhere). Keep this window as the core.`);
    for (const [view, what] of [['left', 'Left: on fire, waiting on you, running'], ['right', 'Right: agents and projects'], ['side', 'One side screen: both combined']]) {
      const a = add('a', what); a.href = url(view); a.target = `jarvis-${view}`;
    }
    add('button', 'CLOSE').addEventListener('click', () => { box.hidden = true; });
    box.hidden = false;
  }

  // Core only: leaving full screen (Esc) or closing the core takes the side views with it.
  function guard(changed) {
    onChange = changed;
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && open().length && Date.now() - lastOpen > 1500) closeAll();
    });
    addEventListener('pagehide', closeAll);
    setInterval(() => { if (Object.keys(wins).length && !open().length) closeAll(); }, 2000);   // all closed by hand
  }

  return { post, listen, span, closeAll, guard };
})();
