import type { Box, Glyph, Seg } from './types';

type Blob = { x1: number; y1: number; x2: number; y2: number; n: number; sx: number; sy: number; sxx: number; sxy: number };

function binarize({ data, width, height }: { data: Uint8ClampedArray; width: number; height: number }, scale: number) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const rg = data[p] < data[p + 1] ? data[p] : data[p + 1];
    gray[i] = rg < data[p + 2] ? rg : data[p + 2];
  }

  const steps = new Uint32Array(256);
  let total = 0;
  for (let i = 8; i < gray.length; i += 7, total++) steps[Math.abs(gray[i] - gray[i - 2])]++;
  let noise = 0;
  for (let sum = steps[0]; sum < total / 2; sum += steps[noise]) noise++;
  const contrast = Math.min(0.35, Math.max(0.17, 0.02 * noise));

  const tile = Math.round(16 * scale);
  const cols = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const paper = new Float32Array(cols * rows);
  const levels = new Uint32Array(256);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      levels.fill(0);
      let count = 0;
      for (let y = r * tile; y < Math.min(height, (r + 1) * tile); y += 2)
        for (let x = c * tile; x < Math.min(width, (c + 1) * tile); x += 2, count++) levels[gray[y * width + x]]++;
      let level = 255;
      for (let sum = levels[255]; sum < count * 0.3; sum += levels[level]) level--;
      paper[r * cols + c] = level;
    }

  const depth = new Uint8Array(width * height);
  const limit = new Float32Array(cols);
  for (let y = 0; y < height; y++) {
    const v = Math.min(rows - 1, Math.max(0, (y + 0.5) / tile - 0.5));
    const r = Math.min(rows - 1, Math.floor(v));
    const below = Math.min(rows - 1, r + 1);
    for (let c = 0; c < cols; c++) limit[c] = paper[r * cols + c] * (1 - v + r) + paper[below * cols + c] * (v - r);
    for (let x = 0; x < width; x++) {
      const u = Math.min(cols - 1, Math.max(0, (x + 0.5) / tile - 0.5));
      const c = u | 0;
      const right = c + 1 < cols ? c + 1 : c;
      const white = limit[c] + (limit[right] - limit[c]) * (u - c);
      const d = white - gray[y * width + x];
      if (d > white * contrast) depth[y * width + x] = d;
    }
  }

  const mask = new Uint8Array(width * height);
  const reach = Math.round(0.7 * scale);
  for (let y = reach; y < height - reach; y++)
    for (let x = reach; x < width - reach; x++) {
      const own = 2.2 * depth[y * width + x];
      if (!own) continue;
      let deepest = 0;
      for (let k = y - reach; k <= y + reach; k++) for (let i = k * width + x - reach; i <= k * width + x + reach; i++) if (depth[i] > deepest) deepest = depth[i];
      if (own > deepest) mask[y * width + x] = 1;
    }
  return mask;
}

function transpose(mask: Uint8Array, width: number, height: number) {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (mask[y * width + x]) out[x * height + y] = 1;
  return out;
}

function blobs(mask: Uint8Array, width: number, height: number, minRun: number, bridge: number): Blob[] {
  const starts: number[] = [];
  const ends: number[] = [];
  const ys: number[] = [];
  const parent: number[] = [];
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  let above = 0;
  for (let y = 0; y < height; y++) {
    const first = starts.length;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      const start = x;
      let end = x;
      for (; x < width && x - end <= bridge + 1; x++) if (mask[row + x]) end = x;
      x = end + 1;
      if (end - start + 1 < minRun) continue;
      const i = starts.length;
      starts.push(start);
      ends.push(end);
      ys.push(y);
      parent.push(i);
    }
    let a = above;
    for (let i = first; i < starts.length; i++) {
      while (a < first && ends[a] < starts[i] - 1) a++;
      for (let k = a; k < first && starts[k] <= ends[i] + 1; k++) parent[root(k)] = root(i);
    }
    above = first;
  }

  const found = new Map<number, Blob>();
  for (let i = 0; i < starts.length; i++) {
    const [a, b, y, r] = [starts[i], ends[i], ys[i], root(i)];
    let blob = found.get(r);
    if (!blob) found.set(r, (blob = { x1: a, y1: y, x2: b, y2: y, n: 0, sx: 0, sy: 0, sxx: 0, sxy: 0 }));
    const n = b - a + 1;
    const mid = (a + b) / 2;
    blob.x1 = Math.min(blob.x1, a);
    blob.x2 = Math.max(blob.x2, b);
    blob.y2 = y;
    blob.n += n;
    blob.sx += n * mid;
    blob.sy += n * y;
    blob.sxx += n * (mid * mid + (n * n - 1) / 12);
    blob.sxy += n * mid * y;
  }
  return [...found.values()];
}

const fit = (b: Pick<Blob, 'n' | 'sx' | 'sy' | 'sxx' | 'sxy'>) => {
  const slope = (b.n * b.sxy - b.sx * b.sy) / (b.n * b.sxx - b.sx * b.sx || 1);
  const tilt = Math.max(-0.06, Math.min(0.06, slope));
  return (x: number) => b.sy / b.n + tilt * (x - b.sx / b.n);
};

const through = (points: number[][]) => {
  const sum = { n: points.length, sx: 0, sy: 0, sxx: 0, sxy: 0 };
  for (const [x, y] of points) {
    sum.sx += x;
    sum.sy += y;
    sum.sxx += x * x;
    sum.sxy += x * y;
  }
  return fit(sum);
};

function straight(mask: Uint8Array, width: number, height: number, scale: number) {
  const pieces = blobs(mask, width, height, Math.round(3 * scale), 2)
    .filter((b) => b.n / (b.x2 - b.x1 + 1) < 3 * scale && b.y2 - b.y1 < 3 * scale + 0.06 * (b.x2 - b.x1))
    .sort((a, b) => a.x1 - b.x1);
  const lines: Blob[] = [];
  let open: Blob[] = [];
  for (const p of pieces) {
    open = open.filter((l) => l.x2 > p.x1 - 2 * scale);
    const y = fit(p)(p.x1);
    const line = open.find((l) => {
      const gap = p.x1 - l.x2;
      return gap > -4 * scale && p.x2 > l.x2 && Math.abs(fit(l)(p.x1) - y) < 0.7 * scale;
    });
    if (!line) {
      const fresh = { ...p };
      lines.push(fresh);
      open.push(fresh);
      continue;
    }
    line.x2 = p.x2;
    line.y1 = Math.min(line.y1, p.y1);
    line.y2 = Math.max(line.y2, p.y2);
    for (const k of ['n', 'sx', 'sy', 'sxx', 'sxy'] as const) line[k] += p[k];
  }

  return lines.flatMap((l) => {
    const length = l.x2 - l.x1 + 1;
    if (length < 8 * scale) return [];
    const at = fit(l);
    const thick = l.n / length;
    const reach = thick / 2 + 0.7 * scale;
    const trim = 1.5 * scale;
    const middle = length - 2 * trim;
    let ink = 0;
    let over = 0;
    let under = 0;
    for (let x = l.x1; x <= l.x2; x++) {
      const y = at(x);
      const dark = (row: number) => row >= 0 && row < height && mask[row * width + x] === 1;
      if (dark(Math.round(y)) || dark(Math.round(y - 1)) || dark(Math.round(y + 1))) ink++;
      if (x < l.x1 + trim || x > l.x2 - trim) continue;
      if (!dark(Math.round(y - reach))) over++;
      if (!dark(Math.round(y + reach))) under++;
    }
    const clean = Math.max(over, under) > 0.85 * middle && (length > 45 * scale || Math.min(over, under) > 0.7 * middle);
    return clean && ink > (length > 45 * scale ? 0.9 : 0.97) * length ? [{ x1: l.x1, y1: at(l.x1), x2: l.x2, y2: at(l.x2), thick }] : [];
  });
}

function erase(mask: Uint8Array, width: number, height: number, scale: number, lines: (Seg & { thick: number })[], upright: boolean) {
  for (const l of lines) {
    const [a, b, c, d] = upright ? [l.y1, l.y2, l.x1, l.x2] : [l.x1, l.x2, l.y1, l.y2];
    const reach = Math.ceil(l.thick / 2 + 0.5 * scale);
    for (let i = a; i <= b; i++) {
      const mid = Math.round(c + ((d - c) * (i - a)) / (b - a));
      for (let k = Math.max(0, mid - reach); k <= Math.min((upright ? width : height) - 1, mid + reach); k++)
        mask[upright ? i * width + k : k * width + i] = 0;
    }
  }
}

function hollow(mask: Uint8Array, width: number, b: Blob) {
  const w = b.x2 - b.x1 + 1;
  const h = b.y2 - b.y1 + 1;
  const size = Math.min(w, h);
  const depth = Math.ceil(1 + 0.1 * size);
  const dark = (x: number, y: number) => mask[(b.y1 + y) * width + b.x1 + x] === 1;
  const reach = Math.round(1 + 0.08 * size);
  const side = (length: number, pixel: (along: number, inward: number) => boolean) => {
    let hits = 0;
    for (let i = reach; i < length - reach; i++) for (let k = 0; k < depth; k++) if (pixel(i, k)) { hits++; break; }
    return hits >= 0.94 * (length - 2 * reach);
  };
  const corner = (pixel: (x: number, y: number) => boolean) => {
    for (let cut = 0; cut < 0.17 * size; cut++) for (let x = 0; x <= cut; x++) if (pixel(x, cut - x)) return true;
    return false;
  };
  const inset = Math.round(0.28 * size);
  let inner = 0;
  for (let y = inset; y < h - inset; y++) for (let x = inset; x < w - inset; x++) if (dark(x, y)) inner++;
  return (
    inner <= 0.04 * (w - 2 * inset) * (h - 2 * inset) &&
    side(w, dark) &&
    side(w, (i, k) => dark(i, h - 1 - k)) &&
    side(h, (i, k) => dark(k, i)) &&
    side(h, (i, k) => dark(w - 1 - k, i)) &&
    corner(dark) &&
    corner((x, y) => dark(w - 1 - x, y)) &&
    corner((x, y) => dark(x, h - 1 - y)) &&
    corner((x, y) => dark(w - 1 - x, h - 1 - y))
  );
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

function dotted(marks: Blob[], mask: Uint8Array, width: number, scale: number): Blob[][] {
  const sorted = [...marks].sort((a, b) => a.x1 - b.x1);
  const used = new Set<Blob>();
  const cy = (b: Blob) => (b.y1 + b.y2) / 2;
  const cx = (b: Blob) => (b.x1 + b.x2) / 2;
  const runs: Blob[][] = [];
  sorted.forEach((start, s) => {
    if (used.has(start)) return;
    const run = [start];
    let edge = start.x2;
    for (let i = s + 1; i < sorted.length; i++) {
      const last = run[run.length - 1];
      const next = sorted[i];
      const settled = run.length > 7;
      const reach = settled ? (2.6 * (last.x1 - run[run.length - 8].x1)) / 7 : 0;
      if (next.x1 - edge > Math.max(5 * scale, reach)) break;
      if (used.has(next) || next.x1 <= last.x2) continue;
      const lift = cy(last) - cy(next);
      if (next.x2 - next.x1 > 3 * scale && lift > 0.45 * scale && lift < 2.5 * scale && next.x1 - last.x2 < 2 * scale) edge = next.x2;
      const dx = cx(next) - cx(last);
      const y = settled ? through(run.slice(-12).map((b) => [cx(b), cy(b)]))(cx(next)) : cy(last);
      if (Math.abs(cy(next) - y) < 0.45 * scale + (settled ? 0 : 0.04 * dx)) {
        run.push(next);
        edge = next.x2;
      }
    }
    const pitch = (i: number) => run[i].x1 - run[i - 1].x1;
    const usual = median(run.slice(1).map((_, i) => pitch(i + 1))) ?? 0;
    while (run.length > 1 && pitch(1) > 1.35 * usual) run.shift();
    while (run.length > 1 && pitch(run.length - 1) > 1.35 * usual) run.pop();
    if (run.length < 6 || run[run.length - 1].x2 - run[0].x1 < 21 * scale) return;
    const even = run.filter((_, i) => i && pitch(i) > 0.6 * usual && pitch(i) < 1.6 * usual).length / (run.length - 1);
    const stems = run.filter((b) => {
      for (let y = b.y2 + 2; y <= b.y2 + 1.6 * (b.y2 - b.y1 + 1); y++) if (mask[y * width + Math.round(cx(b))]) return true;
      return false;
    }).length;
    if (even < 0.75 || stems > 0.6 * run.length) return;
    run.forEach((b) => used.add(b));
    runs.push(run);
  });
  return runs;
}

export function readScan(image: { data: Uint8ClampedArray; width: number; height: number }, scale: number): { dots: Seg[]; segs: Seg[]; squares: Box[]; glyphs: Glyph[] } {
  const { width, height } = image;
  const mask = binarize(image, scale);

  const flat = straight(mask, width, height, scale);
  const upright = straight(transpose(mask, width, height), height, width, scale).map((l) => ({ x1: l.y1, y1: l.x1, x2: l.y2, y2: l.x2, thick: l.thick }));
  const long = (l: Seg) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1) > 20 * scale;
  const near = 2 * scale;
  const close = (a: number, b: number) => Math.abs(a - b) < near;
  const within = (v: number, a: number, b: number) => v > a - near && v < b + near;
  const longH = flat.filter(long);
  const longV = upright.filter(long);
  const yAt = (h: Seg, x: number) => h.y1 + ((h.y2 - h.y1) * (x - h.x1)) / (h.x2 - h.x1);
  const xAt = (v: Seg, y: number) => v.x1 + ((v.x2 - v.x1) * (y - v.y1)) / (v.y2 - v.y1);
  const hs = flat.filter((h) => long(h) || ([[h.x1, h.y1], [h.x2, h.y2]].every(([x, y]) => longV.some((v) => within(y, v.y1, v.y2) && close(xAt(v, y), x)))));
  const vs = upright.filter((v) => long(v) || ([[v.x1, v.y1], [v.x2, v.y2]].every(([x, y]) => longH.some((h) => within(x, h.x1, h.x2) && close(yAt(h, x), y)))));
  erase(mask, width, height, scale, hs, false);
  erase(mask, width, height, scale, vs, true);

  const squares: Box[] = [];
  const marks: Blob[] = [];
  const letters: Blob[] = [];
  for (const b of blobs(mask, width, height, 1, 0)) {
    const w = (b.x2 - b.x1 + 1) / scale;
    const h = (b.y2 - b.y1 + 1) / scale;
    if (b.n < 4) continue;
    if (Math.min(w, h) > 3.8 && Math.max(w, h) < 19 && Math.abs(w - h) < 0.5 + 0.03 * w && hollow(mask, width, b)) squares.push({ x: b.x1 / scale, y: b.y1 / scale, w, h });
    else if (h < 2.4 && w < 12) marks.push(b);
    else letters.push(b);
  }

  const all = dotted(marks, mask, width, scale);
  const runs = all.filter((a) => {
    const [from, to, y] = [a[0].x1, a[a.length - 1].x2, a[0].y2];
    return all.filter((b) => b[0].x1 < to && b[b.length - 1].x2 > from && Math.abs(b[0].y2 - y) < 5 * scale).length < 3;
  });
  const dots = runs.map((run) => {
    const at = through(run.map((b) => [(b.x1 + b.x2) / 2, b.y2 + 1]));
    const [a, b] = [run[0].x1, run[run.length - 1].x2 + 1];
    return { x1: a / scale, y1: at(a) / scale, x2: b / scale, y2: at(b) / scale };
  });

  const glyphs = letters
    .filter((b) => b.y2 - b.y1 < 60 * scale)
    .map((b) => ({ ch: '\ufffd', x: b.x1 / scale, y: (b.y2 + 1) / scale, w: (b.x2 - b.x1 + 1) / scale, size: (b.y2 - b.y1 + 1) / scale }));
  const segs = [...hs, ...vs].map((l) => ({ x1: (l.x1 + 0.5) / scale, y1: (l.y1 + 0.5) / scale, x2: (l.x2 + 0.5) / scale, y2: (l.y2 + 0.5) / scale }));
  return { dots, segs, squares, glyphs };
}
