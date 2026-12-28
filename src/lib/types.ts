export type Kind = 'text' | 'multi' | 'date' | 'check' | 'strike' | 'sign' | 'dateSign';
export type Section = 'order' | 'company' | 'extra' | 'hidden';
export type Box = { x: number; y: number; w: number; h: number };
export type Choice = Box & { label: string };
export type Field = Box & {
  id: string;
  page: number;
  name: string;
  kind: Kind;
  section: Section;
  key: string;
  required: boolean;
  inName: boolean;
  keep?: boolean;
  choices?: [Choice, Choice];
  comb?: number;
  unsure?: 'new' | 'check';
};
export type Values = Record<string, string | boolean>;
export type Order = { id: string; values: Values; changed?: number };
export type Form = { id: string; name: string; pages: { w: number; h: number }[]; fields: Field[]; values: Values; last: Values; orders: Order[] };

export type Glyph = { ch: string; x: number; y: number; w: number; size: number };
export type Seg = { x1: number; y1: number; x2: number; y2: number };
export type PageContent = {
  w: number;
  h: number;
  scan: boolean;
  glyphs: Glyph[];
  typed: Glyph[];
  segs: Seg[];
  squares: Box[];
  dots: Seg[];
  images: Box[];
  widgets: (Box & { name: string; kind: Kind })[];
};

export const remembered = (form: Form, key: string) => form.fields.some((f) => f.key === key && (f.keep ?? f.section === 'company'));

const filled = (form: Form, values: Values) => form.fields.filter((f) => f.key !== 'date' && !remembered(form, f.key) && values[f.key]);

export const freshValues = (form: Form, date: string): Values => ({
  ...Object.fromEntries(Object.entries(form.last).filter(([key]) => remembered(form, key))),
  signature: form.last.signature ?? false,
  date,
});

export function keepOrder(form: Form, id: string, before: Values): void {
  const changes = Object.entries(form.values).filter(([key, value]) => value !== before[key]);
  if (!changes.length) return;
  Object.assign(form.last, Object.fromEntries(changes));
  const others = form.orders.filter((o) => o.id !== id);
  form.orders = filled(form, form.values).length ? [{ id, values: { ...form.values }, changed: Date.now() }, ...others] : others;
}

export function orderName(form: Form, values: Values): string {
  const entered = filled(form, values);
  const named = entered.filter((f, i) => f.inName && f.section !== 'hidden' && entered.findIndex((o) => o.key === f.key) === i);
  if (named.length) return named.map((f) => values[f.key]).join(', ');
  const [first] = entered;
  if (!first) return 'Zlecenie bez nazwy';
  const value = values[first.key];
  return first.kind === 'strike' || typeof value !== 'string' ? first.name || 'Pole bez nazwy' : value;
}

export function withOrders(form: Omit<Form, 'last' | 'orders'> & Partial<Form>): Form {
  const full: Form = { last: { ...form.values }, orders: [], ...form };
  if (!form.orders && filled(full, form.values).length) full.orders = [{ id: crypto.randomUUID(), values: { ...form.values } }];
  return full;
}
