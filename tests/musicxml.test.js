import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import * as mx from '../web/js/musicxml.js';

const FIXTURE = readFileSync(new URL('./fixtures/cello-d-major.musicxml', import.meta.url), 'utf8');
const load = (s = FIXTURE) => new DOMParser().parseFromString(s, 'text/xml');
const INT = Object.fromEntries(mx.INTERVALS.map((i) => [i.id, i]));

function pitches(doc) {
  return Array.from(doc.getElementsByTagName('note')).map((n) => mx.pitchLabel(n));
}
function accidentals(doc) {
  return Array.from(doc.getElementsByTagName('note'))
    .map((n) => [mx.pitchLabel(n), mx.text(n, 'accidental')])
    .filter(([, a]) => a);
}

test('movePitch handles spelling across octaves', () => {
  assert.deepEqual(mx.movePitch({ step: 'C', alter: 0, octave: 4 }, -2, -3), { step: 'A', alter: 0, octave: 3 });
  assert.deepEqual(mx.movePitch({ step: 'F', alter: 1, octave: 3 }, -2, -3), { step: 'D', alter: 1, octave: 3 });
  assert.deepEqual(mx.movePitch({ step: 'E', alter: 0, octave: 4 }, -1, -1), { step: 'D', alter: 1, octave: 4 });
  assert.deepEqual(mx.movePitch({ step: 'D', alter: 0, octave: 3 }, -7, -12), { step: 'D', alter: 0, octave: 2 });
});

test('keyAlter follows the order of sharps and flats', () => {
  assert.equal(mx.keyAlter('F', 2), 1);
  assert.equal(mx.keyAlter('C', 2), 1);
  assert.equal(mx.keyAlter('G', 2), 0);
  assert.equal(mx.keyAlter('B', -1), -1);
  assert.equal(mx.keyAlter('E', -1), 0);
  assert.equal(mx.keyAlter('E', -2), -1);
});

test('down a minor third: D major -> B major with correct accidentals', () => {
  const doc = load();
  mx.buildCelloVersion(doc, { interval: INT.m3, octaves: 0, dropFingerings: true, upperClef: 'none' });
  assert.equal(mx.firstKey(doc).fifths, 5);
  const p = pitches(doc);
  assert.deepEqual(p.slice(0, 6), ['B2', 'D♯3', 'F♯3', 'G♯3', 'A♯3', 'B3']);
  // measure 5: E3 E#3 F#3 ; measure 6: A2(natural) A#2 B2 ; measure 11: G#4 F##4
  assert.deepEqual(p.slice(11, 17), ['E3', 'E♯3', 'F♯3', 'A2', 'A♯2', 'B2']);
  assert.deepEqual(accidentals(doc), [
    ['E♯3', 'sharp'],
    ['A2', 'natural'],
    ['A♯2', 'sharp'],
    ['F𝄪4', 'double-sharp'],
  ]);
  // all clefs are bass clefs and the tenor/bass changes are gone
  const clefs = Array.from(doc.getElementsByTagName('clef'));
  assert.equal(clefs.length, 1);
  assert.equal(mx.text(clefs[0], 'sign'), 'F');
  assert.equal(doc.getElementsByTagName('fingering').length, 0);
  // lowest note D2 -> B1 is below the open C string
  assert.deepEqual(mx.notesBelow(doc).map(mx.pitchLabel), ['B1']);
});

test('tied-over notes do not repeat the accidental', () => {
  const xml = FIXTURE.replace(
    note4(),
    '<note><pitch><step>G</step><alter>1</alter><octave>3</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>half</type></note>'
    + '<note><pitch><step>G</step><alter>1</alter><octave>3</octave></pitch><duration>2</duration><tie type="stop"/><voice>1</voice><type>quarter</type></note>',
  );
  const doc = load(xml);
  mx.recomputeAccidentals(doc);
  const acc = accidentals(doc).filter(([p]) => p === 'G♯3');
  assert.equal(acc.length, 2); // measure 4 first note + measure 5's G#; not the tied one
});

function note4() {
  return '<note><pitch><step>B</step><octave>3</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice><type>half</type><notations><tied type="start"/></notations></note><note><pitch><step>B</step><octave>3</octave></pitch><duration>2</duration><tie type="stop"/><voice>1</voice><type>quarter</type><notations><tied type="stop"/></notations></note>';
}

test('keys beyond six sharps are respelled with flats', () => {
  const doc = load();
  mx.buildCelloVersion(doc, { interval: INT.m2, octaves: 0, dropFingerings: false });
  // D major down a minor second = C# major (7 sharps) -> written as Db major
  assert.equal(mx.firstKey(doc).fifths, -5);
  assert.deepEqual(pitches(doc).slice(0, 2), ['D♭3', 'F3']);
  assert.equal(doc.getElementsByTagName('fingering').length, 3);
});

test('perfect fourth and fifth, plus extra octave', () => {
  let doc = load();
  mx.buildCelloVersion(doc, { interval: INT.P4, octaves: 0, dropFingerings: true });
  assert.equal(mx.firstKey(doc).fifths, 3);
  assert.equal(pitches(doc)[0], 'A2');

  doc = load();
  mx.buildCelloVersion(doc, { interval: INT.P5, octaves: 1, dropFingerings: true });
  assert.equal(mx.firstKey(doc).fifths, 1);
  assert.equal(pitches(doc)[0], 'G1');
});

test('mergeScores appends pages and drops repeated headers', () => {
  const a = load();
  const b = load();
  const merged = mx.mergeScores([a, b]);
  const measures = merged.getElementsByTagName('measure');
  assert.equal(measures.length, 32);
  assert.equal(measures[31].getAttribute('number'), '32');
  // page 2 repeats key/time (dropped) but keeps its clef and divisions
  assert.equal(measures[16].getElementsByTagName('attributes').length, 1);
  assert.equal(measures[16].getElementsByTagName('key').length, 0);
  assert.equal(measures[16].getElementsByTagName('time').length, 0);
  assert.equal(measures[16].getElementsByTagName('clef').length, 1);
  assert.equal(merged.getElementsByTagName('key').length, 1);
});

test('editing: step, alter, rhythm, rest toggle, delete', () => {
  const doc = load();
  mx.assignNoteIds(doc);
  const n1 = mx.findNote(doc, 'n1'); // D3 half
  mx.stepNote(n1, 2); // -> F#3 because of the key signature
  assert.equal(mx.pitchLabel(n1), 'F♯3');
  mx.stepNote(n1, -7);
  assert.equal(mx.pitchLabel(n1), 'F♯2');
  mx.setAlter(n1, 0);
  assert.equal(mx.pitchLabel(n1), 'F2');

  // eighth note with divisions=2 -> sixteenth forces divisions to 4
  const n4 = mx.findNote(doc, 'n4');
  mx.setRhythm(n4, '16th', 0);
  assert.equal(mx.text(n4, 'type'), '16th');
  assert.equal(mx.text(n4, 'duration'), '1');
  assert.equal(doc.getElementsByTagName('divisions')[0].textContent, '4');
  assert.equal(mx.text(n1, 'duration'), '8'); // half note scaled too
  mx.setRhythm(n1, 'quarter', 1);
  assert.equal(mx.text(n1, 'duration'), '6');
  assert.equal(n1.getElementsByTagName('dot').length, 1);

  mx.toggleRest(n1);
  assert.equal(mx.pitchLabel(n1), '休止符');
  mx.toggleRest(n1);
  assert.equal(mx.pitchLabel(n1), 'D3'); // middle line of the bass clef

  const before = doc.getElementsByTagName('note').length;
  mx.duplicateNote(n1);
  assert.equal(doc.getElementsByTagName('note').length, before + 1);
  mx.deleteNote(n1);
  assert.equal(doc.getElementsByTagName('note').length, before);

  // result still serializes to valid XML
  const out = new XMLSerializer().serializeToString(doc);
  assert.ok(load(out).getElementsByTagName('note').length === before);
});

test('middle line pitch follows tenor clef', () => {
  const doc = load();
  mx.assignNoteIds(doc);
  const tenorNote = Array.from(doc.getElementsByTagName('note'))
    .find((n) => mx.measureNumberOf(n) === '9');
  mx.toggleRest(tenorNote);
  mx.toggleRest(tenorNote);
  assert.equal(mx.pitchLabel(tenorNote), 'A3'); // C clef on line 4: middle line is A3
});

test('fixing missed mid-staff clefs in real Audiveris output restores every pitch', () => {
  const truth = pitches(load());
  const doc = load(readFileSync(new URL('./fixtures/omr-missed-clefs.musicxml', import.meta.url), 'utf8'));
  mx.assignNoteIds(doc);
  const notes = () => Array.from(doc.getElementsByTagName('note'));
  assert.notDeepEqual(pitches(doc), truth);
  mx.changeClefAt(notes()[21], 'C', 4); // tenor clef from measure 9
  mx.changeClefAt(notes()[33], 'F', 4); // back to bass clef in measure 13
  assert.deepEqual(pitches(doc), truth);
  assert.deepEqual(mx.currentClef(notes()[25]), { sign: 'C', line: 4 });
  // changing an existing clef again re-reads relative to it
  mx.changeClefAt(notes()[21], 'G', 2);
  assert.equal(mx.pitchLabel(notes()[21]), 'B5');
  mx.changeClefAt(notes()[21], 'C', 4);
  assert.deepEqual(pitches(doc), truth);
});

test('clef fixes on one page do not leak into the next page', () => {
  const omr = readFileSync(new URL('./fixtures/omr-missed-clefs.musicxml', import.meta.url), 'utf8');
  const raw = pitches(load(omr));
  const doc = mx.mergeScores([load(omr), load(omr)]);
  mx.assignNoteIds(doc);
  const notes = () => Array.from(doc.getElementsByTagName('note'));
  mx.changeClefAt(notes()[21], 'C', 4);
  mx.recomputeAccidentals(doc); // the app recomputes after every edit
  mx.changeClefAt(notes()[33], 'F', 4);
  mx.recomputeAccidentals(doc);
  const p = pitches(doc);
  assert.deepEqual(p.slice(0, 43), pitches(load()));
  assert.deepEqual(p.slice(43), raw);
});

function clefPlan(doc) {
  return Array.from(doc.getElementsByTagName('clef')).map((c) => {
    let m = c.parentNode;
    while (m.nodeName !== 'measure') m = m.parentNode;
    return `${m.getAttribute('number')}:${mx.text(c, 'sign')}${mx.text(c, 'line')}`;
  });
}

test('high passages switch to tenor clef and back, without changing pitches', () => {
  const doc = load();
  mx.buildCelloVersion(doc, { interval: INT.m3, octaves: 0, dropFingerings: true });
  // measures 9-12 (originally the tenor-clef passage) stay high after a minor third down
  assert.deepEqual(clefPlan(doc), ['1:F4', '9:C4', '13:F4']);
  const ref = load();
  mx.buildCelloVersion(ref, { interval: INT.m3, octaves: 0, dropFingerings: true, upperClef: 'none' });
  assert.deepEqual(pitches(doc), pitches(ref));
});

test('upper clef choice: alto and treble; low music stays in bass clef', () => {
  let doc = load();
  mx.buildCelloVersion(doc, { interval: INT.m3, octaves: 0, dropFingerings: true, upperClef: 'C3' });
  assert.ok(clefPlan(doc).includes('9:C3'));
  doc = load();
  mx.buildCelloVersion(doc, { interval: INT.m3, octaves: 0, dropFingerings: true, upperClef: 'G2' });
  assert.equal(clefPlan(doc)[0], '1:F4');
  doc = load();
  mx.buildCelloVersion(doc, { interval: INT.P5, octaves: 1, dropFingerings: true });
  assert.deepEqual(clefPlan(doc), ['1:F4']);
});
