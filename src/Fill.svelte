<script lang="ts">
  import { untrack } from 'svelte';
  import Page from './Page.svelte';
  import type { Doc } from './lib/pdf';
  import { layout, signatureBox } from './lib/layout';
  import type { Signature } from './lib/signature';
  import { remembered, type Field, type Form } from './lib/types';

  let { form, doc, signature, saved, missing, onsignature, onnew }: {
    form: Form;
    doc: Doc;
    signature: Signature | null;
    saved: string;
    missing: Field[];
    onsignature: () => void;
    onnew: () => void;
  } = $props();

  let page = $state(1);
  let active = $state('');
  let open = $state({ company: untrack(() => !form.fields.some((f) => f.section === 'company' && form.values[f.key])), extra: false });
  let panel: HTMLElement;

  const pen = document.createElement('canvas').getContext('2d')!;
  const measure = (text: string, size: number) => {
    pen.font = '100px FormSans';
    return (pen.measureText(text).width * size) / 100;
  };

  const shown = $derived(form.fields.filter((f) => f.section !== 'hidden'));
  const signed = $derived(shown.filter((f) => f.kind === 'sign' || f.kind === 'dateSign'));
  const entries = $derived.by(() => {
    const seen = new Set<string>();
    return shown
      .filter((f) => f.kind !== 'sign' && !seen.has(f.key) && seen.add(f.key))
      .map((f) => (f.kind === 'dateSign' ? { ...f, kind: 'date' as const, name: 'Data' } : f));
  });
  const places = (key: string) => (key === 'signature' ? signed : shown.filter((f) => f.key === key && f.kind !== 'sign'));
  const marked = $derived(new Set(active ? places(active).map((f) => f.page) : []));
  const target = $derived(active ? places(active).find((f) => f.page === page) : undefined);
  const focusAt = $derived(target ? target.y + target.h / 2 : null);
  const drawings = $derived(
    shown.filter((f) => f.page === page).map((f) => ({ field: f, ...layout(f, form.values, signature?.ratio ?? 0, measure) })),
  );

  const note = (key: string) => {
    const spots = places(key).map((f) => layout(f, form.values, 0, measure));
    if (spots.some((s) => s.over)) return { bad: true, text: 'Tekst nie zmieści się w tym polu. Skróć go.' };
    if (spots.some((s) => s.size < 9)) return { bad: false, text: 'Tekst będzie mniejszy, żeby się zmieścił.' };
    if (spots.length > 1) return { bad: false, text: `Miejsca w formularzu: ${spots.length}.` };
  };

  const go = (key: string) => {
    active = key;
    const spots = places(key);
    if (spots.length && !spots.some((f) => f.page === page)) page = spots[0].page;
  };

  $effect(() => {
    if (saved || missing.length) panel.scrollTo({ top: 0 });
  });
  $effect(() => {
    if (missing.length) go(missing[0].key);
  });
</script>

{#snippet memo(f: Field)}{#if remembered(form, f.key)}<span class="memo">zapamiętane</span>{/if}{/snippet}

{#snippet entry(f: Field)}
  {const hint = $derived(note(f.key))}
  <div class="field">
    {#if f.kind === 'check'}
      <label class="tick"><input type="checkbox" checked={form.values[f.key] === true} onchange={(e) => (form.values[f.key] = e.currentTarget.checked)} onfocus={() => go(f.key)} />{f.name || 'Pole bez nazwy'}{@render memo(f)}</label>
    {:else if f.kind === 'strike' && f.choices}
      <span class="label">{f.name || 'Pole bez nazwy'}{@render memo(f)}</span>
      <div class="choices">
        {#each [['a', f.choices[0].label], ['b', f.choices[1].label], ['', 'Nie skreślaj']] as [value, label]}
          {const on = $derived((form.values[f.key] || '') === value)}
          <button class={["btn", on && "main"]} aria-pressed={on} onfocus={() => go(f.key)} onclick={() => (form.values[f.key] = value)}>{label}</button>
        {/each}
      </div>
    {:else}
      <label for={f.id}>{f.name || 'Pole bez nazwy'}{f.required ? ' *' : ''}{@render memo(f)}</label>
      {#if f.kind === 'multi'}
        <textarea id={f.id} rows="4" value={(form.values[f.key] as string) || ''} oninput={(e) => (form.values[f.key] = e.currentTarget.value)} onfocus={() => go(f.key)}></textarea>
      {:else}
        <input id={f.id} autocomplete="off" spellcheck="false" value={(form.values[f.key] as string) || ''} oninput={(e) => (form.values[f.key] = e.currentTarget.value)} onfocus={() => go(f.key)} />
      {/if}
    {/if}
    {#if hint}<div class={["note", hint.bad && "bad"]}>{hint.text}</div>{/if}
  </div>
{/snippet}

{#snippet group(section: 'company' | 'extra', title: string)}
  {const items = $derived(entries.filter((f) => f.section === section))}
  {#if items.length}
    <section class="group">
      <button class="fold" aria-expanded={open[section]} onclick={() => (open[section] = !open[section])}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
        {title}
      </button>
      {#if open[section]}{#each items as f (f.key)}{@render entry(f)}{/each}{/if}
    </section>
  {/if}
{/snippet}

<div class="work">
  <main class="panel" bind:this={panel}>
    {#if missing.length}<div class="banner bad" role="alert">Uzupełnij przed zapisem: {missing.map((f) => f.name || 'Pole bez nazwy').join(', ')}.</div>{/if}
    {#if saved}
      <div class="banner" role="status">
        <strong>Zapisano PDF</strong>
        <span>{saved}</span>
        <button class="btn" onclick={onnew}>Nowe zlecenie</button>
      </div>
    {/if}
    <h2>Zlecenie</h2>
    {#each entries.filter((f) => f.section === 'order') as f (f.key)}{@render entry(f)}{/each}
    {#if signed.length}
      <section class="signature">
        <label class="tick"><input type="checkbox" disabled={!signature} checked={form.values.signature === true} onchange={(e) => (form.values.signature = e.currentTarget.checked)} onfocus={() => go('signature')} /><strong>Wstaw podpis (miejsca: {signed.length})</strong></label>
        <div class="choices">
          {#if signature}<img src={signature.url} alt="Twój podpis" />{/if}
          <button class="btn" onclick={onsignature}>{signature ? 'Zmień obraz' : 'Wybierz obraz podpisu'}</button>
        </div>
        <p class="note">Bez podpisu w pliku zostanie puste miejsce do podpisania ręcznie.</p>
      </section>
    {/if}
    {@render group('company', 'Dane firmy')}
    {@render group('extra', 'Rzadko używane')}
  </main>

  <Page {doc} {form} {marked} focus={focusAt} bind:page>
    {#each drawings as { field, marks } (field.id)}
      {#if active && (active === 'signature' ? signed.includes(field) : field.key === active)}
        {const box = $derived(active === 'signature' ? signatureBox(field) : field)}
        <rect class="hit" x={box.x} y={box.y} width={box.w} height={box.h} />
      {/if}
      {#each marks as m}
        {#if m.type === 'text'}<text x={m.x} y={m.y} font-size={m.size}>{m.text}</text>
        {:else if m.type === 'line'}<line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />
        {:else if signature}<image href={signature.url} x={m.x} y={m.y} width={m.w} height={m.h} />{/if}
      {/each}
    {/each}
  </Page>
</div>

<style>
  .memo {
    margin-left: 8px;
    font-size: 13.5px;
    font-weight: 400;
    color: var(--soft);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .banner {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 14px 16px;
    border-radius: 6px;
    background: var(--good);
    overflow-wrap: anywhere;
  }
  .banner.bad {
    background: var(--alarm);
    color: var(--error);
    font-weight: 600;
  }
  .signature {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: 8px;
    background: var(--pale);
  }
  .signature img {
    width: 130px;
    height: 46px;
    padding: 5px;
    border-radius: 4px;
    background: #fff;
    object-fit: contain;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding-top: 6px;
    border-top: 1px solid var(--rule);
  }
  .fold {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 42px;
    padding: 0;
    border: 0;
    background: none;
    font-weight: 700;
    text-align: left;
  }
  .fold svg {
    transition: transform 150ms;
  }
  .fold[aria-expanded='false'] svg {
    transform: rotate(-90deg);
  }
  text {
    font-family: FormSans;
    fill: #0d0d0d;
    white-space: pre;
  }
  line {
    stroke: #0d0d0d;
    stroke-width: 1.1;
  }
  .hit {
    fill: rgb(255 225 77 / 0.6);
    mix-blend-mode: multiply;
  }
</style>
