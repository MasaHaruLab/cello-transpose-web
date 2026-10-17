// Pure MusicXML (score-partwise) manipulation helpers.
// Only uses basic DOM Level 2 APIs (childNodes, getElementsByTagName, createElement)
// so the same code runs in the browser and under @xmldom/xmldom in Node tests.

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
// Order of sharps on the line of fifths: F C G D A E B
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

// Downward intervals offered in the UI: diatonic steps + semitones.
export const INTERVALS = [
  { id: 'm2', label: '小二度', diatonic: 1, chromatic: 1 },
  { id: 'M2', label: '大二度', diatonic: 1, chromatic: 2 },
  { id: 'm3', label: '小三度', diatonic: 2, chromatic: 3 },
  { id: 'M3', label: '大三度', diatonic: 2, chromatic: 4 },
  { id: 'P4', label: '纯四度', diatonic: 3, chromatic: 5 },
  { id: 'A4', label: '增四度', diatonic: 3, chromatic: 6 },
  { id: 'd5', label: '减五度', diatonic: 4, chromatic: 6 },
  { id: 'P5', label: '纯五度', diatonic: 4, chromatic: 7 },
  { id: 'm6', label: '小六度', diatonic: 5, chromatic: 8 },
  { id: 'M6', label: '大六度', diatonic: 5, chromatic: 9 },
  { id: 'm7', label: '小七度', diatonic: 6, chromatic: 10 },
  { id: 'M7', label: '大七度', diatonic: 6, chromatic: 11 },
  { id: 'P8', label: '纯八度', diatonic: 7, chromatic: 12 },
];

export const CELLO_LOWEST_MIDI = 36; // C2, open C string

const NOTE_ORDER_AFTER_ACCIDENTAL = [
  'time-modification', 'stem', 'notehead', 'notehead-text', 'staff',
  'beam', 'notations', 'lyric', 'play', 'listen',
];
const NOTE_ORDER_AFTER_TYPE = ['dot', 'accidental', ...NOTE_ORDER_AFTER_ACCIDENTAL];

// ---------------------------------------------------------------------------
// DOM utilities

export function children(el, name) {
  const out = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (name === undefined || n.nodeName === name)) out.push(n);
  }
  return out;
}

export function child(el, name) {
  if (!el) return null;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && n.nodeName === name) return n;
  }
  return null;
}

export function text(el, name, fallback = null) {
  const c = child(el, name);
  return c ? c.textContent.trim() : fallback;
}

function setText(el, name, value) {
  let c = child(el, name);
  if (!c) {
    c = el.ownerDocument.createElement(name);
    el.appendChild(c);
  }
  c.textContent = String(value);
  return c;
}

function remove(el) {
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function all(root, name) {
  return Array.from(root.getElementsByTagName(name));
}

// Insert `newEl` into `parent` before the first child whose name is in `followers`.
function insertOrdered(parent, newEl, followers) {
  for (let n = parent.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && followers.includes(n.nodeName)) {
      parent.insertBefore(newEl, n);
      return newEl;
    }
  }
  parent.appendChild(newEl);
  return newEl;
}

export function parts(doc) {
  return children(doc.documentElement, 'part');
}

// ---------------------------------------------------------------------------
// Pitch arithmetic

export function pitchToMidi(step, alter, octave) {
  return (octave + 1) * 12 + STEP_SEMITONES[STEPS.indexOf(step)] + alter;
}

// Move a spelled pitch by (diatonic, chromatic); negative values go down.
export function movePitch(p, diatonic, chromatic) {
  const idx = STEPS.indexOf(p.step);
  const absDia = p.octave * 7 + idx + diatonic;
  const octave = Math.floor(absDia / 7);
  const step = STEPS[((absDia % 7) + 7) % 7];
  const target = pitchToMidi(p.step, p.alter, p.octave) + chromatic;
  const alter = target - pitchToMidi(step, 0, octave);
  return { step, alter, octave };
}

// Keep at most a double sharp/flat by switching to the enharmonic neighbour.
function normalizePitch(p) {
  let q = p;
  while (q.alter > 2) q = movePitch(q, 1, 0);
  while (q.alter < -2) q = movePitch(q, -1, 0);
  return q;
}

export function keyAlter(step, fifths) {
  const i = SHARP_ORDER.indexOf(step);
  if (fifths > 0) return i < fifths ? 1 : 0;
  if (fifths < 0) return 6 - i < -fifths ? -1 : 0;
  return 0;
}

// Line-of-fifths offset of an upward interval (diatonic, chromatic).
function fifthsOfInterval(diatonic, chromatic) {
  return 7 * chromatic - 12 * diatonic;
}

const MAJOR_KEYS = { '-7': 'C♭', '-6': 'G♭', '-5': 'D♭', '-4': 'A♭', '-3': 'E♭', '-2': 'B♭', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F♯', 7: 'C♯' };
const MINOR_KEYS = { '-7': 'a♭', '-6': 'e♭', '-5': 'b♭', '-4': 'f', '-3': 'c', '-2': 'g', '-1': 'd', 0: 'a', 1: 'e', 2: 'b', 3: 'f♯', 4: 'c♯', 5: 'g♯', 6: 'd♯', 7: 'a♯' };

export function keyName(fifths, mode) {
  if (mode === 'minor') return `${MINOR_KEYS[fifths] ?? '?'} 小调`;
  return `${MAJOR_KEYS[fifths] ?? '?'} 大调`;
}

function readPitch(pitchEl) {
  return {
    step: text(pitchEl, 'step'),
    alter: Number(text(pitchEl, 'alter', '0')) || 0,
    octave: Number(text(pitchEl, 'octave', '4')),
  };
}

function writePitch(pitchEl, p) {
  setText(pitchEl, 'step', p.step);
  const alterEl = child(pitchEl, 'alter');
  if (p.alter === 0) {
    remove(alterEl);
  } else if (alterEl) {
    alterEl.textContent = String(p.alter);
  } else {
    const a = pitchEl.ownerDocument.createElement('alter');
    pitchEl.insertBefore(a, child(pitchEl, 'octave'));
    a.textContent = String(p.alter);
  }
  setText(pitchEl, 'octave', p.octave);
}

// ---------------------------------------------------------------------------
// Score-level operations

// Give every <note> a stable id so rendered SVG elements map back to the XML.
export function assignNoteIds(doc) {
  all(doc, 'note').forEach((n, i) => n.setAttribute('id', `n${i + 1}`));
}

export function findNote(doc, id) {
  return all(doc, 'note').find((n) => n.getAttribute('id') === id) || null;
}

// Append the parts of `docs[1..]` to `docs[0]` (page after page) and drop the
// key/time signatures that merely repeat the running state. Clefs are kept: each
// page's own clef bounds clef corrections (changeClefAt) to that page.
export function mergeScores(docs) {
  if (docs.length === 0) return null;
  const base = docs[0];
  const baseParts = parts(base);
  for (let k = 1; k < docs.length; k++) {
    const extra = parts(docs[k]);
    baseParts.forEach((bp, i) => {
      const src = extra[i];
      if (!src) return;
      const state = runningState(bp);
      children(src, 'measure').forEach((m, j) => {
        const imported = base.importNode(m, true);
        if (j === 0) {
          stripRedundantAttributes(imported, state);
          const print = child(imported, 'print');
          if (print) print.setAttribute('new-system', 'yes');
        }
        bp.appendChild(imported);
      });
    });
  }
  baseParts.forEach((bp) => {
    children(bp, 'measure').forEach((m, i) => m.setAttribute('number', String(i + 1)));
  });
  return base;
}

function runningState(part) {
  const state = { fifths: null, time: null };
  for (const attrs of all(part, 'attributes')) {
    const key = child(attrs, 'key');
    if (key && child(key, 'fifths')) state.fifths = text(key, 'fifths');
    const time = child(attrs, 'time');
    if (time) state.time = `${text(time, 'beats')}/${text(time, 'beat-type')}`;
  }
  return state;
}

function stripRedundantAttributes(measure, state) {
  for (const attrs of children(measure, 'attributes')) {
    const key = child(attrs, 'key');
    if (key && text(key, 'fifths') === state.fifths) remove(key);
    const time = child(attrs, 'time');
    if (time && `${text(time, 'beats')}/${text(time, 'beat-type')}` === state.time) remove(time);
    if (children(attrs).length === 0) remove(attrs);
  }
}

// First key signature of the score (for display).
export function firstKey(doc) {
  const key = all(doc, 'key').find((k) => child(k, 'fifths'));
  if (!key) return { fifths: 0, mode: 'major' };
  return { fifths: Number(text(key, 'fifths')), mode: text(key, 'mode', 'major') };
}

// Transpose every pitch, key signature and chord symbol downwards by the
// interval (diatonic steps, semitones) plus extra octaves.
export function transposeDown(doc, { diatonic, chromatic, octaves = 0 }) {
  const dDia = -(diatonic + 7 * octaves);
  const dChr = -(chromatic + 12 * octaves);
  const keyShift = fifthsOfInterval(dDia, dChr);

  for (const part of parts(doc)) {
    // respell = enharmonic shift applied after transposition so that the
    // resulting key stays within 6 sharps / 6 flats.
    let respell = 0;
    const move = (p) => {
      let q = movePitch(p, dDia, dChr);
      if (respell) q = movePitch(q, respell, 0);
      return normalizePitch(q);
    };
    for (const m of children(part, 'measure')) {
      for (const el of children(m)) {
        if (el.nodeName === 'attributes') {
          for (const key of children(el, 'key')) {
            if (!child(key, 'fifths')) continue;
            let f = Number(text(key, 'fifths')) + keyShift;
            respell = 0;
            if (f > 6) { f -= 12; respell = 1; }
            if (f < -6) { f += 12; respell = -1; }
            setText(key, 'fifths', f);
            remove(child(key, 'cancel'));
          }
        } else if (el.nodeName === 'note') {
          const pitchEl = child(el, 'pitch');
          if (pitchEl) writePitch(pitchEl, move(readPitch(pitchEl)));
          const rest = child(el, 'rest');
          if (rest) {
            remove(child(rest, 'display-step'));
            remove(child(rest, 'display-octave'));
          }
        } else if (el.nodeName === 'harmony') {
          transposeHarmony(el, move);
        }
      }
    }
  }
}

function transposeHarmony(harmony, move) {
  for (const [wrap, stepName, alterName] of [['root', 'root-step', 'root-alter'], ['bass', 'bass-step', 'bass-alter']]) {
    const w = child(harmony, wrap);
    if (!w || !child(w, stepName)) continue;
    const p = move({ step: text(w, stepName), alter: Number(text(w, alterName, '0')) || 0, octave: 4 });
    setText(w, stepName, p.step);
    if (p.alter) setText(w, alterName, p.alter);
    else remove(child(w, alterName));
  }
}

// Replace every clef by the given one and drop clef changes that became redundant.
export function setAllClefs(doc, sign = 'F', line = 4) {
  for (const part of parts(doc)) {
    const current = {};
    for (const clef of all(part, 'clef')) {
      const staff = clef.getAttribute('number') || '1';
      const attrs = clef.parentNode;
      if (current[staff]) {
        remove(clef);
        if (children(attrs).length === 0) remove(attrs);
        continue;
      }
      current[staff] = true;
      for (const c of children(clef)) remove(c);
      setText(clef, 'sign', sign);
      setText(clef, 'line', line);
    }
  }
}

// Staff position (diatonic steps) of the bottom line for each clef.
const CLEF_BOTTOM_LINE = {
  F4: { step: 'G', octave: 2 },
  C4: { step: 'D', octave: 3 },
  C3: { step: 'F', octave: 3 },
  G2: { step: 'E', octave: 4 },
};
const CLEF_SWITCH_COST = 6;

// Ledger lines needed by a pitch on a given clef; squared so far-off notes weigh more.
function ledgerCost(p, clefId) {
  const pos = absDia(p) - absDia(CLEF_BOTTOM_LINE[clefId]);
  const ledgers = pos > 8 ? Math.floor((pos - 8) / 2) : pos < 0 ? Math.floor(-pos / 2) : 0;
  return ledgers * ledgers;
}

// Assign bass clef by default and `upper` (e.g. 'C4' tenor) to high passages, choosing
// per measure the clef sequence with the fewest ledger lines plus a cost per clef change.
export function autoClefs(doc, upper = 'C4') {
  const options = ['F4', upper];
  for (const part of parts(doc)) {
    for (const clef of all(part, 'clef')) {
      const attrs = clef.parentNode;
      remove(clef);
      if (children(attrs).length === 0) remove(attrs);
    }
    const measures = children(part, 'measure');
    if (measures.length === 0) continue;
    const costs = measures.map((m) => {
      const pitches = all(m, 'pitch').map(readPitch);
      return options.map((c) => pitches.reduce((sum, p) => sum + ledgerCost(p, c), 0));
    });
    // Viterbi over measures; start on bass clef unless the music begins high.
    let best = options.map((_, i) => ({ cost: costs[0][i] + (i ? 1 : 0), path: [i] }));
    for (let k = 1; k < measures.length; k++) {
      best = options.map((_, i) => {
        const from = best.map((b, j) => ({ cost: b.cost + (i === j ? 0 : CLEF_SWITCH_COST), path: b.path }))
          .reduce((a, b) => (b.cost < a.cost ? b : a));
        return { cost: from.cost + costs[k][i], path: [...from.path, i] };
      });
    }
    const path = best.reduce((a, b) => (b.cost < a.cost ? b : a)).path;
    path.forEach((choice, k) => {
      if (k > 0 && path[k - 1] === choice) return;
      const id = options[choice];
      const clef = doc.createElement('clef');
      setText(clef, 'sign', id[0]);
      setText(clef, 'line', id.slice(1));
      insertOrdered(measureAttributes(measures[k]), clef, ['staff-details', 'transpose', 'for-part', 'directive', 'measure-style']);
    });
  }
}

// The <attributes> at the start of a measure, created if missing.
function measureAttributes(measure) {
  for (const el of children(measure)) {
    if (el.nodeName === 'attributes') return el;
    if (el.nodeName !== 'print') break;
  }
  const attrs = measure.ownerDocument.createElement('attributes');
  let anchor = measure.firstChild;
  while (anchor && (anchor.nodeType !== 1 || anchor.nodeName === 'print')) anchor = anchor.nextSibling;
  measure.insertBefore(attrs, anchor);
  return attrs;
}

// Remove fingerings and string indications, which are meaningless after transposition.
export function removeFingerings(doc) {
  for (const name of ['fingering', 'string']) all(doc, name).forEach(remove);
  for (const tech of all(doc, 'technical')) {
    if (children(tech).length === 0) remove(tech);
  }
  for (const notations of all(doc, 'notations')) {
    if (children(notations).length === 0) remove(notations);
  }
}

// Recompute displayed accidentals from pitch + key signature + measure context.
export function recomputeAccidentals(doc) {
  for (const part of parts(doc)) {
    let fifths = 0;
    const lastPitch = {}; // per voice, to detect tie continuations
    for (const m of children(part, 'measure')) {
      const events = [];
      let time = 0;
      let lastOnset = 0;
      for (const el of children(m)) {
        if (el.nodeName === 'attributes') {
          const key = children(el, 'key').find((k) => child(k, 'fifths'));
          if (key) fifths = Number(text(key, 'fifths'));
        } else if (el.nodeName === 'backup') {
          time -= Number(text(el, 'duration', '0'));
        } else if (el.nodeName === 'forward') {
          time += Number(text(el, 'duration', '0'));
        } else if (el.nodeName === 'note') {
          const isChord = !!child(el, 'chord');
          const onset = isChord ? lastOnset : time;
          if (!isChord) {
            lastOnset = time;
            if (!child(el, 'grace')) time += Number(text(el, 'duration', '0'));
          }
          if (child(el, 'pitch')) events.push({ el, onset, fifths });
        }
      }
      events.sort((a, b) => a.onset - b.onset);
      const local = {};
      for (const { el, fifths: f } of events) {
        const p = readPitch(child(el, 'pitch'));
        const slot = `${p.step}${p.octave}`;
        const voice = text(el, 'voice', '1');
        const tiedOver = children(el, 'tie').some((t) => t.getAttribute('type') === 'stop')
          && lastPitch[voice] === `${slot}${p.alter}`;
        lastPitch[voice] = `${slot}${p.alter}`;
        const expected = slot in local ? local[slot] : keyAlter(p.step, f);
        remove(child(el, 'accidental'));
        if (tiedOver) continue;
        if (p.alter !== expected) {
          setAccidentalElement(el, p.alter);
          local[slot] = p.alter;
        }
      }
    }
  }
}

const ACCIDENTAL_NAMES = { '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };

function setAccidentalElement(note, alter) {
  const acc = note.ownerDocument.createElement('accidental');
  acc.textContent = ACCIDENTAL_NAMES[alter] || 'natural';
  insertOrdered(note, acc, NOTE_ORDER_AFTER_ACCIDENTAL);
}

// Notes whose sounding pitch falls below `lowestMidi`.
export function notesBelow(doc, lowestMidi = CELLO_LOWEST_MIDI) {
  return all(doc, 'note').filter((n) => {
    const p = child(n, 'pitch');
    if (!p) return false;
    const q = readPitch(p);
    return pitchToMidi(q.step, q.alter, q.octave) < lowestMidi;
  });
}

export function pitchLabel(note) {
  const p = child(note, 'pitch');
  if (!p) return '休止符';
  const q = readPitch(p);
  const acc = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' }[q.alter] ?? '';
  return `${q.step}${acc}${q.octave}`;
}

// ---------------------------------------------------------------------------
// Note editing (used by the proof-reading view)

function measureOf(note) {
  let n = note;
  while (n && n.nodeName !== 'measure') n = n.parentNode;
  return n;
}

function partOf(note) {
  let n = note;
  while (n && n.nodeName !== 'part') n = n.parentNode;
  return n;
}

// Key signature (fifths) in effect at the given note.
export function fifthsAt(note) {
  const part = partOf(note);
  let fifths = 0;
  for (const el of all(part, '*')) {
    if (el === note) break;
    if (el.nodeName === 'key' && child(el, 'fifths')) fifths = Number(text(el, 'fifths'));
  }
  return fifths;
}

// Middle-line pitch of the clef in effect at the note (used for new notes).
function middleLinePitch(note, clef = clefAt(note)) {
  // Reference pitch on the clef's line, then move to staff line 3.
  const ref = { G: { step: 'G', octave: 4 }, F: { step: 'F', octave: 3 }, C: { step: 'C', octave: 4 } }[clef.sign]
    || { step: 'D', octave: 3 };
  const line = clef.line || ({ G: 2, F: 4, C: 3 }[clef.sign] ?? 3);
  return movePitch({ step: ref.step, alter: 0, octave: ref.octave }, (3 - line) * 2, 0);
}

// Notes that share the same chord as `note` (including itself).
function chordGroup(note) {
  const group = [note];
  let start = note;
  while (child(start, 'chord')) {
    let prev = start.previousSibling;
    while (prev && (prev.nodeType !== 1 || prev.nodeName !== 'note')) prev = prev.previousSibling;
    if (!prev) break;
    group.unshift(prev);
    start = prev;
  }
  let next = note.nextSibling;
  while (next) {
    if (next.nodeType === 1) {
      if (next.nodeName !== 'note' || !child(next, 'chord')) break;
      group.push(next);
    }
    next = next.nextSibling;
  }
  return group;
}

// Move the note by `steps` diatonic steps; the new pitch follows the key signature.
export function stepNote(note, steps) {
  const pitchEl = child(note, 'pitch');
  if (!pitchEl) return;
  const p = readPitch(pitchEl);
  const moved = movePitch({ ...p, alter: 0 }, steps, 0);
  moved.alter = steps % 7 === 0 ? p.alter : keyAlter(moved.step, fifthsAt(note));
  if (steps % 7 === 0) moved.octave = p.octave + steps / 7;
  writePitch(pitchEl, moved);
}

export function setAlter(note, alter) {
  const pitchEl = child(note, 'pitch');
  if (!pitchEl) return;
  writePitch(pitchEl, { ...readPitch(pitchEl), alter });
}

const TYPE_QUARTERS = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125 };
export const NOTE_TYPES = Object.keys(TYPE_QUARTERS);

function partDivisions(note) {
  const part = partOf(note);
  let divisions = 1;
  for (const el of all(part, '*')) {
    if (el === note) break;
    if (el.nodeName === 'divisions') divisions = Number(el.textContent.trim()) || 1;
  }
  return divisions;
}

// Multiply all divisions/durations of a part so that `quarters` maps to an integer.
function ensureDivisionsFor(note, quarters) {
  const part = partOf(note);
  let divisions = partDivisions(note);
  let factor = 1;
  while (!Number.isInteger(quarters * divisions * factor) && factor < 64) factor *= 2;
  if (factor === 1) return divisions;
  for (const d of all(part, 'divisions')) d.textContent = String(Number(d.textContent) * factor);
  for (const d of all(part, 'duration')) d.textContent = String(Number(d.textContent) * factor);
  return divisions * factor;
}

export function getRhythm(note) {
  return { type: text(note, 'type', 'quarter'), dots: children(note, 'dot').length };
}

export function setRhythm(note, type, dots) {
  let quarters = TYPE_QUARTERS[type] ?? 1;
  quarters *= 2 - 1 / 2 ** dots;
  const tm = child(note, 'time-modification');
  if (tm) quarters *= Number(text(tm, 'normal-notes', '1')) / Number(text(tm, 'actual-notes', '1'));
  const divisions = ensureDivisionsFor(note, quarters);
  for (const n of chordGroup(note)) {
    const typeEl = child(n, 'type') || insertOrdered(n, n.ownerDocument.createElement('type'), NOTE_ORDER_AFTER_TYPE);
    typeEl.textContent = type;
    children(n, 'dot').forEach(remove);
    for (let i = 0; i < dots; i++) insertOrdered(n, n.ownerDocument.createElement('dot'), NOTE_ORDER_AFTER_TYPE.slice(1));
    if (!child(n, 'grace')) setText(n, 'duration', Math.round(quarters * divisions));
    if (n.ownerDocument && child(n, 'duration')) {
      // keep <duration> right after pitch/rest/chord as required by the schema
      const dur = child(n, 'duration');
      remove(dur);
      const anchor = child(n, 'pitch') || child(n, 'rest') || child(n, 'unpitched');
      n.insertBefore(dur, anchor ? anchor.nextSibling : n.firstChild);
    }
  }
}

// Turn a note into a rest of the same length, or a rest into a note.
export function toggleRest(note) {
  const doc = note.ownerDocument;
  const pitchEl = child(note, 'pitch');
  if (pitchEl) {
    // A chord member just disappears; the chord's remaining notes keep the rhythm.
    const group = chordGroup(note);
    if (group.length > 1) {
      if (group[0] === note) remove(child(group[1], 'chord'));
      remove(note);
      return;
    }
    const rest = doc.createElement('rest');
    note.replaceChild(rest, pitchEl);
    for (const name of ['accidental', 'stem', 'beam', 'tie']) children(note, name).forEach(remove);
    return;
  }
  const rest = child(note, 'rest');
  if (!rest) return;
  const newPitch = doc.createElement('pitch');
  note.replaceChild(newPitch, rest);
  const p = middleLinePitch(note);
  p.alter = keyAlter(p.step, fifthsAt(note));
  writePitch(newPitch, p);
}

// Insert a copy of the note right after it (or after its chord).
export function duplicateNote(note) {
  const group = chordGroup(note);
  const last = group[group.length - 1];
  const copy = note.cloneNode(true);
  remove(child(copy, 'chord'));
  copy.setAttribute('id', `${note.getAttribute('id')}-c${Date.now() % 100000}`);
  last.parentNode.insertBefore(copy, last.nextSibling);
  return copy;
}

export function deleteNote(note) {
  const group = chordGroup(note);
  if (group.length > 1 && group[0] === note) remove(child(group[1], 'chord'));
  remove(note);
}

const ACCIDENTAL_ALTERS = { 'flat-flat': -2, flat: -1, natural: 0, sharp: 1, 'double-sharp': 2, 'sharp-sharp': 2 };

function clefAt(note) {
  let clef = { sign: 'F', line: 4 };
  for (const el of all(partOf(note), '*')) {
    if (el === note) break;
    if (el.nodeName === 'clef') clef = { sign: text(el, 'sign'), line: Number(text(el, 'line', '0')) };
  }
  return clef;
}

function absDia(p) {
  return p.octave * 7 + STEPS.indexOf(p.step);
}

// OMR often misses mid-staff clef changes. Insert a clef before `note` and
// re-read every following note (up to the next clef) at the same staff position.
export function changeClefAt(note, sign, line) {
  const doc = note.ownerDocument;
  const first = chordGroup(note)[0];
  const oldMid = middleLinePitch(first);
  const newMid = middleLinePitch(first, { sign, line });
  const shift = absDia(newMid) - absDia(oldMid);

  // Insert (or replace) the clef right before the note.
  let prev = first.previousSibling;
  while (prev && prev.nodeType !== 1) prev = prev.previousSibling;
  let attrs = prev && prev.nodeName === 'attributes' ? prev : null;
  if (!attrs) {
    attrs = doc.createElement('attributes');
    first.parentNode.insertBefore(attrs, first);
  }
  let clef = child(attrs, 'clef');
  if (!clef) {
    clef = doc.createElement('clef');
    insertOrdered(attrs, clef, ['staff-details', 'transpose', 'for-part', 'directive', 'measure-style']);
  }
  for (const c of children(clef)) remove(c);
  setText(clef, 'sign', sign);
  setText(clef, 'line', line);
  if (shift === 0) return;

  // Re-read the following notes until the next clef.
  const part = partOf(first);
  let started = false;
  let fifths = 0;
  let measure = null;
  let local = {};
  const lastByVoice = {};
  for (const el of all(part, '*')) {
    if (el === clef) { started = true; continue; }
    if (el.nodeName === 'key' && child(el, 'fifths')) fifths = Number(text(el, 'fifths'));
    if (!started) continue;
    if (el.nodeName === 'clef') break;
    if (el.nodeName !== 'note') continue;
    const pitchEl = child(el, 'pitch');
    if (!pitchEl) continue;
    const m = measureOf(el);
    if (m !== measure) { measure = m; local = {}; }
    const p = readPitch(pitchEl);
    const moved = movePitch({ ...p, alter: 0 }, shift, 0);
    const slot = `${moved.step}${moved.octave}`;
    const voice = text(el, 'voice', '1');
    const accEl = child(el, 'accidental');
    const tiedFrom = children(el, 'tie').some((t) => t.getAttribute('type') === 'stop') ? lastByVoice[voice] : null;
    if (accEl && accEl.textContent.trim() in ACCIDENTAL_ALTERS) {
      moved.alter = ACCIDENTAL_ALTERS[accEl.textContent.trim()];
      local[slot] = moved.alter;
    } else if (tiedFrom && tiedFrom.slot === slot) {
      moved.alter = tiedFrom.alter;
    } else {
      moved.alter = slot in local ? local[slot] : keyAlter(moved.step, fifths);
    }
    lastByVoice[voice] = { slot, alter: moved.alter };
    writePitch(pitchEl, moved);
  }
}

export function currentClef(note) {
  return clefAt(note);
}

export function measureNumberOf(note) {
  const m = measureOf(note);
  return m ? m.getAttribute('number') : '?';
}

// OMR part names ("Voice", ...) are noise on a single-instrument sheet.
export function hidePartNames(doc) {
  for (const name of ['part-name', 'part-abbreviation']) {
    for (const el of all(doc, name)) el.textContent = '';
  }
}

// Full pipeline used by the result view.
export function buildCelloVersion(doc, { interval, octaves, dropFingerings, upperClef = 'C4' }) {
  transposeDown(doc, { diatonic: interval.diatonic, chromatic: interval.chromatic, octaves });
  if (upperClef === 'none') setAllClefs(doc, 'F', 4);
  else autoClefs(doc, upperClef);
  if (dropFingerings) removeFingerings(doc);
  recomputeAccidentals(doc);
  return doc;
}
