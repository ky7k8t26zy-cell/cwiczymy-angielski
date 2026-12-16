// Edytor tematów „Mów śmiało” w Panelu nauczyciela.
// Tematy są w Firestore: speakItems/{id} = { level 1–4, en, pl, hints[], on, created, updated }.
// Gdy na danym poziomie nie ma żadnego włączonego tematu, kursanci widzą gotową listę z speak.js (DEFAULTS).
import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { DEFAULTS, ITEM_KINDS, STEPS } from './speak.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Formy słów: [mianownik z „nowy/nowe”, „jeden/jedno”, dopełniacz, „je/go”]
const FORMS = { zdanie: ['Nowe zdanie', 'Jedno zdanie', 'zdania', 'je'], pytanie: ['Nowe pytanie', 'Jedno pytanie', 'pytania', 'je'], temat: ['Nowy temat', 'Jeden temat', 'tematu', 'go'] };
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const hintsOf = s => String(s ?? '').split(',').map(h => clip(h, 40)).filter(Boolean).slice(0, 8);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clean = (level, en, pl, hints, on, created) => ({ level, en: clip(en, 200), pl: clip(pl, 200), hints: level === 3 ? hints : [], on: on !== false, created: created || Date.now(), updated: Date.now() });

export function mountTopics(root, { db, toast, back }) {
  const col = collection(db, 'speakItems');
  let all = [], ready = false, err = '', lvl = 1, editId = null, delAsk = null, seeding = false, alive = true;

  const unsub = onSnapshot(col, snap => {
    if (!snap.size && snap.metadata.fromCache) return;
    all = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    ready = true; err = '';
    if (!all.length && !seeding) seed();
    else draw();
  }, e => { console.warn(e); err = 'Nie udało się wczytać tematów. Jeśli to pierwszy raz, wklej nowe zasady bazy w konsoli Firebase (Firestore Database → Rules → Publish).'; draw(); });

  // Pierwsze otwarcie: przenosimy do bazy tematy, które do tej pory były wpisane na stałe w aplikacji.
  async function seed(level) {
    seeding = true;
    try {
      const b = writeBatch(db); let t = Date.now();
      for (const n of level ? [level] : [1, 2, 3, 4]) for (const x of DEFAULTS[n]) b.set(doc(col, newId()), clean(n, x.en, x.pl, x.hints || [], true, t++));
      await b.commit();
      if (level) toast('Przywrócono gotowe tematy.');
    } catch (e) { console.warn(e); toast('Nie udało się wczytać gotowych tematów.'); }
    seeding = false; draw();
  }

  const $ = s => root.querySelector(s);
  // Przy odświeżeniu listy nie kasujemy tego, co nauczycielka akurat wpisuje.
  let reset = false;
  const FIELDS = ['#tp-en', '#tp-pl', '#tp-hints', '#tp-bulk'];
  function draw() {
    if (!alive) return;
    const typed = reset ? {} : Object.fromEntries(FIELDS.map(f => [f, $(f)?.value]).filter(([, v]) => v)); reset = false;
    const det = $('details')?.open;
    render();
    for (const [f, v] of Object.entries(typed)) { const el = $(f); if (el) el.value = v; }
    if (det && $('details')) $('details').open = true;
  }
  function render() {
    if (err) { root.innerHTML = `<button class="back" data-t="back">← Wróć do panelu</button><p class="note">${esc(err)}</p>`; return; }
    if (!ready || seeding) { root.innerHTML = '<p class="note">Wczytuję tematy…</p>'; return; }
    const [title, one] = ITEM_KINDS[lvl], F = FORMS[one], list = all.filter(x => x.level === lvl).sort((a, b) => (a.created || 0) - (b.created || 0));
    const onCount = list.filter(x => x.on !== false).length, ed = editId && all.find(x => x.id === editId);
    const count = n => { const l = all.filter(x => x.level === n), k = l.filter(x => x.on !== false).length; return k + (k < l.length ? '/' + l.length : ''); };
    const three = lvl === 3;
    root.innerHTML = `<button class="back" data-t="back">← Wróć do panelu</button>
    <h2 class="h">Mów śmiało: tematy</h2>
    <p class="mute" style="margin-top:-8px">Tu decydujesz, co kursanci ćwiczą na każdym poziomie. Zmiany widać od razu, gdy kursant otworzy „Mów śmiało”.</p>
    <div class="chips">${[1, 2, 3, 4].map(n => `<button data-t="lvl" data-v="${n}" class="${n === lvl ? 'on' : ''}">Poziom ${n}: ${esc(STEPS[n - 1].name)} (${count(n)})</button>`).join('')}</div>
    <section class="help" style="margin-bottom:18px"><strong>${esc(title)}</strong>
    <form id="tp-form" style="margin-top:12px">
      <label>${ed ? 'Zmień ' + one : F[0]} po angielsku<input id="tp-en" maxlength="200" required value="${esc(ed?.en || '')}" placeholder="${esc(DEFAULTS[lvl][0].en)}" autocapitalize="sentences" spellcheck="true" lang="en-US"></label>
      <label>Po polsku <small>${three ? 'Pokazuje się pod tematem jako podpowiedź.' : 'Nieobowiązkowe, tylko dla Ciebie.'}</small><input id="tp-pl" maxlength="200" value="${esc(ed?.pl || '')}"></label>
      ${three ? `<label>Podpowiedzi <small>Kilka słów lub zwrotów oddzielonych przecinkami, np. usually, I often go, because</small><input id="tp-hints" maxlength="300" value="${esc((ed?.hints || []).join(', '))}"></label>` : ''}
      <div class="row" style="margin-top:0"><button>${ed ? 'Zapisz zmiany' : 'Dodaj'}</button>${ed ? '<button type="button" class="ghost" data-t="cancel">Anuluj</button>' : ''}</div>
    </form>
    ${ed ? '' : `<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Dodaj wiele naraz</summary>
      <p class="small mute" style="margin:8px 0">${F[1]} w każdej linii.${three ? ' Możesz dopisać po znaku | tłumaczenie i podpowiedzi, np.:<br><code>My favorite movie | Mój ulubiony film | I watched, funny, because</code>' : ''}</p>
      <textarea id="tp-bulk" rows="5"></textarea><div class="row"><button type="button" data-t="bulk">Dodaj wszystkie</button></div></details>`}
    </section>
    ${onCount ? '' : `<p class="note">Na tym poziomie nie ma żadnego włączonego ${F[2]}, więc kursanci widzą gotową listę z aplikacji.${list.length ? '' : ' <button type="button" class="ghost small" data-t="restore">Wczytaj gotową listę, żeby ją edytować</button>'}</p>`}
    <div class="list">${list.map(x => `<div class="item"${x.on === false ? ' style="opacity:.6"' : ''}><div><strong lang="en-US">${esc(x.en)}</strong>${x.on === false ? ' <span class="lvl" style="background:var(--sun);color:#1f1c2e">Wyłączone</span>' : ''}${x.pl ? `<div class="small mute">${esc(x.pl)}</div>` : ''}${x.hints?.length ? `<div class="small mute">Podpowiedzi: ${esc(x.hints.join(', '))}</div>` : ''}</div>
      <div class="btns"><button class="ghost small" data-t="edit" data-v="${esc(x.id)}">Edytuj</button><button class="ghost small" data-t="toggle" data-v="${esc(x.id)}">${x.on === false ? 'Włącz' : 'Wyłącz'}</button><button class="small" style="background:${delAsk === x.id ? 'var(--bad)' : 'transparent'};color:${delAsk === x.id ? '#fff' : 'var(--bad)'};border:2px solid var(--line)" data-t="del" data-v="${esc(x.id)}">${delAsk === x.id ? 'Na pewno usunąć?' : 'Usuń'}</button></div></div>`).join('')}</div>
    <p class="small mute" style="margin-top:16px">„Wyłącz” chowa ${esc(one)} przed kursantami, ale zostaje na liście, żeby można było ${F[3]} łatwo przywrócić.</p>`;
  }

  async function save(id, data) { try { await setDoc(doc(col, id), data); return true; } catch (e) { console.warn(e); toast('Nie udało się zapisać. Sprawdź internet.'); return false; } }

  const onSubmit = async e => {
    if (e.target.id !== 'tp-form') return; e.preventDefault();
    const en = $('#tp-en').value, pl = $('#tp-pl').value, hints = hintsOf($('#tp-hints')?.value);
    if (!clip(en, 200)) return;
    const ed = editId && all.find(x => x.id === editId);
    if (ed) { if (await save(ed.id, clean(lvl, en, pl, hints, ed.on, ed.created))) { editId = null; reset = true; toast('Zapisano zmiany.'); draw(); } }
    else {
      const vals = FIELDS.map(f => $(f)?.value); for (const f of FIELDS) { const el = $(f); if (el) el.value = ''; }
      if (await save(newId(), clean(lvl, en, pl, hints, true))) { toast('Dodano.'); $('#tp-en')?.focus(); }
      else FIELDS.forEach((f, i) => { const el = $(f); if (el && vals[i]) el.value = vals[i]; });
    }
  };
  const onClick = async e => {
    const b = e.target.closest('[data-t]'); if (!b || !root.contains(b)) return; const a = b.dataset.t, v = b.dataset.v, x = all.find(y => y.id === v);
    if (a === 'back') back();
    else if (a === 'lvl') { lvl = +v; editId = null; delAsk = null; reset = true; draw(); }
    else if (a === 'edit') { editId = v; reset = true; draw(); $('#tp-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#tp-en')?.focus(); }
    else if (a === 'cancel') { editId = null; reset = true; draw(); }
    else if (a === 'toggle' && x) { const { id, ...rest } = x; await save(id, { ...rest, on: x.on === false, updated: Date.now() }); }
    else if (a === 'del' && x) {
      if (delAsk !== v) { delAsk = v; draw(); setTimeout(() => { if (delAsk === v) { delAsk = null; draw(); } }, 5000); }
      else { delAsk = null; if (editId === v) editId = null; try { await deleteDoc(doc(col, v)); toast('Usunięto.'); } catch (er) { console.warn(er); toast('Nie udało się usunąć.'); } }
    }
    else if (a === 'restore') seed(lvl);
    else if (a === 'bulk') {
      const lines = $('#tp-bulk').value.split('\n').map(l => l.trim()).filter(Boolean); if (!lines.length) return;
      try {
        const bt = writeBatch(db); let t = Date.now();
        for (const l of lines.slice(0, 200)) { const p = lvl === 3 ? l.split('|') : [l]; if (clip(p[0], 200)) bt.set(doc(col, newId()), clean(lvl, p[0], p[1] || '', hintsOf(p[2]), true, t++)); }
        await bt.commit(); const el = $('#tp-bulk'); if (el) el.value = ''; toast('Dodano: ' + Math.min(lines.length, 200) + '.');
      } catch (er) { console.warn(er); toast('Nie udało się dodać. Sprawdź internet.'); }
    }
  };
  root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit);
  draw();

  return function unmount() { alive = false; unsub(); root.removeEventListener('click', onClick); root.removeEventListener('submit', onSubmit); };
}
