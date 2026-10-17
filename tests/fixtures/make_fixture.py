"""Generate tests/fixtures/cello-d-major.musicxml, a small cello melody used by the
unit tests and as ground truth for the end-to-end OMR check.

D major, 3/4, bass clef with a tenor-clef passage, ties, rests, accidentals and
fingerings. divisions = 2 (quarter note = 2).
"""
from pathlib import Path


def note(step, octave, alter=0, typ="quarter", dur=2, dot=False, tie=None, finger=None, acc=None):
    s = "<note><pitch><step>%s</step>%s<octave>%d</octave></pitch><duration>%d</duration>" % (
        step, "<alter>%d</alter>" % alter if alter else "", octave, dur)
    if tie:
        s += '<tie type="%s"/>' % tie
    s += "<voice>1</voice><type>%s</type>" % typ
    if dot:
        s += "<dot/>"
    if acc:
        s += "<accidental>%s</accidental>" % acc
    notations = ""
    if tie:
        notations += '<tied type="%s"/>' % tie
    if finger is not None:
        notations += "<technical><fingering>%d</fingering></technical>" % finger
    if notations:
        s += "<notations>%s</notations>" % notations
    return s + "</note>"


def rest(typ="quarter", dur=2):
    return "<note><rest/><duration>%d</duration><voice>1</voice><type>%s</type></note>" % (dur, typ)


def clef(sign, line):
    return "<attributes><clef><sign>%s</sign><line>%d</line></clef></attributes>" % (sign, line)


E = dict(typ="eighth", dur=1)
measures = [
    note("D", 3, typ="half", dur=4, finger=0) + note("F", 3, 1, finger=4),
    note("A", 3) + note("B", 3, **E) + note("C", 4, 1, **E) + note("D", 4),
    note("E", 4, dur=3, dot=True) + note("D", 4, **E) + note("C", 4, 1),
    note("B", 3, typ="half", dur=4, tie="start") + note("B", 3, tie="stop"),
    note("G", 3) + note("G", 3, 1, acc="sharp") + note("A", 3),
    note("C", 3, acc="natural") + note("C", 3, 1, acc="sharp") + note("D", 3),
    rest() + note("A", 2) + note("D", 3, finger=1),
    note("F", 3, 1, typ="half", dur=6, dot=True),
    clef("C", 4) + note("A", 4) + note("B", 4) + note("C", 5, 1),
    note("D", 5, **E) + note("E", 5, **E) + note("F", 5, 1, **E)
    + note("E", 5, **E) + note("D", 5, **E) + note("C", 5, 1, **E),
    note("B", 4, typ="half", dur=4) + note("A", 4, 1, acc="sharp"),
    note("B", 4, typ="half", dur=6, dot=True),
    clef("F", 4) + note("G", 3) + note("F", 3, 1) + note("E", 3),
    note("B", 2) + note("C", 3, 1) + note("A", 2),
    note("D", 3) + note("A", 2) + note("F", 2, 1),
    note("D", 2, typ="half", dur=6, dot=True),
]

head = ("<attributes><divisions>2</divisions><key><fifths>2</fifths><mode>major</mode></key>"
        "<time><beats>3</beats><beat-type>4</beat-type></time>"
        "<clef><sign>F</sign><line>4</line></clef></attributes>")
out = ['<?xml version="1.0" encoding="UTF-8"?>',
       '<score-partwise version="4.0"><work><work-title>Test Melody</work-title></work>'
       '<part-list><score-part id="P1"><part-name>Violoncello</part-name></score-part></part-list>'
       '<part id="P1">']
for i, m in enumerate(measures):
    out.append('<measure number="%d">%s%s</measure>' % (i + 1, head if i == 0 else "", m))
out.append("</part></score-partwise>")
Path(__file__).with_name("cello-d-major.musicxml").write_text("\n".join(out) + "\n")
