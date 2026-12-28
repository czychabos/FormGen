import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detect } from './detect';
import { readPage } from './read';
import { readScan } from './scan';
import { withOrders, type Form, type PageContent } from './types';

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

async function readContent(doc: Doc, number: number): Promise<PageContent> {
  const content = await readPage(await doc.getPage(number), pdfjs.OPS);
  if (!content.scan) return content;
  const canvas = await drawPage(doc, number, SCAN_SCALE);
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const { dots, segs, squares, glyphs } = readScan(image, SCAN_SCALE);
  return { ...content, dots, segs: [...content.segs, ...segs], squares: [...content.squares, ...squares], glyphs: content.glyphs.length ? content.glyphs : glyphs };
}

export async function createForm(doc: Doc, name: string): Promise<Form> {
  const contents: PageContent[] = [];
  for (let n = 1; n <= doc.numPages; n++) contents.push(await readContent(doc, n));
  return withOrders({ id: crypto.randomUUID(), name, pages: contents.map(({ w, h }) => ({ w, h })), fields: detect(contents), values: { date: today(), signature: false } });
}

export const today = () => new Date().toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
