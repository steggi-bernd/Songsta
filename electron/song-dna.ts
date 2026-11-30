import { STRIDE } from "./passage-analysis";

/** `shift`: semitones (0..11) the other song lies above this one at that passage. */
export interface DnaMatch { id: string; a: number; b: number; length: number; strength: number; shift: number }
export interface DnaResult { indexed: boolean; compared: number; matches: DnaMatch[] }

// The index stores four one-second chromagrams per block. Mean-centering
// makes flat spectra weak evidence even when their raw cosine is high.
function phrase(bytes: Uint8Array) {
  const notes: number[] = [], frames: Float32Array[] = [], sustained: number[] = [];
  for (let block = 0; block + STRIDE <= bytes.length; block += STRIDE) {
    for (let s = 0; s < 4; s++) {
      const pos = block + s * 12;
      const row = bytes.subarray(pos, pos + 12);
      const mean = row.reduce((sum, v) => sum + v, 0) / 12;
      const frame = Float32Array.from(row, value => value - mean);
      const norm = Math.hypot(...frame);
      if (norm > 0) for (let n = 0; n < 12; n++) frame[n] /= norm;
      sustained.push(row.reduce((mask, value, n) => value >= 190 ? mask | (1 << n) : mask, 0));
      frames.push(frame);
      notes.push(norm >= 70 ? row.indexOf(255) : -1);
    }
  }
  return { notes, frames, sustained };
}

const span = 10;
const patterns = [[0,2,4,6], [1,3,5,7], [0,3,6,9], [2,4,7,9]];
function anchor(notes: number[], at: number, pattern: number[]) {
  const root = notes[at+pattern[0]];
  let key = 0, distinct = 0;
  for (const offset of pattern) {
    const note = notes[at+offset];
    if (note < 0) return -1;
    const interval = (note-root+12)%12;
    distinct |= 1 << interval;
    key = key*12 + interval;
  }
  // At least three pitch classes among the four anchor points.
  const remaining = distinct & (distinct-1);
  return (remaining & (remaining-1)) ? key : -1;
}

export function prepareDna(bytes: Uint8Array) {
  const audio = phrase(bytes);
  const anchors = patterns.map(pattern => {
    const map = new Map<number,number[]>();
    for (let i=0; i+span <= audio.notes.length; i++) {
      const key = anchor(audio.notes,i,pattern);
      if (key < 0) continue;
      const list = map.get(key);
      if (list) list.push(i); else map.set(key,[i]);
    }
    return map;
  });
  return {...audio, anchors};
}

export function compareDna(left: ReturnType<typeof prepareDna>, bytes: Uint8Array, id: string): DnaMatch[] {
  const right = phrase(bytes);
  const found: DnaMatch[] = [];
  const covered = new Map<number,number>();
  for (let j=0; j+span <= right.notes.length; j++) {
    const tried = new Set<number>();
    for (const [k,pattern] of patterns.entries()) {
      for (const i of left.anchors[k].get(anchor(right.notes,j,pattern)) ?? []) {
        const delta = j-i;
        if ((covered.get(delta) ?? -1) > j) continue;
        const shift = (right.notes[j+pattern[0]]-left.notes[i+pattern[0]]+12)%12;
        if (tried.has(i*12+shift)) continue;
        tried.add(i*12+shift);
        let aligned = 0, changes = 0;
        const pitches = new Set<number>();
        for (let t=0; t<span; t++) {
          const x = left.notes[i+t], y = right.notes[j+t];
          if (x < 0 || y !== (x+shift)%12) continue;
          aligned++;
          pitches.add(x);
          if (t && x !== left.notes[i+t-1] && left.notes[i+t-1]>=0 &&
              right.notes[j+t-1] === (left.notes[i+t-1]+shift)%12) changes++;
        }
        if (aligned < 7 || pitches.size < 3 || changes < 2) continue;
        function score(t: number) {
          if (left.notes[i+t]<0 || right.notes[j+t]<0) return 0;
          const x = left.frames[i+t], y = right.frames[j+t];
          let dot = 0;
          for (let n=0;n<12;n++) dot += x[n]*y[(n+shift)%12];
          return dot;
        }
        const scores = Array.from({length:span},(_,t)=>score(t));
        const mean = scores.reduce((sum,s)=>sum+s,0)/span;
        if (mean < 0.76 || scores.filter(s=>s>=0.76).length < 7) continue;
        // Compare the changes between consecutive chromagrams separately.
        // A common sustained bass or chord contributes no motion evidence.
        let xy=0, xx=0, yy=0;
        for (let t=1;t<span;t++) {
          if (left.notes[i+t]<0 || left.notes[i+t-1]<0 || right.notes[j+t]<0 || right.notes[j+t-1]<0) continue;
          for (let n=0;n<12;n++) {
            const m=(n+shift)%12;
            const x=left.frames[i+t][n]-left.frames[i+t-1][n];
            const y=right.frames[j+t][m]-right.frames[j+t-1][m];
            xy+=x*y; xx+=x*x; yy+=y*y;
          }
        }
        const motion = xy / Math.sqrt(xx*yy);
        if (!(motion>=0.62)) continue;
        let start=0, end=span;
        while (start<end && scores[start]<0.84) start++;
        while (end>start && scores[end-1]<0.84) end--;
        while (i+start>0 && j+start>0 && score(start-1)>=0.88) start--;
        while (i+end<left.notes.length && j+end<right.notes.length && score(end)>=0.88) end++;
        if (end-start<span) continue;
        // Two pitch classes prominent throughout the window indicate a sustained
        // chord. Require a longer uninterrupted match in that case. Both songs are
        // asked, so A → B and B → A agree (Codex's review, 2026-11-30: a chord held
        // just loud enough in one of them gave a match in one direction only).
        let chordLeft = 0xfff, chordRight = 0xfff;
        for (let t=start;t<end;t++) { chordLeft &= left.sustained[i+t]; chordRight &= right.sustained[j+t]; }
        const held = (mask: number) => (mask & (mask-1)) !== 0;
        if ((held(chordLeft) || held(chordRight)) && end-start < 16) continue;
        found.push({id,a:i+start,b:j+start,length:end-start,strength:(mean+motion)/2,shift});
        covered.set(delta,j+end);
      }
    }
  }
  return found;
}

export function dnaMatches(a: Uint8Array, b: Uint8Array, id: string) {
  return compareDna(prepareDna(a), b, id);
}
