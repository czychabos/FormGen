import { createWorker, type Worker } from 'tesseract.js';
import type { Box, Glyph, Seg } from './types';

export const startReader = (): Promise<Worker> =>
  createWorker('pol', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr/tesseract-core-simd-lstm.wasm.js', langPath: '/ocr', workerBlobURL: false, cacheMethod: 'none' });

export async function readText(reader: Worker, canvas: HTMLCanvasElement, scale: number, drawn: { segs: Seg[]; dots: Seg[]; squares: Box[] }): Promise<Glyph[]> {
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  const wipe = (lines: Seg[], width: number, lift: number) => {
    ctx.lineWidth = width * scale;
    for (const l of lines) {
      ctx.beginPath();
      ctx.moveTo(l.x1 * scale, (l.y1 - lift) * scale);
      ctx.lineTo(l.x2 * scale, (l.y2 - lift) * scale);
      ctx.stroke();
    }
  };
  wipe(drawn.segs, 2, 0);
  wipe(drawn.dots, 2.4, 0.9);
  for (const b of drawn.squares) ctx.fillRect((b.x - 1) * scale, (b.y - 1) * scale, (b.w + 2) * scale, (b.h + 2) * scale);
  const { data } = await reader.recognize(canvas, {}, { blocks: true });
  const lines = data.blocks!.flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  return lines.flatMap((line) => {
    const { x0, y0, x1, y1 } = line.baseline;
    const size = (line.rowAttributes.rowHeight * 0.85) / scale;
    return line.words
      .filter((w) => w.confidence > 30)
      .flatMap(({ text, bbox }) => {
        const chars = [...text];
        const w = (bbox.x1 - bbox.x0) / (chars.length + 0.3);
        const y = y0 + ((y1 - y0) * (bbox.x0 - x0)) / (x1 - x0);
        return chars.map((ch, i) => ({ ch, x: (bbox.x0 + i * w) / scale, y: y / scale, w: w / scale, size }));
      });
  });
}
