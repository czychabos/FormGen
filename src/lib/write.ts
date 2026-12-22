import { PDFDocument, degrees, rgb } from '@cantoo/pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { layout } from './layout';
import type { Form } from './types';

export async function writePdf(form: Form, template: Uint8Array, fontBytes: Uint8Array, signature: Uint8Array | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(template);
  pdf.registerFontkit(fontkit);
  const fillable = pdf.getForm();
  if (fillable.getFields().length) fillable.flatten();
  const font = await pdf.embedFont(fontBytes);
  const image = signature && form.values.signature ? await pdf.embedPng(signature) : null;
  const ratio = image ? image.width / image.height : 0;
  const color = rgb(0.05, 0.05, 0.05);

  pdf.getPages().forEach((page, i) => {
    const { x: left, y: bottom, width, height } = page.getCropBox();
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const rotate = degrees(angle);
    const place = (x: number, y: number) => {
      if (angle === 90) return { x: left + y, y: bottom + x };
      if (angle === 180) return { x: left + width - x, y: bottom + y };
      if (angle === 270) return { x: left + width - y, y: bottom + height - x };
      return { x: left + x, y: bottom + height - y };
    };
    for (const field of form.fields) {
      if (field.page !== i + 1 || field.section === 'hidden') continue;
      for (const m of layout(field, form.values, ratio, (s, size) => font.widthOfTextAtSize(s, size)).marks) {
        if (m.type === 'text') page.drawText(m.text, { ...place(m.x, m.y), size: m.size, font, color, rotate });
        if (m.type === 'line') page.drawLine({ start: place(m.x1, m.y1), end: place(m.x2, m.y2), thickness: 1.1, color });
        if (m.type === 'image' && image) page.drawImage(image, { ...place(m.x, m.y + m.h), width: m.w, height: m.h, rotate });
      }
    }
  });
  return pdf.save();
}
