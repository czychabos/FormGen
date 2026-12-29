<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow, type Theme } from '@tauri-apps/api/window';
  import { ask, open, save } from '@tauri-apps/plugin-dialog';
  import { readFile, writeFile } from '@tauri-apps/plugin-fs';
  import { check, type Update } from '@tauri-apps/plugin-updater';
  import { onMount, tick } from 'svelte';
  import Changelog from './Changelog.svelte';
  import Fill from './Fill.svelte';
  import Home from './Home.svelte';
  import Setup from './Setup.svelte';
  import fontUrl from './assets/LiberationSans-Regular.ttf?url';
  import { carry, inherit, type Carried } from './lib/match';
  import { createForm, openPdf, readPages, today, type Doc } from './lib/pdf';
  import { cleanSignature, loadSignature, type Signature } from './lib/signature';
  import * as store from './lib/store';
  import { freshValues, keepOrder, orderName, type Field, type Form, type Order, type Values } from './lib/types';
  import { writePdf } from './lib/write';

  const setLook = (look: string) => {
    document.documentElement.style.colorScheme = look;
    getCurrentWindow().setTheme(look as Theme);
  };
  const chosen = localStorage.getItem('look');
  if (chosen) setLook(chosen);
  const switchLook = () => {
    const look = localStorage.getItem('look') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    localStorage.setItem('look', look === 'dark' ? 'light' : 'dark');
    setLook(localStorage.getItem('look')!);
  };

  let view = $state<'home' | 'setup' | 'fill'>('home');
  let forms = $state<Form[]>([]);
  let form = $state<Form | null>(null);
  let doc = $state.raw<Doc | null>(null);
  let signature = $state.raw<Signature | null>(null);
  let template: Uint8Array;
  let busy = $state(false);
  let problem = $state('');
  let saved = $state('');
  let update = $state.raw<Update | null>(null);
  let missing = $state.raw<Field[]>([]);
  let lost = $state.raw<string[]>([]);
  let offer = $state.raw<{ from: Form; match: Carried; created: Form; bytes: Uint8Array; opened: Doc } | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let written = '';
  let orderId = '';
  let before: Values = {};

  const attempt = async (text: string, action: () => Promise<void>) => {
    problem = '';
    busy = true;
    try {
      await action();
    } catch (e) {
      console.error(e);
      problem = `${text} ${(e as { name?: string }).name === 'PasswordException' ? 'Plik jest zabezpieczony hasłem.' : e instanceof Error ? e.message : e}`;
    }
    busy = false;
  };

  const flush = async () => {
    clearTimeout(timer);
    if (!form) return;
    keepOrder(form, orderId, before);
    before = { ...form.values };
    const text = JSON.stringify(form);
    if (text === written) return;
    written = text;
    await store.saveForm($state.snapshot(form));
  };

  $effect(() => {
    if (!form || JSON.stringify(form) === written) return;
    saved = '';
    missing = [];
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch((e) => (problem = `Nie udało się zapamiętać zmian. ${e}`)), 400);
  });

  const findUpdate = async () => {
    const found = await check();
    if (!found) return;
    await found.download();
    update = found;
  };

  const installUpdate = () =>
    attempt('Nie udało się zainstalować aktualizacji.', async () => {
      await flush();
      await invoke('plugin:window-state|save_window_state');
      await update!.install();
    });

  onMount(() => {
    findUpdate().catch(console.error);
    attempt('Nie udało się wczytać formularzy.', async () => {
      forms = await store.listForms();
      const png = await store.readSignature();
      if (png) signature = await loadSignature(png);
      await document.fonts.load('10px FormSans');
    });
    const closing = getCurrentWindow().onCloseRequested(flush);
    return () => closing.then((stop) => stop());
  });

  const show = async (next: Form, bytes: Uint8Array, opened: Doc, to: 'setup' | 'fill', id: string = crypto.randomUUID()) => {
    template = bytes;
    doc = opened;
    written = JSON.stringify(next);
    orderId = id;
    before = { ...next.values };
    form = next;
    saved = '';
    missing = [];
    lost = [];
    view = to;
  };

  const openForm = (chosen: Form, to: 'setup' | 'fill', order?: Order) =>
    attempt('Nie udało się otworzyć formularza.', async () => {
      const bytes = await store.readTemplate(chosen.id);
      const next = $state.snapshot(chosen) as Form;
      next.values = order ? { ...order.values } : freshValues(next, today());
      await show(next, bytes, await openPdf(bytes), to, order?.id);
    });

  const goHome = () =>
    attempt('Nie udało się zapamiętać zmian.', async () => {
      await flush();
      forms = await store.listForms();
      view = 'home';
      form = null;
      await tick();
      doc?.loadingTask.destroy();
      doc = null;
    });

  const keepForm = async (created: Form, bytes: Uint8Array, opened: Doc) => {
    await store.addForm(created, bytes);
    await show(created, bytes, opened, 'setup');
  };

  const add = async () => {
    offer = null;
    const path = await open({ filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!path) return;
    await attempt('Nie udało się dodać pliku.', async () => {
      const bytes = await readFile(path);
      const opened = await openPdf(bytes);
      const name = path.split(/[\\/]/).pop()!.replace(/\.pdf$/i, '');
      const pages = await readPages(opened, true);
      const created = createForm(pages, name);
      const matches = [];
      for (const from of forms) {
        const known = await openPdf(await store.readTemplate(from.id));
        matches.push({ from, match: carry(await readPages(known, false), from.fields, pages, created.fields) });
        known.loadingTask.destroy();
      }
      const [best] = matches.sort((a, b) => b.match.share - a.match.share);
      if (best?.match.share > 0.5) offer = { ...best, created, bytes, opened };
      else await keepForm(created, bytes, opened);
    });
  };

  const answer = (choice: 'carry' | 'new' | 'known') => {
    const { from, match, created, bytes, opened } = offer!;
    offer = null;
    if (choice === 'known') return openForm(from, 'fill');
    return attempt('Nie udało się dodać pliku.', async () => {
      await keepForm(choice === 'carry' ? inherit(created, from, match) : created, bytes, opened);
      if (choice === 'carry') lost = match.lost.map((f) => f.name || 'Pole bez nazwy');
    });
  };

  const chooseSignature = async () => {
    const path = await open({ filters: [{ name: 'Obraz', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }] });
    if (!path) return;
    await attempt('Nie udało się wczytać podpisu.', async () => {
      const png = await cleanSignature(await readFile(path));
      await store.saveSignature(png);
      signature = await loadSignature(png);
      form!.values.signature = true;
    });
  };

  const text = (f: Field) => String(form!.values[f.key] ?? '').trim();

  const savePdf = async () => {
    const seen = new Set<string>();
    const fields = form!.fields.filter((f) => f.section !== 'hidden' && !seen.has(f.key) && seen.add(f.key));
    missing = form!.fields.filter((f) => f.required && f.section !== 'hidden' && !text(f) && !form!.fields.some((o) => o.required && o.key === f.key && form!.fields.indexOf(o) < form!.fields.indexOf(f)));
    saved = '';
    if (missing.length) return;
    const name = [form!.name, ...fields.filter((f) => f.inName).map(text)].filter(Boolean).join(', ').replace(/[\\/:*?"<>|\n]/g, '-');
    const path = await save({ defaultPath: `${name}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!path) return;
    const printed = $state.snapshot(form!) as Form;
    let done = false;
    await attempt('Nie udało się zapisać pliku. Sprawdź, czy nie jest otwarty w innym programie.', async () => {
      const font = new Uint8Array(await (await fetch(fontUrl)).arrayBuffer());
      await writeFile(path, await writePdf(printed, template, font, signature?.bytes ?? null));
      done = true;
    });
    if (!done) return;
    await attempt('Nie udało się zapamiętać zmian.', async () => {
      form!.orders = form!.orders.filter((o) => o.id !== orderId);
      before = printed.values;
      saved = path;
      await flush();
    });
  };

  const newOrder = () => {
    orderId = crypto.randomUUID();
    form!.values = freshValues(form!, today());
    before = { ...form!.values };
  };

  const removeOrder = async (from: Form, order: Order) => {
    if (!(await ask(`Usunąć niedokończone zlecenie „${orderName(from, order.values)}”?`, { title: 'Usuń zlecenie', kind: 'warning', okLabel: 'Usuń', cancelLabel: 'Anuluj' }))) return;
    await attempt('Nie udało się usunąć zlecenia.', async () => {
      const kept = $state.snapshot(from) as Form;
      await store.saveForm({ ...kept, orders: kept.orders.filter((o) => o.id !== order.id) });
      forms = await store.listForms();
    });
  };

  const removeForm = async () => {
    if (!(await ask(`Usunąć formularz „${form!.name}” razem z zapamiętanymi danymi${form!.orders.length ? ` i niedokończonymi zleceniami (${form!.orders.length})` : ''}?`, { title: 'Usuń formularz', kind: 'warning', okLabel: 'Usuń', cancelLabel: 'Anuluj' }))) return;
    await attempt('Nie udało się usunąć formularza.', async () => {
      clearTimeout(timer);
      const { id } = form!;
      form = null;
      await store.deleteForm(id);
      await goHome();
    });
  };
</script>

<header class="bar">
  {#if view !== 'home'}
    <button class="btn quiet icon" aria-label="Wróć do listy formularzy" disabled={busy} onclick={goHome}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 6 10l6 6" /></svg>
    </button>
  {/if}
  <h1>{form?.name ?? 'FormGen'}</h1>
  {#if view === 'home'}<Changelog />{/if}
  <button class="btn quiet icon" aria-label="Zmień wygląd: jasny lub ciemny" title="Zmień wygląd: jasny lub ciemny" onclick={switchLook}>
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 3a7 7 0 0 1 0 14z" fill="currentColor" /></svg>
  </button>
  {#if view === 'setup'}
    <button class="btn go" onclick={() => (view = 'fill')}>Gotowe, przejdź do wypełniania</button>
  {:else if view === 'fill'}
    <button class="btn quiet" onclick={() => (view = 'setup')}>Edytuj pola</button>
    <button class="btn go" disabled={busy} onclick={savePdf}>Zapisz PDF</button>
  {/if}
</header>

{#if problem}<div class="problem" role="alert"><span>{problem}</span><button class="btn" onclick={() => (problem = '')}>Zamknij</button></div>{/if}
{#if update}<div class="update" role="status"><span>Nowa wersja {update.version} jest gotowa. FormGen zamknie się na chwilę i otworzy ponownie.</span><button class="btn" disabled={busy} onclick={installUpdate}>Zainstaluj</button></div>{/if}

{#if view === 'home'}
  {#if offer}
    <div class="offer" role="status">
      {#if offer.match.filled}
        <span>„{offer.created.name}” to wypełniona kopia formularza „{offer.from.name}”. Lepiej użyć pustego oryginału, bo wpisane dane zostałyby w każdym nowym pliku PDF.</span>
        <button class="btn go" onclick={() => answer('known')}>Otwórz „{offer.from.name}”</button>
        <button class="btn" onclick={() => answer('carry')}>Dodaj mimo to</button>
      {:else}
        <span>„{offer.created.name}” wygląda jak formularz „{offer.from.name}”. Przenieść z niego pola, nazwy i ustawienia?</span>
        <button class="btn go" onclick={() => answer('carry')}>Przenieś pola</button>
        <button class="btn" onclick={() => answer('new')}>Zacznij od nowa</button>
      {/if}
      <button class="btn" onclick={() => (offer = null)}>Anuluj</button>
    </div>
  {/if}
  <Home {forms} {busy} onadd={add} onopen={(f) => openForm(f, 'fill')} onsetup={(f) => openForm(f, 'setup')} onresume={(f, order) => openForm(f, 'fill', order)} onremove={removeOrder} />
{:else if form && doc}
  {#if view === 'setup'}
    <Setup {form} {doc} {lost} ondelete={removeForm} />
  {:else}
    <Fill {form} {doc} {signature} {saved} {missing} onsignature={chooseSignature} onnew={newOrder} />
  {/if}
{/if}

<style>
  .problem,
  .offer,
  .update {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 24px;
    font-weight: 600;
  }
  .problem {
    background: var(--alarm);
    color: var(--error);
  }
  .offer {
    justify-content: flex-start;
    background: var(--warn);
  }
  .offer span {
    flex: 1;
  }
  .update {
    background: var(--good);
  }
</style>
