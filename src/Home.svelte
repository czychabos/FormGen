<script lang="ts">
  import type { Form } from './lib/types';

  let { forms, busy, onadd, onopen, onsetup }: {
    forms: Form[];
    busy: boolean;
    onadd: () => void;
    onopen: (form: Form) => void;
    onsetup: (form: Form) => void;
  } = $props();

  const amount = (n: number, one: string, few: string, many: string) =>
    `${n} ${n === 1 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;
</script>

<main>
  <section class="card add">
    <div>
      <h2>Dodaj nowy formularz</h2>
      <p>Wybierz pusty plik PDF. Program znajdzie miejsca do wpisania, a Ty sprawdzisz je raz.</p>
    </div>
    <button class="btn main" disabled={busy} onclick={onadd}>{busy ? 'Szukam pól…' : 'Dodaj PDF'}</button>
  </section>
  {#if forms.length}
    <h3>Twoje formularze</h3>
    {#each forms as form (form.id)}
      <section class="card">
        <div>
          <strong>{form.name}</strong>
          <p>{amount(form.pages.length, 'strona', 'strony', 'stron')}, {amount(form.fields.length, 'pole', 'pola', 'pól')}</p>
        </div>
        <button class="btn" onclick={() => onsetup(form)}>Edytuj pola</button>
        <button class="btn main" onclick={() => onopen(form)}>Wypełnij</button>
      </section>
    {/each}
  {/if}
</main>

<style>
  main {
    overflow: auto;
    width: 100%;
    max-width: 920px;
    margin: 0 auto;
    padding: 48px 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 18px 28px;
    border-radius: 8px;
    background: var(--panel);
  }
  .card div {
    flex: 1;
    min-width: 0;
  }
  .add {
    padding: 28px;
    margin-bottom: 20px;
  }
  h2 {
    margin-bottom: 6px;
  }
  p {
    max-width: 58ch;
    color: var(--soft);
  }
</style>
