export type Signature = { bytes: Uint8Array; url: string; ratio: number };

export async function loadSignature(bytes: Uint8Array): Promise<Signature> {
  const blob = new Blob([bytes.slice()], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob);
  return { bytes, url: URL.createObjectURL(blob), ratio: bitmap.width / bitmap.height };
}

export async function cleanSignature(bytes: Uint8Array): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()]));
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = image;

  const levels = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 127) levels[Math.min(data[i], data[i + 1], data[i + 2])]++;
  const count = levels.reduce((a, b) => a + b, 0);
  let paper = 255;
  for (let sum = levels[255]; sum < count * 0.5 && paper > 0; sum += levels[paper]) paper--;
  const opaque = count > 0.9 * width * height;

  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (opaque) {
        const ink = (paper - Math.min(data[i], data[i + 1], data[i + 2])) / paper;
        data[i + 3] = 255 * Math.min(1, Math.max(0, (ink - 0.15) / 0.25));
      }
      if (data[i + 3] > 60) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  if (right <= left || bottom <= top) throw new Error('Na obrazie nie widać podpisu.');

  ctx.putImageData(image, 0, 0);
  const cut = document.createElement('canvas');
  cut.width = right - left + 1;
  cut.height = bottom - top + 1;
  cut.getContext('2d')!.drawImage(canvas, -left, -top);
  const png = await new Promise<Blob>((done) => cut.toBlob((b) => done(b!), 'image/png'));
  return new Uint8Array(await png.arrayBuffer());
}
