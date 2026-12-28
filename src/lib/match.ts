import { cluster, dottedRuns, DOT, joinedDots, level, overlap, rules, tilt, turned, UNREAD } from './detect';
import { freshValues, remembered, type Box, type Field, type Form, type Glyph, type PageContent } from './types';

type Anchor = { key: string; x: number; y: number; w: number };
type Fit = { ax: number; ay: number; tx: number; ty: number; share: number };
type Leveled = { content: PageContent; slope: number; anchors: Anchor[] };

const LINE = '';

function anchorsOf(c: PageContent): Anchor[] {
  const visible = c.glyphs.filter((g) => g.ch.trim() && g.ch !== UNREAD);
  const lines = cluster(visible);
  const out: Anchor[] = [
    ...dottedRuns(lines).map((r) => ({ key: LINE, x: r.from, y: r.y, w: r.to - r.from })),
    ...joinedDots(c).map((r) => ({ key: LINE, x: r.from, y: r.y, w: r.to - r.from })),
    ...rules(c.segs, true).filter((r) => r.to - r.from > 22).map((r) => ({ key: LINE, x: r.from, y: r.at, w: r.to - r.from })),
  ];
  for (const { glyphs } of lines) {
    let word: Glyph[] = [];
    const close = () => {
      const last = word[word.length - 1];
      if (word.length > 1) out.push({ key: word.map((g) => g.ch).join('').toLowerCase(), x: word[0].x, y: word[0].y, w: last.x + last.w - word[0].x });
      word = [];
    };
    for (const g of glyphs) {
      const last = word[word.length - 1];
      if (last && (DOT.test(g.ch) || g.x - last.x - last.w > 0.18 * g.size)) close();
      if (!DOT.test(g.ch)) word.push(g);
    }
    close();
  }
  return out;
}

const leveled = (c: PageContent): Leveled => {
  const slope = c.scan ? tilt(c) : 0;
  const content = slope ? level(c, slope) : c;
  return { content, slope, anchors: anchorsOf(content) };
};

const grouped = (anchors: Anchor[]) => {
  const groups = new Map<string, Anchor[]>();
  for (const a of anchors) groups.set(a.key, [...(groups.get(a.key) ?? []), a]);
  return groups;
};

const slopeOf = (points: number[][], usual: number) => {
  const n = points.length;
  const [mx, my] = [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / n);
  const spread = points.reduce((sum, [x]) => sum + (x - mx) ** 2, 0);
  const a = spread > 2500 * n ? points.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0) / spread : usual;
  return [a, my - a * mx];
};

function fit(known: Anchor[], next: Anchor[]): Fit | null {
  const words = (all: Anchor[]) => all.filter((a) => a.key !== LINE).length;
  const from = words(next) < 0.3 * words(known) ? known.filter((a) => a.key === LINE) : known;
  const there = grouped(next);
  let best = { votes: 5, scale: 1, x: 0, y: 0 };
  for (let scale = 0.88; scale < 1.13; scale += 0.01) {
    const votes = new Map<number, Set<number>>();
    from.forEach((a, i) => {
      for (const b of there.get(a.key) ?? []) {
        if (Math.abs(a.w * scale - b.w) > 5) continue;
        const [u, v] = [Math.floor((b.x - a.x * scale) / 6), Math.floor((b.y - a.y * scale) / 6)];
        for (const du of [0, 1])
          for (const dv of [0, 1]) {
            const cell = (u + du) * 10000 + v + dv;
            votes.set(cell, (votes.get(cell) ?? new Set()).add(i));
          }
      }
    });
    for (const [cell, { size }] of votes) {
      const v = ((((cell + 5000) % 10000) + 10000) % 10000) - 5000;
      if (size > best.votes) best = { votes: size, scale, x: ((cell - v) / 10000) * 6, y: v * 6 };
    }
  }
  if (best.votes === 5) return null;
  let [ax, tx, ay, ty] = [best.scale, best.x, best.scale, best.y];
  let share = 0;
  for (const reach of [8, 5, 3]) {
    const off = (a: Anchor, b: Anchor) => Math.max(Math.abs(a.x * ax + tx - b.x), Math.abs(a.y * ay + ty - b.y));
    const pairs = from.flatMap((a) => {
      const near = (there.get(a.key) ?? []).filter((b) => off(a, b) < reach && Math.abs(a.w * ax - b.w) < 6).sort((b, c) => off(a, b) - off(a, c))[0];
      return near ? [[a, near]] : [];
    });
    if (pairs.length < 6) return null;
    [ax, tx] = slopeOf(pairs.map(([a, b]) => [a.x, b.x]), best.scale);
    [ay, ty] = slopeOf(pairs.map(([a, b]) => [a.y, b.y]), best.scale);
    share = pairs.length / from.length;
  }
  return { ax, ay, tx, ty, share };
}

function shifts(known: Anchor[], next: Anchor[], f: Fit) {
  const there = grouped(next);
  const seen = grouped(known);
  const moves = known
    .filter((a) => a.key !== LINE)
    .flatMap((a) => (there.get(a.key) ?? []).filter((b) => Math.abs(a.x * f.ax + f.tx - b.x) < 3).map((b) => ({ y: a.y, by: b.y - a.y * f.ay - f.ty, weight: 1 / seen.get(a.key)!.length })));
  const common = [0];
  for (const m of moves) if (!common.some((c) => Math.abs(c - m.by) < 3) && new Set(moves.filter((o) => Math.abs(o.by - m.by) < 1.5).map((o) => Math.round(o.y / 6))).size > 2) common.push(m.by);
  return (y: number) => {
    const support = (by: number) => moves.reduce((sum, m) => (Math.abs(m.by - by) < 2 ? sum + m.weight / (6 + Math.abs(m.y - y)) : sum), 0);
    return common.map((by) => ({ by, support: support(by) * (by ? 1 : 1.3) })).filter((c) => !c.by || c.support).sort((a, b) => b.support - a.support).map((c) => c.by);
  };
}

export type Carried = { fields: Field[]; lost: Field[]; share: number; filled: boolean };

const written = (c: PageContent, f: Field) =>
  [...c.glyphs, ...c.typed].filter((g) => /[\p{L}\d]/u.test(g.ch) && g.x > f.x - 1 && g.x < f.x + f.w && g.y - 0.3 * g.size > f.y && g.y - 0.3 * g.size < f.y + f.h).length;

export function carry(known: PageContent[], fields: Field[], next: PageContent[], found: Field[]): Carried {
  const [olds, news] = [known.map(leveled), next.map(leveled)];
  const fits = olds
    .flatMap((o, i) => news.map((n, j) => ({ i, j, fit: fit(o.anchors, n.anchors) })))
    .filter((p): p is { i: number; j: number; fit: Fit } => !!p.fit && p.fit.share > 0.3)
    .sort((a, b) => b.fit.share - a.fit.share);
  const pairs: typeof fits = [];
  for (const p of fits) if (!pairs.some((o) => o.i === p.i || o.j === p.j)) pairs.push(p);

  const kept: Field[] = [];
  const lost = fields.filter((f) => !pairs.some((p) => p.i === f.page - 1));
  const used = new Set<Field>();
  let entered = 0;
  for (const { i, j, fit: f } of pairs) {
    const page = news[j];
    const move = shifts(olds[i].anchors, page.anchors, f);
    const here = found.filter((o) => o.page === j + 1).map((o) => ({ o, flat: turned(o, page.slope) }));
    for (const old of fields.filter((o) => o.page === i + 1)) {
      const flat = turned(old, olds[i].slope);
      const options = move(flat.y + flat.h).map((by) => {
        const place = <T extends Box>(b: T): T => ({ ...b, x: b.x * f.ax + f.tx, y: b.y * f.ay + f.ty + by, w: b.w * f.ax, h: b.h * f.ay });
        const spot: Field = { ...place(flat), page: j + 1, choices: flat.choices && [place(flat.choices[0]), place(flat.choices[1])] };
        const same = here.filter((h) => !used.has(h.o) && overlap(h.flat, spot) > 0.45).sort((a, b) => Math.abs(a.flat.x - spot.x) - Math.abs(b.flat.x - spot.x));
        return { spot, same };
      });
      const alike = ({ spot, same: [h] }: (typeof options)[number]) => h && Math.abs(h.flat.x - spot.x) < 6 && Math.abs(h.flat.w - spot.w) < 8;
      const { spot, same } = options.find((o) => o.same[0]?.o.name === old.name) ?? options.find(alike) ?? options[0];
      const bottom = spot.y + spot.h;
      const onLine = page.content.glyphs.some((g) => DOT.test(g.ch) && g.y > bottom - 5 && g.y < bottom + 3 && g.x > spot.x - 2 && g.x < spot.x + spot.w) || page.anchors.some((a) => a.key === LINE && a.y > bottom - 6 && a.y < bottom + 5 && Math.min(a.x + a.w, spot.x + spot.w) - Math.max(a.x, spot.x) > 0.3 * Math.min(a.w, spot.w));
      const inked = [...page.content.glyphs, ...page.content.typed, ...page.content.squares].some((g) => g.x + g.w > spot.x - 2 && g.x < spot.x + spot.w + 2 && g.y > spot.y - 3 && g.y < bottom + 3);
      if (!same.length && !(['check', 'strike'].includes(spot.kind) ? inked : onLine)) {
        lost.push(old);
        continue;
      }
      same.forEach((h) => used.add(h.o));
      const field = turned({ ...spot, unsure: same.length ? undefined : 'check' }, -page.slope);
      if (['text', 'multi', 'date'].includes(old.kind) && written(next[j], field) > written(known[i], old) + 2) entered++;
      kept.push(field);
    }
  }
  const total = olds.reduce((sum, o) => sum + o.anchors.length, 0);
  const share = pairs.reduce((sum, p) => sum + p.fit.share * olds[p.i].anchors.length, 0) / total;
  const fresh = found.filter((o) => !used.has(o) && !kept.some((k) => k.page === o.page && overlap(k, o) > 0.3)).map((o): Field => ({ ...o, unsure: 'new' }));
  return { fields: [...kept, ...fresh], lost, share, filled: entered > 1 && known.length === next.length };
}

export function inherit(form: Form, from: Form, { fields }: Carried): Form {
  const keys = new Map([['date', 'date']]);
  form.fields = fields.map((f) => {
    const id = crypto.randomUUID();
    if (!keys.has(f.key)) keys.set(f.key, id);
    return { ...f, id, key: keys.get(f.key)! };
  });
  for (const f of fields) if (remembered(from, f.key) && f.key in from.last) form.last[keys.get(f.key)!] = from.last[f.key];
  form.values = freshValues(form, String(form.values.date));
  return form;
}
