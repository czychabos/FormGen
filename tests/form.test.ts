import { readFileSync } from 'node:fs';
import { PDFDocument, degrees, rgb } from '@cantoo/pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { detect } from '../src/lib/detect';
import { carry } from '../src/lib/match';
import { readPage } from '../src/lib/read';
import { freshValues, keepOrder, orderName, withOrders, type Form } from '../src/lib/types';
import { writePdf } from '../src/lib/write';

const font = new Uint8Array(readFileSync('src/assets/LiberationSans-Regular.ttf'));

async function blankForm(angle = 0, added = false): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const sans = await pdf.embedFont(font);
  const page = pdf.addPage([595, 842]);
  const write = (text: string, y: number, size = 10) => page.drawText(text, { x: 60, y, size, font: sans });
  write(`Adres obiektu: ${'.'.repeat(90)}`, 700);
  write(`NIP ${'.'.repeat(60)}`, 670);
  if (added) write(`Numer zamówienia: ${'.'.repeat(60)}`, 655);
  write('Usługa bezpłatna: tak / nie', 640);
  page.drawRectangle({ x: 60, y: 608, width: 10, height: 10, borderWidth: 1, borderColor: rgb(0, 0, 0) });
  page.drawText('Pełnomocnictwo', { x: 76, y: 609, size: 10, font: sans });
  write('.'.repeat(90), 560);
  write('(data, podpis Zleceniodawcy)', 548, 7);
  write('.'.repeat(90), 520);
  write('(data, podpis Zleceniobiorcy)', 508, 7);
  page.setRotation(degrees(angle));
  return pdf.save();
}

async function read(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  return readPage(await doc.getPage(1), pdfjs.OPS);
}

const form = (fields: Form['fields'], values: Form['values']): Form => withOrders({ id: 'f', name: 'Test', pages: [{ w: 595, h: 842 }], fields, values });

test('finds the fields and leaves the other party signature alone', async () => {
  const fields = detect([await read(await blankForm())]);
  expect(fields.map((f) => [f.name, f.kind, f.section])).toEqual([
    ['Adres obiektu', 'text', 'order'],
    ['NIP', 'text', 'company'],
    ['Usługa bezpłatna', 'strike', 'order'],
    ['Pełnomocnictwo', 'check', 'order'],
    ['Data, podpis Zleceniodawcy', 'dateSign', 'order'],
    ['Data, podpis Zleceniobiorcy', 'dateSign', 'hidden'],
  ]);
});

test('still finds the fields when values are written over them and one fillable field is added', async () => {
  const blank = await blankForm();
  const fields = detect([await read(blank)]);
  const values = Object.fromEntries(fields.map((f) => [f.key, f.kind === 'strike' ? 'a' : f.kind === 'check' ? true : '28.12.2026']));
  const pdf = await PDFDocument.load(await writePdf(form(fields, values), blank, font, null));
  pdf.getForm().createTextField('Text1').addToPage(pdf.getPage(0), { x: 300, y: 740, width: 120, height: 14 });
  const again = detect([await read(await pdf.save())]);
  expect(again.map((f) => f.name)).toEqual(['Text1', ...fields.map((f) => f.name)]);
});

test('carries corrected fields over to a changed version and shows what is new and gone', async () => {
  const known = await read(await blankForm());
  const fields = detect([known]).map((f) => ({ ...f, name: `Mój ${f.name}` }));
  const extra = { ...fields[0], id: 'gone', name: 'Usunięte', y: 300 };
  const changed = await read(await blankForm(0, true));
  const { fields: next, lost, share } = carry([known], [...fields, extra], [changed], detect([changed]));
  expect(share).toBeGreaterThan(0.5);
  expect(next.filter((f) => !f.unsure).map((f) => f.name)).toEqual(fields.map((f) => f.name));
  expect(next.filter((f) => f.unsure).map((f) => [f.name, f.unsure])).toEqual([['Numer zamówienia', 'new']]);
  expect(lost.map((f) => f.name)).toEqual(['Usunięte']);
});

test.each([0, 90, 180, 270])('writes values inside their fields on a page rotated by %i degrees', async (angle) => {
  const blank = await blankForm();
  const [address, , , , mine] = detect([await read(blank)]);
  const place = angle % 180 ? { ...address, x: 100, y: 200, w: 250 } : address;
  const saved = await writePdf(form([place, { ...mine, section: 'hidden' }], { [place.key]: 'Żółć', date: '22.12.2026' }), await blankForm(angle), font, null);
  const { glyphs } = await read(saved);
  const written = glyphs.filter((g) => 'Żółć'.includes(g.ch) && g.x >= place.x && g.x < place.x + 40 && g.y > place.y && g.y < place.y + place.h);
  expect(written.map((g) => g.ch).join('')).toBe('Żółć');
  expect(glyphs.some((g) => g.ch === '2')).toBe(false);
});

test('keeps unfinished orders apart and starts new ones with only the remembered fields', async () => {
  const fields = detect([await read(await blankForm())]);
  const [address, nip] = fields.map((f) => f.key);
  const f = form(fields, { [address]: 'Stary adres', [nip]: '111' });
  expect(f.orders.map((o) => o.values[address])).toEqual(['Stary adres']);

  const enter = (id: string, change: Form['values']) => {
    const before = f.values;
    f.values = { ...before, ...change };
    keepOrder(f, id, before);
  };
  f.values = freshValues(f, '22.12.2026');
  expect(f.values).toEqual({ [nip]: '111', signature: false, date: '22.12.2026' });
  enter('new', { [nip]: '222' });
  expect(f.orders).toHaveLength(1);
  enter('new', { [address]: 'Nowy adres' });
  expect(f.orders.map((o) => [o.values[address], o.values[nip]])).toEqual([['Nowy adres', '222'], ['Stary adres', '111']]);

  const old = f.orders[1];
  f.values = { ...old.values };
  enter(old.id, { [address]: 'Poprawiony adres' });
  expect(f.orders.map((o) => o.values[address])).toEqual(['Poprawiony adres', 'Nowy adres']);
  expect(freshValues(f, '23.12.2026')[nip]).toBe('222');

  expect(orderName(f, f.orders[0].values)).toBe('Poprawiony adres');
  f.fields = f.fields.filter((o) => o.key !== address);
  expect(orderName(f, f.orders[0].values)).toBe('Zlecenie bez nazwy');
});
