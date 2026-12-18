// Moduł „Mów śmiało”: ćwiczenia mówienia z drabiną odwagi.
// Profil i sesje kursanta zapisują się w Firestore: users/{uid} i users/{uid}/sessions/{id}.
// Etap 1: rozpoznawanie mowy i czytanie na głos korzystają z funkcji wbudowanych w przeglądarkę (en-US).
// Rozmowa z AI, koło ratunkowe i informacja zwrotna od AI dojdą w etapie z Cloud Functions; do tego czasu działają gotowe listy.
import { doc, getDoc, setDoc, collection, addDoc, getDocs, query, orderBy, limit, writeBatch } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const day = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const dur = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : ''); };
const pick = (a, n) => [...a].sort(() => Math.random() - .5).slice(0, n);
const countWords = t => (String(t).match(/[A-Za-z']+/g) || []).length;
const toks = t => String(t).toLowerCase().replace(/’/g, "'").match(/[a-z']+/g) || [];

export const CEFR = [['A1', 'A1 – dopiero zaczynam'], ['A2', 'A2 – znam podstawy'], ['B1', 'B1 – rozumiem sporo, gorzej z mówieniem'], ['B2', 'B2 – mówię, ale się stresuję'], ['C1', 'C1 – zaawansowany']];
const GOALS = [['work', 'Praca'], ['travel', 'Podróże'], ['an English exam', 'Egzamin'], ['everyday life', 'Dla siebie']];
const FEARS = ['Że nie znajdę słów', 'Że zrobię błąd', 'Że nie zrozumiem rozmówcy', 'Swojego akcentu', 'Że ktoś mnie oceni'];
export const STEPS = [
  { n: 1, name: 'Rozgrzewka', desc: 'Słuchasz krótkich zdań i powtarzasz je na głos. Oswajasz się z własnym głosem po angielsku.' },
  { n: 2, name: 'Jedno zdanie', desc: 'Dostajesz 5 prostych pytań, a Ty odpowiadasz jednym zdaniem. Wystarczy krótko.' },
  { n: 3, name: '30 sekund', desc: 'Dostajesz łatwy temat i kilka podpowiedzi. Mówisz przez pół minuty, bez przerywania.' },
  { n: 4, name: 'Życzliwy rozmówca', desc: 'Spokojna rozmowa, w której rozmówca czeka, pomaga i nie poprawia błędów.' },
  { n: 5, name: 'Mów dłużej', desc: 'Dla zaawansowanych: pytanie o opinię i 60–90 sekund mówienia, ze zwrotami, które brzmią naturalnie.' },
  { n: 6, name: 'Sytuacje stresowe', desc: 'Telefon do hotelu, rozmowa o pracę, reklamacja.', soon: 1 },
  { n: 7, name: 'Na żywo', desc: 'Krótka rozmowa z innym kursantem albo z lektorem.', soon: 1 }];
const SENT = ['I live in a small town.', 'I like coffee in the morning.', 'Can I have a glass of water, please?', 'Excuse me, where is the train station?', 'I usually get up at seven.', 'My favorite season is summer.', 'Could you say that again, please?', "Sorry, I don't understand.", "It's nice to meet you.", "I'd like a table for two, please.", "I think it's a great idea.", 'What do you do in your free time?'];
const QS = ['Where do you live?', 'Do you prefer coffee or tea?', 'What did you have for breakfast?', "What's your favorite food?", 'Do you have any pets?', 'What do you like to do on the weekend?', "What's the weather like today?", 'What time do you usually get up?', 'What kind of music do you like?', 'Do you prefer the beach or the mountains?'];
const REACT = ['Nice!', 'Great answer!', 'Oh, interesting!', 'Thanks for sharing!', 'Cool!'];
const TOPICS = [{ topic: 'Your perfect breakfast', pl: 'Twoje idealne śniadanie', hints: ['usually', 'coffee', 'delicious'] }, { topic: 'Your last weekend', pl: 'Twój ostatni weekend', hints: ['I went', 'I met', 'relaxing'] }, { topic: 'Your favorite place in your town', pl: 'Twoje ulubione miejsce w mieście', hints: ['quiet', 'I often go', 'because'] }, { topic: 'Your dream vacation', pl: 'Wakacje marzeń', hints: ['I would like to', 'beach', 'road trip'] }, { topic: 'What you do to relax', pl: 'Jak odpoczywasz', hints: ['music', 'walk', 'after work'] }, { topic: 'Your favorite food', pl: 'Twoje ulubione jedzenie', hints: ['taste', 'I cook', 'spicy'] }];
const OPINIONS = [
  { topic: 'Should people work from home?', pl: 'Czy ludzie powinni pracować z domu?', hints: ['commute', 'flexible', 'focus', 'coworkers'] },
  { topic: 'Is social media good for us?', pl: 'Czy media społecznościowe są dla nas dobre?', hints: ['stay in touch', 'waste time', 'mental health', 'fake news'] },
  { topic: 'Is it better to live in a big city or in the country?', pl: 'Lepiej mieszkać w dużym mieście czy na wsi?', hints: ['opportunities', 'nature', 'noise', 'quiet'] },
  { topic: 'Should kids have smartphones?', pl: 'Czy dzieci powinny mieć smartfony?', hints: ['safety', 'screen time', 'parents', 'at what age'] },
  { topic: 'Can AI replace teachers?', pl: 'Czy AI może zastąpić nauczycieli?', hints: ['personalized', 'human contact', 'motivate', 'a useful tool'] },
  { topic: 'Is it still worth learning languages when we have translation apps?', pl: 'Czy warto uczyć się języków, skoro są aplikacje do tłumaczenia?', hints: ['culture', 'connection', 'brain', 'travel'] },
  { topic: 'Should we work four days a week?', pl: 'Czy powinniśmy pracować cztery dni w tygodniu?', hints: ['productive', 'burnout', 'salary', 'work-life balance'] },
  { topic: 'Have the holidays become too commercial?', pl: 'Czy święta stały się zbyt komercyjne?', hints: ['shopping', 'gifts', 'tradition', 'family time'] },
  { topic: 'Is it better to rent or to buy an apartment?', pl: 'Lepiej wynajmować czy kupić mieszkanie?', hints: ['mortgage', 'flexibility', 'investment', 'rent'] },
  { topic: 'What makes a good boss?', pl: 'Co sprawia, że szef jest dobry?', hints: ['listens', 'trust', 'feedback', 'fair'] }];
// Zwroty dla zaawansowanych na poziomie 5. Aplikacja chwali za każdy użyty zwrot, niczego nie poprawia.
const PHRASES = ['The way I see it', 'On the other hand', 'What I mean is', 'To be honest', 'Having said that', "I'd argue that", 'It depends on', 'As far as I know', 'Another thing is', 'That being said', 'For instance', 'All in all', 'In my opinion', "That's why"];
const phrasesIn = text => { const t = ' ' + toks(text).join(' ') + ' '; return PHRASES.filter(p => t.includes(' ' + toks(p).join(' ') + ' ')); };
const LOCAL_KEY = 'mowsmialo-v1';
// Pakiety tematów (np. grudniowy) są w pliku data/mow-smialo-pakiety.json. Kursant widzi pakiet od dnia „from” do dnia „to”.
const PACKS_URL = 'data/mow-smialo-pakiety.json?v=20261217';
let packsCache = null;
async function loadPacks() {
  if (!packsCache) { try { const r = await fetch(PACKS_URL); if (!r.ok) throw new Error(r.status); packsCache = (await r.json()).packs || []; } catch (e) { console.warn(e); return []; } }
  const d = day();
  return packsCache.filter(p => Array.isArray(p.items) && p.items.length && (!p.from || p.from <= d) && (!p.to || d <= p.to));
}

/* ---------- mowa w przeglądarce (en-US) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const canTalk = 'speechSynthesis' in window;
function say(text, rate = .92) {
  if (!canTalk) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text), vs = speechSynthesis.getVoices();
  u.lang = 'en-US'; u.rate = rate;
  const v = vs.find(v => /^en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

/* ---------- dane ---------- */
export const emptyStats = () => ({ n: 0, ms: 0, words: 0, before: 0, after: 0, rated: 0, last: 0, days: [] });
const statsOf = sessions => sessions.reduce((t, s) => {
  t.n++; t.ms += s.speakMs || 0; t.words += s.words || 0; t.last = Math.max(t.last, s.ts || 0);
  if (s.before && s.after) { t.before += s.before; t.after += s.after; t.rated++; }
  if (s.date && !t.days.includes(s.date)) t.days.push(s.date);
  return t;
}, emptyStats());
export function streakOf(days) { const s = new Set(days || []); let n = 0; const d = new Date(); if (!s.has(day(d))) d.setDate(d.getDate() - 1); while (s.has(day(d))) { n++; d.setDate(d.getDate() - 1); } return n; }
const clampInt = (v, a, b, def) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : def; };
const cleanSession = s => ({ ts: +s.ts || Date.now(), date: /^\d{4}-\d\d-\d\d$/.test(s.date || '') ? s.date : day(new Date(+s.ts || Date.now())), level: clampInt(s.level, 1, 7, 1), speakMs: clampInt(s.speakMs, 0, 36e5, 0), words: clampInt(s.words, 0, 1e5, 0), before: clampInt(s.before, 1, 10, 5), after: clampInt(s.after, 1, 10, 5), ...(s.topic ? { topic: String(s.topic).slice(0, 120) } : {}) });

export function mountSpeak(root, ctx) {
  const { db, uid, toast } = ctx;
  const userRef = doc(db, 'users', uid), sessRef = collection(db, 'users', uid, 'sessions');
  let P = null, packs = [], recent = [], view = 'load', ex = null, rec = null, listening = false, t0 = 0, tick = null, alive = true;

  const $ = s => root.querySelector(s);
  const save = async () => { P.updated = Date.now(); P.name = String(P.name || '').slice(0, 40); await setDoc(userRef, P); };

  async function load() {
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) P = snap.data();
      else await migrateLocal();
      packs = await loadPacks();
      if (P) { const q = await getDocs(query(sessRef, orderBy('ts', 'desc'), limit(8))); recent = q.docs.map(d => d.data()).reverse(); }
    } catch (e) { console.warn(e); if (alive) { root.innerHTML = '<p class="note">Nie udało się wczytać Twoich postępów. Sprawdź internet i odśwież stronę.</p>'; } return; }
    if (!alive) return;
    view = P ? 'home' : 'onb'; draw();
  }
  // Przeniesienie postępów zapisanych wcześniej w tej przeglądarce (prototyp trzymał je w localStorage).
  async function migrateLocal() {
    let v = null; try { v = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); } catch { }
    if (!v || !v.profile) return;
    const p = v.profile, ses = (v.sessions || []).filter(s => s && s.ts).map(cleanSession).slice(-200);
    P = { name: String(p.name || ctx.name || '').slice(0, 40), cefr: CEFR.some(c => c[0] === p.cefr) ? p.cefr : 'B1', goal: GOALS.some(g => g[0] === p.goal) ? p.goal : 'everyday life', fears: (p.fears || []).filter(f => FEARS.includes(f)), stress0: clampInt(p.stress0, 1, 10, 7), level: clampInt(p.level, 1, 4, 1), voice: p.voice !== false, created: +p.created || Date.now(), stats: statsOf(ses), migrated: Date.now() };
    P.stats.days = P.stats.days.sort().slice(-120);
    const b = writeBatch(db);
    b.set(userRef, { ...P, updated: Date.now() });
    for (const s of ses) b.set(doc(sessRef, 'm' + s.ts), s);
    await b.commit();
    try { localStorage.setItem(LOCAL_KEY + '-moved', localStorage.getItem(LOCAL_KEY)); localStorage.removeItem(LOCAL_KEY); } catch { }
    toast('Przeniosłam Twoje wcześniejsze postępy na konto.');
  }

  /* ---------- widoki ---------- */
  function draw() {
    if (!alive) return;
    if (view === 'onb') drawOnb(); else if (view === 'home') drawHome(); else if (view === 'ex') drawEx(); else if (view === 'sum') drawSum();
    scrollTo(0, 0);
  }
  const range = (id, val) => `<div class="ms-range"><span class="small mute">spokój</span><input type="range" id="${id}" min="1" max="10" value="${val}" aria-label="Stres od 1 do 10"><span class="small mute">panika</span><output for="${id}">${val}/10</output></div>`;

  function drawOnb() {
    const p = P || {};
    root.innerHTML = `<div class="ms"><div class="ms-hero"><h2>Przełam blokadę mówienia po angielsku</h2><p>Krótkie, spokojne ćwiczenia głosowe z amerykańskim angielskim. Żadnych czerwonych błędów. Liczy się to, że mówisz, a nie to, czy idealnie.</p></div>
    <form id="ms-onb" class="ms-onb">
      <label>Jak masz na imię?<input id="ms-name" maxlength="40" required autocomplete="given-name" value="${esc(p.name || ctx.name || '')}"></label>
      <label>Twój poziom angielskiego<select id="ms-cefr">${CEFR.map(([v, l]) => `<option value="${v}" ${(p.cefr || 'B1') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <fieldset><legend>Po co Ci angielski?</legend><div class="ms-chips">${GOALS.map(([v, l]) => `<label class="ms-chip"><input type="radio" name="goal" value="${v}" ${(p.goal || 'everyday life') === v ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
      <fieldset><legend>Czego najbardziej się boisz, kiedy masz mówić?</legend><div class="ms-chips">${FEARS.map(f => `<label class="ms-chip"><input type="checkbox" name="fear" value="${esc(f)}" ${(p.fears || []).includes(f) ? 'checked' : ''}>${esc(f)}</label>`).join('')}</div></fieldset>
      ${P ? '' : `<fieldset><legend>Jak bardzo stresuje Cię mówienie po angielsku?</legend>${range('ms-stress', 7)}</fieldset>`}
      <div class="row"><button>${P ? 'Zapisz' : 'Zaczynam'}</button>${P ? '<button type="button" class="ghost" data-s="home">Anuluj</button>' : ''}</div>
    </form></div>`;
  }

  function drawHome() {
    const L = STEPS[P.level - 1], t = P.stats || emptyStats();
    const chart = recent.filter(s => s.before && s.after);
    const avg = k => (t[k] / t.rated).toFixed(1).replace('.', ',');
    root.innerHTML = `<div class="ms">
    <div class="ms-hero"><p class="ms-kick">Dzisiejsze wyzwanie</p><div class="ms-today"><span class="ms-lvl">Poziom ${L.n} z 7</span><h2>${esc(L.name)}</h2><p class="mute">${esc(L.desc)}</p><button data-s="open" data-v="${L.n}">Zaczynam (ok. 3 minuty)</button></div>
    <div class="ms-stats"><div><b>${t.ms ? dur(t.ms) : '0 min'}</b><span>mówienia po angielsku</span></div><div><b>${t.words}</b><span>wypowiedzianych słów</span></div><div><b>${streakOf(t.days)} ${streakOf(t.days) === 1 ? 'dzień' : 'dni'}</b><span>z rzędu</span></div></div></div>
    ${packs.map((pk, pi) => `<section class="ms-pack"><h2 class="h">${esc(pk.title)}</h2>${pk.sub ? `<p class="mute">${esc(pk.sub)}</p>` : ''}<div class="ms-tiles">${pk.items.filter(it => STEPS[it.level - 1] && !STEPS[it.level - 1].soon).map(it => `<button class="ms-tile" data-s="pack" data-v="${pi}:${pk.items.indexOf(it)}"><span class="ms-lvl">Poziom ${it.level} · ${esc(STEPS[it.level - 1].name)}</span><strong>${esc(it.pl)}</strong><span class="small mute">${esc(it.title)}</span></button>`).join('')}</div></section>`).join('')}
    <h2 class="h">Twoja drabina odwagi</h2><p class="mute">Każdy poziom to trochę więcej mówienia. Idziesz dalej, kiedy czujesz, że to dobry moment. Nie ma egzaminu.</p>
    <ol class="ms-ladder">${STEPS.map(l => `<li class="${l.n === P.level ? 'cur' : ''} ${l.soon ? 'soon' : ''}"><span class="n">${l.n}</span><div><h3>${esc(l.name)}${l.n === P.level ? ' · Twój poziom' : ''}</h3><p>${esc(l.desc)}</p></div>${l.soon ? '<span class="small">wkrótce</span>' : `<button class="small" data-s="open" data-v="${l.n}">Ćwicz</button>`}</li>`).join('')}</ol>
    <section class="ms-soft"><h2 class="h">${t.rated ? `Po ćwiczeniu stres spada średnio z ${avg('before')} do ${avg('after')}` : 'Tu zobaczysz, jak spada Twój stres'}</h2>
    <p class="mute">Na starcie stres przy mówieniu oceniono na ${P.stress0}/10. ${chart.length ? 'Ostatnie ćwiczenia:' : 'Po każdym ćwiczeniu pojawi się tu nowy wiersz: stres przed i po.'}</p>
    ${chart.length ? `<div class="ms-chart">${chart.map(s => { const d = new Date(s.ts); return `<div class="crow"><span class="small mute">${pad(d.getDate())}.${pad(d.getMonth() + 1)}</span><div><div class="b" style="width:${s.before * 10}%"><i>${s.before}</i></div><div class="a" style="width:${s.after * 10}%"><i>${s.after}</i></div></div></div>`; }).join('')}</div><div class="ms-legend"><span>przed ćwiczeniem</span><span class="a">po ćwiczeniu</span></div>` : ''}</section>
    <div class="row ms-set"><label class="check"><input type="checkbox" id="ms-voice" ${P.voice !== false ? 'checked' : ''}> Czytaj pytania na głos</label><button class="ghost" data-s="edit">Zmień moje ustawienia</button></div>
    <p class="small mute">Postępy zapisują się na Twoim koncie w aplikacji.</p></div>`;
  }

  function drawEx() {
    const L = STEPS[ex.level - 1];
    root.innerHTML = `<div class="ms"><button class="back" data-s="quit">← Wróć do drabiny</button><div class="prog"><span>Poziom ${L.n}: ${esc(ex.pack ? ex.pack.pl : L.name)}</span><span id="ms-prog"></span></div>
    ${ex.started ? `<div class="ms-stage" id="ms-stage"></div><div class="ms-log" id="ms-log" aria-live="polite"></div>
    <div class="ms-ctrl">${SR ? `<div><button class="ms-mic" id="ms-mic" data-s="mic" aria-label="Mów"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button><div class="ms-miclbl" id="ms-miclbl">Dotknij i mów</div></div>` : ''}
    <div class="ms-inp"><p class="ms-live" id="ms-live"></p><label class="small mute" for="ms-txt">Twoja odpowiedź (${SR ? 'mów do mikrofonu albo pisz' : 'napisz po angielsku'})</label><textarea id="ms-txt" rows="2" spellcheck="false"></textarea>
    <div class="ms-btns"><button data-s="send">Wyślij</button><button class="ghost" data-s="finish">Zakończ ćwiczenie</button></div>
    <p class="small mute" style="margin:0">${SR ? 'Mowa jest zamieniana na tekst przez przeglądarkę (w Chrome przez Google). Nagrania nie są nigdzie zapisywane.' : 'Mikrofon działa w przeglądarce Chrome lub Edge i w Safari na iPhonie. Tutaj możesz pisać po angielsku.'}</p></div></div>`
        : `<div class="ms-pre"><h2>Zanim zaczniesz</h2><p>Jak bardzo stresujesz się w tej chwili? Szczera odpowiedź pomoże Ci zobaczyć postęp.</p>${range('ms-before', 6)}<p class="small mute">${esc(L.desc)}</p><div class="row"><button data-s="begin">Start</button></div></div>`}</div>`;
    if (ex.started) { ({ 1: showL1, 2: showChat, 3: showL3, 4: showChat, 5: showL3 })[ex.level](); }
  }

  function drawSum() {
    const ms = ex.speakMs, L = P.level, canUp = ex.level === L && L < 5;
    const used = ex.level === 5 ? phrasesIn(ex.said.join(' ')) : [];
    const praise = ex.said.length ? 'Odważyłaś/eś się mówić. To jest dokładnie ten krok, którego potrzebujesz.' : 'Dobrze, że jesteś. Samo otwarcie ćwiczenia to już krok naprzód.';
    root.innerHTML = `<div class="ms"><div class="ms-hero"><p class="ms-kick">Poziom ${ex.level}: ${esc(ex.name)} – ukończone</p><h2>${ms >= 1000 ? 'Mówiono po angielsku ' + dur(ms) + '!' : 'Zrobione! ' + ex.words + ' słów po angielsku.'}</h2>
    <p>${ms >= 1000 ? ex.words + ' słów po angielsku. Każda minuta mówienia to trening odwagi.' : 'Następnym razem spróbuj powiedzieć to na głos do mikrofonu.'}</p></div>
    <div class="ms-fb"><div><h3>Co poszło dobrze</h3><p>${praise}</p></div>${ex.level === 5 && used.length ? `<div><h3>Zwroty, których użyto</h3><p>${used.map(esc).join(', ')}. Tak brzmi naturalny angielski!</p></div>` : ''}<div><h3>Jedna wskazówka</h3><p>${ex.level === 5 && !used.length ? `Następnym razem wpleć choć jeden zwrot, np. „${esc(pick(PHRASES, 1)[0])}…”.` : 'Następnym razem spróbuj powiedzieć choć jedno zdanie więcej niż dziś.'}</p></div></div>
    <div class="ms-pre"><h2>A teraz: jak bardzo się stresujesz?</h2>${range('ms-after', Math.max(1, ex.before - 1))}
    <div class="row"><button data-s="save">Zapisz i wróć</button>${canUp ? `<button class="ghost" data-s="up">Czuję się gotowa/y na poziom ${L + 1}</button>` : ''}</div></div></div>`;
  }

  /* ---------- ćwiczenia ---------- */
  const addMsg = (who, text, canSay) => { const d = document.createElement('div'); d.className = 'ms-msg ' + who; d.textContent = text; if (canSay && canTalk) { const b = document.createElement('button'); b.className = 'ms-say'; b.textContent = 'Posłuchaj jeszcze raz'; b.dataset.s = 'say'; b.dataset.v = text; d.appendChild(b); } $('#ms-log').appendChild(d); d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const speakIfOn = t => { if (P.voice !== false && !listening) say(t); };
  const setProg = t => { const e = $('#ms-prog'); if (e) e.textContent = t; };

  function openEx(n, pack) { stopMic(); ex = { level: n, name: STEPS[n - 1].name + (pack ? ' – ' + pack.pl : ''), pack: pack || null, speakMs: 0, words: 0, said: [], step: 0, answers: 0, items: [], log: [] }; view = 'ex'; draw(); }
  function begin() {
    ex.before = +$('#ms-before').value; ex.started = true;
    const pk = ex.pack;
    if (pk) {
      ex.topic = pk.title;
      if (ex.level === 1) ex.items = pk.sentences;
      if (ex.level === 3) ex.t = { topic: pk.topic, pl: pk.pl, hints: pk.words || [] };
      if (ex.level === 2) { ex.qs = pk.questions; ex.log.push(['ai', `Hi ${P.name || 'there'}! ` + pk.questions[0]]); }
      if (ex.level === 4) { ex.qs = pk.follow; ex.log.push(['ai', pk.first]); }
      draw(); if (ex.log.length) speakIfOn(ex.log[0][1]); return;
    }
    if (ex.level === 1) ex.items = ['Hi, my name is ' + (P.name || 'Alex') + '.', ...pick(SENT, 4)];
    if (ex.level === 3 || ex.level === 5) { const five = ex.level === 5, own = (ctx.topics?.() || []).filter(t => (+t.level === 5) === five).map(t => ({ topic: String(t.topic), pl: String(t.pl || ''), hints: Array.isArray(t.hints) ? t.hints.map(String) : [] })); ex.t = pick(own.length ? own : five ? OPINIONS : TOPICS, 1)[0]; ex.topic = ex.t.topic; }
    if (ex.level === 2 || ex.level === 4) { ex.qs = pick(QS, QS.length); const first = `Hi ${P.name || 'there'}! ` + (ex.level === 2 ? ex.qs[0] : 'How are you today?'); ex.log.push(['ai', first]); }
    draw();
    if (ex.log.length) speakIfOn(ex.log[0][1]);
  }
  function showL1() {
    const s = ex.items[ex.step]; setProg('Zdanie ' + (ex.step + 1) + ' z ' + ex.items.length);
    $('#ms-stage').innerHTML = `<p class="small mute">Posłuchaj, a potem powiedz to samo na głos.</p><p class="ms-big">${esc(s)}</p><div class="ms-btns">${canTalk ? `<button data-s="say" data-v="${esc(s)}">Posłuchaj</button><button class="ghost" data-s="slow" data-v="${esc(s)}">Wolniej</button>` : ''}</div><div id="ms-res"></div>${packBox()}`;
  }
  function handleL1(text) {
    const target = toks(ex.items[ex.step]), got = new Set(toks(text)), hit = target.filter(w => got.has(w)).length / Math.max(1, target.length);
    const msg = hit >= .8 ? 'Świetnie! Brzmi prawie identycznie.' : hit >= .5 ? 'Bardzo dobrze! Spróbuj jeszcze raz albo idź dalej.' : 'Dobra próba! Posłuchaj jeszcze raz i powtórz w swoim tempie.';
    $('#ms-res').innerHTML = `<p class="ms-ok">${esc(msg)}</p><div class="ms-btns"><button data-s="nextL1">${ex.step < ex.items.length - 1 ? 'Następne zdanie' : 'Zakończ rozgrzewkę'}</button></div>`;
  }
  function showL3() {
    const t = ex.t;
    const five = ex.level === 5;
    $('#ms-stage').innerHTML = `<p class="small mute">${five ? 'Powiedz, co myślisz, przez 60–90 sekund. Możesz zacząć od: „The way I see it…”' : 'Mów przez około 30 sekund. Możesz zacząć od: „I\'d like to talk about…”'}</p><p class="ms-big">${esc(t.topic)}</p><p class="mute">${esc(t.pl)}</p><div class="ms-btns">${t.hints.map(h => `<span class="ms-hint">${esc(h)}</span>`).join('')}</div>${five ? `<p class="small mute" style="margin:14px 0 6px">Zwroty, które brzmią naturalnie (za każdy użyty dostaniesz pochwałę):</p><div class="ms-btns">${PHRASES.slice(0, 8).map(h => `<span class="ms-hint">${esc(h)}…</span>`).join('')}</div>` : ''}<div class="ms-timer"><span id="ms-secs">0 s</span><div class="track"><div class="fill" id="ms-fill"></div></div></div>${ex.pack ? `<p class="small" style="margin:12px 0 0">Wskazówka: ${esc(ex.pack.hint)}</p>` : ''}`;
  }
  function showChat() {
    const pk = ex.pack;
    $('#ms-stage').innerHTML = pk ? `<p class="small mute">${ex.level === 2 ? 'Odpowiadaj krótko, jednym zdaniem. Nie ma złych odpowiedzi.' : 'Rozmawiaj spokojnie. Zakończ, kiedy chcesz.'}</p><p class="ms-big">${esc(pk.pl)}</p>${pk.role ? `<p class="mute">Rozmówca gra: ${esc(pk.role)}</p>` : ''}${packBox()}` : ex.level === 2 ? '<p class="small mute">Odpowiadaj krótko, jednym zdaniem. Nie ma złych odpowiedzi.</p><p class="ms-big">5 pytań, 5 zdań</p>' : '<p class="small mute">Rozmawiaj spokojnie. Zakończ, kiedy chcesz.</p><p class="ms-big">Rozmowa z życzliwym rozmówcą</p>';
    for (const [who, t] of ex.log) addMsg(who, t, who === 'ai');
    setProg(ex.level === 2 ? `Odpowiedzi: ${ex.answers} z 5` : ex.answers ? 'Twoje wypowiedzi: ' + ex.answers : '');
  }
  function packBox() { const pk = ex.pack; if (!pk) return ''; return `<div class="ms-btns" style="margin-top:12px">${(pk.words || []).map(w => `<span class="ms-hint">${esc(w)}</span>`).join('')}</div><p class="small" style="margin:10px 0 0">Wskazówka: ${esc(pk.hint)}</p>`; }
  function aiSay(t) { ex.log.push(['ai', t]); addMsg('ai', t, true); speakIfOn(t); }

  function send() {
    stopMic();
    const box = $('#ms-txt'), text = box.value.trim(); if (!text) return;
    box.value = ''; $('#ms-live').textContent = '';
    ex.said.push(text); ex.words += countWords(text);
    if (ex.level === 1) return handleL1(text);
    if (ex.level === 3 || ex.level === 5) return finish();
    ex.log.push(['me', text]); addMsg('me', text); ex.answers++;
    if (ex.level === 2) {
      setProg(`Odpowiedzi: ${ex.answers} z 5`);
      if (ex.answers >= 5) { addMsg('sys', 'Brawo, 5 odpowiedzi!'); return setTimeout(finish, 900); }
      return aiSay(pick(REACT, 1)[0] + ' ' + ex.qs[ex.answers % ex.qs.length]);
    }
    setProg('Twoje wypowiedzi: ' + ex.answers);
    aiSay(ex.pack ? ex.qs[(ex.answers - 1) % ex.qs.length] : pick(REACT, 1)[0] + ' ' + ex.qs[(ex.answers - 1) % ex.qs.length]);
    if (ex.answers === 6) addMsg('sys', 'Świetnie Ci idzie! Możesz rozmawiać dalej albo zakończyć ćwiczenie.');
  }
  function finish() { stopMic(); clearInterval(tick); if (canTalk) speechSynthesis.cancel(); view = 'sum'; draw(); }

  async function saveSession(levelUp) {
    if (ex.saved) return; ex.saved = true;
    const ts = Date.now(), s = cleanSession({ ts, date: day(), level: ex.level, speakMs: ex.speakMs, words: ex.words, before: ex.before, after: +$('#ms-after').value, topic: ex.topic });
    const t = P.stats || emptyStats();
    t.n++; t.ms += s.speakMs; t.words += s.words; t.before += s.before; t.after += s.after; t.rated++; t.last = ts;
    if (!t.days.includes(s.date)) t.days = [...t.days, s.date].sort().slice(-120);
    P.stats = t; if (levelUp) P.level = Math.min(5, P.level + 1);
    recent = [...recent, s].slice(-8);
    try { ctx.onTalk?.({ name: ex.name, topic: ex.topic, log: ex.log.length ? ex.log : ex.said.map(t => ['me', t]) }); } catch (e) { console.warn(e); }
    try { await addDoc(sessRef, s); await save(); }
    catch (e) { console.warn(e); toast('Ćwiczenie widzisz tutaj, ale nie udało się go zapisać.'); }
    view = 'home'; draw();
  }

  /* ---------- mikrofon ---------- */
  function micUI() { const m = $('#ms-mic'); if (!m) return; m.classList.toggle('on', listening); $('#ms-miclbl').textContent = listening ? 'Słucham… dotknij, by skończyć' : 'Dotknij i mów'; m.setAttribute('aria-label', listening ? 'Zakończ mówienie' : 'Mów'); }
  function startMic() {
    if (!SR || listening) return;
    if (canTalk) speechSynthesis.cancel();
    rec = new SR(); rec.lang = 'en-US'; rec.interimResults = true; rec.continuous = true;
    rec.onstart = () => { listening = true; t0 = Date.now(); if (ex?.level === 3 || ex?.level === 5) startTick(); micUI(); };
    rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { const box = $('#ms-txt'); if (box) box.value = (box.value + ' ' + r[0].transcript).trim(); } else interim += r[0].transcript;
      }
      const l = $('#ms-live'); if (l) l.textContent = interim;
    };
    rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Mikrofon jest wyłączony. Możesz pisać po angielsku.'); };
    rec.onend = () => { if (listening && t0 && ex) ex.speakMs += Date.now() - t0; listening = false; t0 = 0; clearInterval(tick); rec = null; micUI(); const l = $('#ms-live'); if (l) l.textContent = ''; };
    try { rec.start(); } catch (e) { console.warn(e); }
  }
  function stopMic() { if (rec) try { rec.stop(); } catch { } }
  function startTick() { clearInterval(tick); const base = ex.speakMs; tick = setInterval(() => { const s = Math.floor((base + Date.now() - t0) / 1000), el = $('#ms-secs'); if (!el) return; const goal = ex.level === 5 ? 60 : 30; el.textContent = s < goal ? s + ' s' : s + ' s, możesz kończyć'; $('#ms-fill').style.width = Math.min(100, s / goal * 100) + '%'; }, 250); }

  /* ---------- zdarzenia ---------- */
  const onClick = async e => {
    const b = e.target.closest('[data-s]'); if (!b || !root.contains(b)) return; const a = b.dataset.s, v = b.dataset.v;
    if (a === 'open') openEx(+v);
    else if (a === 'pack') { const [pi, ii] = v.split(':').map(Number), it = packs[pi]?.items[ii]; if (it) openEx(it.level, it); }
    else if (a === 'edit') { view = 'onb'; draw(); }
    else if (a === 'home' || a === 'quit') { stopMic(); clearInterval(tick); if (canTalk) speechSynthesis.cancel(); ex = null; view = 'home'; draw(); }
    else if (a === 'begin') begin();
    else if (a === 'say') say(v);
    else if (a === 'slow') say(v, .72);
    else if (a === 'nextL1') { ex.step++; if (ex.step >= ex.items.length) finish(); else showL1(); }
    else if (a === 'mic') listening ? stopMic() : startMic();
    else if (a === 'send') send();
    else if (a === 'finish') finish();
    else if (a === 'save') saveSession(false);
    else if (a === 'up') saveSession(true);
  };
  const onSubmit = async e => {
    if (e.target.id !== 'ms-onb') return; e.preventDefault();
    const f = e.target, old = P;
    P = { ...(old || {}), name: $('#ms-name').value.trim() || ctx.name || 'Kursant', cefr: $('#ms-cefr').value, goal: (f.querySelector('[name=goal]:checked') || {}).value || 'everyday life', fears: [...f.querySelectorAll('[name=fear]:checked')].map(i => i.value) };
    if (!old) Object.assign(P, { stress0: +$('#ms-stress').value, level: 1, voice: true, created: Date.now(), stats: emptyStats() });
    try { await save(); } catch (er) { console.warn(er); toast('Nie udało się zapisać ustawień. Sprawdź internet.'); if (!old) { P = null; return; } }
    view = 'home'; draw();
  };
  const onInput = e => { if (e.target.matches?.('.ms-range input')) e.target.parentElement.querySelector('output').textContent = e.target.value + '/10'; };
  const onChange = e => { if (e.target.id === 'ms-voice') { P.voice = e.target.checked; save().catch(er => console.warn(er)); } };
  const onKey = e => { if (e.target.id === 'ms-txt' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); root.addEventListener('input', onInput); root.addEventListener('change', onChange); root.addEventListener('keydown', onKey);
  if (canTalk) speechSynthesis.getVoices();

  root.innerHTML = '<p class="note">Wczytuję Twoje postępy…</p>';
  load();

  return function unmount() {
    alive = false; stopMic(); clearInterval(tick); if (canTalk) speechSynthesis.cancel();
    root.removeEventListener('click', onClick); root.removeEventListener('submit', onSubmit); root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); root.removeEventListener('keydown', onKey);
  };
}
