import { firebaseConfig } from './config.js';
import { mountSpeak, STEPS, streakOf as speakStreak } from './speak.js?v=20261217h';
import { mountPhrasal, toggleUse, liveDone, PV_ACTS } from './phrasal.js?v=20261218a';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithPopup, linkWithPopup, GoogleAuthProvider, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getAI, getGenerativeModel, GoogleAIBackend } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-ai.js';
import { getFirestore, collection, doc, onSnapshot, setDoc, getDoc, deleteDoc } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = getFirestore(fb);
const google = new GoogleAuthProvider();
let aiInst = null;
const AI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-4-hydrogen'];

const app = document.getElementById('app'), nav = document.getElementById('nav'), statsEl = document.getElementById('stats'), foot = document.getElementById('foot'), toastEl = document.getElementById('toast');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const ACTS = {
  flash: ['Fiszki', 'Odkrywaj karty i oceniaj, co już umiesz'],
  choose: ['Quiz ze słówek', 'Wybierz angielskie słowo'],
  write: ['Pisanie słówek', 'Wpisz słowo po angielsku'],
  gaps: ['Uzupełnij luki', 'Wpisz brakujące słowa w zdaniach'],
  translate: ['Tłumaczenie', 'Przetłumacz zdania na angielski'],
  quiz: ['Quiz', 'Pytania przygotowane na zajęcia'],
  listen: ['Słuchanie', 'Nagranie, podcast lub wideo z pytaniami'],
  read: ['Czytanie', 'Tekst, notatka lub link']
};

let me = null, isGoogle = false, ownerUid = null, owner = false, pendingName = '';
let sets = [], setsReady = false, results = [], lvlFilter = '', loadErr = '';
let prog = { name: '', sets: {}, days: [], ans: {}, hist: [], talks: [] }, progReady = false, viewR = null;
let tab = 'home', cur = null, act = null, st = null, edit = null, delAsk = null, busy = false;
let unsubs = [], speakOff = null, pvOff = null, myCh = null, challenges = [], learners = [], speakTopics = [];
const isFuture = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && d > today();
const shown = s => s.visible !== false && !isFuture(s.from);
const plDate = d => { const [y, m, dd] = String(d).split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }); };
const fromBadge = d => isFuture(d) ? `<span class="lvl" style="background:var(--sun);color:#1f1c2e">Od ${esc(plDate(d))}</span>` : '';

const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => fmt(new Date());
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.!?,;:]+$/, '');
const alts = s => String(s).split('/').map(norm).filter(Boolean);
const toast = m => { toastEl.textContent = m; toastEl.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => toastEl.style.display = 'none', 4000); };

/* ---------- speech ---------- */
const canSay = 'speechSynthesis' in window;
function speak(t) {
  if (!canSay) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t), vs = speechSynthesis.getVoices();
  u.lang = 'en-US'; u.rate = .95;
  const v = vs.find(v => /^en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
const say = t => canSay ? `<button class="say" data-a="say" data-v="${esc(t)}" aria-label="Posłuchaj">▶ posłuchaj</button>` : '';

/* ---------- parsing ---------- */
const lines = raw => String(raw || '').split('\n').map(l => l.trim()).filter(Boolean);
function parseWords(raw) { return lines(raw).map(l => { const p = l.split(/\s+[-–—]\s+|\t|\s*;\s*/); return { en: (p[0] || '').trim(), pl: (p[1] || '').trim(), ex: p.slice(2).join(' – ').trim() }; }).filter(w => w.en && w.pl); }
function parseGaps(raw) { return lines(raw).filter(l => /\[[^\]]+\]/.test(l)).map(l => { const parts = [], re = /\[([^\]]+)\]/g; let last = 0, m; while ((m = re.exec(l))) { parts.push({ t: l.slice(last, m.index) }); parts.push({ a: m[1] }); last = re.lastIndex; } parts.push({ t: l.slice(last) }); return parts; }); }
function parseQuiz(raw) { return lines(raw).filter(l => l.includes('|')).map(l => { const p = l.split('|').map(s => s.trim()).filter(Boolean); const q = p.shift(); let ans = p.findIndex(o => o.startsWith('*')); if (ans < 0) ans = 0; return { q, opts: p.map(o => o.replace(/^\*\s*/, '')), ans }; }).filter(x => x.q && x.opts.length > 1); }
function parseTr(raw) { return lines(raw).filter(l => l.includes('=')).map(l => { const k = l.indexOf('='); return { pl: l.slice(0, k).trim(), en: l.slice(k + 1).trim() }; }).filter(x => x.pl && x.en); }
const https = u => /^https:\/\//.test(u || '') ? u : '';
function info(s) { return { words: parseWords(s.words), gaps: parseGaps(s.gaps), tr: parseTr(s.translate), quiz: parseQuiz(s.quiz), lq: parseQuiz(s.listenQs), script: String(s.listenScript || '').trim(), llink: https(s.listenLink), text: String(s.text || '').trim(), link: https(s.link) }; }
function avail(s) { const i = info(s), a = []; if (i.words.length) { a.push('flash'); if (i.words.length >= 2) a.push('choose'); a.push('write'); } if (i.gaps.length) a.push('gaps'); if (i.tr.length) a.push('translate'); if (i.quiz.length) a.push('quiz'); if (i.llink) a.push('listen'); if (i.text || i.link) a.push('read'); return a; }
function metaText(s) { const i = info(s), m = []; if (i.words.length) m.push(i.words.length + ' słówek'); if (i.gaps.length) m.push(i.gaps.length + ' zdań'); if (i.tr.length) m.push(i.tr.length + ' do tłumaczenia'); if (i.quiz.length) m.push(i.quiz.length + ' pytań'); if (i.llink) m.push('słuchanie'); if (i.text) m.push('tekst'); if (i.link) m.push('link'); return m.join(' · ') || 'pusty zestaw'; }

function embed(url) {
  try {
    const u = new URL(url), h = u.hostname.replace(/^(www|m)\./, '');
    let id = '';
    if (h === 'youtu.be') id = u.pathname.slice(1);
    else if (h.endsWith('youtube.com')) id = u.searchParams.get('v') || (u.pathname.match(/\/(embed|shorts|live)\/([\w-]+)/) || [])[2] || '';
    if (id && /^[\w-]{6,20}$/.test(id)) return `<div class="vid"><iframe src="https://www.youtube-nocookie.com/embed/${id}" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="Nagranie"></iframe></div>`;
    if (h === 'drive.google.com') { const fid = (u.pathname.match(/\/file\/d\/([\w-]+)/) || [])[1] || u.searchParams.get('id'); if (fid && /^[\w-]+$/.test(fid)) return `<div class="vid"><iframe src="https://drive.google.com/file/d/${fid}/preview" allow="autoplay" title="Nagranie"></iframe></div>`; }
    if (/\.(mp3|m4a|wav|ogg|aac)$/i.test(u.pathname)) return `<audio controls preload="metadata" src="${esc(url)}" style="width:100%"></audio>`;
    if (/\.(mp4|webm|mov)$/i.test(u.pathname)) return `<video controls preload="metadata" src="${esc(url)}" style="width:100%;border-radius:16px;background:#000"></video>`;
  } catch { }
  return '';
}

/* ---------- progress ---------- */
function merge(a, b) {
  const out = { name: b.name || a.name || '', sets: {}, days: [...new Set([...(a.days || []), ...(b.days || [])])].sort().slice(-120) };
  for (const src of [a, b]) for (const [k, v] of Object.entries(src.sets || {})) { const o = out.sets[k] || (out.sets[k] = { best: {}, last: 0 }); o.last = Math.max(o.last, v.last || 0); for (const [x, y] of Object.entries(v.best || {})) o.best[x] = Math.max(o.best[x] || 0, y || 0); }
  out.ans = {};
  for (const src of [a, b]) for (const [k, v] of Object.entries(src.ans || {})) for (const [x, y] of Object.entries(v || {})) { const o = out.ans[k] || (out.ans[k] = {}); if (y && (!o[x] || (y.ts || 0) > (o[x].ts || 0))) o[x] = y; }
  const uniq = (xs, key) => { const m = new Map(); for (const x of xs) if (x && x.ts) m.set(key(x), x); return [...m.values()].sort((p, q) => p.ts - q.ts); };
  out.hist = uniq([...(a.hist || []), ...(b.hist || [])], x => x.ts + x.act).slice(-300);
  out.talks = uniq([...(a.talks || []), ...(b.talks || [])], x => x.ts).slice(-20);
  return out;
}
async function loadProg() { const snap = await getDoc(doc(db, 'results', me.uid)); if (snap.exists()) { const d = snap.data(); prog = merge(prog, d); if (!prog.name && d.name) prog.name = d.name; } progReady = true; }
async function saveProg() { if (!me) return; try { if (!progReady) await loadProg(); await setDoc(doc(db, 'results', me.uid), JSON.parse(JSON.stringify({ ...prog, google: isGoogle, updated: Date.now() }))); } catch (e) { console.warn(e); toast('Wynik widzisz tutaj, ale nie udało się go zapisać.'); } }
function record(id, a, pct, items) { const s = prog.sets[id] || (prog.sets[id] = { best: {}, last: 0 }), ts = Date.now(); s.best[a] = Math.max(s.best[a] || 0, pct); s.last = ts; (prog.ans[id] || (prog.ans[id] = {}))[a] = { ts, pct, items: (items || []).slice(0, 40) }; prog.hist = [...(prog.hist || []), { ts, set: id, act: a, pct }].slice(-300); const t = today(); if (!prog.days.includes(t)) { prog.days.push(t); prog.days = prog.days.slice(-120); } renderStats(); saveProg(); }
function streakOf(days) { const s = new Set(days || []); let n = 0; const d = new Date(); if (!s.has(fmt(d))) d.setDate(d.getDate() - 1); while (s.has(fmt(d))) { n++; d.setDate(d.getDate() - 1); } return n; }
const doneOf = p => Object.values(p.sets || {}).reduce((n, s) => n + Object.keys(s.best || {}).length, 0);
function avgOf(p) { const v = Object.values(p.sets || {}).flatMap(s => Object.values(s.best || {})); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; }
const lastOf = r => Math.max(0, ...Object.values(r.sets || {}).map(s => s.last || 0));
const cut = (t, n = 300) => String(t ?? '').slice(0, n);
const logItem = (q, a, c, ok) => (st.log || (st.log = [])).push({ q: cut(q), a: cut(a), c: cut(c), ok: !!ok });
const shortDate = ts => new Date(ts).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
function answersHtml(items, forTeacher) {
  if (!items?.length) return '<p class="small mute">W tym ćwiczeniu nie ma odpowiedzi do pokazania.</p>';
  return `<ol class="ans">${items.map(x => `<li class="${x.ok ? 'ok' : 'bad'}"><span class="mk">${x.ok ? '✓' : '✗'}</span><div><div>${esc(x.q)}</div><div class="small">${x.ok || forTeacher ? 'Odpowiedź' : 'Twoja odpowiedź'}: <b>${esc(x.a || '(brak)')}</b>${x.ok ? '' : ` · poprawnie: <b>${esc(x.c)}</b>`}</div></div></li>`).join('')}</ol>`;
}
function renderProgress(p, forTeacher) {
  const setName = id => sets.find(x => x.id === id)?.title || (/^pv-/.test(id) ? 'Mission Phrasal Verbs: misja ' + id.slice(3) : 'Usunięty zestaw');
  const days = new Set(p.days || []), cal = [], d = new Date(); d.setDate(d.getDate() - 27);
  for (let i = 0; i < 28; i++) { const k = fmt(d); cal.push(`<i class="${days.has(k) ? 'on' : ''}" title="${esc(plDate(k))}"></i>`); d.setDate(d.getDate() + 1); }
  const a = avgOf(p), week = (p.hist || []).filter(h => h.ts > Date.now() - 7 * 864e5).length;
  const ids = Object.keys(p.sets || {}).sort((x, y) => (p.sets[y].last || 0) - (p.sets[x].last || 0));
  const hist = (p.hist || []);
  const setsHtml = ids.map(id => {
    const best = p.sets[id].best || {}, ans = p.ans?.[id] || {};
    const AN = /^pv-/.test(id) ? PV_ACTS : ACTS; const rows = Object.keys(AN).filter(k => best[k] != null).map(k => { const last = ans[k], tries = hist.filter(h => h.set === id && h.act === k), first = tries[0];
      return `<div class="pr-act"><div class="pr-row"><strong>${esc(AN[k][0])}</strong><span class="small mute">${last ? 'ostatnio ' + esc(shortDate(last.ts)) + ': ' + last.pct + '% · ' : ''}najlepiej: <b>${best[k]}%</b>${tries.length > 1 ? ` · podejść: ${tries.length}${first && last && last.pct > first.pct ? ` · postęp +${last.pct - first.pct} pkt` : ''}` : ''}</span></div>${last?.items?.length ? `<details><summary>${forTeacher ? 'Zobacz odpowiedzi' : 'Zobacz moje odpowiedzi'}</summary>${answersHtml(last.items, forTeacher)}</details>` : ''}</div>`; }).join('');
    return `<div class="pr-set"><h3>${esc(setName(id))}</h3>${rows}</div>`;
  }).join('');
  const talks = (p.talks || []).slice().reverse();
  const talksHtml = talks.map(t => `<details class="pr-set"><summary><strong>${esc(shortDate(t.ts))}</strong> · ${esc(t.name || '')}${t.topic ? ' · ' + esc(t.topic) : ''}</summary><div class="talk">${(t.log || []).map(([w, x]) => `<p class="${w === 'me' ? 'me' : 'ai'}"><b>${w === 'me' ? (forTeacher ? esc(p.name || 'Kursant') : 'Ty') : 'Rozmówca'}:</b> ${esc(x)}</p>`).join('') || '<p class="mute small">Brak zapisanych wypowiedzi.</p>'}</div></details>`).join('');
  return `<div class="pr-tiles"><div><b>${streakOf(p.days)}</b><span>dni z rzędu</span></div><div><b>${week}</b><span>ćwiczeń w tym tygodniu</span></div><div><b>${doneOf(p)}</b><span>ukończonych ćwiczeń</span></div><div><b>${a == null ? '–' : a + '%'}</b><span>średni wynik</span></div></div>
  <section class="pr-cal"><h3>Ostatnie 4 tygodnie</h3><div class="cal">${cal.join('')}</div><p class="small mute">Kolorowy kwadrat to dzień, w którym ${forTeacher ? 'kursant ćwiczył' : 'ćwiczyłaś/eś'}.</p></section>
  <h2 class="h">Zestawy</h2>${setsHtml || `<p class="mute">${forTeacher ? 'Ten kursant nie zrobił jeszcze żadnego ćwiczenia.' : 'Zrób pierwsze ćwiczenie, a tutaj zobaczysz swoje wyniki i odpowiedzi.'}</p>`}
  <h2 class="h">Rozmowy w „Mów śmiało”</h2>${talksHtml || `<p class="mute">${forTeacher ? 'Brak zapisanych rozmów.' : 'Tutaj pojawią się Twoje wypowiedzi z „Mów śmiało”.'}</p>`}`;
}
function renderMe() { app.innerHTML = `<h2 class="h">Moje postępy</h2>${renderProgress(prog, false)}`; }
function renderLearner() {
  const r = results.find(x => x.id === viewR); if (!r) { viewR = null; return renderTeacher(); }
  app.innerHTML = `<button class="back" data-a="lback">← Wróć do panelu</button><h2 class="h">${esc(r.name || 'Bez imienia')}</h2>${renderProgress(r, true)}`;
}

/* ---------- chrome ---------- */
function renderStats() {
  if (!me) { statsEl.innerHTML = ''; return; }
  const n = streakOf(prog.days);
  statsEl.innerHTML = `<span>Cześć, <b>${esc(prog.name || 'kursancie')}</b>!</span><span>Seria: <b>${n}</b> ${n === 1 ? 'dzień' : 'dni'}</span><span>Ukończone ćwiczenia: <b>${doneOf(prog)}</b></span>`;
}
function renderNav() { nav.innerHTML = me ? `<button data-tab="home" class="${tab !== 'teacher' && tab !== 'speak' && tab !== 'pv' && tab !== 'me' ? 'on' : ''}">Materiały</button><button data-tab="speak" class="${tab === 'speak' ? 'on' : ''}">Mów śmiało</button><button data-tab="pv" class="${tab === 'pv' ? 'on' : ''}">Mission Phrasal Verbs</button><button data-tab="me" class="${tab === 'me' ? 'on' : ''}">Moje postępy</button>` + (owner ? `<button data-tab="teacher" class="${tab === 'teacher' ? 'on' : ''}">Panel nauczyciela</button>` : '') : ''; }
function renderFoot() {
  if (!me) { foot.innerHTML = ''; return; }
  const parts = [];
  if (!isGoogle) parts.push(`Postępy zapisują się na tym urządzeniu. <button data-a="link">Zapisz je na koncie Google</button>, żeby mieć je też na telefonie i komputerze.`);
  else parts.push(`Zalogowano kontem Google. <button data-a="logout">Wyloguj</button>`);
  parts.push(`<button data-a="rename">Zmień imię</button>`);
  if (!owner) parts.push(`<button data-a="teach">Panel nauczyciela</button>`);
  foot.innerHTML = parts.join(' · ');
}
function leaveSpeak() { if (speakOff) { speakOff(); speakOff = null; } leavePv(); }
function leavePv() { if (pvOff) { pvOff(); pvOff = null; } }
function render() {
  renderNav(); renderStats(); renderFoot();
  if (tab !== 'speak' || !me) { if (speakOff) { speakOff(); speakOff = null; } }
  if (tab !== 'pv' || !me) leavePv();
  if (!me) return renderLogin();
  if (tab === 'pv') { if (!pvOff) pvOff = mountPhrasal(app, { record, prog: () => prog, toast, say: canSay ? speak : null, ch: () => myCh, saveCh: saveMyCh }); return; }
  if (tab === 'speak') { if (!speakOff) speakOff = mountSpeak(app, { db, uid: me.uid, name: prog.name, toast, topics: () => speakTopics.filter(t => !isFuture(t.from) && t.topic), onTalk: t => { prog.talks = [...(prog.talks || []), { ts: Date.now(), name: cut(t.name, 60), topic: cut(t.topic, 120), log: (t.log || []).slice(0, 30).map(([w, x]) => [w === 'me' ? 'me' : 'ai', cut(x)]) }].slice(-20); saveProg(); } }); return; }
  if (tab === 'me') renderMe(); else if (tab === 'teacher') renderTeacher(); else if (tab === 'set' && cur) renderSet(); else renderHome(); }
function safeRender() { if (!me || tab === 'home' || tab === 'me' || (tab === 'teacher' && !edit) || (tab === 'set' && !act)) render(); }

function renderLogin() {
  app.innerHTML = `<div class="login"><h2>Witaj!</h2><p>Wpisz swoje imię i zaczynamy. Nie musisz zakładać konta.</p>
  <form id="lg"><label style="font-weight:700">Twoje imię<input id="lgn" maxlength="40" required autocomplete="given-name" placeholder="np. Kasia"></label><div class="row"><button>Zaczynam ćwiczyć</button></div></form>
  <div class="or">albo</div><button class="google" data-a="glogin">Zaloguj się kontem Google</button>
  <p class="small mute" style="margin-top:14px">Z kontem Google Twoje postępy będą dostępne na każdym urządzeniu.</p></div>`;
}

/* ---------- student views ---------- */
function renderHome() {
  if (!setsReady || loadErr) { app.innerHTML = `<p class="note">${esc(loadErr || 'Ładuję materiały…')}</p>`; return; }
  if (me && !prog.name && progReady) return renderName();
  const all = sets.filter(s => owner || shown(s)).sort((a, b) => (b.created || 0) - (a.created || 0));
  if (!all.length) { app.innerHTML = owner ? '<div class="empty"><h2>Nie ma jeszcze materiałów</h2><p>Dodaj pierwszy zestaw albo wczytaj przykładowy, żeby zobaczyć, jak to działa.</p><div class="row" style="justify-content:center"><button data-a="new">Dodaj zestaw</button><button class="ghost" data-a="sample">Dodaj przykładowy zestaw</button></div></div>' : '<div class="empty"><h2>Jeszcze nic tu nie ma</h2><p>Materiały pojawią się tu wkrótce.</p></div>'; return; }
  const lv = LEVELS.filter(l => all.some(s => s.level === l));
  const list = all.filter(s => !lvlFilter || s.level === lvlFilter);
  app.innerHTML = '<h2 class="h">Zestawy do ćwiczeń</h2>' + (lv.length > 1 ? `<div class="chips"><button data-a="lvl" data-v="" class="${!lvlFilter ? 'on' : ''}">Wszystkie</button>${lv.map(l => `<button data-a="lvl" data-v="${l}" class="${lvlFilter === l ? 'on' : ''}">${l}</button>`).join('')}</div>` : '') + '<div class="grid">' + list.map(card).join('') + '</div>';
}
function renderName() {
  leaveSpeak();
  app.innerHTML = `<div class="login"><h2>Jak masz na imię?</h2><p>Dzięki temu nauczycielka zobaczy Twoje postępy.</p><form id="nm"><input id="nmi" maxlength="40" required value="${esc(prog.name || '')}" placeholder="np. Kasia"><div class="row"><button>Zapisz</button>${prog.name ? '<button type="button" class="ghost" data-a="home">Anuluj</button>' : ''}</div></form></div>`;
  document.getElementById('nmi')?.focus();
}
function card(s) {
  const a = avail(s), p = prog.sets[s.id], done = p ? a.filter(x => p.best[x] != null).length : 0, pct = a.length ? Math.round(done / a.length * 100) : 0;
  return `<button class="set" data-a="open" data-v="${esc(s.id)}">${s.level ? `<span class="lvl">${esc(s.level)}</span>` : ''}<strong>${esc(s.title || 'Bez tytułu')}</strong>${s.topic ? `<span class="mute">${esc(s.topic)}</span>` : ''}<span class="small mute">${esc(metaText(s))}</span><span class="bar"><i style="width:${pct}%"></i></span><span class="small mute">Zrobione: ${done} z ${a.length} ćwiczeń</span>${s.visible === false ? '<span class="draft">Szkic</span>' : isFuture(s.from) ? `<span class="draft">Od ${esc(plDate(s.from))}</span>` : ''}</button>`;
}
function renderSet() {
  const s = sets.find(x => x.id === cur); if (!s) { tab = 'home'; cur = null; return render(); }
  if (act) return renderAct(s);
  const p = prog.sets[s.id] || { best: {} };
  app.innerHTML = `<button class="back" data-a="home">← Wszystkie zestawy</button><div class="top"><div>${s.level ? `<span class="lvl">${esc(s.level)}</span> ` : ''}<h2>${esc(s.title || 'Bez tytułu')}</h2>${s.topic ? `<p class="mute" style="margin:6px 0 0">${esc(s.topic)}</p>` : ''}</div>${owner ? `<button class="ghost small" data-a="edit" data-v="${esc(s.id)}">Edytuj zestaw</button>` : ''}</div>` +
    (avail(s).length ? `<div class="acts">${avail(s).map(a => `<button class="act" data-a="act" data-v="${a}"><strong>${ACTS[a][0]}</strong><span class="mute small">${ACTS[a][1]}</span>${p.best[a] != null ? `<span class="score">Najlepszy wynik: ${p.best[a]}%</span>` : '<span class="small mute">Jeszcze nie ćwiczone</span>'}</button>`).join('')}</div>` : '<div class="empty"><p>Ten zestaw jest jeszcze pusty.</p></div>') + setLive(s);
}
/* ---------- wyzwanie „Użyj na żywo” w zestawach ---------- */
const LIVE_N = 3, setKey = id => 'set:' + id;
const saveMyCh = (k, entry) => setDoc(doc(db, 'challenges', me.uid), { name: prog.name || '', m: { [k]: entry }, updated: Date.now() }, { merge: true });
function setLive(s) {
  const words = info(s).words; if (!words.length) return '';
  const e = (myCh?.m || {})[setKey(s.id)], b = (prog.sets[s.id] || {}).best || {}, find = en => words.find(w => w.en === en);
  let body;
  if (!Object.keys(b).length) body = `<p>Odblokujesz je po zrobieniu co najmniej jednego ćwiczenia z tego zestawu.</p>`;
  else if (!e?.drawn?.length) body = `<p>Aplikacja wylosuje ${Math.min(LIVE_N, words.length)} słówka z tego zestawu. Twoje zadanie: użyć ich w prawdziwej rozmowie na najbliższych zajęciach. Po zajęciach odhacz je tutaj (może to zrobić też lektorka).</p><div class="row"><button data-a="sChDraw">Przyjmij wyzwanie</button></div>`;
  else {
    const all = liveDone(e), left = words.filter(w => !(e.live || []).includes(w.en)).length;
    body = `${all ? '' : '<p>Użyj tych słówek na najbliższych zajęciach. <b>Secret mission:</b> wpleć je tak naturalnie, żeby grupa nie zgadła, które to były!</p>'}
      <div class="pv-live-list">${e.drawn.map(en => { const u = e.used?.find(x => x.p === en); return `<div class="pv-live-item ${u ? 'on' : ''}"><div><strong>${esc(en)}</strong><span class="mute small">${esc(find(en)?.pl || '')}</span>${u ? `<span class="small pv-by">Użyte na żywo${u.by === 'teacher' ? ' · odhaczyła lektorka' : ''}</span>` : ''}</div><button class="${u ? 'ghost ' : ''}small" data-a="sChUse" data-v="${esc(en)}">${u ? 'Cofnij' : 'Użyłam/em ✓'}</button></div>`; }).join('')}</div>
      ${all ? `<div class="fb ok">Wyzwanie zaliczone! Te słówka są już naprawdę Twoje.</div><div class="row"><button data-a="sChDraw">${left ? 'Nowe wyzwanie' : 'Wszystkie użyte! Losuj od nowa'}</button></div>` : ''}`;
  }
  return `<section class="pv-live"><div class="pv-live-head"><h3>Wyzwanie: użyj na żywo</h3>${e?.done ? `<span class="lvl">Zaliczone: ${e.done}</span>` : ''}</div>${body}</section>`;
}
async function setChSave(entry) { try { await saveMyCh(setKey(cur), entry); } catch (er) { console.warn(er); toast('Nie udało się zapisać wyzwania. Sprawdź internet albo poproś lektorkę o aktualizację zasad w Firebase.'); } }
function start(a) {
  const s = sets.find(x => x.id === cur), i = info(s); act = a;
  if (a === 'flash') st = { q: shuffle(i.words), total: i.words.length, first: new Set(), miss: new Set(), flip: false };
  if (a === 'choose') st = { qs: shuffle(i.words).slice(0, 15).map(w => ({ w, opts: shuffle([w, ...shuffle(i.words.filter(x => x !== w)).slice(0, 3)]) })), i: 0, ok: 0, pick: null };
  if (a === 'write') st = { qs: shuffle(i.words).slice(0, 15), i: 0, ok: 0, res: null };
  if (a === 'gaps') st = { items: i.gaps };
  if (a === 'translate') st = { qs: shuffle(i.tr).slice(0, 15), i: 0, ok: 0, res: null };
  if (a === 'quiz') st = { qs: i.quiz, i: 0, ok: 0, pick: null };
  if (a === 'listen') st = { link: i.llink, qs: i.lq, script: i.script, picks: {}, checked: false };
  if (a === 'read') st = { text: i.text, link: i.link };
  render();
}
function finish(pct) { const items = st.log || []; record(cur, act, pct, items); st = { done: true, pct, items }; render(); }
const head = (n, t) => `<button class="back" data-a="leave">← Wróć do zestawu</button><div class="prog"><span>${ACTS[act][0]}</span><span>${t != null ? `${Math.min(n + 1, t)} / ${t}` : ''}</span></div>`;
const nextBtn = () => `<button type="button" data-a="next">${st.i + 1 < st.qs.length ? 'Dalej' : 'Zobacz wynik'}</button>`;

function renderAct(s) {
  let h = '';
  if (st.done) {
    const m = st.pct >= 90 ? 'Świetnie! Brawo!' : st.pct >= 70 ? 'Bardzo dobrze!' : st.pct >= 50 ? 'Nieźle, powtórz jeszcze raz.' : 'Warto to jeszcze poćwiczyć.';
    h = `<button class="back" data-a="leave">← Wróć do zestawu</button><div class="done"><div class="big">${st.pct}%</div><h2 style="margin:14px 0 6px">${m}</h2><p class="mute">${esc(ACTS[act][0])} · ${esc(s.title)}</p><div class="row"><button data-a="act" data-v="${act}">Jeszcze raz</button><button class="ghost" data-a="leave">Inne ćwiczenie</button></div></div>${st.items?.length ? `<details class="pr-set" style="margin-top:18px"><summary>Zobacz moje odpowiedzi</summary>${answersHtml(st.items)}</details>` : ''}`;
  } else if (act === 'flash') {
    const w = st.q[0], done = st.total - st.q.length;
    h = head(done, st.total) + `<button class="flash" data-a="flip" aria-label="Odwróć kartę"><span class="w">${esc(w.en)}</span>${st.flip ? `<span class="t">${esc(w.pl)}</span>${w.ex ? `<span class="ex">${esc(w.ex)}</span>` : ''}` : '<span class="mute small">Kliknij, aby zobaczyć tłumaczenie</span>'}</button><div class="row" style="justify-content:center">${say(w.en + (st.flip && w.ex ? '. ' + w.ex : ''))}</div><div class="row">${st.flip ? '<button class="ghost" data-a="again">Jeszcze nie umiem</button><button data-a="know">Umiem</button>' : '<button data-a="flip">Pokaż tłumaczenie</button>'}</div>`;
  } else if (act === 'choose' || act === 'quiz') {
    const q = st.qs[st.i], isC = act === 'choose', opts = isC ? q.opts.map(o => o.en) : q.opts, ans = isC ? q.opts.indexOf(q.w) : q.ans;
    h = head(st.i, st.qs.length) + `<div class="q">${isC ? `Jak po angielsku: <span style="color:var(--link)">${esc(q.w.pl)}</span>?` : esc(q.q)}</div><div class="opts">${opts.map((o, k) => `<button data-a="pick" data-v="${k}" class="${st.pick != null ? (k === ans ? 'ok' : k === st.pick ? 'bad' : '') : ''}">${esc(o)}</button>`).join('')}</div>` +
      (st.pick != null ? `<div class="row">${isC ? say(q.w.en) : ''}${nextBtn()}</div>` : '');
  } else if (act === 'write') {
    const w = st.qs[st.i];
    h = head(st.i, st.qs.length) + `<div class="q">Napisz po angielsku: <span style="color:var(--link)">${esc(w.pl)}</span></div><form id="wf" autocomplete="off"><input id="wi" autocapitalize="off" spellcheck="false" ${st.res ? 'readonly' : ''} value="${esc(st.res ? st.res.val : '')}" aria-label="Twoja odpowiedź"><div class="row">${st.res ? `${say(w.en)}${nextBtn()}` : '<button>Sprawdź</button><button type="button" class="ghost" data-a="skip">Nie wiem</button>'}</div></form>` +
      (st.res ? `<div class="fb ${st.res.ok ? 'ok' : 'bad'}">${st.res.ok ? 'Dobrze!' : 'Poprawnie:'} ${esc(w.en)}${w.ex ? `<div style="font-weight:400;font-style:italic">${esc(w.ex)}</div>` : ''}</div>` : '');
  } else if (act === 'translate') {
    const w = st.qs[st.i];
    h = head(st.i, st.qs.length) + `<p class="mute" style="margin:0">Przetłumacz na angielski:</p><div class="q">${esc(w.pl)}</div><form id="tf" autocomplete="off"><textarea id="ti" rows="2" autocapitalize="off" spellcheck="false" ${st.res ? 'readonly' : ''} aria-label="Twoje tłumaczenie">${esc(st.res ? st.res.val : '')}</textarea><div class="row">${st.res ? (st.res.ok || st.res.judged ? `${say(w.en.split('/')[0])}${nextBtn()}` : `<button type="button" data-a="trOk">Moje też jest dobre</button><button type="button" class="ghost" data-a="trBad">Miałam/em błąd</button>`) : '<button>Sprawdź</button><button type="button" class="ghost" data-a="trSkip">Nie wiem</button>'}</div></form>` +
      (st.res ? `<div class="fb ${st.res.ok ? 'ok' : 'bad'}">${st.res.ok ? 'Dobrze!' : 'Przykładowe tłumaczenie:'} ${esc(w.en.split('/').join(' / '))}${!st.res.ok && !st.res.judged ? '<div style="font-weight:400">Porównaj ze swoją wersją. Tłumaczyć można na kilka sposobów, więc oceń sama/sam.</div>' : ''}</div>` : '');
  } else if (act === 'gaps') {
    let n = 0;
    h = head(null, null) + `<p class="mute">Wpisz brakujące słowa. Wskazówki w nawiasach okrągłych podpowiadają formę.</p><div id="gw">${st.items.map(parts => `<div class="gap">${parts.map(p => p.a != null ? `<input data-k="${n++}" size="${Math.max(6, p.a.split('/')[0].length + 2)}" autocapitalize="off" spellcheck="false" aria-label="luka">` : esc(p.t)).join('')}</div>`).join('')}</div><div class="row"><button data-a="check">Sprawdź</button></div><div id="gr"></div>`;
  } else if (act === 'listen') {
    const em = embed(st.link);
    h = head(null, null) + em + `<div class="row"><a href="${esc(st.link)}" target="_blank" rel="noopener" style="font-weight:700">${em ? 'Otwórz nagranie w nowej karcie ↗' : 'Otwórz nagranie (podcast / wideo) ↗'}</a></div>` +
      (st.qs.length ? `<h3 style="margin:24px 0 12px">Odpowiedz na pytania</h3><div id="lq">${st.qs.map((q, qi) => `<div class="gap" style="line-height:1.5"><strong>${qi + 1}. ${esc(q.q)}</strong><div class="opts" style="margin-top:10px">${q.opts.map((o, k) => `<button data-a="lpick" data-v="${qi}:${k}">${esc(o)}</button>`).join('')}</div></div>`).join('')}</div><div class="row"><button data-a="lcheck">Sprawdź odpowiedzi</button></div><div id="lr"></div>` : `<div class="row"><button data-a="readDone">Gotowe, wysłuchane</button></div>`) +
      (st.script ? `<details style="margin-top:20px"><summary style="cursor:pointer;font-weight:700">Pokaż transkrypcję</summary><div class="reading" style="margin-top:10px">${esc(st.script)}</div></details>` : '');
  } else if (act === 'read') {
    const em = st.link ? embed(st.link) : '';
    h = head(null, null) + em + `${st.text ? `<div class="reading">${esc(st.text)}</div>` : ''}<div class="row">${st.text && canSay ? `<button class="ghost" data-a="sayText">▶ Przeczytaj na głos</button>` : ''}${st.link ? `<a href="${esc(st.link)}" target="_blank" rel="noopener" style="align-self:center;font-weight:700">Otwórz link ↗</a>` : ''}<button data-a="readDone">Gotowe, przeczytane</button></div>`;
  }
  app.innerHTML = `<div class="stage">${h}</div>`;
  if (act === 'write' && !st.done && !st.res) document.getElementById('wi')?.focus();
  if (act === 'translate' && !st.done && !st.res) document.getElementById('ti')?.focus();
}
function checkGaps() {
  const ans = st.items.flatMap(parts => parts.filter(p => p.a != null).map(p => p.a)); let ok = 0;
  document.querySelectorAll('#gw input').forEach(inp => {
    const a = ans[+inp.dataset.k];
    if (inp.nextElementSibling?.classList?.contains('fix')) inp.nextElementSibling.remove();
    const good = alts(a).includes(norm(inp.value));
    inp.classList.toggle('ok', good); inp.classList.toggle('bad', !good);
    if (good) ok++; else inp.insertAdjacentHTML('afterend', `<span class="fix">→ ${esc(a.split('/')[0])}</span>`);
  });
  const log = []; let k = 0; const vals = [...document.querySelectorAll('#gw input')].map(i => i.value.trim());
  for (const parts of st.items) { const q = parts.map(p => p.a != null ? '___' : p.t).join(''); for (const p of parts) if (p.a != null) { const v = vals[k++] || ''; log.push({ q: cut(q), a: cut(v), c: cut(p.a.split('/')[0]), ok: alts(p.a).includes(norm(v)) }); } }
  const pct = Math.round(ok / ans.length * 100); record(cur, 'gaps', pct, log);
  document.getElementById('gr').innerHTML = `<div class="fb ${pct >= 70 ? 'ok' : 'bad'}">Wynik: ${ok} z ${ans.length} (${pct}%)</div><div class="row"><button data-a="act" data-v="gaps">Spróbuj ponownie</button><button class="ghost" data-a="leave">Inne ćwiczenie</button></div>`;
}

/* ---------- teacher ---------- */
function renderTeacher() {
  if (!owner) { tab = 'home'; return render(); }
  if (edit) return renderEditor();
  if (viewR) return renderLearner();
  const list = sets.slice().sort((a, b) => (b.created || 0) - (a.created || 0));
  const rs = results.filter(r => r.id !== me.uid || doneOf(r) > 0).sort((a, b) => lastOf(b) - lastOf(a));
  app.innerHTML = `<div class="panel"><section><div class="top"><h2 class="h" style="margin:0">Twoje zestawy</h2><div class="row" style="margin:0"><button data-a="new">+ Nowy zestaw</button>${list.length ? '' : '<button class="ghost" data-a="sample">Przykładowy zestaw</button>'}</div></div>
  ${list.length ? `<div class="list">${list.map(s => `<div class="item"><div><strong>${esc(s.title || 'Bez tytułu')}</strong> ${s.level ? `<span class="lvl">${esc(s.level)}</span>` : ''} ${s.visible === false ? '<span class="lvl" style="background:var(--sun);color:#1f1c2e">Szkic</span>' : fromBadge(s.from)}<div class="small mute">${esc(metaText(s))}</div></div><div class="btns"><button class="ghost small" data-a="open" data-v="${esc(s.id)}">Podgląd</button><button class="ghost small" data-a="edit" data-v="${esc(s.id)}">Edytuj</button><button class="ghost small" data-a="vis" data-v="${esc(s.id)}">${s.visible === false ? 'Pokaż kursantom' : 'Ukryj'}</button><button class="small" style="background:${delAsk === s.id ? 'var(--bad)' : 'transparent'};color:${delAsk === s.id ? '#fff' : 'var(--bad)'};border:2px solid var(--line)" data-a="del" data-v="${esc(s.id)}">${delAsk === s.id ? 'Na pewno usunąć?' : 'Usuń'}</button></div></div>`).join('')}</div>` : '<p class="mute">Nie masz jeszcze zestawów. Kliknij „Nowy zestaw”.</p>'}</section>
  <section><h2 class="h">Postępy kursantów</h2>${rs.length ? `<table class="stack"><thead><tr><th>Kursant</th><th>Ostatnio</th><th>Seria</th><th>Ukończone</th><th>Średni wynik</th><th></th></tr></thead><tbody>${rs.map(r => { const a = avgOf(r), l = lastOf(r); return `<tr><td><strong>${esc(r.name || 'Bez imienia')}</strong>${r.id === me.uid ? ' <span class="small mute">(Ty)</span>' : ''}</td><td>${l ? esc(new Date(l).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })) : '–'}</td><td>${streakOf(r.days)} dni</td><td>${doneOf(r)}</td><td>${a == null ? '–' : a + '%'}</td><td><button class="small ghost" data-a="viewr" data-v="${esc(r.id)}">Odpowiedzi</button> ${r.id === me.uid ? '' : `<button class="small ghost" data-a="rmres" data-v="${esc(r.id)}">${delAsk === 'r:' + r.id ? 'Na pewno?' : 'Usuń'}</button>`}</td></tr>`; }).join('')}</tbody></table>` : '<p class="mute">Gdy kursanci zaczną ćwiczyć, zobaczysz tu ich wyniki.</p>'}</section>
  ${topicsSection()}
  ${speakSection()}
  ${challengeSection()}
  <section class="help"><strong>Jak dać dostęp kursantom?</strong> Wyślij im po prostu adres tej strony: <code>${esc(location.origin + location.pathname)}</code>. Na telefonie mogą wybrać w przeglądarce „Dodaj do ekranu głównego”, a wtedy będą mieć ikonkę jak w aplikacji.</section>
  <section class="help" style="margin-bottom:14px"><strong>Wklej zestaw z Claude</strong><p style="margin:4px 0 10px">W wersji Claude kliknij przy zestawie „Kopiuj dla kursantów”, a potem wklej tutaj i kliknij „Dodaj zestaw”.</p><textarea id="pasteSet" rows="3" placeholder="Wklej tutaj skopiowany zestaw" style="width:100%"></textarea><div class="row" style="margin:10px 0 0"><button class="small" data-a="pasteSet">Dodaj zestaw</button></div></section>
  <section class="help"><strong>Kopia zapasowa</strong><p style="margin:4px 0 10px">Pobierz wszystkie zestawy do pliku albo wczytaj je z wcześniej pobranej kopii.</p><div class="row" style="margin:0"><button class="ghost small" data-a="export">Pobierz kopię materiałów</button><label class="small" style="align-self:center;font-weight:700;cursor:pointer;color:var(--link)">Wczytaj kopię<input type="file" id="imp" accept="application/json,.json" style="display:none"></label></div></section></div>`;
}

function topicsSection() {
  const list = speakTopics.slice().sort((a, b) => String(a.from || '').localeCompare(String(b.from || '')) || (a.created || 0) - (b.created || 0));
  return `<section><h2 class="h">Mów śmiało: Twoje tematy</h2><p class="mute" style="margin-top:-8px">Tematy do mówienia przez 30 sekund (poziom 3) i pytania o opinię dla zaawansowanych (poziom 5, 60–90 sekund). Gdy dodasz własne tematy do danego poziomu, kursanci dostają je zamiast tematów wbudowanych. Każdy temat pojawi się od wybranego dnia.</p>
  ${list.length ? `<div class="list" style="margin-bottom:16px">${list.map(t => `<div class="item"><div><strong>${esc(t.topic)}</strong> <span class="lvl">Poziom ${+t.level === 5 ? 5 : 3}</span> ${fromBadge(t.from)}<div class="small mute">${esc(t.pl || '')}${t.hints?.length ? ' · podpowiedzi: ' + esc(t.hints.join(', ')) : ''}${t.from && !isFuture(t.from) ? ' · widoczny od ' + esc(plDate(t.from)) : ''}</div></div><div class="btns"><button class="ghost small" data-a="tEdit" data-v="${esc(t.id)}">Edytuj</button><button class="small" style="background:${delAsk === 't:' + t.id ? 'var(--bad)' : 'transparent'};color:${delAsk === 't:' + t.id ? '#fff' : 'var(--bad)'};border:2px solid var(--line)" data-a="tDel" data-v="${esc(t.id)}">${delAsk === 't:' + t.id ? 'Na pewno?' : 'Usuń'}</button></div></div>`).join('')}</div>` : ''}
  <form id="tp" class="help" autocomplete="off"><strong>${tEdit ? 'Edytuj temat' : 'Dodaj temat'}</strong>
  <label style="margin-top:10px">Poziom<select name="lvl"><option value="3" ${+tEdit?.level === 5 ? '' : 'selected'}>Poziom 3: 30 sekund</option><option value="5" ${+tEdit?.level === 5 ? 'selected' : ''}>Poziom 5: Mów dłużej (zaawansowani)</option></select></label>
  <div class="two" style="margin-top:10px"><label>Temat po angielsku<input name="topic" required maxlength="100" value="${esc(tEdit?.topic || '')}" placeholder="np. My favourite holiday"></label><label>Po polsku<input name="pl" maxlength="100" value="${esc(tEdit?.pl || '')}" placeholder="np. Moje ulubione święto"></label></div>
  <div class="two"><label>Pokaż od dnia<input type="date" name="from" value="${esc(tEdit?.from || '')}"></label><label>Podpowiedzi (oddziel przecinkami)<input name="hints" maxlength="200" value="${esc((tEdit?.hints || []).join(', '))}" placeholder="np. Christmas, family, presents"></label></div>
  <div class="row" style="margin:0"><button>${tEdit ? 'Zapisz zmiany' : 'Dodaj temat'}</button>${tEdit ? '<button type="button" class="ghost" data-a="tCancel">Anuluj</button>' : ''}</div></form></section>`;
}
let tEdit = null;
function challengeSection() {
  const rows = challenges.flatMap(c => Object.entries(c.m || {}).filter(([, e]) => e?.drawn?.length).map(([k, e]) => ({ c, k, e }))).sort((a, b) => (b.e.ts || 0) - (a.e.ts || 0));
  return `<section><h2 class="h">Wyzwania na żywo</h2><p class="mute" style="margin-top:-8px">Kursant losuje 3 słówka z zestawu albo 3 phrasale z misji Mission Phrasal Verbs i ma ich użyć na zajęciach. Kliknij słowo, gdy usłyszysz je w rozmowie. Kliknij jeszcze raz, żeby cofnąć. Kursant też może odhaczać sam.</p>
  ${rows.length ? `<table class="stack"><thead><tr><th>Kursant</th><th>Zestaw / misja</th><th>Do użycia</th><th>Zaliczone</th></tr></thead><tbody>${rows.map(({ c, k, e }) => `<tr><td><strong>${esc(c.name || 'Bez imienia')}</strong></td><td>${esc(k.startsWith('set:') ? (sets.find(x => x.id === k.slice(4))?.title || 'Usunięty zestaw') : 'Phrasal Verbs, ' + k.replace('pv-', 'misja '))}</td><td><div class="pv-chips">${e.drawn.map(p => { const u = (e.used || []).find(x => x.p === p); return `<button class="small ${u ? 'pv-used' : ''}" data-a="chT" data-v="${esc(c.id + '|' + k + '|' + p)}" title="${u ? (u.by === 'teacher' ? 'Odhaczone przez Ciebie' : 'Odhaczone przez kursanta') : 'Kliknij, gdy kursant użyje'}">${u ? '✓ ' : ''}${esc(p)}${u ? (u.by === 'teacher' ? ' (L)' : ' (K)') : ''}</button>`; }).join('')}</div>${liveDone(e) ? '<span class="small score">Wyzwanie zaliczone</span>' : ''}</td><td>${e.done || 0}</td></tr>`).join('')}</tbody></table><p class="small mute">K = odhaczył kursant, L = odhaczyła lektorka.</p>` : '<p class="mute">Gdy kursanci przyjmą wyzwanie w zestawie albo w Mission Phrasal Verbs, zobaczysz je tutaj.</p>'}</section>`;
}
function speakSection() {
  const ls = learners.filter(l => l.stats?.n).sort((a, b) => (b.stats.last || 0) - (a.stats.last || 0));
  const mins = ms => ms >= 60000 ? Math.round(ms / 60000) + ' min' : Math.round(ms / 1000) + ' s';
  const avg = (t, k) => (t[k] / t.rated).toFixed(1).replace('.', ',');
  return `<section><h2 class="h">Mów śmiało: postępy kursantów</h2>${ls.length ? `<table class="stack"><thead><tr><th>Kursant</th><th>Ostatnio</th><th>Poziom</th><th>Ćwiczenia</th><th>Czas mówienia</th><th>Seria</th><th>Stres przed → po</th></tr></thead><tbody>${ls.map(l => { const t = l.stats; return `<tr><td><strong>${esc(l.name || 'Bez imienia')}</strong>${l.id === me.uid ? ' <span class="small mute">(Ty)</span>' : ''}</td><td>${t.last ? esc(new Date(t.last).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })) : '–'}</td><td>${esc(l.level)}: ${esc(STEPS[(l.level || 1) - 1]?.name || '')}</td><td>${t.n}</td><td>${mins(t.ms || 0)}</td><td>${speakStreak(t.days)} ${speakStreak(t.days) === 1 ? 'dzień' : 'dni'}</td><td>${t.rated ? avg(t, 'before') + ' → ' + avg(t, 'after') : '–'}</td></tr>`; }).join('')}</tbody></table>` : '<p class="mute">Gdy kursanci zrobią pierwsze ćwiczenie w „Mów śmiało”, zobaczysz tu ich postępy.</p>'}</section>`;
}

const CLAUDE_PROMPT = `Jestem nauczycielką angielskiego. Z materiału z lekcji, który załączam, przygotuj ćwiczenia dla polskich kursantów. Opieraj się na słownictwie, gramatyce i tematach z materiału. Poziom dobierz do materiału.
Zwróć WYŁĄCZNIE obiekt JSON (bez żadnego innego tekstu) w tym kształcie:
{"title":"krótki tytuł po polsku","level":"jeden z: A1, A2, B1, B2, C1, C2","topic":"jedno zdanie opisu po polsku",
"words":[{"en":"angielskie słowo lub zwrot","pl":"polskie tłumaczenie","ex":"krótkie angielskie zdanie przykładowe"}],
"gaps":["angielskie zdanie, w którym brakujące słowo jest w nawiasach kwadratowych, a podpowiedź w okrągłych, np. She [has lived] (live) here since 2019."],
"translate":[{"pl":"polskie zdanie","en":"angielskie tłumaczenie; inne poprawne wersje oddziel znakiem /"}],
"quiz":[{"q":"pytanie","options":["odpowiedź","odpowiedź","odpowiedź"],"correct":0}],
"text":"tekst, dialog lub zasada gramatyczna z materiału do przeczytania; pusty, jeśli nie ma"}
Przygotuj 8–20 słówek, 5–10 zdań z lukami, 5–8 zdań do tłumaczenia i 4–8 pytań quizowych. Nie używaj w treści znaków | ani =.`;

function renderEditor() {
  const s = edit;
  app.innerHTML = `<button class="back" data-a="cancel">← Wróć do panelu</button><h2 class="h">${s.id ? 'Edytuj zestaw' : 'Nowy zestaw'}</h2>
  <div class="help" style="margin-bottom:16px;border:2px solid var(--brand)"><strong style="font-size:18px">Wgraj PDF, a ćwiczenia przygotują się same</strong>
  <p style="margin:4px 0 10px">Wybierz plik PDF z lekcji (do 15 MB). Słówka, luki, tłumaczenia, quiz i tekst trafią do pól poniżej. Przed zapisaniem możesz je sprawdzić i poprawić.</p>
  <label style="font-weight:700">Plik PDF<input type="file" id="pdf" accept="application/pdf,.pdf"></label><p id="pdfs" style="margin:10px 0 0;font-weight:700"></p></div>
  <details class="help" style="margin-bottom:22px"><summary style="cursor:pointer;font-weight:700">Inny sposób: przygotuj zestaw w Claude</summary>
  <ol style="margin:8px 0 12px;padding-left:22px"><li>Kliknij „Kopiuj polecenie”.</li><li>Otwórz <a href="https://claude.ai/new" target="_blank" rel="noopener">claude.ai</a>, załącz swój PDF, wklej polecenie i wyślij.</li><li>Skopiuj odpowiedź Claude, wklej ją w pole poniżej i kliknij „Wypełnij pola”.</li></ol>
  <div class="row" style="margin:0 0 10px"><button type="button" class="ghost" data-a="copyPrompt">Kopiuj polecenie</button></div>
  <textarea id="aijson" rows="3" placeholder="Tu wklej odpowiedź od Claude (zaczyna się od { )"></textarea>
  <div class="row" style="margin-top:10px"><button type="button" data-a="fill">Wypełnij pola</button></div><p id="ais" style="margin:10px 0 0;font-weight:700"></p></details>
  <form id="ed"><label>Tytuł<input name="title" required value="${esc(s.title || '')}" placeholder="np. Present Perfect – lekcja 5"></label>
  <div class="two"><label>Poziom<select name="level"><option value="">–</option>${LEVELS.map(l => `<option ${s.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>Temat lub krótki opis<input name="topic" value="${esc(s.topic || '')}" placeholder="np. Słownictwo: podróże"></label></div>
  <label>Słówka i zwroty<small>Jedna linia = jedno słówko: <b>angielski - polski - przykładowe zdanie</b> (zdanie opcjonalne). Kilka poprawnych wersji oddziel ukośnikiem /.</small><textarea name="words" rows="8" placeholder="suitcase - walizka - I packed my suitcase last night.&#10;to get on - wsiadać - We got on the train at 7.">${esc(s.words || '')}</textarea></label>
  <label>Zdania z lukami<small>Odpowiedź wpisz w nawiasy kwadratowe. Podpowiedź możesz dodać w okrągłych. Kilka poprawnych odpowiedzi oddziel /.</small><textarea name="gaps" rows="6" placeholder="She [has lived/'s lived] (live) in London since 2019.&#10;I [went] (go) to Spain last summer.">${esc(s.gaps || '')}</textarea></label>
  <label>Tłumaczenie zdań<small>Jedna linia = jedno zdanie: <b>polskie zdanie = angielskie tłumaczenie</b>. Kilka poprawnych wersji oddziel /.</small><textarea name="translate" rows="5" placeholder="Byłam w Londynie dwa razy. = I have been to London twice. / I've been to London twice.">${esc(s.translate || '')}</textarea></label>
  <label>Quiz<small>Jedna linia = jedno pytanie: <b>pytanie | *poprawna | błędna | błędna</b>. Gwiazdka oznacza poprawną odpowiedź.</small><textarea name="quiz" rows="5" placeholder="Which is correct? | *I have never been to Paris. | I never was to Paris. | I have never went to Paris.">${esc(s.quiz || '')}</textarea></label>
  <fieldset style="border:2px solid var(--line);border-radius:14px;padding:16px;margin:0 0 14px"><legend style="font-weight:800;padding:0 6px">Słuchanie</legend>
  <label>Link do nagrania<small>YouTube i pliki z Google Drive odtworzą się w aplikacji. Plik audio lub wideo wgraj na swój Google Drive, ustaw „Każda osoba mająca link” i wklej tu link. Inne strony (podcasty, Spotify) otworzą się w nowej karcie.</small><input name="listenLink" type="url" value="${esc(s.listenLink || '')}" placeholder="https://"></label>
  <label>Pytania do nagrania<small>Ten sam zapis co w quizie: <b>pytanie | *poprawna | błędna | błędna</b>.</small><textarea name="listenQs" rows="4" placeholder="Where does the speaker live? | *In Manchester | In London | In Dublin">${esc(s.listenQs || '')}</textarea></label>
  <label style="margin:0">Transkrypcja (opcjonalnie)<small>Kursant może ją odkryć po wysłuchaniu.</small><textarea name="listenScript" rows="4">${esc(s.listenScript || '')}</textarea></label></fieldset>
  <label>Tekst do czytania lub notatka z lekcji<textarea name="text" rows="7" placeholder="Wklej tekst, dialog albo zasady gramatyczne.">${esc(s.text || '')}</textarea></label>
  <label>Link (np. film, piosenka, artykuł)<input name="link" type="url" value="${esc(s.link || '')}" placeholder="https://"></label>
  <label>Pokaż kursantom od dnia<small>Zostaw puste, żeby zestaw był widoczny od razu. Jeśli wybierzesz datę, zestaw sam pojawi się kursantom tego dnia. Ty widzisz go już teraz.</small><input type="date" name="from" value="${esc(s.from || '')}" style="max-width:220px"></label>
  <label class="check"><input type="checkbox" name="visible" ${s.visible !== false ? 'checked' : ''}> Widoczny dla kursantów</label>
  <p id="pv" class="mute"></p><div class="row"><button>Zapisz zestaw</button><button type="button" class="ghost" data-a="cancel">Anuluj</button></div></form>`;
  preview();
}
const FIELDS = ['title', 'level', 'topic', 'words', 'gaps', 'translate', 'quiz', 'listenLink', 'listenQs', 'listenScript', 'text', 'link', 'from'];
function formObj() { const f = document.getElementById('ed'), o = {}; for (const n of FIELDS) o[n] = f.elements[n].value.trim(); o.visible = f.elements.visible.checked; return o; }
function preview() { const el = document.getElementById('pv'); if (el) el.textContent = 'Ćwiczenia z tego zestawu: ' + (avail(formObj()).map(a => ACTS[a][0]).join(', ') || 'jeszcze żadne (dodaj materiały)'); }
const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
async function saveSet() {
  const o = formObj();
  if (!o.title) return toast('Dodaj tytuł zestawu.');
  if ((o.link && !https(o.link)) || (o.listenLink && !https(o.listenLink))) return toast('Link musi zaczynać się od https://');
  if (busy) return; busy = true;
  const id = edit.id || newId();
  try { await setDoc(doc(db, 'sets', id), { ...o, created: edit.created || Date.now(), updated: Date.now() }); edit = null; toast('Zapisano zestaw.'); render(); }
  catch (e) { console.warn(e); toast('Nie udało się zapisać. Spróbuj ponownie.'); }
  finally { busy = false; }
}
function fillForm(r) {
  const f = document.getElementById('ed'); if (!f) return;
  const cl = s => String(s ?? '').replace(/[\r\n]+/g, ' ').trim(), arr = x => Array.isArray(x) ? x : [];
  const put = (n, v) => { if (!v) return; const el = f.elements[n]; el.value = el.value.trim() ? el.value.trim() + '\n' + v : v; };
  if (r.title && !f.elements.title.value.trim()) f.elements.title.value = cl(r.title);
  if (LEVELS.includes(r.level) && !f.elements.level.value) f.elements.level.value = r.level;
  if (r.topic && !f.elements.topic.value.trim()) f.elements.topic.value = cl(r.topic);
  put('words', arr(r.words).filter(w => w && w.en && w.pl).map(w => [cl(w.en), cl(w.pl), cl(w.ex)].filter(Boolean).join(' - ')).join('\n'));
  put('gaps', arr(r.gaps).map(cl).filter(g => /\[[^\]]+\]/.test(g)).join('\n'));
  put('translate', arr(r.translate).filter(t => t && t.pl && t.en).map(t => cl(t.pl).replace(/=/g, '-') + ' = ' + cl(t.en).replace(/=/g, '-')).join('\n'));
  put('quiz', arr(r.quiz).filter(q => q && q.q && Array.isArray(q.options) && q.options.length > 1).map(q => [cl(q.q).replace(/\|/g, '/'), ...q.options.map((o, i) => (i === +q.correct ? '*' : '') + cl(o).replace(/\|/g, '/'))].join(' | ')).join('\n'));
  if (r.text && !f.elements.text.value.trim()) f.elements.text.value = String(r.text).trim();
  preview();
}
let pdfBusy = false;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
async function pdfToSet(file) {
  const el = document.getElementById('pdfs'), inp = document.getElementById('pdf'); if (!file || pdfBusy) return;
  if (file.size > 15 * 1024 * 1024) { el.textContent = 'Ten plik jest większy niż 15 MB. Spróbuj mniejszego albo podziel go na części.'; return; }
  pdfBusy = true; inp.disabled = true; el.textContent = 'Czytam PDF…';
  try {
    const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(file); });
    aiInst = aiInst || getAI(fb, { backend: new GoogleAIBackend() });
    let res = null, lastErr = null;
    for (const m of AI_MODELS) {
      try { const model = getGenerativeModel(aiInst, { model: m, generationConfig: { responseMimeType: 'application/json' } }); res = await withTimeout(model.generateContent([CLAUDE_PROMPT.replace('Zwróć WYŁĄCZNIE', 'Materiał jest w załączonym pliku PDF. Zwróć WYŁĄCZNIE'), { inlineData: { data, mimeType: 'application/pdf' } }]), 45000); break; }
      catch (e) { lastErr = e; console.warn(m, e); if (!/not found|404|not supported/i.test(String(e?.message)) || /config not found/i.test(String(e?.message))) break; }
    }
    if (!res) { console.warn('AI niedostępne, czytam PDF lokalnie', lastErr); await localPdf(file, el); return; }
    const txt = res.response.text(), a = txt.indexOf('{'), b = txt.lastIndexOf('}');
    fillForm(JSON.parse(txt.slice(a, b + 1)));
    el.textContent = 'Gotowe! Sprawdź pola poniżej, popraw, co trzeba, i kliknij „Zapisz zestaw”.';
    document.querySelector('#ed [name=words]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) {
    console.warn(e);
    try { await localPdf(file, el); return; } catch (e2) { console.warn(e2); }
    const m = String(e?.message || e);
    el.textContent = /api-not-enabled|not been used|disabled|SERVICE_DISABLED|PERMISSION_DENIED|403|config not found|FAILED_PRECONDITION/i.test(m) ? 'Automatyczne czytanie PDF nie jest jeszcze włączone w Firebase (AI Logic). Na razie możesz użyć sposobu „Przygotuj zestaw w Claude” poniżej.'
      : m === 'timeout' ? 'Przygotowanie trwa za długo, więc przerwałam. Spróbuj ponownie za chwilę albo użyj sposobu z Claude poniżej.'
      : /quota|429|RESOURCE_EXHAUSTED/i.test(m) ? 'Na dziś wykorzystano darmowy limit. Spróbuj za kilka minut albo użyj sposobu z Claude poniżej.'
      : 'Nie udało się przygotować ćwiczeń z tego pliku. Spróbuj ponownie albo użyj sposobu z Claude poniżej.';
  } finally { pdfBusy = false; if (inp) { inp.disabled = false; inp.value = ''; } }
}
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
async function pdfLib() { if (window.pdfjsLib) return window.pdfjsLib; const b = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/'; await loadScript(b + 'pdf.min.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = b + 'pdf.worker.min.js'; return window.pdfjsLib; }
async function localPdf(file, el) {
  el.textContent = 'Czytam PDF…';
  const lib = await pdfLib(), pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const lines = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
    el.textContent = `Czytam stronę ${p} z ${pdf.numPages}…`;
    const items = (await (await pdf.getPage(p)).getTextContent()).items; let cur = '', y = null;
    for (const it of items) { const iy = Math.round(it.transform[5]); if (y !== null && Math.abs(iy - y) > 3) { lines.push(cur); cur = ''; } cur += (cur && !cur.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str; y = iy; if (it.hasEOL) { lines.push(cur); cur = ''; y = null; } }
    if (cur) lines.push(cur); lines.push('');
  }
  const W = [], G = [], T = [], Q = [], X = [];
  for (let l of lines) {
    l = l.replace(/\s+/g, ' ').trim(); if (!l) { if (X.length && X[X.length - 1] !== '') X.push(''); continue; }
    const s = l.replace(/^(\d+[.)]|[-•●▪*])\s*/, '');
    let m;
    if (/\[[^\]]+\]/.test(s)) G.push(s);
    else if (s.split('|').length >= 3) Q.push(s);
    else if ((m = s.match(/^(.{2,120}?)\s*=\s*(.{2,})$/))) T.push(m[1].trim() + ' = ' + m[2].trim());
    else if ((m = s.match(/^(.{1,60}?)\s+[-–—:]\s+(.{1,80})$/)) && m[1].split(' ').length <= 6) W.push(m[1].trim() + ' - ' + m[2].trim().replace(/\s+[-–—]\s+/, ' - '));
    else X.push(l);
  }
  const f = document.getElementById('ed'); if (!f) return;
  const put = (n, v) => { if (!v) return; const e = f.elements[n]; e.value = e.value.trim() ? e.value.trim() + '\n' + v : v; };
  if (!f.elements.title.value.trim()) f.elements.title.value = file.name.replace(/\.pdf$/i, '');
  put('words', W.join('\n')); put('gaps', G.join('\n')); put('translate', T.join('\n')); put('quiz', Q.join('\n'));
  const txt = X.join('\n').replace(/\n{3,}/g, '\n\n').trim(); if (txt) put('text', txt);
  preview();
  if (!W.length && !G.length && !T.length && !Q.length && !txt) { el.textContent = 'Nie znalazłam tekstu w tym PDF-ie (to może być skan). Wpisz materiał ręcznie poniżej.'; return; }
  const parts = []; if (W.length) parts.push(W.length + ' słówek'); if (G.length) parts.push(G.length + ' zdań z lukami'); if (T.length) parts.push(T.length + ' zdań do tłumaczenia'); if (Q.length) parts.push(Q.length + ' pytań'); if (txt) parts.push('tekst do czytania');
  el.textContent = 'Wczytano z PDF-a: ' + parts.join(', ') + '. Sprawdź pola poniżej i kliknij „Zapisz zestaw”.';
  document.querySelector('#ed [name=words]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function fillFromPaste() {
  const st2 = document.getElementById('ais'), raw = document.getElementById('aijson').value, a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) { st2.textContent = 'Nie widzę tu odpowiedzi od Claude. Wklej cały tekst, który zaczyna się od {.'; return; }
  try { fillForm(JSON.parse(raw.slice(a, b + 1))); st2.textContent = 'Gotowe! Sprawdź pola poniżej, popraw, co trzeba, i kliknij „Zapisz zestaw”.'; document.querySelector('#ed [name=words]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  catch { st2.textContent = 'Nie udało się odczytać odpowiedzi. Skopiuj ją jeszcze raz w całości.'; }
}
function exportSets() {
  const blob = new Blob([JSON.stringify(sets, null, 2)], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'cwiczymy-angielski-kopia-' + today() + '.json'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function saveImported(arr) {
  let n = 0;
  for (const s of arr) { if (!s || typeof s !== 'object' || !s.title) continue; const o = {}; for (const k of FIELDS) o[k] = String(s[k] ?? ''); o.visible = s.visible !== false; o.created = +s.created || Date.now(); o.updated = Date.now(); const id = /^[\w-]{1,60}$/.test(s.id || '') ? s.id : newId(); await setDoc(doc(db, 'sets', id), o); n++; }
  return n;
}
async function pasteSet() {
  const t = document.getElementById('pasteSet'), raw = (t?.value || '').trim(); if (!raw || busy) return;
  let data; try { const a = raw.search(/[[{]/); data = JSON.parse(raw.slice(a)); } catch { toast('Nie udało się odczytać zestawu. Skopiuj go w Claude jeszcze raz i wklej całość.'); return; }
  busy = true;
  try { const arr = Array.isArray(data) ? data : [data], ex = arr.filter(s => s?.id && sets.some(x => x.id === s.id)).length, n = await saveImported(arr); if (!n) toast('W tym tekście nie ma zestawu.'); else { t.value = ''; toast(n === 1 ? (ex ? 'Zaktualizowano zestaw. Kursanci już go widzą.' : 'Dodano zestaw. Kursanci już go widzą.') : `Dodano zestawy: ${n}.`); } }
  catch (e) { console.warn(e); toast('Nie udało się zapisać zestawu. Spróbuj jeszcze raz.'); }
  busy = false;
}
async function importSets(file) {
  try {
    const arr = JSON.parse(await file.text()); if (!Array.isArray(arr)) throw 0;
    let n = 0;
    for (const s of arr) { if (!s || typeof s !== 'object' || !s.title) continue; const o = {}; for (const k of FIELDS) o[k] = String(s[k] ?? ''); o.visible = s.visible !== false; o.created = +s.created || Date.now(); o.updated = Date.now(); const id = /^[\w-]{1,60}$/.test(s.id || '') ? s.id : newId(); await setDoc(doc(db, 'sets', id), o); n++; }
    toast(`Wczytano zestawy: ${n}.`);
  } catch { toast('To nie jest plik z kopią materiałów.'); }
}
const SAMPLE = {
  title: 'Podróże: lotnisko i hotel (przykład)', level: 'A2', topic: 'Przykładowy zestaw – możesz go edytować albo usunąć',
  words: 'suitcase - walizka - I packed my suitcase last night.\nboarding pass - karta pokładowa - Please show your boarding pass.\nto check in - zameldować się / odprawić się - We checked in at the hotel at 3 pm.\ndelayed - opóźniony - Our flight was delayed by two hours.\nroom key - klucz do pokoju - Can I have my room key, please?\nto get on - wsiadać - We got on the plane at 7.\ndeparture - odlot / wyjazd - Departure is at 9:15.\nluggage - bagaż - How much luggage do you have?',
  gaps: 'Our flight [was] (be) delayed yesterday.\nWe [checked] (check) in at the hotel at 3 pm.\nI have never [been] (be) to Spain.\nCould you tell me where the gate [is]?',
  translate: 'Mój lot jest opóźniony. = My flight is delayed. / My flight has been delayed.\nGdzie jest mój bagaż? = Where is my luggage?\nChciałabym się zameldować. = I would like to check in. / I\'d like to check in.\nNigdy nie byłam w Hiszpanii. = I have never been to Spain. / I\'ve never been to Spain.',
  quiz: 'Which sentence is correct? | *I have never been to London. | I never have been to London. | I have never went to London.\nAt the airport you show your... | dinner | *boarding pass | room key\n\'Departure\' means... | przylot | *odlot | bagaż',
  listenLink: '', listenQs: '', listenScript: '',
  text: 'At the hotel reception\n\nReceptionist: Good afternoon! How can I help you?\nGuest: Hi, I have a reservation. My name is Anna Nowak.\nReceptionist: Let me check... Yes, a double room for three nights. Here is your room key.\nGuest: Thank you. What time is breakfast?\nReceptionist: From 7 to 10 am, on the first floor.',
  link: '', visible: true
};

/* ---------- auth ---------- */
async function googleLogin() {
  try { await signInWithPopup(auth, google); }
  catch (e) { console.warn(e); if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request') toast(e?.code === 'auth/unauthorized-domain' ? 'Ta strona nie jest jeszcze dodana w ustawieniach Firebase (Authorized domains).' : 'Nie udało się zalogować przez Google.'); }
}
async function linkGoogle() {
  try { await linkWithPopup(auth.currentUser, google); isGoogle = true; await saveProg(); render(); toast('Gotowe! Postępy są teraz na Twoim koncie Google.'); }
  catch (e) {
    console.warn(e);
    if (e?.code === 'auth/credential-already-in-use') toast('To konto Google jest już używane w aplikacji. Wyloguj się i zaloguj nim bezpośrednio.');
    else if (e?.code !== 'auth/popup-closed-by-user') toast('Nie udało się połączyć z kontem Google.');
  }
}
async function becomeTeacher() {
  if (!isGoogle) { toast('Najpierw zaloguj się kontem Google.'); await googleLogin(); return; }
  try {
    const o = await getDoc(doc(db, 'meta', 'owner'));
    if (o.exists()) { ownerUid = o.data().uid; owner = ownerUid === me.uid; if (!owner) return toast('Panel nauczyciela jest przypisany do innego konta.'); }
    else { await setDoc(doc(db, 'meta', 'owner'), { uid: me.uid, at: Date.now() }); ownerUid = me.uid; owner = true; }
    startTeacher(); tab = 'teacher'; render(); toast('Panel nauczyciela jest Twój.');
  } catch (e) { console.warn(e); toast('Nie udało się otworzyć panelu nauczyciela.'); }
}
function startTeacher() {
  if (startTeacher.on) return; startTeacher.on = true;
  unsubs.push(onSnapshot(collection(db, 'challenges'), snap => { challenges = snap.docs.map(d => ({ ...d.data(), id: d.id })); if (tab === 'teacher' && !edit && !viewR) render(); }, e => console.warn(e)));
  unsubs.push(onSnapshot(collection(db, 'results'), snap => { results = snap.docs.map(d => ({ ...d.data(), id: d.id })); if (tab === 'teacher' && !edit && !viewR) render(); }, e => console.warn(e)));
  unsubs.push(onSnapshot(collection(db, 'users'), snap => { learners = snap.docs.map(d => ({ ...d.data(), id: d.id })); if (tab === 'teacher' && !edit) render(); }, e => console.warn(e)));
}
function stopAll() { leaveSpeak(); unsubs.forEach(u => { try { u(); } catch { } }); unsubs = []; startTeacher.on = false; }

onAuthStateChanged(auth, async u => {
  stopAll();
  me = u; sets = []; setsReady = false; results = []; learners = []; prog = { name: '', sets: {}, days: [], ans: {}, hist: [], talks: [] }; progReady = false; viewR = null; owner = false; tab = 'home'; cur = null; act = null; edit = null;
  if (!u) { render(); return; }
  isGoogle = u.providerData.some(p => p.providerId === 'google.com');
  const timer = setTimeout(() => { if (!setsReady) { loadErr = 'Nie udało się wczytać materiałów. Odśwież stronę.'; safeRender(); } }, 12000);
  unsubs.push(onSnapshot(collection(db, 'speakTopics'), snap => { speakTopics = snap.docs.map(d => ({ ...d.data(), id: d.id })); if (tab === 'teacher' && !edit && !document.activeElement?.closest?.('#tp')) render(); }, e => console.warn(e)));
  unsubs.push(onSnapshot(collection(db, 'sets'), snap => { clearTimeout(timer); sets = snap.docs.map(d => ({ ...d.data(), id: d.id })); setsReady = true; loadErr = ''; if (tab === 'set' && act && !sets.some(x => x.id === cur)) act = null; safeRender(); }, e => { clearTimeout(timer); console.warn(e); loadErr = 'Nie udało się wczytać materiałów. Odśwież stronę.'; safeRender(); }));
  myCh = null; unsubs.push(onSnapshot(doc(db, 'challenges', u.uid), snap => { myCh = snap.exists() ? snap.data() : null; pvOff?.refresh?.(); if (tab === 'set' && !act) render(); }, e => console.warn(e)));
  try { await loadProg(); } catch (e) { console.warn(e); }
  if (!prog.name) { prog.name = pendingName || (isGoogle ? (u.displayName || '').split(' ')[0] : '') || ''; if (prog.name) saveProg(); }
  pendingName = '';
  try { const o = await getDoc(doc(db, 'meta', 'owner')); ownerUid = o.exists() ? o.data().uid : null; owner = !!ownerUid && ownerUid === u.uid; } catch { owner = false; }
  if (owner) startTeacher();
  render();
});

/* ---------- events ---------- */
nav.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; cur = null; act = null; edit = null; viewR = null; render(); scrollTo(0, 0); });
foot.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
  if (a === 'link') linkGoogle();
  if (a === 'logout') signOut(auth);
  if (a === 'rename') { tab = 'home'; act = null; edit = null; renderName(); scrollTo(0, 0); }
  if (a === 'teach') becomeTeacher();
});
app.addEventListener('input', e => { if (e.target.closest('#ed')) preview(); });
app.addEventListener('change', e => { if (e.target.id === 'pdf') pdfToSet(e.target.files[0]); if (e.target.id === 'imp' && e.target.files[0]) importSets(e.target.files[0]); });
app.addEventListener('submit', async e => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'lg') { const n = document.getElementById('lgn').value.trim(); if (!n || busy) return; busy = true; pendingName = n; try { await signInAnonymously(auth); } catch (er) { console.warn(er); toast('Nie udało się wejść. Sprawdź internet i spróbuj ponownie.'); } busy = false; }
  if (id === 'nm') { const n = document.getElementById('nmi').value.trim(); if (!n) return; prog.name = n; await saveProg(); render(); }
  if (id === 'ed') saveSet();
  if (id === 'tp') {
    const f = e.target, g = n => f.elements[n].value.trim(), topic = g('topic'); if (!topic || busy) return; busy = true;
    const tid = tEdit?.id || newId(), o = { topic, level: +g('lvl') === 5 ? 5 : 3, pl: g('pl'), hints: g('hints').split(',').map(x => x.trim()).filter(Boolean).slice(0, 8), from: g('from'), created: tEdit?.created || Date.now(), updated: Date.now() };
    try { await setDoc(doc(db, 'speakTopics', tid), o); tEdit = null; toast(o.from && isFuture(o.from) ? `Temat pojawi się kursantom ${plDate(o.from)}.` : 'Dodano temat.'); render(); } catch (er) { console.warn(er); toast('Nie udało się zapisać tematu. Sprawdź, czy wkleiłaś nowe zasady w Firebase.'); }
    busy = false;
  }
  if (id === 'wf' && !st.res) { const v = document.getElementById('wi').value, w = st.qs[st.i]; if (!v.trim()) return; const ok = alts(w.en).includes(norm(v)); if (ok) st.ok++; st.res = { ok, val: v }; render(); }
  if (id === 'tf' && !st.res) { const v = document.getElementById('ti').value, w = st.qs[st.i]; if (!v.trim()) return; const ok = alts(w.en).includes(norm(v)); if (ok) st.ok++; st.res = { ok, val: v }; render(); }
});
app.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'ti') { e.preventDefault(); e.target.form.requestSubmit(); }
  if (e.key === 'Enter' && act === 'gaps' && e.target.matches('#gw input')) { e.preventDefault(); const all = [...document.querySelectorAll('#gw input')], i = all.indexOf(e.target); if (all[i + 1]) all[i + 1].focus(); else checkGaps(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && st && !st.done && (act === 'write' || act === 'translate') && st.res && !e.target.closest('textarea,input:not([readonly]),button')) { e.preventDefault(); app.querySelector('[data-a=next]')?.click(); } });
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, v = b.dataset.v;
  if (a === 'glogin') googleLogin();
  else if (a === 'home') { tab = 'home'; cur = null; act = null; render(); scrollTo(0, 0); }
  else if (a === 'lvl') { lvlFilter = v; render(); }
  else if (a === 'open') { tab = 'set'; cur = v; act = null; render(); scrollTo(0, 0); }
  else if (a === 'act') { start(v); scrollTo(0, 0); }
  else if (a === 'leave') { act = null; st = null; render(); }
  else if (a === 'say') speak(v);
  else if (a === 'sayText') speak(st.text);
  else if (a === 'flip') { st.flip = !st.flip; render(); }
  else if (a === 'know' || a === 'again') { const w = st.q.shift(); if (a === 'know') { if (!st.miss.has(w)) st.first.add(w); } else { st.miss.add(w); st.q.push(w); } st.flip = false; if (!st.q.length) { st.log = []; for (const x of shuffle([...st.first, ...st.miss])) logItem(x.en, st.first.has(x) ? 'umiem' : 'jeszcze nie umiem', x.pl, st.first.has(x)); finish(Math.round(st.first.size / st.total * 100)); } else render(); }
  else if (a === 'pick') { if (st.pick != null) return; st.pick = +v; const q = st.qs[st.i], isC = act === 'choose', good = isC ? q.opts[st.pick] === q.w : st.pick === q.ans; if (good) st.ok++; if (isC) logItem('Jak po angielsku: ' + q.w.pl + '?', q.opts[st.pick].en, q.w.en, good); else logItem(q.q, q.opts[st.pick], q.opts[q.ans], good); render(); }
  else if (a === 'skip') { st.res = { ok: false, val: document.getElementById('wi').value }; render(); }
  else if (a === 'next') { if ((act === 'write' || act === 'translate') && st.res) { const w = st.qs[st.i]; logItem(act === 'write' ? 'Napisz po angielsku: ' + w.pl : w.pl, st.res.val.trim() || '(nie wiem)', w.en.split('/').map(x => x.trim()).join(' / '), st.res.ok); } st.i++; st.pick = null; st.res = null; if (st.i >= st.qs.length) finish(Math.round(st.ok / st.qs.length * 100)); else render(); }
  else if (a === 'check') checkGaps();
  else if (a === 'trSkip') { st.res = { ok: false, judged: true, val: document.getElementById('ti').value }; render(); }
  else if (a === 'trOk') { st.ok++; st.res.ok = true; st.res.judged = true; render(); }
  else if (a === 'trBad') { st.res.judged = true; render(); }
  else if (a === 'lpick') { if (st.checked) return; const [qi, k] = v.split(':').map(Number); st.picks[qi] = k; b.parentElement.querySelectorAll('button').forEach((x, j) => x.classList.toggle('sel', j === k)); }
  else if (a === 'lcheck') {
    if (st.checked) return; st.checked = true; let ok = 0;
    document.querySelectorAll('#lq .opts').forEach((g, qi) => { const q = st.qs[qi]; g.querySelectorAll('button').forEach((x, j) => { x.classList.remove('sel'); if (j === q.ans) x.classList.add('ok'); else if (j === st.picks[qi]) x.classList.add('bad'); }); if (st.picks[qi] === q.ans) ok++; });
    const pct = Math.round(ok / st.qs.length * 100); record(cur, 'listen', pct, st.qs.map((q, qi) => ({ q: cut(q.q), a: cut(st.picks[qi] != null ? q.opts[st.picks[qi]] : '(brak)'), c: cut(q.opts[q.ans]), ok: st.picks[qi] === q.ans })));
    document.getElementById('lr').innerHTML = `<div class="fb ${pct >= 70 ? 'ok' : 'bad'}">Wynik: ${ok} z ${st.qs.length} (${pct}%)</div><div class="row"><button data-a="act" data-v="listen">Posłuchaj jeszcze raz</button><button class="ghost" data-a="leave">Inne ćwiczenie</button></div>`;
  }
  else if (a === 'readDone') finish(100);
  else if (a === 'sChDraw') {
    const s = sets.find(x => x.id === cur); if (!s) return; const words = info(s).words.map(w => w.en), e = (myCh?.m || {})[setKey(cur)] || {}, live = e.live || [];
    let pool = words.filter(w => !live.includes(w)); const reset = !pool.length; if (reset) pool = words;
    setChSave({ drawn: shuffle([...new Set(pool)]).slice(0, LIVE_N), used: [], live: reset ? [] : live, done: e.done || 0, ts: Date.now() });
  }
  else if (a === 'sChUse') setChSave(toggleUse((myCh?.m || {})[setKey(cur)], v, 'self'));
  else if (a === 'chT') {
    const [uid, k, ...rest] = v.split('|'), p = rest.join('|'), c = challenges.find(x => x.id === uid), e = c?.m?.[k]; if (!e) return;
    try { await setDoc(doc(db, 'challenges', uid), { m: { [k]: toggleUse(e, p, 'teacher') }, updated: Date.now() }, { merge: true }); } catch (er) { console.warn(er); toast('Nie udało się zapisać. Sprawdź, czy wkleiłaś nowe zasady w Firebase.'); }
  }
  else if (a === 'viewr') { viewR = v; render(); scrollTo(0, 0); }
  else if (a === 'lback') { viewR = null; render(); scrollTo(0, 0); }
  else if (a === 'new') { tab = 'teacher'; edit = {}; act = null; render(); scrollTo(0, 0); }
  else if (a === 'sample') { try { await setDoc(doc(db, 'sets', 'sample-travel'), { ...SAMPLE, created: Date.now(), updated: Date.now() }); toast('Dodano przykładowy zestaw.'); } catch { toast('Nie udało się dodać zestawu.'); } }
  else if (a === 'edit') { const s = sets.find(x => x.id === v); if (s) { tab = 'teacher'; edit = { ...s }; act = null; render(); scrollTo(0, 0); } }
  else if (a === 'cancel') { edit = null; render(); }
  else if (a === 'copyPrompt') { try { await navigator.clipboard.writeText(CLAUDE_PROMPT); toast('Skopiowano polecenie. Wklej je w Claude razem z PDF-em.'); } catch { const t = document.getElementById('aijson'); t.value = CLAUDE_PROMPT; t.select(); toast('Zaznaczyłam polecenie w polu. Skopiuj je (Ctrl+C), a potem wyczyść pole.'); } }
  else if (a === 'fill') fillFromPaste();
  else if (a === 'export') exportSets();
  else if (a === 'pasteSet') pasteSet();
  else if (a === 'vis') { const s = sets.find(x => x.id === v); if (s) { const { id, ...rest } = s; try { await setDoc(doc(db, 'sets', v), { ...rest, visible: s.visible === false, updated: Date.now() }); } catch { toast('Nie udało się zmienić.'); } } }
  else if (a === 'tEdit') { tEdit = speakTopics.find(t => t.id === v) || null; render(); document.getElementById('tp')?.scrollIntoView({ block: 'center' }); }
  else if (a === 'tCancel') { tEdit = null; render(); }
  else if (a === 'tDel') { const k = 't:' + v; if (delAsk !== k) { delAsk = k; render(); setTimeout(() => { if (delAsk === k) { delAsk = null; safeRender(); } }, 5000); } else { delAsk = null; try { await deleteDoc(doc(db, 'speakTopics', v)); toast('Usunięto temat.'); } catch { toast('Nie udało się usunąć.'); } } }
  else if (a === 'rmres') { const k = 'r:' + v; if (delAsk !== k) { delAsk = k; render(); setTimeout(() => { if (delAsk === k) { delAsk = null; safeRender(); } }, 5000); } else { delAsk = null; try { await deleteDoc(doc(db, 'results', v)); toast('Usunięto kursanta z listy.'); } catch { toast('Nie udało się usunąć.'); } } }
  else if (a === 'del') { if (delAsk !== v) { delAsk = v; render(); setTimeout(() => { if (delAsk === v) { delAsk = null; safeRender(); } }, 5000); } else { delAsk = null; try { await deleteDoc(doc(db, 'sets', v)); toast('Usunięto zestaw.'); } catch { toast('Nie udało się usunąć.'); } } }
});
if (canSay) speechSynthesis.getVoices();
