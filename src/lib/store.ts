import { BaseDirectory, exists, mkdir, readDir, readFile, readTextFile, remove, rename, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { withOrders, type Form } from './types';

const base = { baseDir: BaseDirectory.AppData };
const inside = { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData };
const folder = (id: string) => `forms/${id}`;

export async function listForms(): Promise<Form[]> {
  if (!(await exists('forms', base))) return [];
  const entries = await readDir('forms', base);
  const forms = await Promise.all(entries.map(async (e) => withOrders(JSON.parse(await readTextFile(`${folder(e.name)}/form.json`, base)))));
  return forms.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

let writing = Promise.resolve();

export function saveForm(form: Form): Promise<void> {
  const text = JSON.stringify(form);
  writing = writing
    .catch(() => {})
    .then(async () => {
      await writeTextFile(`${folder(form.id)}/form.tmp`, text, base);
      await rename(`${folder(form.id)}/form.tmp`, `${folder(form.id)}/form.json`, inside);
    });
  return writing;
}

export async function addForm(form: Form, template: Uint8Array): Promise<void> {
  await mkdir(folder(form.id), { ...base, recursive: true });
  await writeFile(`${folder(form.id)}/template.pdf`, template, base);
  await saveForm(form);
}

export const readTemplate = (id: string): Promise<Uint8Array> => readFile(`${folder(id)}/template.pdf`, base);
export const deleteForm = (id: string): Promise<void> => remove(folder(id), { ...base, recursive: true });

export const readSignature = async (): Promise<Uint8Array | null> => ((await exists('signature.png', base)) ? readFile('signature.png', base) : null);
export async function saveSignature(png: Uint8Array): Promise<void> {
  await mkdir('', { ...base, recursive: true });
  await writeFile('signature.png', png, base);
}
