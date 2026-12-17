// Moduł „Mission Phrasal Verbs”: 6 misji po 15–18 phrasal verbs.
// Treści są w pliku data/phrasal-verbs.json (w repozytorium, bez zmian w Firestore).
// Wyniki zapisują się przez wspólne record() z app.js w results/{uid}, pod kluczami pv-1 … pv-6.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.!?,;:]+$/, '');
const parts = s => String(s).split('/').map(x => x.trim());
const showOpt = s => String(s).split(' / ').join(' … ');
const DATA_URL = 'data/phrasal-verbs.json?v=20261217';
const PER_ROUND = 10, MATCH_SIZE = 6;

export const PV_ACTS = {
  learn: ['Poznaj', 'Znaczenia, przykłady z życia, pochodzenie i triki'],
  quiz: ['Quiz ABCD', 'Wybierz phrasal, który pasuje do zdania'],
  gaps: ['Uzupełnij zdania', 'Wpisz brakujący phrasal verb'],
  match: ['Dopasuj znaczenia', 'Połącz phrasal z polskim znaczeniem']
};
const ACT_KEYS = Object.keys(PV_ACTS);
const LIVE_N = 3;

/* ---------- wyzwanie „Użyj na żywo” (wspólne dla kursanta i lektorki) ---------- */
// Wpis misji w challenges/{uid}.m[pv-N]: { drawn: [phrasal], used: [{ p, by: 'self'|'teacher', ts }], live: [phrasal], done: liczba, ts }
export function toggleUse(entry, phrasal, by) {
  const e = { drawn: [], used: [], live: [], done: 0, ...entry };
  const has = e.used.some(u => u.p === phrasal);
  e.used = has ? e.used.filter(u => u.p !== phrasal) : [...e.used, { p: phrasal, by, ts: Date.now() }];
  e.live = has ? e.live.filter(x => x !== phrasal) : [...new Set([...e.live, phrasal])];
  if (!has && e.drawn.every(d => e.used.some(u => u.p === d))) e.done = (e.done || 0) + 1;
  if (has && e.drawn.length && e.drawn.filter(d => d !== phrasal).every(d => e.used.some(u => u.p === d))) e.done = Math.max(0, (e.done || 0) - 1);
  e.ts = Date.now();
  return e;
}
export const liveDone = e => !!e?.drawn?.length && e.drawn.every(d => e.used?.some(u => u.p === d));
let cache = null;

export function mountPhrasal(root, ctx) {
  const { record, prog, toast, say, ch, saveCh } = ctx;
  let data = cache, view = 'home', mi = null, act = null, st = null, alive = true;

  const mission = () => data.zestawy[mi];
  const key = m => 'pv-' + m.zestaw;
  const best = m => (prog().sets[key(m)] || { best: {} }).best;
  const chOf = m => (ch?.()?.m || {})[key(m)] || null;
  const unlocked = m => { const b = best(m); return b.learn != null && ['quiz', 'gaps', 'match'].some(a => b[a] != null); };
  const sayBtn = t => say ? `<button class="say" data-pv="say" data-v="${esc(t)}" aria-label="Posłuchaj">▶ posłuchaj</button>` : '';

  async function load() {
    if (!data) {
      try { const r = await fetch(DATA_URL); if (!r.ok) throw new Error(r.status); data = cache = await r.json(); }
      catch (e) { console.warn(e); if (alive) root.innerHTML = '<p class="note">Nie udało się wczytać misji. Odśwież stronę.</p>'; return; }
    }
    if (alive) draw();
  }

  /* ---------- widoki ---------- */
  function drawHome() {
    const all = data.zestawy.flatMap(m => m.phrasal_verbs).length;
    const done = data.zestawy.reduce((n, m) => n + ACT_KEYS.filter(a => best(m)[a] != null).length, 0);
    root.innerHTML = `<div class="pv-hero"><p class="ms-kick">Mission Phrasal Verbs</p><h2>${all} phrasal verbs w ${data.zestawy.length} misjach</h2>
      <p>Każda misja to jedna sytuacja z życia. Najpierw poznajesz phrasale: co znaczą, jak mówi się nimi na co dzień i w mailach, skąd się wzięły i jak je zapamiętać. Potem sprawdzasz się w quizie, zdaniach z lukami i dopasowywaniu.</p>
      <span class="bar"><i style="width:${Math.round(done / (data.zestawy.length * ACT_KEYS.length) * 100)}%"></i></span><span class="small mute">Ukończone ćwiczenia: ${done} z ${data.zestawy.length * ACT_KEYS.length}${ch ? ` · Użyte na żywo: <b>${data.zestawy.reduce((n, m) => n + (chOf(m)?.live?.length || 0), 0)}</b> phrasali` : ''}</span></div>
      <div class="grid">${data.zestawy.map((m, i) => { const b = best(m), d = ACT_KEYS.filter(a => b[a] != null).length; return `<button class="set" data-pv="open" data-v="${i}"><span class="lvl">${esc(m.poziom)}</span><span class="small mute" style="font-weight:800">Misja ${m.zestaw}</span><strong>${esc(m.nazwa)}</strong><span class="mute">${esc(m.misja)}</span><span class="small mute">${m.phrasal_verbs.length} phrasal verbs</span><span class="bar"><i style="width:${Math.round(d / ACT_KEYS.length * 100)}%"></i></span><span class="small mute">Zrobione: ${d} z ${ACT_KEYS.length} ćwiczeń</span></button>`; }).join('')}</div>`;
  }

  function drawMission() {
    const m = mission(), b = best(m);
    root.innerHTML = `<button class="back" data-pv="home">← Wszystkie misje</button><div class="top"><div><span class="lvl">${esc(m.poziom)}</span> <span class="small mute" style="font-weight:800">Misja ${m.zestaw}</span><h2>${esc(m.nazwa)}</h2><p class="mute" style="margin:6px 0 0">${esc(m.misja)}</p></div></div>
      <div class="acts">${ACT_KEYS.map(a => `<button class="act" data-pv="act" data-v="${a}"><strong>${PV_ACTS[a][0]}</strong><span class="mute small">${PV_ACTS[a][1]}</span>${b[a] != null ? `<span class="score">Najlepszy wynik: ${b[a]}%</span>` : '<span class="small mute">Jeszcze nie ćwiczone</span>'}</button>`).join('')}</div>
      ${liveSection(m)}
      <h3 style="margin:28px 0 12px">Phrasale w tej misji</h3><div class="pv-chips">${m.phrasal_verbs.map((p, i) => `<button data-pv="peek" data-v="${i}">${esc(p.phrasal)}</button>`).join('')}</div>`;
  }

  function liveSection(m) {
    if (!ch) return '';
    const e = chOf(m), find = p => m.phrasal_verbs.find(x => x.phrasal === p);
    let body;
    if (!unlocked(m)) body = `<p>Odblokujesz je po „Poznaj” i co najmniej jednym ćwiczeniu z tej misji.</p>`;
    else if (!e?.drawn?.length) body = `<p>Aplikacja wylosuje ${LIVE_N} phrasale z tej misji. Twoje zadanie: użyć ich w prawdziwej rozmowie na najbliższych zajęciach. Po zajęciach odhacz je tutaj (może to zrobić też lektorka).</p><div class="row"><button data-pv="chDraw">Przyjmij wyzwanie</button></div>`;
    else {
      const all = liveDone(e), left = m.phrasal_verbs.filter(p => !(e.live || []).includes(p.phrasal)).length;
      body = `<p>${all ? '' : 'Użyj tych phrasali na najbliższych zajęciach. <b>Secret mission:</b> wpleć je tak naturalnie, żeby grupa nie zgadła, które to były!'}</p>
        <div class="pv-live-list">${e.drawn.map(p => { const u = e.used?.find(x => x.p === p), d = find(p); return `<div class="pv-live-item ${u ? 'on' : ''}"><div><strong>${esc(p)}</strong><span class="mute small">${esc(d?.znaczenia?.[0]?.pl || '')}</span>${u ? `<span class="small pv-by">Użyte na żywo${u.by === 'teacher' ? ' · odhaczyła lektorka' : ''}</span>` : ''}</div><button class="${u ? 'ghost ' : ''}small" data-pv="chUse" data-v="${esc(p)}">${u ? 'Cofnij' : 'Użyłam/em ✓'}</button></div>`; }).join('')}</div>
        ${all ? `<div class="fb ok">Wyzwanie zaliczone! Te phrasale są już naprawdę Twoje.</div><div class="row"><button data-pv="chDraw">${left ? 'Nowe wyzwanie' : 'Wszystkie użyte! Losuj od nowa'}</button></div>` : ''}`;
    }
    return `<section class="pv-live"><div class="pv-live-head"><h3>Wyzwanie: użyj na żywo</h3>${e?.done ? `<span class="lvl">Zaliczone: ${e.done}</span>` : ''}</div>${body}</section>`;
  }

  async function chSave(m, entry) {
    try { await saveCh(key(m), entry); }
    catch (er) { console.warn(er); toast?.('Nie udało się zapisać wyzwania. Sprawdź internet albo poproś lektorkę o aktualizację zasad w Firebase.'); }
  }

  function head(n, t) { return `<button class="back" data-pv="leave">← Wróć do misji</button><div class="prog"><span>${PV_ACTS[act][0]}</span><span>${t != null ? `${Math.min(n + 1, t)} / ${t}` : ''}</span></div>`; }

  function learnCard(p) {
    const origin = p.pochodzenie.typ === 'etymologia' ? 'Ciekawostka z historii słowa' : 'Logika słowa';
    return `<article class="pv-card">
      <div class="pv-title"><h2>${esc(p.phrasal)}</h2>${sayBtn(p.phrasal)}</div>
      <p class="pv-tags"><span class="lvl">${esc(p.poziom)}</span> <span>${esc(p.rejestr)}</span> <span>rozdzielny: ${esc(p.rozdzielny)}</span></p>
      <ul class="pv-mean">${p.znaczenia.map(z => `<li><strong>${esc(z.pl)}</strong> <span class="mute">(${esc(z.en)})</span></li>`).join('')}</ul>
      <h3>W mowie</h3>${p.przyklady_mowa.map(x => `<div class="pv-ex"><div><span>${esc(x.en)}</span><span class="mute">${esc(x.pl)}</span></div>${sayBtn(x.en)}</div>`).join('')}
      <h3>W piśmie</h3><div class="pv-ex"><div><span>${esc(p.przyklad_pismo.en)}</span><span class="mute">${esc(p.przyklad_pismo.pl)}</span></div>${sayBtn(p.przyklad_pismo.en)}</div>
      <div class="pv-box"><h3>${origin}</h3><p>${esc(p.pochodzenie.tekst)}</p></div>
      <div class="pv-two"><div class="pv-box pv-trick"><h3>Trik pamięciowy</h3><p>${esc(p.trik)}</p></div><div class="pv-box pv-warn"><h3>Uwaga na błąd</h3><p>${esc(p.typowy_blad)}</p></div></div>
    </article>`;
  }

  function drawAct() {
    const m = mission(); let h = '';
    if (st.done) {
      const msg = st.pct >= 90 ? 'Misja wykonana! Brawo!' : st.pct >= 70 ? 'Bardzo dobrze!' : st.pct >= 50 ? 'Nieźle, powtórz jeszcze raz.' : 'Warto to jeszcze poćwiczyć.';
      h = `<button class="back" data-pv="leave">← Wróć do misji</button><div class="done"><div class="big">${st.pct}%</div><h2 style="margin:14px 0 6px">${msg}</h2><p class="mute">${esc(PV_ACTS[act][0])} · ${esc(m.nazwa)}</p>${st.miss?.length ? `<p>Do powtórki: <strong>${st.miss.map(esc).join(', ')}</strong></p>` : ''}<div class="row"><button data-pv="act" data-v="${act}">Jeszcze raz</button><button class="ghost" data-pv="leave">Inne ćwiczenie</button></div></div>`;
    } else if (act === 'learn' || act === 'peek') {
      const p = st.list[st.i];
      h = `<button class="back" data-pv="leave">← Wróć do misji</button><div class="prog"><span>${PV_ACTS.learn[0]}</span><span>${st.i + 1} / ${st.list.length}</span></div>${learnCard(p)}
        <div class="row">${st.i > 0 ? '<button class="ghost" data-pv="prev">← Poprzedni</button>' : ''}${act === 'peek' ? '<button data-pv="leave">Wróć do misji</button>' : `<button data-pv="lnext">${st.i + 1 < st.list.length ? 'Następny →' : 'Gotowe, znam wszystkie'}</button>`}</div>`;
    } else if (act === 'quiz') {
      const q = st.qs[st.i];
      h = head(st.i, st.qs.length) + `<div class="q">${esc(q.q)}</div><div class="opts">${q.opts.map((o, k) => `<button data-pv="pick" data-v="${k}" class="${st.pick != null ? (k === q.ans ? 'ok' : k === st.pick ? 'bad' : '') : ''}">${esc(showOpt(o))}</button>`).join('')}</div>` +
        (st.pick != null ? `<div class="fb ${st.pick === q.ans ? 'ok' : 'bad'}">${st.pick === q.ans ? 'Dobrze!' : 'Poprawnie: ' + esc(showOpt(q.opts[q.ans]))}<div style="font-weight:400">${esc(q.p.phrasal)} = ${esc(q.p.znaczenia.map(z => z.pl).join('; '))}</div></div><div class="row">${sayBtn(q.full)}<button data-pv="next">${st.i + 1 < st.qs.length ? 'Dalej' : 'Zobacz wynik'}</button></div>` : '');
    } else if (act === 'gaps') {
      const g = st.qs[st.i], segs = g.zdanie.split('___'); let k = 0;
      h = head(st.i, st.qs.length) + `<p class="mute" style="margin:0">Wpisz brakujące słowa (każda luka to jedno słowo).</p><form id="pv-gf" autocomplete="off"><div class="gap pv-gap">${segs.map((s, i) => esc(s) + (i < segs.length - 1 ? `<input data-k="${k++}" size="9" autocapitalize="off" spellcheck="false" aria-label="luka ${k}" ${st.res ? 'readonly' : ''} value="${esc(st.res ? st.res.vals[k - 1] : '')}" class="${st.res ? (st.res.oks[k - 1] ? 'ok' : 'bad') : ''}">` : '')).join('')}</div>
        <div class="row">${st.res ? `${sayBtn(g.full)}<button type="button" data-pv="next">${st.i + 1 < st.qs.length ? 'Dalej' : 'Zobacz wynik'}</button>` : '<button>Sprawdź</button><button type="button" class="ghost" data-pv="gskip">Nie wiem</button>'}</div></form>` +
        (st.res ? `<div class="fb ${st.res.ok ? 'ok' : 'bad'}">${st.res.ok ? 'Dobrze!' : 'Poprawnie:'} ${esc(g.full)}<div style="font-weight:400">${esc(g.p.phrasal)} = ${esc(g.p.znaczenia.map(z => z.pl).join('; '))}</div></div>` : '');
    } else if (act === 'match') {
      const r = st.rounds[st.r];
      h = head(st.r, st.rounds.length) + `<p class="mute" style="margin:0 0 14px">Kliknij phrasal, a potem jego polskie znaczenie. Runda ${st.r + 1} z ${st.rounds.length}.</p><div class="pv-match"><div>${r.left.map(i => `<button data-pv="ml" data-v="${i}" class="${st.matched.has(i) ? 'ok' : st.sel === i ? 'sel' : ''}" ${st.matched.has(i) ? 'disabled' : ''}>${esc(r.items[i].phrasal)}</button>`).join('')}</div><div>${r.right.map(i => `<button data-pv="mr" data-v="${i}" class="${st.matched.has(i) ? 'ok' : st.wrong === i ? 'bad' : ''}" ${st.matched.has(i) ? 'disabled' : ''}>${esc(r.items[i].znaczenia[0].pl)}</button>`).join('')}</div></div>` +
        (st.matched.size === r.items.length ? `<div class="row"><button data-pv="mnext">${st.r + 1 < st.rounds.length ? 'Następna runda' : 'Zobacz wynik'}</button></div>` : '');
    }
    root.innerHTML = `<div class="stage">${h}</div>`;
    if (act === 'gaps' && !st.done && !st.res) root.querySelector('#pv-gf input')?.focus();
    if (!st.done && ((act === 'gaps' && st.res) || (act === 'quiz' && st.pick != null))) root.querySelector('[data-pv=next]')?.focus({ preventScroll: true });
  }

  function draw() { if (!alive || !data) return; if (view === 'home') drawHome(); else if (view === 'mission' && !act) drawMission(); else drawAct(); }

  /* ---------- logika ćwiczeń ---------- */
  function fillSentence(zdanie, odp) { const ans = parts(odp); let k = 0; return zdanie.replace(/___/g, () => ans[k++] ?? '___'); }
  function start(a) {
    const list = mission().phrasal_verbs; act = a;
    if (a === 'learn') st = { list, i: 0 };
    if (a === 'quiz') st = {
      qs: shuffle(list).slice(0, PER_ROUND).map(p => { const q = p.cwiczenia.quiz, order = shuffle(q.opcje.map((_, i) => i)); return { p, q: q.pytanie, opts: order.map(i => q.opcje[i]), ans: order.indexOf(q.poprawna), full: fillSentence(q.pytanie, q.opcje[q.poprawna]) }; }),
      i: 0, ok: 0, pick: null, miss: []
    };
    if (a === 'gaps') st = { qs: shuffle(list).slice(0, PER_ROUND).map(p => ({ p, ...p.cwiczenia.luka, full: fillSentence(p.cwiczenia.luka.zdanie, p.cwiczenia.luka.odpowiedz) })), i: 0, ok: 0, res: null, miss: [] };
    if (a === 'match') {
      const all = shuffle(list), n = Math.ceil(all.length / MATCH_SIZE), rounds = [];
      for (let r = 0; r < n; r++) { const items = all.slice(Math.round(r * all.length / n), Math.round((r + 1) * all.length / n)); rounds.push({ items, left: shuffle(items.map((_, i) => i)), right: shuffle(items.map((_, i) => i)) }); }
      st = { rounds, r: 0, matched: new Set(), sel: null, wrong: null, pairs: 0, errors: 0, missSet: new Set() };
    }
    draw(); scrollTo(0, 0);
  }
  function finish(pct, miss) { record(key(mission()), act, pct); st = { done: true, pct, miss: [...new Set(miss || [])] }; draw(); scrollTo(0, 0); }
  function checkGap() {
    const g = st.qs[st.i], ans = parts(g.odpowiedz), inputs = [...root.querySelectorAll('#pv-gf input')], vals = inputs.map(i => i.value);
    if (!vals.some(v => v.trim())) return;
    const oks = ans.map((a, k) => norm(vals[k]) === norm(a)), ok = oks.every(Boolean);
    if (ok) st.ok++; else st.miss.push(g.p.phrasal);
    st.res = { ok, oks, vals }; draw();
  }

  /* ---------- zdarzenia ---------- */
  const onClick = e => {
    const b = e.target.closest('[data-pv]'); if (!b) return; const a = b.dataset.pv, v = b.dataset.v;
    if (a === 'say') say?.(v);
    else if (a === 'home') { view = 'home'; mi = null; act = null; st = null; draw(); scrollTo(0, 0); }
    else if (a === 'open') { view = 'mission'; mi = +v; act = null; st = null; draw(); scrollTo(0, 0); }
    else if (a === 'leave') { act = null; st = null; draw(); scrollTo(0, 0); }
    else if (a === 'act') start(v);
    else if (a === 'peek') { act = 'peek'; st = { list: mission().phrasal_verbs, i: +v }; draw(); scrollTo(0, 0); }
    else if (a === 'prev') { st.i = Math.max(0, st.i - 1); draw(); scrollTo(0, 0); }
    else if (a === 'lnext') { if (st.i + 1 < st.list.length) { st.i++; draw(); scrollTo(0, 0); } else finish(100); }
    else if (a === 'pick') { if (st.pick != null) return; st.pick = +v; const q = st.qs[st.i]; if (st.pick === q.ans) st.ok++; else st.miss.push(q.p.phrasal); draw(); }
    else if (a === 'gskip') { const g = st.qs[st.i]; st.miss.push(g.p.phrasal); st.res = { ok: false, oks: parts(g.odpowiedz).map(() => false), vals: [...root.querySelectorAll('#pv-gf input')].map(i => i.value) }; draw(); }
    else if (a === 'next') { st.i++; st.pick = null; st.res = null; if (st.i >= st.qs.length) finish(Math.round(st.ok / st.qs.length * 100), st.miss); else { draw(); } }
    else if (a === 'chDraw') {
      const m = mission(), e = chOf(m) || {}, live = e.live || [];
      let pool = m.phrasal_verbs.map(p => p.phrasal).filter(p => !live.includes(p));
      if (!pool.length) pool = m.phrasal_verbs.map(p => p.phrasal);
      chSave(m, { drawn: shuffle(pool).slice(0, LIVE_N), used: [], live: pool.length === m.phrasal_verbs.length ? [] : live, done: e.done || 0, ts: Date.now() });
    }
    else if (a === 'chUse') { const m = mission(); chSave(m, toggleUse(chOf(m), v, 'self')); }
    else if (a === 'ml') { st.sel = +v; st.wrong = null; draw(); }
    else if (a === 'mr') {
      if (st.sel == null) { toast?.('Najpierw kliknij phrasal po lewej.'); return; }
      const r = st.rounds[st.r];
      if (+v === st.sel) { st.matched.add(st.sel); st.pairs++; st.sel = null; st.wrong = null; }
      else { st.errors++; st.wrong = +v; st.missSet.add(r.items[st.sel].phrasal); }
      draw();
    }
    else if (a === 'mnext') {
      if (st.r + 1 < st.rounds.length) { st.r++; st.matched = new Set(); st.sel = null; st.wrong = null; draw(); }
      else finish(Math.round(st.pairs / (st.pairs + st.errors) * 100), [...st.missSet]);
    }
  };
  const onSubmit = e => { if (e.target.id === 'pv-gf') { e.preventDefault(); if (!st.res) checkGap(); } };
  const onKey = e => {
    if (e.key === 'Enter' && e.target.matches?.('#pv-gf input:not([readonly])')) {
      e.preventDefault(); const all = [...root.querySelectorAll('#pv-gf input')], i = all.indexOf(e.target);
      if (all[i + 1] && !all[i + 1].value) all[i + 1].focus(); else checkGap();
    }
  };
  root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); root.addEventListener('keydown', onKey);
  root.innerHTML = '<p class="note">Wczytuję misje…</p>';
  load();

  const unmount = function () {
    alive = false;
    root.removeEventListener('click', onClick); root.removeEventListener('submit', onSubmit); root.removeEventListener('keydown', onKey);
  };
  // Wołane przez app.js, gdy zmieni się wyzwanie w Firestore (np. lektorka coś odhaczy).
  unmount.refresh = () => { if (alive && data && !act) draw(); };
  return unmount;
}
