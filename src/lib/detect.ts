import type { Box, Choice, Field, Glyph, Kind, PageContent, Section, Seg } from './types';

type Line = { y: number; glyphs: Glyph[] };
type Rule = { at: number; from: number; to: number };
type Candidate = Box & { kind: Kind; name: string; choices?: [Choice, Choice]; comb?: number };

const DOT = /[.…_‥․·‧]/;
const DASH = /[-–—]/;
const TICK = /[□☐▯❏❑❐◻⬜]/;
const SIGN = /podpis(?!an|uj)|signature|unterschrift/i;
const OTHER_PARTY = /biorc|odbieraj|wykonawc|contractor/i;
const TODAY = /^((?!miejscowo).*(^|\W))?(dnia|dn\.?|data|date)\W*$/i;
const INVISIBLE = /^[\s\u00ad\u200b-\u200f\ufeff]*$/;

const cluster = (glyphs: Glyph[]): Line[] => {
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
  return out.replace(/\s+/g, ' ').trim();
};

const hasLetters = (s: string) => /\p{L}{2}/u.test(s);
const tidy = (s: string) => {
  const t = s.replace(/^[^\p{L}\d]+/u, '').replace(/^\d+[.)]\s*/, '').replace(/[\s:*.…_,(/–-]+$/u, '').trim();
  const closed = t.split(')').length > t.split('(').length ? t.replace(/\)([^)]*)$/, '$1') : t;
  return closed && closed[0].toUpperCase() + closed.slice(1, 90);
};

const overlap = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

function dottedRuns(lines: Line[]) {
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
      else if (!INVISIBLE.test(g.ch)) close();
    }
    close();
  }
  return runs;
}

function rules(segs: Seg[], horizontal: boolean): Rule[] {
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

const tilt = ({ segs, dots }: PageContent) => {
  const flat = [...segs, ...dots]
    .filter((s) => Math.abs(s.x2 - s.x1) > 40 && Math.abs(s.y2 - s.y1) < 0.1 * Math.abs(s.x2 - s.x1))
    .map((s) => ({ slope: (s.y2 - s.y1) / (s.x2 - s.x1), w: Math.abs(s.x2 - s.x1) }))
    .sort((a, b) => a.slope - b.slope);
  const half = flat.reduce((sum, f) => sum + f.w, 0) / 2;
  let sum = 0;
  return flat.find((f) => (sum += f.w) >= half)?.slope ?? 0;
};

const level = (c: PageContent, slope: number): PageContent => {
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
  return { ...c, segs: c.segs.map(seg), dots: c.dots.map(seg), squares: c.squares.map(box), glyphs: c.glyphs.map(glyph) };
};

export function detectPage(content: PageContent, page: number): Field[] {
  const { glyphs, widgets } = content;
  const found: Candidate[] = [];
  const visible = glyphs.filter((g) => !INVISIBLE.test(g.ch));
  const lines = cluster(visible);
  const runs = dottedRuns(lines);
  const filler = new Set(runs.flatMap((r) => [...r.used]));
  const text = visible.filter((g) => !filler.has(g) && !TICK.test(g.ch));
  const textLines = cluster(text);

  const drawn = content.dots.map((d) => ({ from: d.x1, to: d.x2, y: (d.y1 + d.y2) / 2, used: new Set<Glyph>() }));
  const all = [...runs, ...drawn].sort((a, b) => a.y - b.y || a.from - b.from);

  const leftOf = (x: number, y: number, tolerance: number, from: number, reach = 90) => {
    const row = text.filter((g) => Math.abs(g.y - y) < tolerance && g.x + g.w < x + 2 && g.x >= from - 1).sort((a, b) => a.x - b.x);
    let start = row.length;
    while (start > 0 && (start === row.length || row[start].x - (row[start - 1].x + row[start - 1].w) < 3 * row[start].size)) start--;
    const near = row.slice(start);
    const last = near[near.length - 1];
    return last && x - (last.x + last.w) < reach ? read(near) : '';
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

  const describe = (box: Box, baseline: number, from: number): { name: string; kind: Kind } => {
    const left = leftOf(box.x, baseline, 3.2, from);
    const below = beside(baseline, 'below', box.x, box.w, 18);
    const caption = below.startsWith('(') ? below : '';
    const date = /\b(data|dnia|dn|date|datum)\b/i;
    if (SIGN.test(caption) || SIGN.test(left)) {
      const both = date.test(caption) || date.test(left);
      const label = hasLetters(left) && SIGN.test(left) ? left : caption;
      return { name: tidy(label), kind: both && box.w > 140 ? 'dateSign' : 'sign' };
    }
    const own = hasLetters(left) ? left : caption || (below.length < 40 ? below : '');
    const name = tidy(own.replace(/^\(|\)$/g, ''));
    return { name, kind: TODAY.test(left) || /^\(data\)$/i.test(caption) ? 'date' : 'text' };
  };

  if (widgets.length) found.push(...widgets);
  else {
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
      if (w < 28 || w > 0.8 * content.w || crossed) continue;
      const underlined = text.some((g) => g.x + g.w / 2 > h.from && g.x + g.w / 2 < h.to && h.at - g.y > -2 && h.at - g.y < 5);
      const box = { x: h.from, y: h.at - 12.5, w, h: 12.5 };
      const info = describe(box, h.at - 1.5, 0);
      if (!underlined && (content.scan || hasLetters(info.name))) found.push({ ...box, ...info });
    }

    const contains = (b: Box) =>
      text.some((g) => g.x + g.w / 2 > b.x && g.x + g.w / 2 < b.x + b.w && g.y - g.size * 0.3 > b.y && g.y - g.size * 0.3 < b.y + b.h) ||
      content.images.some((m) => m.w * m.h < 0.5 * content.w * content.h && overlap(m, b) > 0.3);
    const blank = cells(hs, vs).filter((b) => b.h >= 8 && b.w >= 6 && !contains(b)).sort((a, b) => a.y - b.y || a.x - b.x);
    const empty = blank.filter((b) => !blank.some((o) => o !== b && o.w * o.h < b.w * b.h && overlap(o, b) > 0.8));

    const label = (b: Box) => {
      const left = leftOf(b.x + 2, b.y + b.h / 2 + 3, b.h / 2 + 2, 0, 220);
      const above = beside(b.y + 1, 'above', b.x, b.w, 24);
      return tidy(hasLetters(left) ? left : above);
    };

    const used = new Set<Box>();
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
      else if (cell.w >= 28 && cell.h >= 10) {
        const name = label(cell);
        const inset = { x: cell.x + 2, y: cell.y + 1, w: cell.w - 4, h: cell.h - 2 };
        const kind: Kind = SIGN.test(name) ? 'sign' : cell.h >= 30 ? 'multi' : TODAY.test(name) ? 'date' : 'text';
        found.push({ ...inset, kind, name });
      }
    }

    const ticks: Box[] = [
      ...visible.filter((g) => TICK.test(g.ch)).map((g) => ({ x: g.x, y: g.y - 0.78 * g.size, w: g.w, h: 0.9 * g.size })),
      ...content.squares,
    ];
    for (const box of ticks) {
      const y = box.y + box.h * 0.8;
      const row = text.filter((g) => Math.abs(g.y - y) < 4);
      const right = row.filter((g) => g.x > box.x + box.w - 1).sort((a, b) => a.x - b.x);
      const next = Math.min(Infinity, ...ticks.filter((t) => Math.abs(t.y - box.y) < 4 && t.x > box.x + 1).map((t) => t.x));
      const stop = right.findIndex((g, i) => g.x > next || (i > 0 && g.x - (right[i - 1].x + right[i - 1].w) > 1.6 * g.size));
      const phrase = stop < 0 ? right : right.slice(0, stop);
      const end = phrase[phrase.length - 1];
      const leadsToBlank = end && all.some((r) => Math.abs(r.y - y) < 4 && r.from > end.x && r.from - end.x - end.w < 12);
      const start = Math.min(...ticks.filter((t) => Math.abs(t.y - box.y) < 4).map((t) => t.x));
      const lead = tidy(read(row.filter((g) => g.x < start).sort((a, b) => a.x - b.x)));
      const after = phrase.length && phrase[0].x - box.x - box.w < 14 && !leadsToBlank ? read(phrase).replace(/[\s:;,.]+$/, '') : '';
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
      const pattern = /(?<!\p{L})(?:(tak|yes)([\s*]*)(\/\s*)(nie|no)([\s*]*)|(\p{L}{3,})([\s*]*)(\/\s*)(nie \6)([\s*]*))(?!\p{L})/giu;
      for (const m of joined.matchAll(pattern)) {
        const [a, padA, slash, b, padB] = m[1] ? m.slice(1, 6) : m.slice(6, 11);
        const start = m.index;
        const second = start + a.length + padA.length + slash.length;
        const one = { label: a, ...span(start, start + a.length + padA.trimEnd().length) };
        const two = { label: b, ...span(second, second + b.length + padB.trimEnd().length) };
        const lead = tidy(joined.slice(0, start));
        const name = hasLetters(lead) ? lead : tidy(joined.slice(start + m[0].length));
        found.push({ x: one.x, y: one.y, w: two.x + two.w - one.x, h: one.h, kind: 'strike', name, choices: [one, two] });
      }
    }
  }

  const kept: Candidate[] = [];
  for (const c of found) if (!kept.some((k) => overlap(k, c) > 0.45)) kept.push(c);
  kept.sort((a, b) => (Math.abs(a.y + a.h - b.y - b.h) < 4 ? a.x - b.x : a.y + a.h - b.y - b.h));

  const company = /^(NIP|REGON|KRS|PESEL|nazwa|pełna nazwa|imię|e-?mail|(nr |numer )?(tel|fax|faks)|adres (siedziby|koresp|zamiesz|e-?mail)|ulica|kod poczt|miejscowość)/i;
  const stars = textLines.some((l) => /^\*\s*(wypełnia|filled in by|completed by)/i.test(read(l.glyphs)))
    ? text.filter((g) => g.ch === '*' && !text.some((o) => o !== g && o.ch === '*' && Math.abs(o.y - g.y) < 2 && Math.abs(o.x - g.x) < 1.2 * g.size))
    : [];
  const fields: Field[] = [];
  for (const c of kept) {
    const above = fields.filter((f) => ['text', 'multi'].includes(f.kind) && c.y - f.y > 6 && c.y - f.y < 32 && c.x < f.x + f.w && f.x < c.x + c.w + 4).pop();
    const continues = !c.name && c.kind === 'text' && !c.comb && above?.name;
    const row = continues ? Number(/, wiersz (\d+)$/.exec(above.name)?.[1] ?? 1) + 1 : 0;
    const name = continues ? `${above.name.replace(/, wiersz \d+$/, '')}, wiersz ${row}` : c.name;
    const others = (SIGN.test(name) && OTHER_PARTY.test(name)) || stars.some((g) => g.x < c.x && Math.abs(c.y + c.h - 1.5 - g.y) < 14);
    const section: Section = others ? 'hidden' : continues ? above.section : c.kind === 'text' && company.test(name) ? 'company' : 'order';
    const id = crypto.randomUUID();
    const dated = c.kind === 'date' || c.kind === 'dateSign';
    fields.push({ ...c, id, page, name: c.kind === 'date' ? 'Data' : name, section, key: dated ? 'date' : id, required: false, inName: /^adres obiektu/i.test(name) });
  }
  return fields;
}

export function detect(pages: PageContent[]): Field[] {
  const fields = pages.flatMap((p, i) => {
    if (!p.scan) return detectPage(p, i + 1);
    const slope = tilt(p);
    const back = <T extends Box>(b: T): T => {
      const [x, y] = turn(b.x, b.y + b.h, -slope);
      return { ...b, x, y: y - b.h };
    };
    return detectPage(level(p, slope), i + 1).map((f) => ({ ...back(f), choices: f.choices && [back(f.choices[0]), back(f.choices[1])] }) as Field);
  });
  for (const f of fields) {
    const twin = fields.find((o) => o.page < f.page && o.name && o.name === f.name && o.kind === f.kind && Math.abs(o.x - f.x) < 3 && Math.abs(o.y - f.y) < 3 && Math.abs(o.w - f.w) < 3);
    if (twin && f.kind !== 'sign') f.key = twin.key;
  }
  return fields;
}
