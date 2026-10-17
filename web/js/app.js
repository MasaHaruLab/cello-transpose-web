import * as mx from './musicxml.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'cello-transpose:score';
const PREFS_KEY = 'cello-transpose:prefs';
const MIN_IMAGE_WIDTH = 2000; // Audiveris needs enough pixels between staff lines

const state = {
  pages: [], // { file, url, isPdf, status, error, log }
  xml: null, // proof-read MusicXML string (source of truth)
  undo: [],
  selectedId: null,
  prefs: { interval: 'M2', octaves: 0, dropFingering: true, upperClef: 'C4', zoom: 45 },
};

// ---------------------------------------------------------------------------
// Small helpers

function storageGet(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable or full */ }
}
function storageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const serialize = (doc) => new XMLSerializer().serializeToString(doc);

function showLoading(msg) {
  $('loading-text').textContent = msg;
  $('loading').hidden = false;
}
function hideLoading() { $('loading').hidden = true; }

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// ---------------------------------------------------------------------------
// Verovio

let toolkitPromise = null;
function getToolkit() {
  if (!toolkitPromise) {
    toolkitPromise = new Promise((resolve) => {
      const ready = () => resolve(new verovio.toolkit());
      if (verovio.module.calledRun) ready();
      else verovio.module.onRuntimeInitialized = ready;
    });
  }
  return toolkitPromise;
}

async function renderScore(container, xml, { zoom }) {
  const tk = await getToolkit();
  const width = Math.max(320, container.clientWidth - 16);
  tk.setOptions({
    pageWidth: Math.round((width * 100) / zoom),
    scale: zoom,
    adjustPageHeight: true,
    breaks: 'auto',
    footer: 'none',
    svgViewBox: true,
  });
  if (!tk.loadData(xml)) throw new Error('乐谱数据无法显示');
  const pages = [];
  for (let i = 1; i <= tk.getPageCount(); i++) pages.push(`<div class="page">${tk.renderToSVG(i)}</div>`);
  container.innerHTML = pages.join('');
}

async function renderForPrint(xml) {
  const tk = await getToolkit();
  tk.setOptions({
    pageWidth: 1640,
    pageHeight: 2320,
    pageMarginTop: 60,
    pageMarginBottom: 60,
    scale: 52,
    adjustPageHeight: false,
    breaks: 'auto',
    footer: 'none',
    svgViewBox: true,
  });
  tk.loadData(xml);
  const out = [];
  for (let i = 1; i <= tk.getPageCount(); i++) out.push(`<div class="print-page">${tk.renderToSVG(i)}</div>`);
  return out.join('');
}

// ---------------------------------------------------------------------------
// Navigation

function showView(name) {
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('active', v.id === `view-${name}`);
  for (const b of document.querySelectorAll('#steps button')) b.classList.toggle('active', b.dataset.view === name);
  if (name !== 'proof') closeEditor();
  if (name === 'proof') renderProof();
  if (name === 'result') renderResult();
  window.scrollTo(0, 0);
}

function enableSteps() {
  for (const b of document.querySelectorAll('#steps button')) {
    if (b.dataset.view !== 'upload') b.disabled = !state.xml;
  }
}

// ---------------------------------------------------------------------------
// Step 1: upload & recognition

function renderPageList() {
  const list = $('page-list');
  list.innerHTML = '';
  state.pages.forEach((p, i) => {
    const li = document.createElement('li');
    const thumb = p.isPdf ? '<div class="pdf-badge">PDF</div>' : `<img src="${p.url}" alt="">`;
    const stateText = {
      waiting: '', queued: '等待中', working: `识别中… ${p.elapsed || 0} 秒`, done: '✓ 完成', fail: `✗ ${escapeHtml(p.error || '失败')}`,
    }[p.status || 'waiting'];
    li.innerHTML = `${thumb}
      <div class="name">第 ${i + 1} 页 · ${escapeHtml(p.file.name)}
        <div class="state ${p.status || ''}">${stateText}</div>
        ${p.log ? `<details><summary class="small muted">识别日志</summary><pre>${escapeHtml(p.log)}</pre></details>` : ''}
      </div>
      <div class="btns">
        <button data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="上移">↑</button>
        <button data-move="1" ${i === state.pages.length - 1 ? 'disabled' : ''} aria-label="下移">↓</button>
        <button data-remove aria-label="删除">✕</button>
      </div>`;
    li.querySelector('[data-remove]').onclick = () => {
      URL.revokeObjectURL(p.url);
      state.pages.splice(i, 1);
      renderPageList();
    };
    for (const b of li.querySelectorAll('[data-move]')) {
      b.onclick = () => {
        const j = i + Number(b.dataset.move);
        [state.pages[i], state.pages[j]] = [state.pages[j], state.pages[i]];
        renderPageList();
      };
    }
    list.appendChild(li);
  });
  $('recognize-btn').disabled = state.pages.length === 0 || state.busy;
  $('recognize-hint').textContent = state.pages.length
    ? `共 ${state.pages.length} 页，会按上面的顺序拼成一首曲子。`
    : '';
}

function addFiles(files) {
  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    state.pages.push({ file, isPdf, url: URL.createObjectURL(file) });
  }
  renderPageList();
}

// Re-encode screenshots as PNG on a white background and upscale small ones,
// which makes Audiveris much more reliable.
async function prepareImage(file) {
  const bitmap = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片打不开'));
    img.src = URL.createObjectURL(file);
  });
  const w = bitmap.naturalWidth;
  const h = bitmap.naturalHeight;
  const scale = w < MIN_IMAGE_WIDTH ? Math.min(3, MIN_IMAGE_WIDTH / w) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(bitmap.src);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function recognizeAll() {
  state.busy = true;
  $('recognize-btn').disabled = true;
  for (const p of state.pages) { p.status = 'queued'; p.error = null; p.log = null; p.movements = null; }
  renderPageList();

  for (const p of state.pages) {
    p.status = 'working';
    p.elapsed = 0;
    renderPageList();
    const timer = setInterval(() => { p.elapsed++; renderPageList(); }, 1000);
    try {
      const body = p.isPdf ? p.file : await prepareImage(p.file);
      const name = p.isPdf ? 'page.pdf' : 'page.png';
      const res = await fetch(`/api/recognize?name=${name}`, { method: 'POST', body });
      const data = await res.json().catch(() => ({ error: `服务器返回错误 ${res.status}` }));
      if (!res.ok) {
        p.status = 'fail';
        p.error = data.error;
        p.log = data.log;
      } else {
        p.status = 'done';
        p.movements = data.movements;
      }
    } catch (err) {
      p.status = 'fail';
      p.error = `连不上电脑上的识谱小助手（${err.message}）`;
    } finally {
      clearInterval(timer);
      renderPageList();
    }
  }
  state.busy = false;
  renderPageList();

  const done = state.pages.filter((p) => p.status === 'done');
  if (done.length === 0) return;
  const failed = state.pages.length - done.length;
  if (failed && !confirm(`有 ${failed} 页没识别出来。先用识别成功的 ${done.length} 页继续吗？`)) return;
  const docs = done.flatMap((p) => p.movements.map(parseXml));
  const merged = mx.mergeScores(docs);
  mx.assignNoteIds(merged);
  mx.hidePartNames(merged);
  setScore(serialize(merged), { resetUndo: true });
  showView('proof');
}

function loadXmlFile(file) {
  file.text().then((s) => {
    const doc = parseXml(s);
    if (!doc.getElementsByTagName('score-partwise').length) {
      alert('这个文件不是 MusicXML（score-partwise）格式。');
      return;
    }
    mx.assignNoteIds(doc);
    state.pages = [];
    renderPageList();
    setScore(serialize(doc), { resetUndo: true });
    showView('proof');
  });
}

// ---------------------------------------------------------------------------
// Score state

function scoreTitle(xml) {
  const doc = parseXml(xml);
  const t = doc.getElementsByTagName('work-title')[0] || doc.getElementsByTagName('movement-title')[0];
  const measures = doc.getElementsByTagName('part')[0]?.getElementsByTagName('measure').length || 0;
  return `${t ? t.textContent.trim() : '未命名'}（${measures} 小节）`;
}

function setScore(xml, { resetUndo = false } = {}) {
  if (resetUndo) state.undo = [];
  state.xml = xml;
  storageSet(STORAGE_KEY, { xml, savedAt: Date.now() });
  enableSteps();
  $('undo-btn').disabled = state.undo.length === 0;
}

function editScore(fn) {
  const doc = parseXml(state.xml);
  const note = mx.findNote(doc, state.selectedId);
  if (!note) return;
  state.undo.push(state.xml);
  if (state.undo.length > 100) state.undo.shift();
  const newSelection = fn(note, doc);
  mx.recomputeAccidentals(doc);
  if (newSelection !== undefined) state.selectedId = newSelection;
  setScore(serialize(doc));
  renderProof();
}

// ---------------------------------------------------------------------------
// Step 2: proof-reading

async function renderProof() {
  if (!state.xml) return;
  const container = $('proof-score');
  const scrollY = window.scrollY;
  const innerScroll = container.scrollTop;
  try {
    await renderScore(container, state.xml, { zoom: state.prefs.zoom });
  } catch (err) {
    container.innerHTML = `<p class="warning">${escapeHtml(err.message)}</p>`;
    return;
  }
  window.scrollTo(0, scrollY);
  container.scrollTop = innerScroll;
  highlightSelection();
}

function highlightSelection() {
  for (const g of document.querySelectorAll('#proof-score g.selected')) g.classList.remove('selected');
  if (!state.selectedId) return;
  const g = $('proof-score').querySelector(`[id="${state.selectedId}"]`);
  if (!g) { closeEditor(); return; }
  g.classList.add('selected');
  updateEditor();
}

// Fingers are imprecise: pick the closest note/rest head within a small radius.
function nearestNote(x, y, radius = 36) {
  let best = null;
  let bestDist = radius;
  for (const g of document.querySelectorAll('#proof-score g.note, #proof-score g.rest')) {
    const head = g.querySelector('.notehead') || g;
    const r = head.getBoundingClientRect();
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    const d = Math.hypot(dx, dy);
    if (d < bestDist) { best = g; bestDist = d; }
  }
  return best;
}

function selectNote(id) {
  state.selectedId = id;
  $('editor').hidden = false;
  document.body.classList.add('editing');
  highlightSelection();
}

function closeEditor() {
  state.selectedId = null;
  $('editor').hidden = true;
  document.body.classList.remove('editing');
  for (const g of document.querySelectorAll('#proof-score g.selected')) g.classList.remove('selected');
}

const TYPE_NAMES = { whole: '全音符', half: '二分音符', quarter: '四分音符', eighth: '八分音符', '16th': '十六分音符', '32nd': '三十二分音符' };
const CLEF_NAMES = { F4: '低音谱号', C4: '次中音谱号', C3: '中音谱号', G2: '高音谱号' };

function updateEditor() {
  const doc = parseXml(state.xml);
  const note = mx.findNote(doc, state.selectedId);
  if (!note) return;
  const { type, dots } = mx.getRhythm(note);
  const clef = mx.currentClef(note);
  const isRest = !mx.child(note, 'pitch');
  $('editor-label').textContent = `第 ${mx.measureNumberOf(note)} 小节 · ${mx.pitchLabel(note)} · ${dots ? '附点' : ''}${TYPE_NAMES[type] || type} · ${CLEF_NAMES[`${clef.sign}${clef.line}`] || '谱号'}`;
  for (const b of document.querySelectorAll('#editor [data-type]')) b.classList.toggle('active-choice', b.dataset.type === type);
  document.querySelector('#editor [data-act="dot"]').classList.toggle('active-choice', dots > 0);
  $('rest-btn').textContent = isRest ? '变成音符' : '变成休止符';
  for (const b of document.querySelectorAll('#editor [data-act="up"], #editor [data-act="down"], #editor [data-act="oct-up"], #editor [data-act="oct-down"], #editor [data-act="flat"], #editor [data-act="natural"], #editor [data-act="sharp"], #editor [data-clef]')) {
    b.disabled = isRest;
  }
}

function onEditorClick(e) {
  const b = e.target.closest('button');
  if (!b || !state.selectedId) return;
  if (b.dataset.type) {
    editScore((note) => { mx.setRhythm(note, b.dataset.type, mx.getRhythm(note).dots); });
  } else if (b.dataset.clef) {
    const [sign, line] = [b.dataset.clef[0], Number(b.dataset.clef.slice(1))];
    editScore((note) => { mx.changeClefAt(note, sign, line); });
  } else if (b.dataset.act) {
    const act = b.dataset.act;
    editScore((note) => {
      switch (act) {
        case 'up': mx.stepNote(note, 1); break;
        case 'down': mx.stepNote(note, -1); break;
        case 'oct-up': mx.stepNote(note, 7); break;
        case 'oct-down': mx.stepNote(note, -7); break;
        case 'flat': mx.setAlter(note, -1); break;
        case 'natural': mx.setAlter(note, 0); break;
        case 'sharp': mx.setAlter(note, 1); break;
        case 'dot': { const r = mx.getRhythm(note); mx.setRhythm(note, r.type, r.dots ? 0 : 1); break; }
        case 'rest': mx.toggleRest(note); if (!note.parentNode) return null; break;
        case 'dup': return mx.duplicateNote(note).getAttribute('id');
        case 'delete': mx.deleteNote(note); return null;
        default: break;
      }
      return undefined;
    });
    if (!state.selectedId) closeEditor();
  }
}

function renderImagesPane() {
  const pane = $('images-pane');
  const imgs = state.pages.filter((p) => !p.isPdf);
  pane.innerHTML = imgs.length
    ? imgs.map((p) => `<img src="${p.url}" alt="">`).join('')
    : '<p class="muted small">没有可对照的原图（PDF 或重新打开网页后原图不再保留）。</p>';
}

// ---------------------------------------------------------------------------
// Step 3: transposed result

function currentInterval() {
  return mx.INTERVALS.find((i) => i.id === state.prefs.interval) || mx.INTERVALS[1];
}

function buildResult() {
  const doc = parseXml(state.xml);
  const before = mx.firstKey(doc);
  mx.buildCelloVersion(doc, {
    interval: currentInterval(),
    octaves: state.prefs.octaves,
    dropFingerings: state.prefs.dropFingering,
    upperClef: state.prefs.upperClef,
  });
  return { doc, before, after: mx.firstKey(doc) };
}

async function renderResult() {
  if (!state.xml) return;
  const { doc, before, after } = buildResult();
  const interval = currentInterval();
  const upperName = { C4: '次中音谱号', C3: '中音谱号', G2: '高音谱号' }[state.prefs.upperClef];
  const clefText = upperName ? `低音谱号，高的段落自动换${upperName}` : '全部用低音谱号';
  const octaveText = state.prefs.octaves ? `再加 ${state.prefs.octaves} 个八度` : '';
  $('result-info').innerHTML = `往下移 <b>${interval.label}</b>${octaveText} · 调号：<b>${mx.keyName(before.fifths, before.mode)}</b> → <b>${mx.keyName(after.fifths, after.mode)}</b> · ${clefText}`;

  const low = mx.notesBelow(doc);
  const warn = $('range-warning');
  if (low.length) {
    const measures = [...new Set(low.map(mx.measureNumberOf))];
    warn.hidden = false;
    warn.textContent = `有 ${low.length} 个音低于大提琴最低音（空弦 C），已标红，在第 ${measures.slice(0, 12).join('、')}${measures.length > 12 ? ' 等' : ''} 小节。可以换一个小一点的音程，或者把这些音改高八度后再移调。`;
  } else {
    warn.hidden = true;
  }

  const xml = serialize(doc);
  state.resultXml = xml;
  await renderScore($('result-score'), xml, { zoom: state.prefs.zoom });
  const container = $('result-score');
  for (const n of low) container.querySelector(`[id="${n.getAttribute('id')}"]`)?.classList.add('too-low');
}

async function printResult() {
  if (!state.resultXml) return;
  showLoading('正在排版…');
  try {
    $('print-area').innerHTML = await renderForPrint(state.resultXml);
  } finally {
    hideLoading();
  }
  window.print();
}

// ---------------------------------------------------------------------------
// Wiring

function savePrefs() { storageSet(PREFS_KEY, state.prefs); }

async function checkServer() {
  const el = $('server-status');
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    const data = await res.json();
    el.className = data.audiveris ? 'status ok' : 'status bad';
    el.title = data.audiveris ? '识谱小助手已连接' : '电脑上没有找到 Audiveris';
  } catch {
    el.className = 'status bad';
    el.title = '连不上电脑上的识谱小助手';
  }
}

function init() {
  Object.assign(state.prefs, storageGet(PREFS_KEY) || {});

  for (const b of document.querySelectorAll('#steps button')) b.onclick = () => showView(b.dataset.view);

  $('file-input').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  $('recognize-btn').onclick = recognizeAll;
  $('xml-input').onchange = (e) => { if (e.target.files[0]) loadXmlFile(e.target.files[0]); e.target.value = ''; };

  const saved = storageGet(STORAGE_KEY);
  if (saved?.xml) {
    $('resume-card').hidden = false;
    $('resume-title').textContent = scoreTitle(saved.xml);
    $('resume-btn').onclick = () => { setScore(saved.xml, { resetUndo: true }); showView('proof'); };
    $('discard-btn').onclick = () => { storageRemove(STORAGE_KEY); $('resume-card').hidden = true; };
  }

  $('proof-score').addEventListener('click', (e) => {
    const g = e.target.closest('g.note, g.rest') || nearestNote(e.clientX, e.clientY);
    if (g && g.id) selectNote(g.id);
  });
  $('editor').addEventListener('click', onEditorClick);
  $('editor-close').onclick = closeEditor;
  $('undo-btn').onclick = () => {
    if (!state.undo.length) return;
    setScore(state.undo.pop());
    renderProof();
  };
  $('toggle-images').onclick = () => {
    const pane = $('images-pane');
    pane.hidden = !pane.hidden;
    $('proof-layout').classList.toggle('split', !pane.hidden);
    $('toggle-images').classList.toggle('active-choice', !pane.hidden);
    if (!pane.hidden) renderImagesPane();
    renderProof();
  };
  const zoom = (d) => {
    state.prefs.zoom = Math.min(90, Math.max(25, state.prefs.zoom + d));
    savePrefs();
    if ($('view-proof').classList.contains('active')) renderProof(); else renderResult();
  };
  $('zoom-in').onclick = () => zoom(5);
  $('zoom-out').onclick = () => zoom(-5);
  $('to-result').onclick = () => showView('result');

  const sel = $('interval-select');
  sel.innerHTML = mx.INTERVALS.map((i) => `<option value="${i.id}">${i.label}</option>`).join('');
  sel.value = state.prefs.interval;
  sel.onchange = () => { state.prefs.interval = sel.value; savePrefs(); renderResult(); };
  $('octave-select').value = String(state.prefs.octaves);
  $('octave-select').onchange = (e) => { state.prefs.octaves = Number(e.target.value); savePrefs(); renderResult(); };
  $('clef-select').value = state.prefs.upperClef;
  $('clef-select').onchange = (e) => { state.prefs.upperClef = e.target.value; savePrefs(); renderResult(); };
  $('drop-fingering').checked = state.prefs.dropFingering;
  $('drop-fingering').onchange = (e) => { state.prefs.dropFingering = e.target.checked; savePrefs(); renderResult(); };
  $('print-btn').onclick = printResult;

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if ($('view-proof').classList.contains('active')) renderProof();
      if ($('view-result').classList.contains('active')) renderResult();
    }, 300);
  });

  checkServer();
  getToolkit(); // start loading the renderer early
}

init();
