import type { PDFPageProxy } from 'pdfjs-dist';
import type { Box, Glyph, Kind, PageContent, Seg } from './types';

type M = number[];
type Ops = Record<string, number>;
type PdfGlyph = { unicode: string; width: number; isSpace: boolean };

const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const at = (m: M, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

const bounds = (points: number[][]): Box => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

const edges = ({ x, y, w, h }: Box): Seg[] => [
  { x1: x, y1: y, x2: x + w, y2: y },
  { x1: x, y1: y + h, x2: x + w, y2: y + h },
  { x1: x, y1: y, x2: x, y2: y + h },
  { x1: x + w, y1: y, x2: x + w, y2: y + h },
];

const light = (color: string) => {
  const n = parseInt(color.slice(1), 16);
  return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255);
};

function subpaths(data: ArrayLike<number>) {
  const paths: { points: number[][]; curves: number; closed: boolean }[] = [];
  for (let i = 0; i < data.length; ) {
    const op = data[i++];
    if (op === 0) paths.push({ points: [[data[i], data[i + 1]]], curves: 0, closed: false });
    const path = paths[paths.length - 1];
    if (op === 1) path.points.push([data[i], data[i + 1]]);
    if (op === 2) path.points.push([data[i + 4], data[i + 5]]);
    if (op === 3) path.points.push([data[i + 2], data[i + 3]]);
    if (op === 2 || op === 3) path.curves++;
    if (op === 4) path.closed = true;
    i += [2, 2, 6, 4, 0][op];
  }
  return paths;
}

export async function readPage(page: PDFPageProxy, OPS: Ops): Promise<PageContent> {
  const view = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: 0 });
  const glyphs: Glyph[] = [];
  const segs: Seg[] = [];
  const squares: Box[] = [];
  const images: Box[] = [];
  const painted: { box: Box; tone: number }[] = [];
  const standsOut = (box: Box, tone: number) => {
    const x = box.x + box.w / 2;
    const y = box.y + box.h / 2;
    const under = painted.findLast(({ box: b }) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
    painted.push({ box, tone });
    return tone > 190 && Math.abs(tone - (under?.tone ?? 255)) > 4;
  };

  let state = { ctm: view.transform as M, size: 0, unit: 0.001, char: 0, word: 0, scale: 1, rise: 0, leading: 0, fill: '#000000' };
  const stack: (typeof state)[] = [];
  let tm: M = [1, 0, 0, 1, 0, 0];
  let line: M = tm;
  const strokes = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
  const fills = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
  const unit = [[0, 0], [1, 0], [0, 1], [1, 1]];

  const move = (x: number, y: number) => {
    line = mul(line, [1, 0, 0, 1, x, y]);
    tm = line;
  };

  const showText = (items: (PdfGlyph | number)[]) => {
    for (const item of items) {
      if (typeof item === 'number') {
        tm = mul(tm, [1, 0, 0, 1, (-item / 1000) * state.size * state.scale, 0]);
        continue;
      }
      if (!item) continue;
      const advance = (item.width * state.unit * state.size + state.char + (item.isSpace ? state.word : 0)) * state.scale;
      const m = mul(state.ctm, tm);
      const [x, y] = at(m, 0, state.rise);
      const [x2] = at(m, item.width * state.unit * state.size * state.scale, state.rise);
      const upright = Math.abs(m[1]) < 0.05 * Math.abs(m[0]) && m[0] > 0;
      const chars = [...(item.unicode || '')];
      if (upright) {
        const w = (x2 - x) / Math.max(chars.length, 1);
        chars.forEach((ch, i) => glyphs.push({ ch, x: x + i * w, y, w, size: Math.abs(state.size) * Math.hypot(m[2], m[3]) }));
      }
      tm = mul(tm, [1, 0, 0, 1, advance, 0]);
    }
  };

  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    if (fn === OPS.save) stack.push({ ...state });
    else if (fn === OPS.restore) state = stack.pop() ?? state;
    else if (fn === OPS.transform) state.ctm = mul(state.ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push({ ...state });
      if (args[0]) state.ctm = mul(state.ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === OPS.setFont) {
      const font = page.commonObjs.has(args[0]) && page.commonObjs.get(args[0]);
      state.unit = font?.isType3Font ? font.fontMatrix[0] : 0.001;
      state.size = args[1];
    }
    else if (fn === OPS.setCharSpacing) state.char = args[0];
    else if (fn === OPS.setWordSpacing) state.word = args[0];
    else if (fn === OPS.setHScale) state.scale = args[0] / 100;
    else if (fn === OPS.setTextRise) state.rise = args[0];
    else if (fn === OPS.setLeading) state.leading = args[0];
    else if (fn === OPS.setFillRGBColor) state.fill = args[0];
    else if (fn === OPS.beginText) tm = line = [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.setTextMatrix) tm = line = Array.from((args[0].length ? args[0] : args) as M);
    else if (fn === OPS.moveText) move(args[0], args[1]);
    else if (fn === OPS.setLeadingMoveText) {
      state.leading = -args[1];
      move(args[0], args[1]);
    } else if (fn === OPS.nextLine) move(0, -state.leading);
    else if (fn === OPS.showText) showText(args[0]);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject)
      images.push(bounds(unit.map(([x, y]) => at(state.ctm, x, y))));
    else if (fn === OPS.constructPath && args[1]?.[0]) {
      const [op, [data]] = args;
      const stroke = strokes.includes(op);
      const fill = fills.includes(op);
      if (!stroke && !fill) return;
      for (const path of subpaths(data)) {
        const points = path.points.map(([x, y]) => at(state.ctm, x, y));
        const box = bounds(points);
        const tone = light(state.fill);
        const thin = Math.min(box.w, box.h) < 2.5;
        if (path.curves && !thin) {
          const straight = points.reduce((sum, [x, y], k) => {
            if (!k) return 0;
            const [dx, dy] = [Math.abs(x - points[k - 1][0]), Math.abs(y - points[k - 1][1])];
            return Math.min(dx, dy) < 0.05 ? sum + dx + dy : sum;
          }, 0);
          const round = box.w > 5 && box.w < 17 && Math.abs(box.w - box.h) < 1;
          if (straight > 0.7 * 2 * (box.w + box.h) && (stroke || standsOut(box, tone))) segs.push(...edges(box));
          else if (round && stroke) squares.push(box);
        } else if (stroke) {
          const all = path.closed ? [...points, points[0]] : points;
          for (let k = 1; k < all.length; k++) segs.push({ x1: all[k - 1][0], y1: all[k - 1][1], x2: all[k][0], y2: all[k][1] });
        } else if (thin) {
          const x = box.x + box.w / 2;
          const y = box.y + box.h / 2;
          if (box.w < 2.5 && box.h < 2.5) segs.push({ x1: box.x, y1: y, x2: box.x + box.w, y2: y });
          segs.push(box.w >= box.h ? { x1: box.x, y1: y, x2: box.x + box.w, y2: y } : { x1: x, y1: box.y, x2: x, y2: box.y + box.h });
        } else if (standsOut(box, tone)) segs.push(...edges(box));
      }
    }
  });

  const annotations = await page.getAnnotations();
  const widgets = annotations
    .filter((a) => a.subtype === 'Widget' && !a.pushButton && !a.readOnly)
    .map((a) => {
      const [x1, y1, x2, y2] = a.rect;
      const box = bounds([at(view.transform, x1, y1), at(view.transform, x2, y2)]);
      const kind: Kind = a.checkBox || a.radioButton ? 'check' : a.fieldType === 'Sig' ? 'sign' : a.multiLine ? 'multi' : 'text';
      return { ...box, name: a.alternativeText || a.fieldName || '', kind };
    });

  const scan = images.some((b) => b.w * b.h > 0.5 * view.width * view.height);
  return { w: view.width, h: view.height, scan, glyphs, typed: [], segs, squares, dots: [], images, widgets };
}
