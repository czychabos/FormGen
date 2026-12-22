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
};
export type Values = Record<string, string | boolean>;
export type Form = { id: string; name: string; pages: { w: number; h: number }[]; fields: Field[]; values: Values };

export type Glyph = { ch: string; x: number; y: number; w: number; size: number };
export type Seg = { x1: number; y1: number; x2: number; y2: number };
export type PageContent = {
  w: number;
  h: number;
  scan: boolean;
  glyphs: Glyph[];
  segs: Seg[];
  squares: Box[];
  dots: Seg[];
  images: Box[];
  widgets: (Box & { name: string; kind: Kind })[];
};

export const remembered = (form: Form, key: string) => form.fields.some((f) => f.key === key && (f.keep ?? f.section === 'company'));
