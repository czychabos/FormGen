<script lang="ts">
  import { ask } from '@tauri-apps/plugin-dialog';
  import Page from './Page.svelte';
  import type { Doc } from './lib/pdf';
  import { remembered, type Box, type Field, type Form, type Kind, type Section } from './lib/types';

  let { form, doc, lost, ondelete }: { form: Form; doc: Doc; lost: string[]; ondelete: () => void } = $props();

  let page = $state(1);
  let selectedId = $state('');
  let drawing = $state(false);
  let draft = $state<Box | null>(null);
  let grab: { x: number; y: number; box: Box; resize: boolean } | null = null;

  const selected = $derived(form.fields.find((f) => f.id === selectedId));
  const doubtful = $derived(form.fields.filter((f) => (!f.name || f.unsure) && f.section !== 'hidden'));
  const dated = (kind: Kind) => kind === 'date' || kind === 'dateSign';
  const linkable = $derived(
    form.fields.filter((f) => f.id !== selectedId && f.key === f.id && f.name && f.kind === selected?.kind && ['text', 'multi'].includes(f.kind)),
  );
  const kinds: [Kind, string][] = [
    ['text', 'Tekst'],
    ['multi', 'Tekst, kilka wierszy'],
    ['date', 'Data'],
    ['dateSign', 'Data i podpis'],
    ['sign', 'Podpis'],
    ['check', 'Pole wyboru'],
  ];
  const sections: [Section, string][] = [
    ['order', 'W każdym zleceniu'],
    ['company', 'Dane firmy'],
    ['extra', 'Rzadko używane'],
    ['hidden', 'Nie pokazuj, wypełnia ktoś inny'],
  ];

  const select = (f: Field) => {
    page = f.page;
    selectedId = f.id;
  };
  const setKind = (f: Field, kind: Kind) => {
    if (dated(f.kind) !== dated(kind)) f.key = dated(kind) ? 'date' : f.id;
    f.kind = kind;
  };
  const setKeep = (f: Field, keep: boolean) => {
    for (const o of form.fields) if (o.key === f.key) o.keep = keep;
  };
  const remove = async (f: Field) => {
    const shared = f.key === 'date' || form.fields.some((o) => o.id !== f.id && o.key === f.key);
    const count = shared ? 0 : form.orders.filter((o) => o.values[f.key]).length;
    const where = count === 1 ? 'niedokończonym zleceniu' : 'niedokończonych zleceniach';
    if (count && !(await ask(`Pole „${f.name || 'Pole bez nazwy'}” jest wypełnione w ${count} ${where}. Usunąć je razem z tymi danymi?`, { title: 'Usuń pole', kind: 'warning', okLabel: 'Usuń', cancelLabel: 'Anuluj' }))) return;
    const heir = form.fields.find((o) => o.id !== f.id && o.key === f.id);
    if (heir) {
      for (const o of form.fields) if (o.key === f.id) o.key = heir.id;
      for (const values of [form.values, form.last, ...form.orders.map((o) => o.values)]) values[heir.id] = values[f.id] ?? '';
    }
    form.fields = form.fields.filter((o) => o.id !== f.id);
    selectedId = '';
  };
  const sort = () => form.fields.sort((a, b) => a.page - b.page || (Math.abs(a.y + a.h - b.y - b.h) < 4 ? a.x - b.x : a.y + a.h - b.y - b.h));

  const point = (e: PointerEvent) => {
    const svg = (e.currentTarget as SVGElement).ownerSVGElement ?? (e.currentTarget as SVGSVGElement);
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  };
  const startDraft = (e: PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const { x, y } = point(e);
    draft = { x, y, w: 0, h: 0 };
    grab = { x, y, box: draft, resize: false };
  };
  const moveDraft = (e: PointerEvent) => {
    if (!grab) return;
    const { x, y } = point(e);
    draft = { x: Math.min(x, grab.x), y: Math.min(y, grab.y), w: Math.abs(x - grab.x), h: Math.abs(y - grab.y) };
  };
  const endDraft = () => {
    grab = null;
    if (draft && draft.w > 6 && draft.h > 5) {
      const id = crypto.randomUUID();
      const kind: Kind = draft.w < 18 && draft.h < 18 ? 'check' : draft.h > 28 ? 'multi' : 'text';
      form.fields.push({ ...draft, id, page, name: '', kind, section: 'order', key: id, required: false, inName: false });
      sort();
      selectedId = id;
      drawing = false;
    }
    draft = null;
  };

  const startMove = (e: PointerEvent, f: Field, resize: boolean) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    selectedId = f.id;
    const { x, y } = point(e);
    grab = { x, y, box: { x: f.x, y: f.y, w: f.w, h: f.h }, resize };
  };
  const move = (e: PointerEvent, f: Field) => {
    if (!grab) return;
    const { x, y } = point(e);
    const [dx, dy] = [x - grab.x, y - grab.y];
    if (Math.hypot(dx, dy) < 1.5) return;
    if (grab.resize) {
      f.w = Math.max(6, grab.box.w + dx);
      f.h = Math.max(6, grab.box.h + dy);
    } else shift(f, grab.box.x + dx - f.x, grab.box.y + dy - f.y);
  };
  const shift = (f: Field, dx: number, dy: number) => {
    f.x += dx;
    f.y += dy;
    for (const c of f.choices ?? []) {
      c.x += dx;
      c.y += dy;
    }
  };
  const endMove = () => {
    if (grab) sort();
    grab = null;
  };
  const key = (e: KeyboardEvent, f: Field) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Enter' || e.key === ' ') selectedId = f.id;
    else if (e.key === 'Delete') remove(f);
    else if (step && selectedId === f.id) shift(f, step[0], step[1]);
    else return;
    e.preventDefault();
  };
</script>

<div class="work">
  <main class="panel">
    <div>
      <h2>Sprawdź pola</h2>
      <p class="soft">Kliknij pole na stronie, żeby je poprawić, albo przeciągnij, żeby je przesunąć. Robisz to raz dla każdego formularza.</p>
    </div>
    <div class="field"><label for="form-name">Nazwa formularza</label><input id="form-name" autocomplete="off" bind:value={form.name} /></div>
    {#if !form.fields.length}
      <p class="warn">Nie znaleziono pól. Dodaj je, zaznaczając miejsca na stronie.</p>
    {:else if doubtful.length}
      <div class="warn">
        <span>Pola do sprawdzenia: {doubtful.length}</span>
        <button class="btn" onclick={() => select(doubtful.find((f) => f.id !== selectedId) ?? doubtful[0])}>Pokaż następne</button>
      </div>
    {/if}
    {#if lost.length}<p class="warn">Tych pól nie ma w nowym pliku: {lost.join(', ')}.</p>{/if}
    <div class="row">
      <button class={["btn", drawing && "go"]} aria-pressed={drawing} onclick={() => (drawing = !drawing)}>{drawing ? 'Anuluj zaznaczanie' : 'Dodaj pole'}</button>
      {#if drawing}<p class="soft">Przeciągnij myszą po stronie.</p>{/if}
    </div>
    {#if selected}
      {const f = $derived(selected)}
      <section class="edit">
        <h3>Wybrane pole</h3>
        {#if f.unsure}
          <div class="warn">
            <span>{f.unsure === 'new' ? 'Tego pola nie było w poprzednim formularzu.' : 'Sprawdź nazwę i miejsce tego pola.'}</span>
            <button class="btn" onclick={() => delete f.unsure}>Jest dobrze</button>
          </div>
        {/if}
        <div class="field"><label for="f-name">Nazwa</label><input id="f-name" autocomplete="off" bind:value={f.name} /></div>
        {#if f.kind !== 'strike'}
          <div class="field">
            <label for="f-kind">Rodzaj</label>
            <select id="f-kind" value={f.kind} onchange={(e) => setKind(f, e.currentTarget.value as Kind)}>{#each kinds as [value, label]}<option {value}>{label}</option>{/each}</select>
          </div>
        {/if}
        <div class="field">
          <label for="f-section">Gdzie pokazywać</label>
          <select id="f-section" bind:value={f.section}>{#each sections as [value, label]}<option {value}>{label}</option>{/each}</select>
        </div>
        {#if linkable.length}
          <div class="field">
            <label for="f-key">Wpisuj to samo co w polu</label>
            <select id="f-key" value={f.key} onchange={(e) => (f.key = e.currentTarget.value)}>
              <option value={f.id}>Osobna wartość</option>
              {#each linkable as o (o.id)}<option value={o.id}>{o.name} (strona {o.page})</option>{/each}
            </select>
          </div>
        {/if}
        {#if !dated(f.kind) && f.kind !== 'sign'}
          <label class="tick"><input type="checkbox" checked={remembered(form, f.key)} onchange={(e) => setKeep(f, e.currentTarget.checked)} />Zapamiętaj na następne zlecenia</label>
        {/if}
        {#if f.kind === 'text' || f.kind === 'multi' || dated(f.kind)}
          <label class="tick"><input type="checkbox" bind:checked={f.required} />Wymagane przed zapisem</label>
          <label class="tick"><input type="checkbox" bind:checked={f.inName} />Dodaj do nazwy pliku</label>
        {/if}
        <button class="btn danger" onclick={() => remove(f)}>Usuń pole</button>
      </section>
    {/if}
    <button class="btn danger last" onclick={ondelete}>Usuń formularz</button>
  </main>

  <Page {doc} {form} marked={new Set(selected ? [selected.page] : [])} focus={selected ? selected.y + selected.h / 2 : null} bind:page>
    {#each form.fields.filter((f) => f.page === page) as f (f.id)}
      <rect
        class={["box", f.id === selectedId && "on", f.section === "hidden" && "off", (!f.name || f.unsure) && "empty"]}
        x={f.x} y={f.y} width={f.w} height={f.h} rx="1.5" role="button" tabindex="0" aria-label={f.name || 'Pole bez nazwy'}
        onpointerdown={(e) => startMove(e, f, false)} onpointermove={(e) => move(e, f)} onpointerup={endMove} onkeydown={(e) => key(e, f)}
      ><title>{f.name || 'Pole bez nazwy'}</title></rect>
      {#if f.id === selectedId}
        <rect class="grip" x={f.x + f.w - 3} y={f.y + f.h - 3} width="6" height="6" role="presentation" onpointerdown={(e) => startMove(e, f, true)} onpointermove={(e) => move(e, f)} onpointerup={endMove} />
      {/if}
    {/each}
    {#if drawing}
      <rect class="sheet" width="100%" height="100%" role="presentation" onpointerdown={startDraft} onpointermove={moveDraft} onpointerup={endDraft} />
      {#if draft}<rect class="box on" x={draft.x} y={draft.y} width={draft.w} height={draft.h} />{/if}
    {/if}
  </Page>
</div>

<style>
  .soft {
    color: var(--soft);
  }
  .row,
  .warn {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .warn {
    justify-content: space-between;
    padding: 12px 16px;
    border-radius: 8px;
    background: var(--warn);
    font-weight: 600;
  }
  .edit {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 14px;
    padding-top: 18px;
    border-top: 1px solid var(--rule);
  }
  .edit .danger,
  .last {
    align-self: flex-start;
  }
  .last {
    margin-top: auto;
  }
  .box {
    fill: rgb(15 106 110 / 0.13);
    stroke: #0f6a6e;
    stroke-width: 1;
    cursor: move;
    touch-action: none;
  }
  .box:hover {
    fill: rgb(255 225 77 / 0.45);
  }
  .box.empty {
    stroke: #a86400;
    fill: rgb(255 190 60 / 0.22);
  }
  .box.off {
    fill: transparent;
    stroke: #6d7f7d;
    stroke-dasharray: 3 2;
  }
  .box.on {
    fill: rgb(255 225 77 / 0.5);
    stroke: var(--ink);
    stroke-width: 1.5;
    stroke-dasharray: none;
  }
  .box:focus {
    outline: none;
  }
  .box:focus-visible {
    stroke: var(--ink);
    stroke-width: 2;
  }
  .grip {
    fill: var(--ink);
    cursor: nwse-resize;
    touch-action: none;
  }
  .sheet {
    fill: rgb(255 225 77 / 0.08);
    cursor: crosshair;
    touch-action: none;
  }
</style>
