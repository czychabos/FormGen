import type { Box, Field, Values } from './types';

export type Mark =
  | { type: 'text'; x: number; y: number; size: number; text: string }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number }
  | ({ type: 'image' } & Box);
export type Measure = (text: string, size: number) => number;

const MAX = 10;
const MIN = 7;
const DATE_WIDTH = 62;

export const signatureBox = (f: Field): Box => {
  const from = f.kind === 'dateSign' ? DATE_WIDTH + 12 : 6;
  const h = Math.max(30, f.h);
  return { x: f.x + from, y: f.y + f.h - h, w: Math.max(40, f.w - from - 6), h };
};

function wrap(text: string, size: number, width: number, measure: Measure): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines = [''];
    for (let word of paragraph.split(' ')) {
      const last = lines[lines.length - 1];
      const joined = last ? `${last} ${word}` : word;
      if (measure(joined, size) <= width) {
        lines[lines.length - 1] = joined;
        continue;
      }
      if (last) lines.push('');
      while (measure(word, size) > width && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n), size) > width) n--;
        lines[lines.length - 1] = word.slice(0, n);
        lines.push('');
        word = word.slice(n);
      }
      lines[lines.length - 1] = word;
    }
    return lines;
  });
}

export function layout(f: Field, values: Values, ratio: number, measure: Measure): { marks: Mark[]; size: number; over: boolean } {
  const value = values[f.key];
  const text = typeof value === 'string' ? value : '';
  const none = { marks: [], size: MAX, over: false };

  if (f.kind === 'check') {
    if (value !== true) return none;
    const side = Math.min(f.w, f.h) * 0.8;
    const x = f.x + (f.w - side) / 2;
    const y = f.y + (f.h - side) / 2;
    return {
      ...none,
      marks: [
        { type: 'line', x1: x, y1: y, x2: x + side, y2: y + side },
        { type: 'line', x1: x, y1: y + side, x2: x + side, y2: y },
      ],
    };
  }

  if (f.kind === 'strike') {
    if (!f.choices || !text) return none;
    const { x, y, w, h } = f.choices[text === 'a' ? 1 : 0];
    return { ...none, marks: [{ type: 'line', x1: x, y1: y + h * 0.55, x2: x + w, y2: y + h * 0.55 }] };
  }

  if (f.kind === 'sign' || f.kind === 'dateSign') {
    const marks: Mark[] = [];
    if (f.kind === 'dateSign' && text) marks.push({ type: 'text', x: f.x + 2, y: f.y + f.h - 3.5, size: MAX, text });
    if (ratio && values.signature) {
      const box = signatureBox(f);
      const w = Math.min(box.w, box.h * ratio);
      marks.push({ type: 'image', x: box.x + (box.w - w) / 2, y: box.y + box.h - w / ratio, w, h: w / ratio });
    }
    return { ...none, marks };
  }

  if (!text) return none;

  if (f.comb) {
    const step = f.w / f.comb;
    const chars = [...text.replace(/[\s-]/g, '')];
    const size = Math.min(12, f.h * 0.75, step);
    const marks = chars.slice(0, f.comb).map((c, i): Mark => ({
      type: 'text',
      x: f.x + step * (i + 0.5) - measure(c, size) / 2,
      y: f.y + f.h / 2 + size * 0.36,
      size,
      text: c,
    }));
    return { marks, size: MAX, over: chars.length > f.comb };
  }

  if (f.kind === 'multi') {
    let size = MAX;
    let lines = wrap(text, size, f.w - 8, measure);
    while (size > MIN && lines.length * size * 1.3 > f.h - 4) lines = wrap(text, (size -= 0.5), f.w - 8, measure);
    return {
      marks: lines.map((line, i) => ({ type: 'text', x: f.x + 4, y: f.y + 3 + size * (0.9 + i * 1.3), size, text: line })),
      size,
      over: lines.length * size * 1.3 > f.h - 4,
    };
  }

  const full = Math.min(MAX, f.h * 0.9);
  const size = Math.min(full, Math.floor((full * (f.w - 3) * 10) / measure(text, full)) / 10);
  const fitted = Math.max(size, MIN);
  const y = f.h < 14 ? f.y + f.h - 3.5 : f.y + f.h / 2 + fitted * 0.36;
  return { marks: [{ type: 'text', x: f.x + 2, y, size: fitted, text }], size: fitted, over: size < MIN };
}
