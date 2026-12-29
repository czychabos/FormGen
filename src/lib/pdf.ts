import * as pdfjs from 'pdfjs-dist';
import type { Worker } from 'tesseract.js';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detect } from './detect';
import { readText, startReader } from './ocr';
import { readPage } from './read';
import { readScan } from './scan';
import { withOrders, type Form, type Glyph, type PageContent } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const SCAN_SCALE = 3;

export type Doc = pdfjs.PDFDocumentProxy;

export const openPdf = (bytes: Uint8Array): Promise<Doc> =>
  pdfjs.getDocument({ data: bytes.slice(), cMapUrl: '/pdfjs/cmaps/', standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/' }).promise;

export async function drawPage(doc: Doc, number: number, scale: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(number);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

async function readContent(doc: Doc, number: number, reader?: () => Promise<Worker>): Promise<PageContent> {
  const content = await readPage(await doc.getPage(number), pdfjs.OPS);
  if (!content.scan && content.glyphs.length > 20) return content;
  const canvas = await drawPage(doc, number, SCAN_SCALE);
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const { dots, segs, squares, glyphs } = readScan(image, SCAN_SCALE);
  const uncovered = (letters: Glyph[], by: Glyph[]) => letters.filter((g) => !by.some((o) => g.x < o.x + o.w && o.x < g.x + g.w && g.y - g.size < o.y && o.y - o.size < g.y));
  const found = { ...content, dots, segs: [...content.segs, ...segs], squares: [...content.squares, ...squares] };
  const missed = uncovered(glyphs, content.glyphs);
  if (missed.length < 0.2 * glyphs.length) return { ...found, glyphs: [...content.glyphs, ...missed] };
  const text = reader ? uncovered(await readText(await reader(), canvas, SCAN_SCALE, { dots, segs, squares }), content.glyphs) : [];
  return { ...found, typed: content.glyphs, glyphs: [...text, ...uncovered(missed, text)] };
}

export async function readPages(doc: Doc, withText: boolean): Promise<PageContent[]> {
  const readers: Promise<Worker>[] = [];
  const pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => readContent(doc, i + 1, withText ? () => (readers[i % 4] ??= startReader()) : undefined)));
  for (const reader of readers) (await reader)?.terminate();
  return pages;
}

export const createForm = (pages: PageContent[], name: string): Form =>
  withOrders({ id: crypto.randomUUID(), name, pages: pages.map(({ w, h }) => ({ w, h })), fields: detect(pages), values: { date: today(), signature: false } });

export const today = () => new Date().toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
