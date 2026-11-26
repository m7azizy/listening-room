/* Listening Room — VOA Learning English, mobile-first PWA */
(() => {
  'use strict';
  const VERSION = '2.0';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = t => { if (!isFinite(t) || t < 0) t = 0; const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; };
  const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const fdate = d => { const [y, m, day] = (d || '').split('-').map(Number); return y ? `${day} ${AR_MONTHS[m - 1]} ${y}` : ''; };
  const mins = s => s ? `${Math.max(1, Math.round(s / 60))} د` : '';
  const dayKey = (d = new Date()) => d.toLocaleDateString('en-CA');
  const LEVELS = { 1: 'مبتدئ', 2: 'متوسط', 3: 'متقدم' };
  const lvlHTML = l => `<span class="lvl l${l}"><i><b></b><b></b><b></b></i>${LEVELS[l] || ''}</span>`;
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>',
    from: '<svg viewBox="0 0 24 24"><path d="M5 5v14M9 5l11 7-11 7z"/></svg>',
    loop: '<svg viewBox="0 0 24 24"><path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
    starF: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
    speak: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
    slow: '<svg viewBox="0 0 24 24"><path d="M3 17h13a4 4 0 0 0 4-4v-1a3 3 0 0 0-6 0M7 17v-4a5 5 0 0 1 9-3"/></svg>',
  };

  /* ===================== storage & state ===================== */
  const ls = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('lr.' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('lr.' + k, JSON.stringify(v)); } catch { } },
    del(k) { localStorage.removeItem('lr.' + k); },
  };
  let DEV = ls.get('device');
  if (!DEV) { DEV = Math.random().toString(36).slice(2, 10); ls.set('device', DEV); }
  const prefs = Object.assign({ theme: '', fs: 21, mode: 'read', rate: 1, autoScroll: true, cap: false, arPar: false, goal: 15, startLevel: 1 }, ls.get('prefs', {}));
  const savePrefs = () => ls.set('prefs', prefs);
  const emptyState = () => ({ v: 2, progress: {}, saved: {}, ratings: {}, quiz: {}, activity: {} });
  let state = Object.assign(emptyState(), ls.get('state', {}));
  if (!Object.keys(state.progress).length && ls.get('progress')) {   // migrate v1
    state.progress = ls.get('progress', {});
    for (const x of ls.get('saved', [])) state.saved[`${x.type}:${x.id}:${x.text}`] = Object.assign({ box: 0, due: 0 }, x);
    ls.del('progress'); ls.del('saved');
  }
  let saveT;
  function commit(soon) {
    clearTimeout(saveT);
    const go = () => { ls.set('state', state); scheduleSync(); };
    soon ? (saveT = setTimeout(go, 400)) : go();
  }
  const liveSaved = () => Object.entries(state.saved).filter(([, x]) => !x.del);
  const stateOf = id => { const p = state.progress[id]; return !p ? 'new' : p.done ? 'done' : 'progress'; };

  /* ===================== data ===================== */
  let INDEX = [], byId = new Map();
  const epCache = new Map();
  let DICT = null;
  async function loadIndex() {
    const r = await fetch('data/index.json');
    INDEX = await r.json();
    byId = new Map(INDEX.map(e => [String(e.id), e]));
  }
  async function loadEp(id) {
    id = String(id);
    if (epCache.has(id)) return epCache.get(id);
    const r = await fetch(`data/ep/${id}.json`);
    if (!r.ok) throw new Error('missing');
    const e = await r.json();
    e.flat = [];
    e.paras.forEach(p => p.s.forEach((s, si) => e.flat.push({ text: s[0], a: s[1], b: s[2], ar: s[3] || '', first: si === 0, k: p.k })));
    epCache.set(id, e);
    return e;
  }
  async function dict() {
    if (!DICT) { try { DICT = await (await fetch('data/dict.json')).json(); } catch { DICT = {}; } }
    return DICT;
  }
  function lookup(d, w) {
    w = w.toLowerCase().replace(/’/g, "'").replace(/'s$/, '');
    if (d[w]) return d[w];
    const tries = [w.replace(/ies$/, 'y'), w.replace(/es$/, ''), w.replace(/s$/, ''), w.replace(/ed$/, ''), w.replace(/ed$/, 'e'), w.replace(/d$/, ''), w.replace(/ing$/, ''), w.replace(/ing$/, 'e'), w.replace(/ly$/, '')];
    for (const t of tries) if (t !== w && d[t]) return d[t];
    return '';
  }

  /* ===================== toast / theme ===================== */
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }
  function applyTheme() {
    const dark = prefs.theme ? prefs.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('meta[name="theme-color"]').content = dark ? '#12151c' : '#f4efe4';
  }
  const applyFs = () => document.documentElement.style.setProperty('--fs-read', prefs.fs + 'px');
  applyTheme(); applyFs();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

  /* ===================== stats helpers ===================== */
  function dayTotals() {
    const t = {};
    for (const dev of Object.values(state.activity)) for (const [d, s] of Object.entries(dev)) t[d] = (t[d] || 0) + s;
    return t;
  }
  function streak() {
    const t = dayTotals(); let n = 0; const d = new Date();
    if ((t[dayKey(d)] || 0) < 60) d.setDate(d.getDate() - 1);
    while ((t[dayKey(d)] || 0) >= 60) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  const todaySecs = () => dayTotals()[dayKey()] || 0;
  function perfOf(id) {
    const r = state.ratings[id], q = state.quiz[id], xs = [];
    if (r) xs.push(r.v / 5);
    if (q && q.total) xs.push(q.score / q.total);
    return xs.length ? xs.reduce((a, b) => a + b) / xs.length : null;
  }
  function estLevel() {
    const done = Object.entries(state.progress).filter(([id, p]) => p.done && byId.has(id)).sort((a, b) => (b[1].doneAt || b[1].at) - (a[1].doneAt || a[1].at)).slice(0, 6);
    if (!done.length) return { level: prefs.startLevel, n: 0, perf: null };
    const counts = [0, 0, 0, 0]; done.forEach(([id]) => counts[byId.get(id).level]++);
    let base = counts.indexOf(Math.max(...counts));
    const perfs = done.map(([id]) => perfOf(id)).filter(x => x != null);
    const perf = perfs.length ? perfs.reduce((a, b) => a + b) / perfs.length : null;
    if (perf != null && perfs.length >= 3) { if (perf >= 0.8) base = Math.min(3, base + 1); else if (perf < 0.5) base = Math.max(1, base - 1); }
    return { level: base, n: done.length, perf };
  }
  function recommend(excludeId) {
    const L = estLevel().level;
    const pool = INDEX.filter(e => e.synced && stateOf(e.id) === 'new' && String(e.id) !== String(excludeId));
    return pool.find(e => e.level === L) || pool[0] || null;
  }
  function continueItem() {
    const x = Object.entries(state.progress).filter(([id, p]) => !p.done && byId.has(id) && p.t > 5).sort((a, b) => b[1].at - a[1].at)[0];
    return x ? { e: byId.get(x[0]), p: x[1] } : null;
  }
  function updateBadges() {
    const due = liveSaved().filter(([, x]) => (x.due || 0) <= Date.now()).length;
    const b = $('#dueBadge'); b.hidden = !due; b.textContent = due;
    const s = streak(), st = $('#streakTop'); st.hidden = !s; st.textContent = `🔥 ${s}`;
  }

  /* ===================== router ===================== */
  const VIEWS = { library: '#vLibrary', reader: '#vReader', review: '#vReview', progress: '#vProgress', settings: '#vSettings' };
  let view = '';
  function showView(v) {
    view = v;
    for (const [k, sel] of Object.entries(VIEWS)) $(sel).hidden = k !== v;
    document.body.classList.toggle('in-reader', v === 'reader');
    $$('#tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === v));
    updateMini();
    window.scrollTo(0, 0);
  }
  async function route() {
    closeSheet();
    const h = location.hash;
    const m = h.match(/^#\/ep\/(\d+)/);
    if (m) return openEpisode(m[1]);
    if (cur) persist();
    if (h.startsWith('#/review')) { showView('review'); renderReview(); }
    else if (h.startsWith('#/progress')) { showView('progress'); renderProgress(); }
    else if (h.startsWith('#/settings')) { showView('settings'); renderSettings(); }
    else { showView('library'); renderLibrary(); }
    document.title = 'غرفة الاستماع';
    updateBadges();
  }

  /* ===================== LIBRARY ===================== */
  const lib = { q: '', level: 0, state: 'all', section: '', sort: 'new' };
  let searchIdx = null;
  function renderLibrary() {
    if (!searchIdx) searchIdx = new Map(INDEX.map(e => [e.id, (e.title + ' ' + e.title_ar + ' ' + e.summary + ' ' + e.section).toLowerCase()]));
    const h = new Date().getHours();
    const greet = h < 12 ? 'صباح الخير' : h < 18 ? 'نهارك سعيد' : 'مساء الخير';
    const goal = prefs.goal * 60, today = todaySecs(), pct = Math.min(1, today / goal);
    const est = estLevel(), st = streak(), C = 2 * Math.PI * 34;
    const cont = continueItem(), rec = recommend(cont && cont.e.id);
    const levelsCount = [0, 0, 0, 0]; INDEX.forEach(e => levelsCount[e.level]++);
    const secs = {}; INDEX.forEach(e => secs[e.section] = (secs[e.section] || 0) + 1);
    $('#vLibrary').innerHTML = `
      <section class="hello">
        <div><h1>${greet}</h1>
          <p>مستواك التقديري: <b>${LEVELS[est.level]}</b>${st ? ` · 🔥 ${st} ${st === 1 ? 'يوم' : 'أيام'} متتالية` : ''}</p></div>
        <div class="ring" title="هدف اليوم"><svg viewBox="0 0 78 78"><circle class="bg" cx="39" cy="39" r="34"/><circle class="fg" cx="39" cy="39" r="34" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>
          <div><b>${Math.floor(today / 60)}</b><small>من ${prefs.goal} د</small></div></div>
      </section>
      <section class="features">
        ${cont ? featureHTML(cont.e, 'تابع من حيث توقفت', cont.p) : ''}
        ${rec ? featureHTML(rec, `مقترحة لمستواك (${LEVELS[est.level]})`) : ''}
      </section>
      <section class="filters">
        <label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
          <input id="q" type="search" placeholder="ابحث بالعربية أو الإنجليزية…" value="${esc(lib.q)}" autocomplete="off" enterkeyhint="search"></label>
        <div class="scroller" id="fLevel">
          <button class="pill ${!lib.level ? 'on' : ''}" data-level="0">كل المستويات</button>
          ${[1, 2, 3].map(l => `<button class="pill ${lib.level === l ? 'on' : ''}" data-level="${l}">${lvlHTML(l)}<small>${levelsCount[l]}</small></button>`).join('')}
          <span class="pill-sep"></span>
          ${[['all', 'الكل'], ['new', 'جديد'], ['progress', 'قيد الاستماع'], ['done', 'مكتمل']].map(([k, t]) => `<button class="pill ${lib.state === k ? 'on' : ''}" data-state="${k}">${t}</button>`).join('')}
        </div>
        <div class="scroller" id="fSec">
          <select class="sortsel" id="fSort" aria-label="الترتيب">
            ${[['new', 'الأحدث'], ['easy', 'الأسهل أولاً'], ['hard', 'الأصعب أولاً'], ['short', 'الأقصر أولاً']].map(([k, t]) => `<option value="${k}" ${lib.sort === k ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <button class="pill en ${!lib.section ? 'on' : ''}" data-sec="">All</button>
          ${Object.keys(secs).sort((a, b) => secs[b] - secs[a]).map(s => `<button class="pill en ${lib.section === s ? 'on' : ''}" data-sec="${esc(s)}">${esc(s)}<small>${secs[s]}</small></button>`).join('')}
        </div>
      </section>
      <p class="count-line" id="countLine"></p>
      <section class="list" id="list"></section>`;
    renderList();
    let qT;
    $('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { lib.q = e.target.value; renderList(); }, 150); });
    $('#fLevel').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.level != null) lib.level = +b.dataset.level;
      if (b.dataset.state) lib.state = b.dataset.state;
      $$('#fLevel [data-level]').forEach(x => x.classList.toggle('on', +x.dataset.level === lib.level));
      $$('#fLevel [data-state]').forEach(x => x.classList.toggle('on', x.dataset.state === lib.state));
      renderList();
    });
    $('#fSec').addEventListener('click', e => {
      const b = e.target.closest('[data-sec]'); if (!b) return;
      lib.section = b.dataset.sec; $$('#fSec [data-sec]').forEach(x => x.classList.toggle('on', x === b)); renderList();
    });
    $('#fSort').addEventListener('change', e => { lib.sort = e.target.value; renderList(); });
  }
  function featureHTML(e, kicker, p) {
    const pct = p && p.d ? p.t / p.d * 100 : 0;
    return `<a class="feature" href="#/ep/${e.id}"><img src="${esc(e.image)}" alt="" loading="lazy">
      <div><span class="k">${kicker}</span><h3>${esc(e.title)}</h3>
      ${p ? `<div class="bar"><i style="width:${pct}%"></i></div>` : `<div class="sub">${lvlHTML(e.level)}<span>${mins(e.duration)}</span></div>`}</div></a>`;
  }
  function renderList() {
    const q = lib.q.trim().toLowerCase();
    let list = INDEX.filter(e =>
      (!lib.level || e.level === lib.level) && (!lib.section || e.section === lib.section) &&
      (lib.state === 'all' || stateOf(e.id) === lib.state) &&
      (!q || q.split(/\s+/).every(w => searchIdx.get(e.id).includes(w))));
    if (lib.sort === 'easy') list = list.slice().sort((a, b) => a.score - b.score);
    else if (lib.sort === 'hard') list = list.slice().sort((a, b) => b.score - a.score);
    else if (lib.sort === 'short') list = list.slice().sort((a, b) => (a.duration || 9e9) - (b.duration || 9e9));
    $('#countLine').textContent = list.length ? `${list.length} قصة` : '';
    $('#list').innerHTML = list.length ? list.map(rowHTML).join('') : '<p class="empty">لا توجد نتائج مطابقة.</p>';
  }
  function rowHTML(e, i) {
    const p = state.progress[e.id], st = stateOf(e.id), r = state.ratings[e.id], qz = state.quiz[e.id];
    const pct = p && p.d && !p.done ? p.t / p.d * 100 : 0;
    return `<a class="row-card" href="#/ep/${e.id}" style="--i:${Math.min(i, 20)}">
      <div class="th"><img loading="lazy" src="${esc(e.image)}" alt="">${pct ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ''}${st === 'done' ? '<div class="done">✓</div>' : ''}</div>
      <div class="bd"><h3>${esc(e.title)}</h3>${e.title_ar ? `<p class="ar">${esc(e.title_ar)}</p>` : ''}
        <div class="mt">${lvlHTML(e.level)}<span>${mins(e.duration)}</span><span class="sec">${esc(e.section)}</span>
        ${r ? `<span class="stars">${'★'.repeat(r.v)}</span>` : ''}${qz ? `<span>✓ ${qz.score}/${qz.total}</span>` : ''}</div></div></a>`;
  }

  /* ===================== READER ===================== */
  const audio = $('#audio');
  let cur = null, S = [], idx = -1, loopIdx = null, shadow = false, shadowHold = -1, wantSeek = null, stopAt = null, lastWall = 0;

  function vocabRegex(words) {
    const list = (words || []).map(w => w.w.trim()).filter(w => w.length > 2).sort((a, b) => b.length - a.length)
      .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
    return list.length ? new RegExp(`\\b(${list.join('|')})(s|es|ed|d|ing)?\\b`, 'gi') : null;
  }
  function renderTranscript(e) {
    const rx = vocabRegex(e.words);
    const savedS = new Set(liveSaved().filter(([, x]) => x.type === 's' && String(x.id) === String(e.id)).map(([, x]) => x.text));
    let html = '', i = 0;
    for (const p of e.paras) {
      const tag = p.k === 'h' ? 'h2' : 'p';
      html += `<${tag}${p.k === 'c' ? ' class="credit"' : ''}>`;
      for (const s of p.s) {
        let t = esc(s[0]);
        if (rx) t = t.replace(rx, m => `<mark class="vw">${m}</mark>`);
        html += `<span class="s${savedS.has(s[0]) ? ' saved' : ''}" data-i="${i++}">${t}</span> `;
      }
      html += `</${tag}>`;
      if (prefs.arPar && p.k !== 'h') { const ar = p.s.map(s => s[3]).filter(Boolean).join(' '); if (ar) html += `<p class="ar-par">${esc(ar)}</p>`; }
    }
    $('#rText').innerHTML = html;
    S = e.flat.map((s, k) => Object.assign(s, { el: $(`#rText [data-i="${k}"]`), seg: null }));
    idx = -1;
    applyMode();
  }
  function applyMode() {
    const t = $('#vReader');
    t.classList.remove('mode-read', 'mode-blur', 'mode-listen');
    t.classList.add('mode-' + prefs.mode);
  }
  function buildMap(e) {
    const map = $('#map');
    $$('.seg-s', map).forEach(x => x.remove());
    map.classList.toggle('has-segs', !!e.synced);
    if (!e.synced || !S.length) return;
    const D = e.duration || S[S.length - 1].b;
    const frag = document.createDocumentFragment();
    const add = (w, cls, i) => { const d = document.createElement('div'); d.className = 'seg-s ' + cls; d.style.setProperty('--w', Math.max(w, 0.01)); if (i != null) d.dataset.i = i; frag.appendChild(d); return d; };
    let end = 0;
    S.forEach((s, i) => { if (s.a - end > 0.2) add(s.a - end, 'pad'); s.seg = add(s.b - s.a, s.first && i ? 'para' : '', i); end = s.b; });
    if (D - end > 0.2) add(D - end, 'pad');
    map.appendChild(frag);
  }

  async function openEpisode(id) {
    if (!byId.get(String(id))) { location.hash = '#/'; return; }
    showView('reader');
    $('#rText').innerHTML = '<p class="empty">جارٍ التحميل…</p>';
    let e;
    try { e = await loadEp(id); } catch { $('#rText').innerHTML = '<p class="empty">تعذّر تحميل القصة. تحقق من الاتصال.</p>'; return; }
    if (location.hash !== '#/ep/' + id) return;
    document.title = e.title;
    $('#rImg').src = e.image;
    $('#rLevel').innerHTML = lvlHTML(e.level);
    $('#rSection').textContent = e.section;
    $('#rDate').textContent = fdate(e.date);
    $('#rDur').textContent = mins(e.duration);
    $('#rTitle').textContent = e.title;
    $('#rBarTitle').textContent = e.title;
    $('#rTitleAr').textContent = e.title_ar || '';
    $('#rSummary').textContent = e.summary;
    $('#rOrig').href = e.url;
    $('#rQuizBtn').hidden = !(e.quiz && e.quiz.length);
    $('#rWordsBtn').hidden = !(e.words && e.words.length);
    renderTranscript(e);
    if (!cur || cur.id !== e.id) {
      if (cur) persist();
      cur = e; loopIdx = null; shadowHold = -1; stopAt = null;
      $('#bLoop').classList.remove('on');
      audio.src = e.mp3;
      audio.playbackRate = prefs.rate;
      const p = state.progress[e.id];
      wantSeek = p && !p.done && p.t > 3 ? Math.max(0, p.t - 2) : 0;
      if (wantSeek) toast(`استئناف من ${fmt(wantSeek)}`);
      setMediaSession(e);
    } else cur = e;
    updateMini();
    buildMap(e);
    tick(true);
    updateCaption();
  }

  /* ---------- playback ---------- */
  function findIdx(t) {
    if (!cur || !cur.synced || !S.length) return -1;
    let lo = 0, hi = S.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (S[m].a <= t + 0.03) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  function playMain() { clip.pause(); audio.play().catch(() => toast('تعذّر التشغيل — تحقق من الاتصال')); }
  function seekTo(t, play = true) {
    if (!cur || !isFinite(t)) return;
    shadowHold = -1;
    audio.currentTime = Math.max(0, t);
    if (play) playMain();
    tick(true);
  }
  function gotoSentence(i, play = true, once = false) {
    if (!cur || !cur.synced || !S.length) return;
    i = Math.max(0, Math.min(S.length - 1, i));
    if (loopIdx != null) loopIdx = i;
    stopAt = once ? S[i].b : null;
    seekTo(S[i].a, play);
  }
  let userScrolling = false, usT;
  ['wheel', 'touchmove'].forEach(ev => addEventListener(ev, () => { userScrolling = true; clearTimeout(usT); usT = setTimeout(() => userScrolling = false, 3000); }, { passive: true }));
  function setCurrent(i) {
    if (i === idx) return;
    const old = S[idx];
    if (old) { old.el && old.el.classList.remove('cur'); old.seg && old.seg.classList.remove('cur'); }
    S.forEach((s, k) => { const p = k < i; if (s.el) s.el.classList.toggle('past', p); if (s.seg) s.seg.classList.toggle('on', p); });
    idx = i;
    const s = S[i];
    if (s) {
      s.el && s.el.classList.add('cur'); s.seg && s.seg.classList.add('cur');
      if (prefs.autoScroll && view === 'reader' && !userScrolling && $('#sheet').hidden && s.el) {
        const r = s.el.getBoundingClientRect();
        const topLim = $('.rbar').getBoundingClientRect().bottom + 20;
        const botLim = $('#player').getBoundingClientRect().top - 30;
        if (r.top < topLim || r.bottom > botLim) s.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
    updateCaption();
  }
  function updateCaption() {
    const c = $('#caption');
    c.hidden = !(prefs.cap && cur && cur.synced);
    $('#bCap').classList.toggle('on', !!prefs.cap);
    if (!c.hidden) c.textContent = (S[idx] && S[idx].ar) || ' ';
  }
  let raf = 0, lastSave = 0;
  function tick(force) {
    if (!cur) return;
    const t = audio.currentTime, d = audio.duration || cur.duration || 0;
    if (!audio.paused) {
      const now = performance.now();
      if (lastWall) {
        const a = state.activity[DEV] || (state.activity[DEV] = {});
        const k = dayKey(); a[k] = (a[k] || 0) + Math.min(1.5, (now - lastWall) / 1000);
      }
      lastWall = now;
      if (loopIdx != null && S[loopIdx] && t >= S[loopIdx].b - 0.06) audio.currentTime = S[loopIdx].a;
      if (stopAt != null && t >= stopAt - 0.03) { stopAt = null; audio.pause(); }
      if (shadow && loopIdx == null && idx >= 0 && S[idx] && shadowHold !== idx && t >= S[idx].b - 0.04 && t < S[idx].b + 0.6) { shadowHold = idx; audio.pause(); }
    } else lastWall = 0;
    setCurrent(findIdx(audio.currentTime));
    $('#pTime').textContent = fmt(t); $('#pDur').textContent = fmt(d);
    if (!cur.synced || !S.length) $('#mapFill').style.width = d ? (t / d * 100) + '%' : '0';
    if (!$('#mini').hidden) { $('#mTime').textContent = `${fmt(t)} / ${fmt(d)}`; $('#mBar').style.width = d ? (t / d * 100) + '%' : '0'; }
    const nowMs = Date.now();
    if (force !== true && nowMs - lastSave > 4000 && t > 0) { lastSave = nowMs; persist(); }
  }
  function loop() { tick(); raf = requestAnimationFrame(loop); }
  function persist(done) {
    if (!cur) return;
    const d = audio.duration || cur.duration || 0, t = audio.currentTime;
    const p = state.progress[cur.id] || {};
    if (!t && !p.t && !done) return;
    p.t = t; p.d = d; p.at = Date.now();
    if (!p.done && (done || (d && t / d > 0.97))) { p.done = true; p.doneAt = Date.now(); }
    state.progress[cur.id] = p;
    commit(true);
  }
  audio.addEventListener('loadedmetadata', () => { if (wantSeek) { audio.currentTime = wantSeek; wantSeek = null; } tick(true); });
  audio.addEventListener('play', () => { document.body.classList.add('playing'); cancelAnimationFrame(raf); lastWall = 0; loop(); });
  audio.addEventListener('pause', () => { document.body.classList.remove('playing'); cancelAnimationFrame(raf); tick(true); persist(); });
  audio.addEventListener('ended', () => { persist(true); updateBadges(); if (view === 'reader') openFinishSheet(); });
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) toast('تعذّر تحميل الصوت. تحقق من الاتصال بالإنترنت.'); });

  function togglePlay() {
    if (!cur) return;
    if (audio.paused) {
      if (shadowHold >= 0 && S[shadowHold + 1]) { audio.currentTime = S[shadowHold + 1].a; shadowHold = -1; }
      stopAt = null; playMain();
    } else audio.pause();
  }
  function toggleLoop(i) {
    if (!cur || !cur.synced) return toast('التكرار متاح للقصص المتزامنة فقط');
    loopIdx = i != null ? i : (loopIdx == null ? Math.max(0, idx) : null);
    $('#bLoop').classList.toggle('on', loopIdx != null);
    if (i != null) gotoSentence(i);
    toast(loopIdx != null ? 'تكرار الجملة — اضغط «تكرار» للإلغاء' : 'أُلغي التكرار');
  }
  function toggleShadow() {
    if (!cur || !cur.synced) return;
    shadow = !shadow; shadowHold = -1;
    $('#bShadow').classList.toggle('on', shadow);
    toast(shadow ? 'وضع الظلّ: يتوقف بعد كل جملة لتكررها بصوتك، ثم اضغط تشغيل' : 'أُلغي وضع الظلّ');
  }
  function setRate(r) {
    prefs.rate = Math.round(Math.min(2, Math.max(0.5, r)) * 100) / 100; savePrefs();
    audio.playbackRate = prefs.rate;
    const b = $('#bSpeed'); b.textContent = prefs.rate + '×'; b.classList.toggle('off1', prefs.rate !== 1);
  }
  setRate(prefs.rate);
  const prevSentence = () => { if (cur && cur.synced) { const s = S[idx]; gotoSentence(s && audio.currentTime - s.a > 1.2 ? idx : idx - 1, !audio.paused); } else seekTo(audio.currentTime - 10, !audio.paused); };
  const nextSentence = () => cur && cur.synced ? gotoSentence(idx + 1, !audio.paused) : seekTo(audio.currentTime + 10, !audio.paused);

  $('#bPlay').onclick = togglePlay;
  $('#mPlay').onclick = togglePlay;
  $('#mOpen').onclick = () => cur && (location.hash = '#/ep/' + cur.id);
  $('#bBack').onclick = () => seekTo(audio.currentTime - 5, !audio.paused);
  $('#bFwd').onclick = () => seekTo(audio.currentTime + 5, !audio.paused);
  $('#bPrev').onclick = prevSentence;
  $('#bNext').onclick = nextSentence;
  $('#bLoop').onclick = () => toggleLoop();
  $('#bShadow').onclick = toggleShadow;
  $('#bSpeed').onclick = openSpeedSheet;
  $('#bCap').onclick = () => { prefs.cap = !prefs.cap; savePrefs(); updateCaption(); };
  $('#map').addEventListener('click', ev => {
    if (!cur) return;
    const seg = ev.target.closest('.seg-s[data-i]');
    if (seg) return gotoSentence(+seg.dataset.i, true);
    const r = ev.currentTarget.getBoundingClientRect(), d = audio.duration || cur.duration;
    if (d) seekTo((ev.clientX - r.left) / r.width * d, true);
  });
  $('#rWordsBtn').onclick = () => openWordsSheet();
  $('#rQuizBtn').onclick = () => cur && startQuiz(cur);
  $('#rViewBtn').onclick = () => openViewSheet();
  $('#btnFinish').onclick = () => openFinishSheet();
  addEventListener('scroll', () => $('.rbar').classList.toggle('scrolled', scrollY > 220), { passive: true });

  function updateMini() {
    const show = !!cur && view !== 'reader';
    $('#mini').hidden = !show;
    $('#player').hidden = view !== 'reader' || !cur;
    document.body.classList.toggle('with-mini', show);
    if (show) { $('#mImg').src = cur.image; $('#mTitle').textContent = cur.title; tick(true); }
  }

  /* ---------- tapping words & sentences ---------- */
  function wordAt(x, y) {
    let node, off;
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; off = p.offset; } }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; off = r.startOffset; } }
    if (!node || node.nodeType !== 3) return '';
    const t = node.textContent, isW = c => /[A-Za-z'’\-]/.test(c);
    let a = off, b = off;
    while (a > 0 && isW(t[a - 1])) a--;
    while (b < t.length && isW(t[b])) b++;
    return t.slice(a, b).replace(/^['’\-]+|['’\-]+$/g, '');
  }
  $('#rText').addEventListener('click', ev => {
    const s = ev.target.closest('.s'); if (!s) return;
    if (String(getSelection()).length > 1) return;
    openSentenceSheet(+s.dataset.i, wordAt(ev.clientX, ev.clientY));
  });

  /* ===================== SHEETS ===================== */
  let sheetOnClose = null;
  function openSheet(html, onClose) {
    if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
    $('#sheetBody').onclick = null;
    $('#sheetBody').innerHTML = html;
    $('#sheet').hidden = false;
    $('.sheet-panel').scrollTop = 0;
    sheetOnClose = onClose || null;
  }
  function closeSheet() {
    if ($('#sheet').hidden) return;
    $('#sheet').hidden = true;
    if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
  }
  $('#sheet').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });

  const savedKey = (type, id, text) => `${type}:${id}:${text}`;
  const isSaved = k => !!state.saved[k] && !state.saved[k].del;
  function toggleSave(item) {
    const k = savedKey(item.type, item.id, item.text);
    if (isSaved(k)) { state.saved[k] = { del: true, at: Date.now() }; commit(); updateBadges(); toast('أُزيلت من المراجعة'); return false; }
    state.saved[k] = Object.assign({ box: 0, due: Date.now(), at: Date.now(), added: Date.now() }, item);
    commit(); updateBadges(); toast('أُضيفت إلى المراجعة ★'); return true;
  }
  function speak(text, rate = 0.85) {
    if (!('speechSynthesis' in window)) return toast('النطق غير مدعوم في هذا المتصفح');
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = rate;
    const v = speechSynthesis.getVoices().find(v => /en[-_]US/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  }

  async function openSentenceSheet(i, word) {
    const s = S[i]; if (!s) return;
    $$('.s.sel').forEach(x => x.classList.remove('sel'));
    s.el && s.el.classList.add('sel');
    const d = word ? await dict() : null;
    const lw = (word || '').toLowerCase();
    const vw = word && (cur.words || []).find(w => { const v = w.w.toLowerCase(); return v === lw || (lw.startsWith(v) && lw.length - v.length <= 3); });
    const wAr = word ? (vw && vw.ar) || lookup(d, word) : '';
    const wText = vw ? vw.w : lw;
    const kS = savedKey('s', cur.id, s.text), kW = word ? savedKey('w', cur.id, wText) : '';
    const synced = cur.synced && s.a != null;
    const html = `
      ${word ? `<div class="word-box">
        <div class="word-top"><b>${esc(vw ? vw.w : word)}</b>${vw && vw.pos ? `<span class="pos">${esc(vw.pos)}</span>` : ''}
          <button class="icon-btn sp" data-a="speak" aria-label="انطق الكلمة">${ICON.speak}</button>
          <button class="icon-btn" data-a="saveW" aria-label="احفظ الكلمة" style="color:${isSaved(kW) ? 'var(--accent)' : 'inherit'}">${isSaved(kW) ? ICON.starF : ICON.star}</button></div>
        <div class="word-ar">${esc(wAr || '—')}</div>
        ${vw ? `<div class="word-def">${esc(vw.def)}</div>${vw.def_ar ? `<div class="word-def-ar">${esc(vw.def_ar)}</div>` : ''}` : ''}
      </div>` : ''}
      <div class="sent-box"><div class="sent-en">${esc(s.text)}</div>${s.ar ? `<div class="sent-ar">${esc(s.ar)}</div>` : ''}</div>
      <div class="acts-grid">
        ${synced ? `<button class="act" data-a="once">${ICON.play}استمع للجملة</button>
        <button class="act" data-a="slow">${ICON.slow}ببطء</button>
        <button class="act" data-a="from">${ICON.from}تابع من هنا</button>
        <button class="act ${loopIdx === i ? 'on' : ''}" data-a="loop">${ICON.loop}${loopIdx === i ? 'أوقف التكرار' : 'كرّر الجملة'}</button>` : `<button class="act" data-a="speakS">${ICON.speak}انطق الجملة</button>`}
        <button class="act ${isSaved(kS) ? 'on' : ''}" data-a="saveS">${isSaved(kS) ? ICON.starF : ICON.star}${isSaved(kS) ? 'محفوظة' : 'احفظ للمراجعة'}</button>
        <button class="act" data-a="copy">${ICON.copy}نسخ</button>
      </div>`;
    openSheet(html, () => s.el && s.el.classList.remove('sel'));
    $('#sheetBody').onclick = ev => {
      const b = ev.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'speak') speak(vw ? vw.w : word);
      else if (a === 'speakS') speak(s.text, 0.9);
      else if (a === 'once') { audio.playbackRate = prefs.rate; gotoSentence(i, true, true); }
      else if (a === 'slow') {
        gotoSentence(i, true, true); audio.playbackRate = Math.min(prefs.rate, 0.7);
        const restore = () => { audio.playbackRate = prefs.rate; audio.removeEventListener('pause', restore); };
        audio.addEventListener('pause', restore);
      }
      else if (a === 'from') { stopAt = null; gotoSentence(i, true); closeSheet(); }
      else if (a === 'loop') { if (loopIdx === i) toggleLoop(); else toggleLoop(i); closeSheet(); }
      else if (a === 'saveS') {
        const on = toggleSave({ type: 's', id: cur.id, title: cur.title, text: s.text, ar: s.ar, a: s.a, b: s.b, mp3: cur.mp3 });
        s.el.classList.toggle('saved', on); b.classList.toggle('on', on); b.innerHTML = (on ? ICON.starF : ICON.star) + (on ? 'محفوظة' : 'احفظ للمراجعة');
      }
      else if (a === 'saveW') {
        const on = toggleSave({ type: 'w', id: cur.id, title: cur.title, text: wText, ar: wAr, def: vw ? vw.def : '', pos: vw ? vw.pos : '', ctx: s.text, a: s.a, b: s.b, mp3: cur.mp3 });
        b.innerHTML = on ? ICON.starF : ICON.star; b.style.color = on ? 'var(--accent)' : 'inherit';
      }
      else if (a === 'copy') navigator.clipboard?.writeText(s.text + (s.ar ? '\n' + s.ar : '')).then(() => toast('نُسخت'));
    };
  }

  function openSpeedSheet() {
    const chips = [0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5, 2];
    openSheet(`<p class="sh-title">سرعة الصوت</p>
      <div class="speed-big" id="spVal" dir="ltr">${prefs.rate}×</div>
      <div class="speed-row"><button data-d="-0.05" aria-label="أبطأ">−</button>
        <input type="range" id="spR" min="0.5" max="2" step="0.05" value="${prefs.rate}" aria-label="السرعة">
        <button data-d="0.05" aria-label="أسرع">+</button></div>
      <div class="speed-chips">${chips.map(c => `<button data-r="${c}" class="${c === prefs.rate ? 'on' : ''}">${c}×</button>`).join('')}</div>`);
    const upd = r => { setRate(r); $('#spVal').textContent = prefs.rate + '×'; $('#spR').value = prefs.rate; $$('.speed-chips button').forEach(b => b.classList.toggle('on', +b.dataset.r === prefs.rate)); };
    $('#spR').oninput = e => upd(+e.target.value);
    $('#sheetBody').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.d) upd(prefs.rate + +b.dataset.d); if (b.dataset.r) upd(+b.dataset.r); };
  }

  function openViewSheet() {
    openSheet(`<p class="sh-title">طريقة العرض</p>
      <div class="opt-group"><span>النص الإنجليزي</span><div class="seg" id="vMode">
        ${[['read', 'ظاهر'], ['blur', 'مموّه'], ['listen', 'مخفي (استماع)']].map(([k, t]) => `<button data-v="${k}" class="${prefs.mode === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <div class="opt-group">
        <label class="switch"><span>الترجمة تحت كل فقرة</span><input type="checkbox" id="vAr" ${prefs.arPar ? 'checked' : ''}></label>
        <label class="switch"><span>ترجمة الجملة الحالية فوق المشغّل</span><input type="checkbox" id="vCap" ${prefs.cap ? 'checked' : ''}></label>
        <label class="switch"><span>تمرير تلقائي مع الصوت</span><input type="checkbox" id="vScroll" ${prefs.autoScroll ? 'checked' : ''}></label>
      </div>
      <div class="opt-group"><span>حجم الخط</span><div class="stepper"><button data-fs="-1">A−</button><output id="vFs">${prefs.fs}</output><button data-fs="1">A+</button></div></div>
      <div class="opt-group"><span>السمة</span><div class="seg" id="vTheme">
        ${[['', 'تلقائي'], ['light', 'فاتح'], ['dark', 'داكن']].map(([k, t]) => `<button data-v="${k}" class="${prefs.theme === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>`);
    $('#sheetBody').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.closest('#vMode')) { prefs.mode = b.dataset.v; applyMode(); $$('#vMode button').forEach(x => x.classList.toggle('on', x === b)); }
      if (b.closest('#vTheme')) { prefs.theme = b.dataset.v; applyTheme(); $$('#vTheme button').forEach(x => x.classList.toggle('on', x === b)); }
      if (b.dataset.fs) { prefs.fs = Math.max(15, Math.min(32, prefs.fs + 2 * b.dataset.fs)); applyFs(); $('#vFs').textContent = prefs.fs; }
      savePrefs();
    };
    $('#vAr').onchange = e => { prefs.arPar = e.target.checked; savePrefs(); renderTranscript(cur); buildMap(cur); tick(true); };
    $('#vCap').onchange = e => { prefs.cap = e.target.checked; savePrefs(); updateCaption(); };
    $('#vScroll').onchange = e => { prefs.autoScroll = e.target.checked; savePrefs(); };
  }

  function wordItem(w, s) {
    return { type: 'w', id: cur.id, title: cur.title, text: w.w, ar: w.ar, def: w.def, pos: w.pos, ctx: s && s.text, a: s && s.a, b: s && s.b, mp3: cur.mp3 };
  }
  function openWordsSheet() {
    const ws = cur.words || [];
    const ctx = w => S.find(s => s.text.toLowerCase().includes(w.w.toLowerCase()));
    const item = (w, i) => { const k = savedKey('w', cur.id, w.w); return `<li><div class="w">${esc(w.w)}${w.pos ? `<em>${esc(w.pos)}</em>` : ''}</div>
      <div class="btns"><button class="star" data-sp="${i}" aria-label="انطق">🔊</button><button class="star ${isSaved(k) ? 'on' : ''}" data-sv="${i}" aria-label="احفظ">${isSaved(k) ? '★' : '☆'}</button></div>
      ${w.ar ? `<div class="ar">${esc(w.ar)}</div>` : ''}<div class="d">${esc(w.def)}</div>${w.def_ar ? `<div class="da">${esc(w.def_ar)}</div>` : ''}</li>`; };
    openSheet(`<p class="sh-title">كلمات في هذه القصة (${ws.length})</p><ul class="vocab-list">${ws.map(item).join('')}</ul>
      <div class="row-actions"><button class="ghost" id="saveAllW">احفظ كل الكلمات للمراجعة</button></div>`);
    $('#sheetBody').onclick = e => {
      const sp = e.target.closest('[data-sp]'), sv = e.target.closest('[data-sv]');
      if (sp) speak(ws[+sp.dataset.sp].w);
      if (sv) { const w = ws[+sv.dataset.sv]; const on = toggleSave(wordItem(w, ctx(w))); sv.classList.toggle('on', on); sv.textContent = on ? '★' : '☆'; }
      if (e.target.id === 'saveAllW') {
        let n = 0;
        for (const w of ws) { const k = savedKey('w', cur.id, w.w); if (!isSaved(k)) { state.saved[k] = Object.assign({ box: 0, due: Date.now(), at: Date.now(), added: Date.now() }, wordItem(w, ctx(w))); n++; } }
        commit(); updateBadges(); toast(n ? `أُضيفت ${n} كلمات إلى المراجعة` : 'كل الكلمات محفوظة مسبقاً');
        $$('[data-sv]').forEach(b => { b.classList.add('on'); b.textContent = '★'; });
      }
    };
  }

  function openFinishSheet() {
    if (!cur) return;
    const r = state.ratings[cur.id], faces = [['😣', 'لم أفهم'], ['😕', 'قليلاً'], ['😐', 'النصف'], ['🙂', 'معظمها'], ['😄', 'كلها']];
    const rec = recommend(cur.id);
    openSheet(`<p class="sh-title">كم فهمت من القصة بالاستماع؟</p>
      <div class="rate">${faces.map(([f, t], i) => `<button data-r="${i + 1}" class="${r && r.v === i + 1 ? 'on' : ''}"><b>${f}</b>${t}</button>`).join('')}</div>
      <div class="row-actions" style="flex-direction:column">
        ${cur.quiz && cur.quiz.length ? `<button class="primary" id="fQuiz">اختبر نفسك (${cur.quiz.length} أسئلة)</button>` : ''}
        ${rec ? `<a class="ghost" href="#/ep/${rec.id}">التالية المقترحة: <span dir="ltr">${esc(rec.title.slice(0, 42))}</span></a>` : ''}
      </div>`);
    $('#sheetBody').onclick = e => {
      const b = e.target.closest('[data-r]');
      if (b) {
        state.ratings[cur.id] = { v: +b.dataset.r, at: Date.now() };
        const p = state.progress[cur.id] || (state.progress[cur.id] = { t: audio.currentTime, d: audio.duration || cur.duration });
        if (!p.done) { p.done = true; p.doneAt = Date.now(); }
        p.at = Date.now(); commit();
        $$('.rate button').forEach(x => x.classList.toggle('on', x === b)); toast('حُفظ تقييمك ✓');
      }
      if (e.target.id === 'fQuiz') { closeSheet(); startQuiz(cur); }
    };
  }

  /* ===================== clip player (quiz & review) ===================== */
  const clip = new Audio(); clip.preload = 'none';
  let clipStop = null, clipRaf = 0;
  function playClip(mp3, a, b) {
    if (a == null || !mp3) return;
    if (!audio.paused) audio.pause();
    if (clip.getAttribute('src') !== mp3) clip.src = mp3;
    clipStop = b;
    const go = () => { clip.currentTime = a; clip.play().catch(() => toast('تعذّر التشغيل')); };
    clip.readyState >= 1 ? go() : clip.addEventListener('loadedmetadata', go, { once: true });
    cancelAnimationFrame(clipRaf);
    const watch = () => {
      if (clipStop != null && clip.currentTime >= clipStop) { clip.pause(); clipStop = null; return; }
      if (clipStop != null) clipRaf = requestAnimationFrame(watch);
    };
    clipRaf = requestAnimationFrame(watch);
  }

  /* ===================== OVERLAY (quiz / flashcards) ===================== */
  let ovClose = null;
  function openOverlay(onClose) { $('#overlay').hidden = false; document.body.style.overflow = 'hidden'; ovClose = onClose; }
  function closeOverlay() { $('#overlay').hidden = true; document.body.style.overflow = ''; clip.pause(); clipStop = null; const f = ovClose; ovClose = null; f && f(); }
  $('#overlay').addEventListener('click', e => { if (e.target.closest('[data-close-ov]')) closeOverlay(); });

  function startQuiz(e) {
    const qs = e.quiz || []; if (!qs.length) return;
    if (!audio.paused) audio.pause();
    let n = 0, score = 0; const marks = [], missed = [];
    openOverlay();
    const prog = () => { $('#ovProg').innerHTML = qs.map((_, k) => `<i class="${marks[k] || (k === n ? 'cur' : '')}"></i>`).join(''); $('#ovCount').textContent = `${Math.min(n + 1, qs.length)}/${qs.length}`; };
    const show = () => {
      prog();
      const q = qs[n], s = q.si != null ? e.flat[q.si] : null;
      const kind = { vocab: 'ما معنى هذه الكلمة؟', cloze: 'استمع واختر الكلمة الناقصة', meaning: 'ما المعنى الصحيح لهذه الجملة؟' }[q.type];
      const main = q.type === 'vocab' ? `<p class="q-main word">${esc(q.q)}</p>` : `<p class="q-main">${esc(q.q).replace('_____', '<span class="blank">&nbsp;</span>')}</p>`;
      $('#ovBody').innerHTML = `<p class="q-kind">${kind}</p>${main}
        ${q.type === 'vocab' ? `<button class="ghost q-play" id="qSpeak">${ICON.speak} انطق</button>` : (s && s.a != null ? `<button class="ghost q-play" id="qPlay">${ICON.play} استمع للجملة</button>` : '')}
        <div class="opts">${q.opts.map((o, k) => `<button class="opt ${q.type === 'meaning' ? 'ar' : ''}" data-k="${k}">${esc(o)}</button>`).join('')}</div>
        <div class="q-foot"><p class="q-feedback" id="qFb"></p><button class="primary" id="qNext" hidden>${n + 1 < qs.length ? 'التالي' : 'النتيجة'}</button></div>`;
      $('#ovBody').scrollTop = 0;
      if (q.type === 'cloze' && s) playClip(e.mp3, s.a, s.b);
      if ($('#qSpeak')) $('#qSpeak').onclick = () => speak(q.q);
      if ($('#qPlay')) $('#qPlay').onclick = () => playClip(e.mp3, s.a, s.b);
      $('.opts').onclick = ev => {
        const b = ev.target.closest('.opt'); if (!b || $('.opts').classList.contains('done')) return;
        const ok = +b.dataset.k === q.a;
        $('.opts').classList.add('done');
        b.classList.add(ok ? 'ok' : 'bad');
        $$('.opt')[q.a].classList.add('ok');
        marks[n] = ok ? 'ok' : 'bad'; if (ok) score++; else missed.push(q);
        const fb = $('#qFb'); fb.className = 'q-feedback ' + (ok ? 'ok' : 'bad');
        fb.textContent = ok ? 'إجابة صحيحة 👏' : 'ليست صحيحة. الإجابة الصحيحة باللون الأخضر';
        if (q.type === 'cloze' && s && s.ar) fb.textContent += ` · ${s.ar}`;
        $('#qNext').hidden = false; prog();
        $('#qNext').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
      $('#qNext').onclick = () => { n++; n < qs.length ? show() : result(); };
    };
    const result = () => {
      prog();
      state.quiz[e.id] = { score, total: qs.length, at: Date.now() }; commit();
      const pct = Math.round(score / qs.length * 100);
      const missedW = missed.filter(q => q.type === 'vocab');
      const rec = recommend(e.id);
      $('#ovBody').innerHTML = `<div class="result"><div class="big">${pct}%</div>
        <p>${score} من ${qs.length} إجابات صحيحة</p><p>${pct >= 80 ? 'ممتاز! أنت جاهز لقصة أصعب قليلاً.' : pct >= 50 ? 'جيد. أعد الاستماع للأجزاء الصعبة ثم حاول مرة أخرى.' : 'لا بأس. استمع مرة أخرى مع الترجمة، ثم أعد الاختبار.'}</p>
        <div class="btn-row" style="justify-content:center">
          ${missedW.length ? `<button class="ghost" id="rSaveMiss">احفظ الكلمات التي أخطأت فيها (${missedW.length})</button>` : ''}
          <button class="ghost" id="rRetry">أعد الاختبار</button>
          ${rec ? `<button class="primary" id="rNext">القصة التالية</button>` : ''}
        </div></div>`;
      $('#rRetry').onclick = () => { n = 0; score = 0; marks.length = 0; missed.length = 0; show(); };
      if ($('#rSaveMiss')) $('#rSaveMiss').onclick = ev => {
        for (const q of missedW) {
          const w = (e.words || []).find(w => w.w === q.q); if (!w) continue;
          const k = savedKey('w', e.id, w.w);
          if (!isSaved(k)) state.saved[k] = { type: 'w', id: e.id, title: e.title, text: w.w, ar: w.ar, def: w.def, pos: w.pos, mp3: e.mp3, box: 0, due: Date.now(), at: Date.now(), added: Date.now() };
        }
        commit(); updateBadges(); ev.target.disabled = true; toast('أُضيفت إلى المراجعة');
      };
      if ($('#rNext')) $('#rNext').onclick = () => { closeOverlay(); location.hash = '#/ep/' + rec.id; };
    };
    show();
  }

  /* ===================== REVIEW (spaced repetition) ===================== */
  const DAY = 864e5, INTERVALS = [0, 1, 3, 7, 14, 30];
  let revFilter = 'all';
  function renderReview() {
    const items = liveSaved().sort((a, b) => (b[1].added || b[1].at) - (a[1].added || a[1].at));
    const due = items.filter(([, x]) => (x.due || 0) <= Date.now());
    const shown = items.filter(([, x]) => revFilter === 'all' || x.type === revFilter);
    $('#vReview').innerHTML = `
      <section class="review-hero">
        <div class="big">${due.length}</div>
        <p class="set-note">${due.length ? 'بطاقة مستحقة للمراجعة الآن' : items.length ? 'لا شيء مستحق الآن. أحسنت! عد لاحقاً.' : 'اضغط على أي كلمة أو جملة أثناء القراءة واحفظها (★) لتظهر هنا.'}</p>
        <button class="primary" id="startRev" ${due.length ? '' : 'disabled'}>ابدأ المراجعة</button>
      </section>
      <h2 class="sec-title">محفوظاتي <small>${items.length}</small></h2>
      <div class="seg" id="revF" style="margin-bottom:12px">${[['all', 'الكل'], ['w', 'كلمات'], ['s', 'جمل']].map(([k, t]) => `<button data-v="${k}" class="${revFilter === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <ul class="saved-list">${shown.map(([k, x]) => `<li>
        <div class="en">${x.type === 'w' ? `<b>${esc(x.text)}</b>${x.def ? ` — ${esc(x.def)}` : ''}` : esc(x.text)}</div>
        <div class="x"><button data-play="${esc(k)}" aria-label="استمع">🔊</button><button data-del="${esc(k)}" aria-label="حذف">✕</button></div>
        ${x.ar ? `<div class="ar">${esc(x.ar)}</div>` : ''}
        <div class="meta"><a href="#/ep/${x.id}">${esc(x.title || '')}</a><span class="box-dots" title="مستوى الحفظ">${[1, 2, 3, 4, 5].map(i => `<i class="${(x.box || 0) >= i ? 'f' : ''}"></i>`).join('')}</span></div></li>`).join('')}</ul>`;
    $('#startRev').onclick = startReview;
    $('#revF').onclick = e => { const b = e.target.closest('button'); if (b) { revFilter = b.dataset.v; renderReview(); } };
    $('#vReview .saved-list').onclick = e => {
      const p = e.target.closest('[data-play]'), d = e.target.closest('[data-del]');
      if (p) { const x = state.saved[p.dataset.play]; x.type === 'w' ? speak(x.text) : (x.a != null && x.mp3 ? playClip(x.mp3, x.a, x.b) : speak(x.text, 0.9)); }
      if (d) { state.saved[d.dataset.del] = { del: true, at: Date.now() }; commit(); renderReview(); updateBadges(); }
    };
  }
  function startReview() {
    const queue = liveSaved().filter(([, x]) => (x.due || 0) <= Date.now()).sort((a, b) => (a[1].due || 0) - (b[1].due || 0)).slice(0, 20).map(([k]) => k);
    if (!queue.length) return;
    if (!audio.paused) audio.pause();
    const total = queue.length; let done = 0; const again = new Set();
    openOverlay(() => { renderReview(); updateBadges(); });
    const show = () => {
      $('#ovProg').innerHTML = `<div class="progress-line" style="flex:1"><i style="width:${done / total * 100}%"></i></div>`;
      $('#ovCount').textContent = `${done}/${total}`;
      if (!queue.length) { $('#ovBody').innerHTML = `<div class="result"><div class="big">🎉</div><p>انتهت المراجعة: ${total} بطاقة.</p><button class="primary" data-close-ov>تم</button></div>`; return; }
      const k = queue[0], x = state.saved[k], isW = x.type === 'w';
      const hardDays = Math.max(1, Math.round(INTERVALS[Math.max(1, x.box || 0)] / 2));
      $('#ovBody').innerHTML = `<div class="flash">
        <div class="fcard" id="fc">
          <div class="en ${isW ? 'w' : ''}">${esc(x.text)}</div>
          ${isW && x.ctx ? `<div class="from" style="font-family:var(--f-read);font-size:15px">“${esc(x.ctx)}”</div>` : ''}
          <div><button class="ghost" id="fPlay">${ICON.speak} استمع</button></div>
          <div class="back" id="fBack" hidden>${x.ar ? `<div class="ar">${esc(x.ar)}</div>` : ''}${x.def ? `<div class="d">${esc(x.def)}</div>` : ''}</div>
          <div class="tap" id="fTap">اضغط على البطاقة لرؤية المعنى</div>
          <div class="from">${esc(x.title || '')}</div>
        </div>
        <div class="grade" id="fGrade" hidden>
          <button class="g0" data-g="0">نسيت<small>أعدها الآن</small></button>
          <button class="g1" data-g="1">صعبة<small>بعد ${hardDays} يوم</small></button>
          <button class="g2" data-g="2">عرفتها<small>بعد ${INTERVALS[Math.min(5, (x.box || 0) + 1)]} يوم</small></button>
        </div></div>`;
      const reveal = () => { $('#fBack').hidden = false; $('#fTap').hidden = true; $('#fGrade').hidden = false; };
      $('#fc').onclick = e => { if (!e.target.closest('#fPlay')) reveal(); };
      const listen = () => isW ? speak(x.text) : (x.a != null && x.mp3 ? playClip(x.mp3, x.a, x.b) : speak(x.text, 0.9));
      $('#fPlay').onclick = listen;
      listen();
      $('#fGrade').onclick = e => {
        const b = e.target.closest('[data-g]'); if (!b) return;
        const g = +b.dataset.g, now = Date.now();
        queue.shift();
        if (g === 0) { x.box = 0; x.due = now; if (!again.has(k)) { again.add(k); queue.push(k); } else done++; }
        else if (g === 1) { x.box = Math.max(1, x.box || 0); x.due = now + hardDays * DAY; done++; }
        else { x.box = Math.min(5, (x.box || 0) + 1); x.due = now + INTERVALS[x.box] * DAY; done++; }
        x.at = now; x.reviews = (x.reviews || 0) + 1;
        commit(true); show();
      };
    };
    show();
  }

  /* ===================== PROGRESS ===================== */
  function renderProgress() {
    const t = dayTotals(), st = streak();
    const week = [...Array(7)].reduce((a, _, i) => { const d = new Date(); d.setDate(d.getDate() - i); return a + (t[dayKey(d)] || 0); }, 0);
    const finished = Object.entries(state.progress).filter(([id, p]) => p.done && byId.has(id));
    const est = estLevel();
    const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return { d, m: (t[dayKey(d)] || 0) / 60 }; });
    const max = Math.max(prefs.goal, ...days.map(x => x.m)), W = 340, H = 150, bw = W / 14;
    const goalY = 120 - prefs.goal / max * 105;
    const chart = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="دقائق الاستماع آخر 14 يوماً">
      <line x1="0" x2="${W}" y1="${goalY}" y2="${goalY}"/><text x="${W - 4}" y="${goalY - 5}" direction="rtl">الهدف ${prefs.goal} د</text>
      ${days.map((x, i) => { const h = Math.max(2, x.m / max * 105); return `<rect class="b ${x.m ? '' : 'z'}" x="${i * bw + 3}" y="${120 - h}" width="${bw - 6}" height="${h}" rx="3"><title>${Math.round(x.m)} دقيقة</title></rect>
        <text x="${i * bw + bw / 2}" y="${H - 14}" text-anchor="middle">${x.d.getDate()}</text>`; }).join('')}
    </svg>`;
    const perLevel = [1, 2, 3].map(l => {
      const fin = finished.filter(([id]) => byId.get(id).level === l);
      const rs = fin.map(([id]) => state.ratings[id]).filter(Boolean).map(r => r.v);
      const qs = fin.map(([id]) => state.quiz[id]).filter(Boolean).map(q => q.score / q.total);
      return { l, n: fin.length, total: INDEX.filter(e => e.level === l).length, r: rs.length ? rs.reduce((a, b) => a + b) / rs.length : null, q: qs.length ? qs.reduce((a, b) => a + b) / qs.length : null };
    });
    const hist = finished.sort((a, b) => (b[1].doneAt || b[1].at) - (a[1].doneAt || a[1].at)).slice(0, 20);
    const rec = recommend();
    $('#vProgress').innerHTML = `
      <div class="tiles">
        <div class="tile hot"><b>${st}</b><span>🔥 أيام متتالية</span></div>
        <div class="tile"><b>${Math.round(week / 60)}</b><span>دقيقة هذا الأسبوع</span></div>
        <div class="tile"><b>${finished.length}</b><span>قصة مكتملة من ${INDEX.length}</span></div>
        <div class="tile"><b>${liveSaved().length}</b><span>كلمة وجملة محفوظة</span></div>
      </div>
      <h2 class="sec-title">دقائق الاستماع <small>آخر 14 يوماً</small></h2>
      <div class="card-box">${chart}</div>
      <h2 class="sec-title">تقييم مستواك</h2>
      <div class="card-box level-card">
        <div class="level-now">${lvlHTML(est.level)}<span class="big">${LEVELS[est.level]}</span></div>
        <p class="set-note">${est.n ? `بناءً على آخر ${est.n} قصص أكملتها${est.perf != null ? `، ومتوسط فهمك ونتائج اختباراتك ${Math.round(est.perf * 100)}%` : ''}. ${est.perf != null && est.perf >= 0.8 ? 'أداؤك ممتاز: جرّب قصصاً أصعب.' : est.perf != null && est.perf < 0.5 ? 'جرّب قصصاً أسهل قليلاً واستعن بالترجمة.' : ''}` : 'أكمل بعض القصص، وقيّم فهمك، واختبر نفسك ليُقدَّر مستواك. يبدأ التقدير من مستوى البداية في الإعدادات.'}</p>
        <div class="level-rows">${perLevel.map(x => `<div class="level-row"><span>${LEVELS[x.l]}</span>
          <div class="track"><i style="width:${x.total ? x.n / x.total * 100 : 0}%;background:var(--l${x.l})"></i></div>
          <span>${x.n}/${x.total}${x.r != null ? ` · فهم ${x.r.toFixed(1)}/5` : ''}${x.q != null ? ` · اختبار ${Math.round(x.q * 100)}%` : ''}</span></div>`).join('')}</div>
        ${rec ? `<a class="primary" href="#/ep/${rec.id}" style="justify-self:start">ابدأ قصة مقترحة لمستواك</a>` : ''}
      </div>
      <h2 class="sec-title">ما أنجزته <small>${finished.length}</small></h2>
      ${hist.length ? `<ul class="hist">${hist.map(([id, p]) => { const e = byId.get(id), r = state.ratings[id], q = state.quiz[id]; return `<li><a href="#/ep/${id}">
        <span class="t">${esc(e.title)}</span><span class="r">${fdate(dayKey(new Date(p.doneAt || p.at)))}</span>
        <span>${lvlHTML(e.level)}${r ? ` <span class="stars">${'★'.repeat(r.v)}${'☆'.repeat(5 - r.v)}</span>` : ' <span class="r">بلا تقييم</span>'}</span><span class="r">${q ? `اختبار ${q.score}/${q.total}` : ''}</span></a></li>`; }).join('')}</ul>` : '<p class="empty">لم تُكمل أي قصة بعد.</p>'}`;
  }

  /* ===================== SETTINGS ===================== */
  function renderSettings() {
    const sc = sync.cfg();
    $('#vSettings').innerHTML = `
      <h2 class="sec-title">المزامنة بين الأجهزة</h2>
      <div class="set-group">
        ${sc.token ? `
          <div class="set-row"><span>متصل بحساب GitHub: <b dir="ltr">${esc(sc.login || '…')}</b></span><span class="sync-dot ${sync.status}"></span></div>
          <p class="set-note">آخر مزامنة: ${sc.last ? new Date(sc.last).toLocaleString('ar') : 'لم تتم بعد'}. يُحفظ تقدّمك في Gist سري على حسابك ويُزامَن تلقائياً.</p>
          <div class="btn-row"><button class="primary" id="syncNow">زامن الآن</button><button class="ghost danger" id="syncOff">قطع الاتصال على هذا الجهاز</button></div>`
        : `
          <p class="set-note">لمزامنة تقدّمك بين الموبايل والكمبيوتر، يُحفظ في Gist سري على حسابك في GitHub. أنشئ رمز وصول (Token) بصلاحية <code>gist</code> فقط، ثم الصقه هنا على كل جهاز.</p>
          <a class="ghost" href="https://github.com/settings/tokens/new?scopes=gist&description=Listening%20Room%20sync" target="_blank" rel="noopener">١. أنشئ الرمز على GitHub ↗</a>
          <input class="token-in" id="tokIn" type="password" placeholder="ghp_…" autocomplete="off" spellcheck="false" aria-label="رمز GitHub">
          <button class="primary" id="syncOn">٢. اتصل وزامن</button>
          <p class="set-note">يبقى الرمز على هذا الجهاز فقط، ولا يُرسل إلا إلى GitHub.</p>`}
      </div>
      <h2 class="sec-title">التعلّم</h2>
      <div class="set-group">
        <div class="set-row"><span>هدف الاستماع اليومي</span><div class="stepper" style="width:170px"><button data-goal="-5">−</button><output id="goalV">${prefs.goal} د</output><button data-goal="5">+</button></div></div>
        <div class="set-row"><span>مستوى البداية</span><select id="startLvl">${[1, 2, 3].map(l => `<option value="${l}" ${prefs.startLevel === l ? 'selected' : ''}>${LEVELS[l]}</option>`).join('')}</select></div>
        <p class="set-note">مستوى كل قصة يُحسب تلقائياً من سرعة الكلام وطول الجمل وصعوبة المفردات.</p>
      </div>
      <h2 class="sec-title">المظهر</h2>
      <div class="set-group"><div class="seg" id="sTheme">${[['', 'تلقائي'], ['light', 'فاتح'], ['dark', 'داكن']].map(([k, t]) => `<button data-v="${k}" class="${prefs.theme === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <h2 class="sec-title">بدون إنترنت</h2>
      <div class="set-group">
        <p class="set-note">النصوص والترجمات تُحفظ في التطبيق بعد فتحها. يمكنك تنزيلها كلها الآن لتقرأ بدون إنترنت (الصوت يحتاج اتصالاً).</p>
        <button class="ghost" id="dlAll">تنزيل كل النصوص (${INDEX.length})</button>
        <div class="progress-line" id="dlBar" hidden><i style="width:0"></i></div>
      </div>
      <h2 class="sec-title">نسخة احتياطية</h2>
      <div class="set-group">
        <div class="btn-row"><button class="ghost" id="exp">تصدير ملف</button><label class="ghost" style="cursor:pointer">استيراد ملف<input type="file" id="imp" accept="application/json" hidden></label></div>
        <button class="ghost danger" id="reset">مسح كل التقدّم على هذا الجهاز</button>
      </div>
      <h2 class="sec-title">حول</h2>
      <p class="set-note">غرفة الاستماع ${VERSION} · ${INDEX.length} قصة من <a href="https://learningenglish.voanews.com" target="_blank" rel="noopener">VOA Learning English</a> (ملكية عامة). الترجمة آلية وقد تحتوي أخطاء.</p>`;
    $('#vSettings').onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.goal) { prefs.goal = Math.max(5, Math.min(120, prefs.goal + +b.dataset.goal)); savePrefs(); $('#goalV').textContent = prefs.goal + ' د'; }
      if (b.closest('#sTheme')) { prefs.theme = b.dataset.v; savePrefs(); applyTheme(); $$('#sTheme button').forEach(x => x.classList.toggle('on', x === b)); }
      if (b.id === 'syncOn') {
        const t = $('#tokIn').value.trim(); if (!t) return toast('الصق الرمز أولاً');
        b.disabled = true; b.textContent = 'جارٍ الاتصال…';
        try { await sync.connect(t); toast('تم الاتصال والمزامنة ✓'); } catch (err) { toast('فشل الاتصال: ' + err.message); }
        renderSettings();
      }
      if (b.id === 'syncNow') { await sync.run(true); renderSettings(); }
      if (b.id === 'syncOff' && confirm('قطع المزامنة على هذا الجهاز؟ يبقى تقدّمك محفوظاً هنا وعلى GitHub.')) { sync.disconnect(); renderSettings(); }
      if (b.id === 'dlAll') downloadAll(b);
      if (b.id === 'exp') {
        const blob = new Blob([JSON.stringify({ app: 'listening-room', v: 2, exported: new Date().toISOString(), state }, null, 1)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `listening-room-${dayKey()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
      if (b.id === 'reset' && confirm('سيُحذف كل تقدّمك ومحفوظاتك على هذا الجهاز. هل أنت متأكد؟')) { state = emptyState(); ls.set('state', state); toast('تم المسح'); renderSettings(); updateBadges(); }
    };
    $('#startLvl').onchange = e => { prefs.startLevel = +e.target.value; savePrefs(); };
    $('#imp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const j = JSON.parse(await f.text()); state = mergeState(state, j.state || j); commit(); toast('تم الاستيراد ودمج التقدّم ✓'); updateBadges(); } catch { toast('ملف غير صالح'); }
    };
  }
  async function downloadAll(btn) {
    btn.disabled = true; const bar = $('#dlBar'); bar.hidden = false; let n = 0;
    await dict();
    for (const e of INDEX) { try { await fetch(`data/ep/${e.id}.json`); } catch { } n++; bar.firstElementChild.style.width = (n / INDEX.length * 100) + '%'; }
    for (const e of INDEX) { try { await fetch(e.image, { mode: 'no-cors' }); } catch { } }
    btn.textContent = 'تم تنزيل كل النصوص ✓';
  }

  /* ===================== SYNC (GitHub Gist) ===================== */
  function mergeMaps(a = {}, b = {}) { const o = Object.assign({}, a); for (const k in b) if (!o[k] || (b[k].at || 0) > (o[k].at || 0)) o[k] = b[k]; return o; }
  function mergeState(a, b) {
    b = Object.assign(emptyState(), b || {});
    const act = JSON.parse(JSON.stringify(a.activity || {}));
    for (const [dev, days] of Object.entries(b.activity || {})) { act[dev] = act[dev] || {}; for (const [d, s] of Object.entries(days)) act[dev][d] = Math.max(act[dev][d] || 0, s); }
    return { v: 2, progress: mergeMaps(a.progress, b.progress), saved: mergeMaps(a.saved, b.saved), ratings: mergeMaps(a.ratings, b.ratings), quiz: mergeMaps(a.quiz, b.quiz), activity: act };
  }
  const sync = {
    FILE: 'listening-room.json', DESC: 'Listening Room — progress sync (private)',
    status: '', busy: false, timer: 0,
    cfg: () => ls.get('sync', {}),
    setCfg(c) { ls.set('sync', Object.assign(this.cfg(), c)); },
    dot(s) { this.status = s; const d = $('#syncDot'); d.hidden = !this.cfg().token; d.className = 'sync-dot ' + s; $$('#vSettings .sync-dot').forEach(x => x.className = 'sync-dot ' + s); },
    async gh(path, opt = {}) {
      const r = await fetch('https://api.github.com' + path, Object.assign({}, opt, { headers: { Authorization: 'Bearer ' + this.cfg().token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' } }));
      if (!r.ok) throw new Error(r.status === 401 ? 'الرمز غير صالح' : 'GitHub ' + r.status);
      return r.json();
    },
    async connect(token) {
      this.setCfg({ token, gist: '', login: '' });
      try {
        const u = await this.gh('/user');
        let gist = '';
        for (let page = 1; page <= 5 && !gist; page++) {
          const list = await this.gh(`/gists?per_page=100&page=${page}`);
          const g = list.find(g => g.files && g.files[this.FILE]); if (g) gist = g.id;
          if (list.length < 100) break;
        }
        if (!gist) { const g = await this.gh('/gists', { method: 'POST', body: JSON.stringify({ description: this.DESC, public: false, files: { [this.FILE]: { content: JSON.stringify(state) } } }) }); gist = g.id; }
        this.setCfg({ login: u.login, gist });
        await this.run(true);
      } catch (e) { this.disconnect(); throw e; }
    },
    disconnect() { ls.del('sync'); this.dot(''); },
    async run(manual) {
      const c = this.cfg(); if (!c.token || !c.gist || this.busy) return;
      if (!navigator.onLine) { if (manual) toast('لا يوجد اتصال'); return; }
      this.busy = true; this.dot('busy');
      try {
        const g = await this.gh('/gists/' + c.gist);
        const f = g.files[this.FILE];
        let remote = {};
        if (f) remote = JSON.parse((f.truncated ? await (await fetch(f.raw_url)).text() : f.content) || '{}');
        const merged = mergeState(state, remote);
        const out = JSON.stringify(merged);
        if (out !== JSON.stringify(mergeState(emptyState(), remote))) await this.gh('/gists/' + c.gist, { method: 'PATCH', body: JSON.stringify({ files: { [this.FILE]: { content: out } } }) });
        const changed = JSON.stringify(state) !== out;
        state = merged; ls.set('state', state);
        this.setCfg({ last: Date.now() }); this.dot('');
        if (changed) { updateBadges(); if (view === 'library') renderLibrary(); else if (view === 'progress') renderProgress(); else if (view === 'review' && $('#overlay').hidden) renderReview(); }
        if (manual) toast('تمت المزامنة ✓');
      } catch (e) { this.dot('err'); if (manual) toast('فشلت المزامنة: ' + e.message); }
      this.busy = false;
    },
  };
  function scheduleSync() { if (!sync.cfg().token) return; clearTimeout(sync.timer); sync.timer = setTimeout(() => sync.run(), 20000); }
  document.addEventListener('visibilitychange', () => { if (document.hidden && cur) persist(); ls.set('state', state); sync.run(); });
  setInterval(() => sync.run(), 5 * 60 * 1000);

  /* ===================== keyboard (desktop) ===================== */
  addEventListener('keydown', e => {
    if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (!$('#overlay').hidden) closeOverlay(); else closeSheet(); return; }
    if (!cur || view !== 'reader' || !$('#overlay').hidden) return;
    const k = e.key;
    if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); seekTo(audio.currentTime - 5, !audio.paused); }
    else if (k === 'ArrowRight') { e.preventDefault(); seekTo(audio.currentTime + 5, !audio.paused); }
    else if (k === 'ArrowUp') { e.preventDefault(); prevSentence(); }
    else if (k === 'ArrowDown') { e.preventDefault(); nextSentence(); }
    else if (k === 'r' || k === 'R') toggleLoop();
    else if (k === 'p' || k === 'P') toggleShadow();
    else if (k === 's' || k === 'S') openSpeedSheet();
  });

  /* ===================== media session (lock screen) ===================== */
  function setMediaSession(e) {
    if (!('mediaSession' in navigator)) return;
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: e.title, artist: 'VOA Learning English', album: e.section, artwork: [{ src: e.image, sizes: '1200x630', type: 'image/jpeg' }] }); } catch { }
    const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { } };
    h('play', () => playMain()); h('pause', () => audio.pause());
    h('seekbackward', () => seekTo(audio.currentTime - 5, !audio.paused)); h('seekforward', () => seekTo(audio.currentTime + 5, !audio.paused));
    h('previoustrack', prevSentence); h('nexttrack', nextSentence);
  }

  /* ===================== boot ===================== */
  addEventListener('hashchange', route);
  addEventListener('pagehide', () => { if (cur) persist(); ls.set('state', state); });
  (async () => {
    try { await loadIndex(); }
    catch { $('#vLibrary').innerHTML = '<p class="empty">تعذّر تحميل البيانات. افتح الصفحة عبر خادم (وليس كملف مباشرة) أو تحقق من الاتصال.</p>'; return; }
    sync.dot('');
    await route();
    if (sync.cfg().token) sync.run();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) navigator.serviceWorker.register('sw.js').catch(() => { });
  })();
})();
