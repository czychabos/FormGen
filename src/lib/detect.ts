import type { Box, Choice, Field, Glyph, Kind, PageContent, Section, Seg } from './types';

type Line = { y: number; glyphs: Glyph[] };
type Rule = { at: number; from: number; to: number };
type Candidate = Box & { kind: Kind; name: string; choices?: [Choice, Choice]; comb?: number };

export const DOT = /[.…_‥․·‧]/;
const DASH = /[-–—]/;
export const UNREAD = '\ufffd';
const TICK = /[○◯□☐▯❏❑❐◻⬜\uf06f\uf071\uf072\uf0a8]/;
const SIGN = /podpis(?!an|uj)|signature|unterschrift/i;
const OTHER_PARTY = /biorc|odbieraj|wykonawc|contractor/i;
const TODAY = /^([^,]*,)?\s*(dnia|dn\.?|data|date)\W*$/i;
const INVISIBLE = /^[\s\u00ad\u200b-\u200f\ufeff]*$/;

export const cluster = (glyphs: Glyph[]): Line[] => {
  const lines: Line[] = [];
  for (const g of [...glyphs].sort((a, b) => a.y - b.y)) {
    const last = lines[lines.length - 1];
    if (last && g.y - last.y < 2.2) last.glyphs.push(g);
    else lines.push({ y: g.y, glyphs: [g] });
  }
  for (const l of lines) l.glyphs.sort((a, b) => a.x - b.x);
  return lines;
};

const read = (glyphs: Glyph[]) => {
  let out = '';
  glyphs.forEach((g, i) => {
    const prev = glyphs[i - 1];
    if (prev && g.x - (prev.x + prev.w) > 0.18 * g.size) out += ' ';
    out += g.ch;
  });
  return out.replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC')).replace(/\s+/g, ' ').trim();
};

const hasLetters = (s: string) => /\p{L}{2}/u.test(s);
const tidy = (s: string) => {
  const t = s.replace(/^[^\p{L}\d]+/u, '').replace(/^\d+[.)]\s*/, '').replace(/[\s:*.…_,(/–-]+$/u, '').trim();
  const closed = t.split(')').length > t.split('(').length ? t.replace(/\)([^)]*)$/, '$1') : t;
  return closed && closed[0].toUpperCase() + closed.slice(1, 90);
};

export const overlap = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

export function dottedRuns(lines: Line[]) {
  const runs: { from: number; to: number; y: number; used: Set<Glyph> }[] = [];
  for (const line of lines) {
    let run: Glyph[] = [];
    const close = () => {
      while (run.length && !DOT.test(run[run.length - 1].ch)) run.pop();
      if (run.length > 1 || run[0]?.w > 25) {
        const to = run[run.length - 1].x + run[run.length - 1].w;
        if (to - run[0].x > 22) runs.push({ from: run[0].x, to, y: run[0].y, used: new Set(run) });
      }
      run = [];
    };
    for (const g of line.glyphs) {
      const last = run[run.length - 1];
      if (last && g.x - (last.x + last.w) > 0.9 * g.size) close();
      if (DOT.test(g.ch) || (run.length && DASH.test(g.ch))) run.push(g);
      else if (!INVISIBLE.test(g.ch)) {
        const next = line.glyphs.find((o) => o.x > g.x && DOT.test(o.ch) && o !== g);
        if (!last || !next || next.x - (last.x + last.w) > 0.6 * Math.max(g.w, 0.5 * last.size)) close();
      }
    }
    close();
  }
  return runs;
}

export function joinedDots({ dots, typed }: PageContent) {
  const runs: { from: number; to: number; y: number }[] = [];
  for (const d of [...dots].sort((a, b) => a.x1 - b.x1)) {
    const y = (d.y1 + d.y2) / 2;
    const over = typed.filter((g) => !INVISIBLE.test(g.ch) && g.y > y - 5 && g.y < y + 2.5).sort((a, b) => a.x - b.x);
    const reach = (from: number) => over.reduce((end, g) => (g.x + g.w > end && g.x < end + 9 ? g.x + g.w : end), from);
    const before = runs.find((r) => Math.abs(r.y - y) < 2 && reach(r.to) > d.x1 - 9 && reach(r.to) > r.to);
    if (before) before.to = Math.max(before.to, d.x2);
    else runs.push({ from: d.x1, to: d.x2, y });
  }
  return runs;
}

export function rules(segs: Seg[], horizontal: boolean): Rule[] {
  const raw = segs
    .map((s) => (horizontal ? [s.x1, s.y1, s.x2, s.y2] : [s.y1, s.x1, s.y2, s.x2]))
    .filter(([a, c, b, d]) => Math.abs(d - c) < 0.6 + 0.02 * Math.abs(b - a))
    .map(([a, c, b, d]) => ({ at: (c + d) / 2, from: Math.min(a, b), to: Math.max(a, b) }))
    .sort((a, b) => a.from - b.from);
  const out: Rule[] = [];
  for (const r of raw) {
    const same = out.find((o) => Math.abs(o.at - r.at) < 1.3 && r.from - o.to < 3.2);
    if (same) same.to = Math.max(same.to, r.to);
    else out.push({ ...r });
  }
  return out.filter((r) => r.to - r.from > 5);
}

function cells(hs: Rule[], vs: Rule[]): Box[] {
  const out: Box[] = [];
  const near = 2.5;
  const byY = [...hs].sort((a, b) => a.at - b.at);
  for (const top of byY) {
    const posts = vs
      .filter((v) => v.at > top.from - near && v.at < top.to + near && v.from < top.at + near && v.to > top.at + 5)
      .sort((a, b) => a.at - b.at)
      .filter((v, i, all) => !i || v.at - all[i - 1].at > near);
    for (let i = 1; i < posts.length; i++) {
      const [a, b] = [posts[i - 1], posts[i]];
      const bottom = byY.find((h) => h.at > top.at + 5 && h.from < a.at + near + 1 && h.to > b.at - near - 1);
      if (!bottom || a.to < bottom.at - near || b.to < bottom.at - near) continue;
      const box = { x: a.at, y: top.at, w: b.at - a.at, h: bottom.at - top.at };
      out.push(box);
    }
  }
  return out.filter((b, i) => !out.slice(0, i).some((o) => overlap(o, b) > 0.8 && Math.abs(o.w * o.h - b.w * b.h) < 0.2 * b.w * b.h));
}

const turn = (x: number, y: number, slope: number) => {
  const n = Math.hypot(1, slope);
  return [(x + y * slope) / n, (y - x * slope) / n];
};

export const turned = (f: Field, slope: number): Field => {
  const back = <T extends Box>(b: T): T => {
    const [x, y] = turn(b.x, b.y + b.h, slope);
    return { ...b, x, y: y - b.h };
  };
  return { ...back(f), choices: f.choices && [back(f.choices[0]), back(f.choices[1])] };
};

export const tilt = ({ segs, dots }: PageContent) => {
  const flat = [...segs, ...dots]
    .filter((s) => Math.abs(s.x2 - s.x1) > 40 && Math.abs(s.y2 - s.y1) < 0.1 * Math.abs(s.x2 - s.x1))
    .map((s) => ({ slope: (s.y2 - s.y1) / (s.x2 - s.x1), w: Math.abs(s.x2 - s.x1) }))
    .sort((a, b) => a.slope - b.slope);
  const half = flat.reduce((sum, f) => sum + f.w, 0) / 2;
  let sum = 0;
  return flat.find((f) => (sum += f.w) >= half)?.slope ?? 0;
};

export const level = (c: PageContent, slope: number): PageContent => {
  const seg = (s: Seg): Seg => {
    const [x1, y1] = turn(s.x1, s.y1, slope);
    const [x2, y2] = turn(s.x2, s.y2, slope);
    return { x1, y1, x2, y2 };
  };
  const box = <T extends Box>(b: T): T => {
    const [x, y] = turn(b.x, b.y + b.h, slope);
    return { ...b, x, y: y - b.h };
  };
  const glyph = (g: Glyph): Glyph => {
    const [x, y] = turn(g.x, g.y, slope);
    return { ...g, x, y };
  };
  return { ...c, segs: c.segs.map(seg), dots: c.dots.map(seg), squares: c.squares.map(box), glyphs: c.glyphs.map(glyph), typed: c.typed.map(glyph) };
};

export function detectPage(content: PageContent, page: number): Field[] {
  const { glyphs, widgets } = content;
  const found: Candidate[] = [];
  const visible = glyphs.filter((g) => !INVISIBLE.test(g.ch));
  const lines = cluster(visible);
  const runs = dottedRuns(lines);
  const filler = new Set(runs.flatMap((r) => [...r.used]));
  const typed = new Set(visible.filter((g) => !filler.has(g) && [...runs, ...joinedDots(content)].some((r) => g.x > r.from - 1 && g.x + g.w < r.to + 40 && g.x < r.to && g.y > r.y - 4.5 && g.y < r.y + 2)));
  const text = visible.filter((g) => !filler.has(g) && !typed.has(g) && !TICK.test(g.ch));
  const textLines = cluster(text);
  const usual = [...text].sort((a, b) => a.size - b.size)[text.length >> 1]?.size;

  const drawn = joinedDots(content).map((d) => ({ ...d, used: new Set<Glyph>() }));
  const all = [...runs, ...drawn].sort((a, b) => a.y - b.y || a.from - b.from);

  const leftOf = (x: number, y: number, tolerance: number, from: number, reach = 90) => {
    const row = text.filter((g) => Math.abs(g.y - y) < tolerance && g.x + g.w < x + 2 && g.x >= from - 1).sort((a, b) => a.x - b.x);
    let start = row.length;
    while (start > 0 && (start === row.length || row[start].x - (row[start - 1].x + row[start - 1].w) < 3 * row[start].size)) start--;
    const near = row.slice(start);
    const last = near[near.length - 1];
    return last && x - (last.x + last.w) < reach ? cluster(near).map((l) => read(l.glyphs)).join(' ') : '';
  };

  const beside = (y: number, side: 'above' | 'below', x: number, w: number, reach = 14) => {
    const row = textLines
      .filter((l) => (side === 'below' ? l.y > y + 2 && l.y < y + reach : l.y < y && l.y > y - reach))
      .map(({ glyphs: all }) => {
        const joined = (i: number) => all[i].x - (all[i - 1].x + all[i - 1].w) < all[i].size;
        let from = all.findIndex((g) => g.x + g.w > x - 4);
        let to = all.findLastIndex((g) => g.x < x + w + 4);
        if (from < 0 || to < from) return [];
        while (from > 0 && joined(from)) from--;
        while (to < all.length - 1 && joined(to + 1)) to++;
        return all.slice(from, to + 1);
      })
      .filter((l) => {
        const end = l[l.length - 1];
        return end && !(side === 'below' && all.some((r) => Math.abs(r.y - end.y) < 3.2 && r.from > end.x && r.from - end.x - end.w < 14));
      })
      .sort((a, b) => (side === 'below' ? a[0].y - b[0].y : b[0].y - a[0].y))[0];
    return row ? read(row) : '';
  };

  const ledFromAbove = (box: Box, baseline: number) => {
    const line = textLines.findLast((l) => l.y < baseline - 6 && l.y > baseline - 22);
    const first = line?.glyphs.find((g) => g.x > box.x - 4);
    return !!first && first.ch !== '(' && first.x < box.x + 4 && !all.some((r) => Math.abs(r.y - line!.y) < 3);
  };

  const describe = (box: Box, baseline: number, from: number): { name: string; kind: Kind } => {
    const left = leftOf(box.x, baseline, 3.2, from, 260);
    const below = beside(baseline, 'below', box.x, box.w, 18);
    const caption = below.startsWith('(') || (SIGN.test(below) && below.length < 60) ? below : '';
    const date = /\b(data|dnia|dn|date|datum)\b/i;
    if (SIGN.test(caption) || SIGN.test(left)) {
      const both = date.test(caption) || date.test(left);
      const label = hasLetters(left) && SIGN.test(left) ? left : caption;
      return { name: tidy(label), kind: both && box.w > 115 ? 'dateSign' : 'sign' };
    }
    const under = all.some((r) => baseline - r.y > 6 && baseline - r.y < 26 && Math.abs(r.from - box.x) < 3 && Math.abs(r.to - box.x - box.w) < 3);
    const trailing = () => {
      const last = all.findLast((r) => baseline - r.y > 8 && baseline - r.y < 26);
      const line = last && textLines.find((l) => Math.abs(l.y - last.y) < 3);
      const text = line ? read(line.glyphs.filter((g) => g.x > last.to)) : '';
      return text.length > 3 && last!.to > box.x + 30 ? text : '';
    };
    const own = hasLetters(left) ? left : caption || trailing() || (below.length < 40 && !/:$/.test(below) && !under && !ledFromAbove(box, baseline) ? below : '');
    const name = tidy(own.replace(/^\(|\)$/g, ''));
    return { name, kind: SIGN.test(name) && !hasLetters(left) ? 'sign' : TODAY.test(left) || /^\(data\)$/i.test(caption) ? 'date' : 'text' };
  };

  const auto = /^\W*(text|tekst|pole|field|check ?box|undefined|f)?[\s_-]*\d*(_\d+)*\W*$/i;
  found.push(...widgets.map((w): Candidate => ({ ...w, kind: w.kind === 'text' && w.h >= 40 ? 'multi' : w.kind })));
  for (const run of all) {
    const before = all.filter((r) => Math.abs(r.y - run.y) < 3 && r.to <= run.from + 1).map((r) => r.to);
    const box = { x: run.from, y: run.y - 11, w: run.to - run.from, h: 12.5 };
    found.push({ ...box, ...describe(box, run.y, Math.max(0, ...before)) });
  }

  const hs = rules(content.segs, true);
  const vs = rules(content.segs, false);
  for (const h of hs) {
    const w = h.to - h.from;
    const crossed = vs.some((v) => v.at > h.from - 3 && v.at < h.to + 3 && v.from < h.at + 3 && v.to > h.at - 3);
    if (w < 28 || crossed) continue;
    const underlined = text.some((g) => g.x + g.w / 2 > h.from && g.x + g.w / 2 < h.to && h.at - g.y > -2 && h.at - g.y < 5);
    const box = { x: h.from, y: h.at - 12.5, w, h: 12.5 };
    const info = describe(box, h.at - 1.5, 0);
    const led = hasLetters(leftOf(h.from, h.at - 1.5, 3.2, 0, 12));
    if (!underlined && (w < 0.8 * content.w ? content.scan || hasLetters(info.name) : led)) found.push({ ...box, ...info });
  }

  const contains = (b: Box) =>
    [...text, ...typed, ...content.typed].some((g) => g.x + g.w / 2 > b.x && g.x + g.w / 2 < b.x + b.w && g.y - g.size * 0.3 > b.y && g.y - g.size * 0.3 < b.y + b.h) ||
    content.images.some((m) => m.w * m.h < 0.5 * content.w * content.h && overlap(m, b) > 0.3);
  const every = cells(hs, vs);
  const inside = (b: Box) =>
    cluster(text.filter((g) => g.x + g.w / 2 > b.x && g.x + g.w / 2 < b.x + b.w && g.y > b.y && g.y - g.size * 0.3 < b.y + b.h)).map((l) => read(l.glyphs)).join(' ');
  const inner = every.flatMap((b) => {
    if (b.h < 22 || b.w < 40 || every.some((o) => o !== b && o.w * o.h < b.w * b.h && overlap(o, b) > 0.8)) return [];
    const own = text.filter((g) => g.x + g.w / 2 > b.x && g.x + g.w / 2 < b.x + b.w && g.y > b.y && g.y - g.size * 0.3 < b.y + b.h);
    if (!own.length || Math.max(...own.map((g) => g.y)) > b.y + Math.min(b.h * 0.5, 16) || Math.min(...own.map((g) => g.x)) > b.x + 12) return [];
    if (every.some((o) => Math.abs(o.y - b.y) < 2 && Math.abs(o.x - b.x - b.w) < 3 && !contains(o))) return [];
    return [{ b, name: tidy(cluster(own).map((l) => read(l.glyphs)).join(' ')) }];
  });
  for (const { b, name } of inner) if (hasLetters(name)) found.push({ x: b.x + 2, y: b.y + 1, w: b.w - 4, h: b.h - 2, kind: SIGN.test(name) ? 'sign' : b.h >= 40 ? 'multi' : 'text', name });
  const blank = every.filter((b) => (b.h >= 8 || (b.h > 5 && Math.abs(b.w - b.h) < 1.5)) && b.w > 5 && !contains(b)).sort((a, b) => a.y - b.y || a.x - b.x);
  const empty = blank.filter((b) => !blank.some((o) => o !== b && o.w * o.h < b.w * b.h && overlap(o, b) > 0.8));

  const heading = (b: Box) => {
    let top: Box | undefined = b;
    while (top && blank.includes(top)) top = every.find((o) => Math.abs(o.x - top!.x) < 2 && Math.abs(o.w - top!.w) < 3 && Math.abs(o.y + o.h - top!.y) < 2);
    return top && top !== b ? tidy(inside(top)) : '';
  };
  const label = (b: Box) => {
    const column = blank.some((o) => Math.abs(o.y - b.y) < 2 && Math.abs(o.h - b.h) < 2 && Math.abs(o.x - b.x) > 5) ? heading(b) : '';
    if (hasLetters(column)) {
      const cells = every.filter((o) => Math.abs(o.y - b.y) < 2 && o.x < b.x && !blank.includes(o)).map(inside);
      const row = tidy(cells.find(hasLetters) ?? '') || cells.map((c) => /^\s*(\d+)\.?\s*$/.exec(c)?.[1]).find(Boolean);
      return row ? `${row}: ${column}` : column;
    }
    const left = leftOf(b.x + 2, b.y + b.h / 2 + 3, b.h / 2 + 2, 0, 220);
    if (hasLetters(left)) return tidy(left);
    const above = beside(b.y + 1, 'above', b.x, b.w, 24);
    const below = beside(b.y + b.h - 2, 'below', b.x, b.w, 16);
    const lineWith = (label: string, from: number, to: number) => textLines.find((l) => l.y > from && l.y < to && read(l.glyphs).includes(label));
    const lower = lineWith(below, b.y + b.h, b.y + b.h + 14);
    const upper = lineWith(above, b.y - 23, b.y + 1);
    const closer = !upper || (lower && (lower.glyphs[0].size < 0.9 * usual || lower.y - b.y - b.h - 6 < b.y - upper.y));
    return tidy(hasLetters(below) && below.length < 60 && !/:$/.test(above) && !/:/.test(below) && (!hasLetters(above) || closer) ? below : above);
  };

  const wrapped = (b: Box) => {
    const side = every.find((o) => Math.abs(o.y - b.y) < 2 && Math.abs(o.x + o.w - b.x) < 2);
    const own = side ? cluster(text.filter((g) => g.x > side.x && g.x < side.x + side.w && g.y > side.y && g.y < side.y + side.h)) : [];
    return own.length > 1 && own.length * 1.7 * own[0].glyphs[0].size > b.h - 8;
  };

  const used = new Set<Box>();
  for (const h of hs) {
    const posts = vs.filter((v) => Math.abs(v.to - h.at) < 2 && v.to - v.from < 26 && v.at > h.from - 2 && v.at < h.to + 2).map((v) => v.at).sort((a, b) => a - b).filter((x, i, xs) => !i || x - xs[i - 1] > 2.5);
    const step = (posts[posts.length - 1] - posts[0]) / (posts.length - 1);
    if (posts.length < 4 || step > 30 || posts.some((x, i) => i && Math.abs(x - posts[i - 1] - step) > 2.5)) continue;
    const tall = Math.min(...vs.filter((v) => Math.abs(v.to - h.at) < 2 && Math.abs(v.at - posts[0]) < 2.5).map((v) => v.to - v.from));
    const box = { x: posts[0], y: h.at - tall, w: step * (posts.length - 1), h: tall };
    if (!every.some((c) => overlap(c, box) > 0.5) && !contains(box)) found.push({ ...box, kind: 'text', name: label(box), comb: posts.length - 1 });
  }
  for (const cell of empty) {
    if (used.has(cell) || cell.w > 30) continue;
    const row = [cell];
    for (let next: Box | undefined = cell; next; ) {
      const last: Box = next;
      next = empty.find(
        (c) => !used.has(c) && Math.abs(c.y - last.y) < 2 && Math.abs(c.h - last.h) < 2 && Math.abs(c.w - last.w) < 3 && c.x > last.x + 1 && c.x - (last.x + last.w) < 4,
      );
      if (next) row.push(next);
    }
    if (row.length < 2 || (row.length === 2 && row[1].x - row[0].x - row[0].w > 1)) continue;
    row.forEach((c) => used.add(c));
    const end = row[row.length - 1];
    const box = { x: cell.x, y: cell.y, w: end.x + end.w - cell.x, h: cell.h };
    found.push({ ...box, kind: 'text', name: label(box), comb: row.length });
  }
  for (const cell of empty) {
    if (used.has(cell)) continue;
    const square = cell.w < 18 && cell.h < 18 && Math.abs(cell.w - cell.h) < 3;
    if (square) content.squares.push(cell);
    else if (cell.w >= 8 && cell.h >= 8 && cell.h < 40 && (cell.w < 28 || /^(tak|nie|yes|no)$/i.test(heading(cell)))) {
      const row = every.filter((o) => Math.abs(o.y - cell.y) < 2).sort((a, b) => a.x - b.x);
      const next = row.find((o) => Math.abs(cell.x + cell.w - o.x) < 2);
      const right = next ? tidy(inside(next)) : '';
      const leads = !row.slice(0, row.findIndex((o) => blank.includes(o))).some((o) => hasLetters(inside(o)));
      const name = leads && hasLetters(right) && !hasLetters(heading(cell)) ? right : label(cell);
      if (hasLetters(name)) found.push({ ...cell, kind: 'check', name });
    } else if (cell.w >= 28 && cell.h >= 10) {
      const name = label(cell);
      const inset = { x: cell.x + 2, y: cell.y + 1, w: cell.w - 4, h: cell.h - 2 };
      const kind: Kind = SIGN.test(name) ? (/\bdat[ae]\b/i.test(name) && cell.w > 120 ? 'dateSign' : 'sign') : TODAY.test(name) && cell.h < 50 ? 'date' : cell.h >= 30 && !wrapped(cell) && !/^miejscowość.*data$/i.test(name) ? 'multi' : 'text';
      found.push({ ...inset, kind, name });
    }
  }

  const ticks: Box[] = [
    ...visible.filter((g) => TICK.test(g.ch)).map((g) => ({ x: g.x, y: g.y - 0.78 * g.size, w: g.w, h: 0.9 * g.size })),
    ...content.squares,
    ...textLines.flatMap((l) => l.glyphs.flatMap((g, i) => {
      const n = l.glyphs[i + 1];
      return '[('.includes(g.ch) && n && !/[\p{L}\d.…_]/u.test(n.ch) && n.x - g.x < 1.5 * g.size ? [{ x: g.x, y: g.y - 0.8 * g.size, w: n.x + n.w - g.x, h: g.size }] : [];
    })),
  ];
  for (const box of ticks) {
    const y = box.y + box.h * 0.8;
    const row = text.filter((g) => Math.abs(g.y - y) < 4);
    const right = row.filter((g) => g.x + g.w / 2 > box.x + box.w).sort((a, b) => a.x - b.x);
    const next = Math.min(Infinity, ...ticks.filter((t) => Math.abs(t.y - box.y) < 4 && t.x > box.x + 1).map((t) => t.x));
    const stop = right.findIndex((g, i) => g.x > next || (i > 0 && g.x - (right[i - 1].x + right[i - 1].w) > 1.6 * g.size));
    const phrase = stop < 0 ? right : right.slice(0, stop);
    const end = phrase[phrase.length - 1];
    const leadsToBlank = end && all.some((r) => Math.abs(r.y - y) < 4 && r.from > end.x && r.from - end.x - end.w < 12);
    const start = Math.min(...ticks.filter((t) => Math.abs(t.y - box.y) < 4).map((t) => t.x));
    const lead = tidy(read(row.filter((g) => g.x < start).sort((a, b) => a.x - b.x)));
    const after = phrase.length && phrase[0].x - box.x - box.w < 14 && !leadsToBlank ? read(phrase).replace(/[\s:;,.]+$/, '') : '';
    const group = ticks.filter((t) => Math.abs(t.y - box.y) < 4).sort((a, b) => a.x - b.x);
    const final = group[group.length - 1];
    const before = group.length > 1 && !row.some((g) => g.x > final.x + final.w && g.x < final.x + final.w + 14) && row.some((g) => g.x < start && start - g.x - g.w < 8);
    if (before) {
      const previous = group[group.indexOf(box) - 1];
      const words = read(row.filter((g) => g.x < box.x && (!previous || g.x > previous.x)).sort((a, b) => a.x - b.x));
      const question = tidy(read(row.filter((g) => g.x < start).sort((a, b) => a.x - b.x)).replace(/[^\s:]+$/, ''));
      const own = previous ? words : words.replace(/^.*[\s:]/, '');
      found.push({ ...box, kind: 'check', name: hasLetters(question) ? `${question}: ${tidy(own)}` : tidy(own) });
      continue;
    }
    const label = hasLetters(after) ? (hasLetters(lead) ? `${lead}: ${after}` : tidy(after)) : lead;
    found.push({ ...box, kind: 'check', name: label });
  }

  for (const line of textLines) {
    const s = line.glyphs.map((g, i) => (i && g.x - (line.glyphs[i - 1].x + line.glyphs[i - 1].w) > 0.18 * g.size ? ' ' : '') + g.ch);
    const starts: number[] = [];
    let joined = '';
    for (const part of s) {
      starts.push(joined.length);
      joined += part;
    }
    const span = (from: number, to: number): Box => {
      const inside = line.glyphs.filter((_, i) => starts[i] + s[i].length > from && starts[i] < to);
      const end = inside[inside.length - 1];
      return { x: inside[0].x, y: line.y - 0.8 * end.size, w: end.x + end.w - inside[0].x, h: end.size };
    };
    const list = /^(.*?)\s*\(podkreśli\p{L}* właściw\p{L}*\)[\s:]*(.*)$/iu.exec(joined);
    if (list) {
      let at = joined.length - list[2].length;
      for (const part of list[2].split(',')) {
        const lead = part.length - part.trimStart().length;
        if (part.trim()) found.push({ ...span(at + lead, at + lead + part.trim().length), kind: 'strike', name: `${tidy(list[1])}: ${part.trim()}` });
        at += part.length + 1;
      }
    }
    const pattern = /(?<!\p{L})(?:(tak|yes)([\s*]*)([\/|]\s*)(nie|no)([\s*]*)|(\p{L}{3,})([\s*]*)([\/|]\s*)(nie \6)([\s*]*))(?!\p{L})/giu;
    for (const m of joined.matchAll(pattern)) {
      const [a, padA, slash, b, padB] = m[1] ? m.slice(1, 6) : m.slice(6, 11);
      const start = m.index;
      const second = start + a.length + padA.length + slash.length;
      const one = { label: a, ...span(start, start + a.length + padA.trimEnd().length) };
      const two = { label: b, ...span(second, second + b.length + padB.trimEnd().length) };
      const lead = tidy(joined.slice(0, start));
      const rest = tidy(joined.slice(start + m[0].length));
      const name = hasLetters(lead) && !(/(^|\s)(że|iż)$/.test(lead) && hasLetters(rest)) ? lead : rest;
      found.push({ x: one.x, y: one.y, w: two.x + two.w - one.x, h: one.h, kind: 'strike', name, choices: [one, two] });
    }
  }

  const kept: Candidate[] = [];
  for (const c of found) {
    const same = kept.find((k) => overlap(k, c) > 0.45);
    if (!same) kept.push(c);
    else if (kept.indexOf(same) < widgets.length && auto.test(same.name) && c.name) {
      same.name = c.name;
      if (same.kind === 'text') same.kind = c.kind;
    }
  }
  kept.sort((a, b) => (Math.abs(a.y + a.h - b.y - b.h) < 4 ? a.x - b.x : a.y + a.h - b.y - b.h));

  const company = /^(NIP|REGON|KRS|PESEL|nazwa|pełna nazwa|imię|e-?mail|(nr |numer )?(tel|fax|faks)|adres (siedziby|koresp|zamiesz|e-?mail)|ulica|kod poczt|miejscowość)/i;
  const stars = textLines.some((l) => /^\*\s*(wypełnia|filled in by|completed by)/i.test(read(l.glyphs)))
    ? text.filter((g) => g.ch === '*' && !text.some((o) => o !== g && o.ch === '*' && Math.abs(o.y - g.y) < 2 && Math.abs(o.x - g.x) < 1.2 * g.size))
    : [];
  const fields: Field[] = [];
  for (const c of kept) {
    const above = fields.filter((f) => ['text', 'multi'].includes(f.kind) && c.y - f.y > 6 && c.y - f.y < 32 && c.x < f.x + f.w && f.x < c.x + c.w + 4).pop();
    const continues = !c.name && c.kind === 'text' && !c.comb && above?.name;
    if (!c.name && ['text', 'multi'].includes(c.kind) && !c.comb) {
      const top = beside(c.y + c.h - (c.h > 20 ? c.h : 3), 'above', c.x, Math.min(c.w, 60), 24);
      if (hasLetters(top) && (!above?.name || ledFromAbove(c, c.y + c.h - 1.5))) c.name = tidy(top);
    }
    const row = continues && !c.name ? Number(/, wiersz (\d+)$/.exec(above.name)?.[1] ?? 1) + 1 : 0;
    const name = continues && !c.name ? `${above.name.replace(/, wiersz \d+$/, '')}, wiersz ${row}` : c.name;
    const others = (SIGN.test(name) && OTHER_PARTY.test(name)) || stars.some((g) => g.x < c.x && Math.abs(c.y + c.h - 1.5 - g.y) < 14);
    const section: Section = others ? 'hidden' : continues ? above.section : c.kind === 'text' && company.test(name) ? 'company' : 'order';
    const id = crypto.randomUUID();
    const plain = name.replaceAll(UNREAD, '').replace(/\s+/g, ' ').trim();
    const doubtful = content.scan && (name !== plain || plain.length < 5 || (c.w < 35 && c.kind === 'text') || !/^[\p{L}\d][\p{L}\d\s.,:()/+%*-]*$/u.test(plain));
    const dated = c.kind === 'date' || c.kind === 'dateSign';
    fields.push({ ...c, id, page, name: c.kind === 'date' ? 'Data' : plain, unsure: doubtful && !dated ? 'check' : undefined, section, key: dated ? 'date' : id, required: false, inName: /^adres obiektu/i.test(name) });
  }
  return fields;
}

export function detect(pages: PageContent[]): Field[] {
  const fields = pages.flatMap((p, i) => {
    if (!p.scan) return detectPage(p, i + 1);
    const slope = tilt(p);
    return detectPage(level(p, slope), i + 1).map((f) => turned(f, -slope));
  });
  for (const f of fields) {
    const twin = fields.find((o) => o.page < f.page && o.name && o.name === f.name && o.kind === f.kind && Math.abs(o.x - f.x) < 3 && Math.abs(o.y - f.y) < 3 && Math.abs(o.w - f.w) < 3);
    if (twin && f.kind !== 'sign') f.key = twin.key;
  }
  return fields;
}
