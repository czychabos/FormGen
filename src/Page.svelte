<script lang="ts">
  import type { Snippet } from 'svelte';
  import { drawPage, type Doc } from './lib/pdf';
  import type { Form } from './lib/types';

  let { doc, form, page = $bindable(), marked, focus, children }: {
    doc: Doc;
    form: Form;
    page: number;
    marked: Set<number>;
    focus: number | null;
    children: Snippet;
  } = $props();

  let desk: HTMLElement;
  let paper: HTMLElement;
  let width = $state(0);
  const size = $derived(form.pages[page - 1]);
  let drawn: { canvas: HTMLCanvasElement; page: number; scale: number }[] = [];

  $effect(() => {
    const number = page;
    const scale = (width * devicePixelRatio) / size.w;
    if (!width) return;
    let stale = false;
    const show = (canvas: HTMLCanvasElement) => paper.querySelector('canvas')?.replaceWith(canvas);
    const ready = drawn.find((d) => d.page === number && d.scale === scale);
    if (ready) show(ready.canvas);
    else {
      const timer = setTimeout(async () => {
        const canvas = await drawPage(doc, number, scale);
        drawn = [...drawn.filter((d) => d.scale === scale), { canvas, page: number, scale }].slice(-8);
        if (!stale) show(canvas);
      }, paper.querySelector('canvas')?.width ? 60 : 0);
      return () => {
        stale = true;
        clearTimeout(timer);
      };
    }
    return () => (stale = true);
  });

  $effect(() => {
    if (page && focus === null) desk.scrollTo({ top: 0 });
  });

  $effect(() => {
    if (focus === null || !page) return;
    const y = paper.offsetTop + (focus / size.h) * paper.clientHeight;
    if (y < desk.scrollTop + 60 || y > desk.scrollTop + desk.clientHeight - 60) desk.scrollTo({ top: y - desk.clientHeight / 2, behavior: 'smooth' });
  });
</script>

<section class="desk" bind:this={desk} aria-label="Podgląd strony">
  {#if form.pages.length > 1}
    <nav aria-label="Strony">
      {#each form.pages as _, i}
        <button class={["btn", page === i + 1 && "main"]} aria-pressed={page === i + 1} onclick={() => (page = i + 1)}>
          Strona {i + 1}{#if marked.has(i + 1)}<span class="dot" role="img" aria-label="zawiera wybrane pole"></span>{/if}
        </button>
      {/each}
    </nav>
  {/if}
  <div class="paper" bind:this={paper} bind:clientWidth={width} style:aspect-ratio="{size.w} / {size.h}">
    <canvas width="0" height="0"></canvas>
    <svg viewBox="0 0 {size.w} {size.h}">{@render children()}</svg>
  </div>
</section>

<style>
  .desk {
    position: relative;
    overflow: auto;
    scrollbar-gutter: stable;
    padding: 16px 24px 32px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  nav {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
  }
  .dot {
    display: inline-block;
    width: 11px;
    height: 11px;
    margin-left: 8px;
    border: 1px solid #14201f;
    border-radius: 2px;
    background: var(--mark);
  }
  .paper {
    color-scheme: light;
    position: relative;
    flex: none;
    width: 100%;
    max-width: 900px;
    background: #fff;
    box-shadow: 0 6px 22px rgb(15 50 50 / 0.2);
  }
  .paper :global(canvas),
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>
