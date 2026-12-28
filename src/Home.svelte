<script lang="ts">
  import { orderName, type Form, type Order } from './lib/types';

  let { forms, busy, onadd, onopen, onsetup, onresume, onremove }: {
    forms: Form[];
    busy: boolean;
    onadd: () => void;
    onopen: (form: Form) => void;
    onsetup: (form: Form) => void;
    onresume: (form: Form, order: Order) => void;
    onremove: (form: Form, order: Order) => void;
  } = $props();

  const amount = (n: number, one: string, few: string, many: string) =>
    `${n} ${n === 1 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;

  const when = (time: number) => {
    const date = new Date(time);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const day =
      date.toDateString() === new Date().toDateString() ? 'dziś'
      : date.toDateString() === yesterday.toDateString() ? 'wczoraj'
      : date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
    return `${day}, ${date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
  };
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
        <button class="btn" disabled={busy} onclick={() => onsetup(form)}>Edytuj pola</button>
        <button class="btn main" disabled={busy} onclick={() => onopen(form)}>Nowe zlecenie</button>
        {#if form.orders.length}
          <details open={!localStorage.getItem(`folded-${form.id}`)} ontoggle={(e) => localStorage.setItem(`folded-${form.id}`, e.currentTarget.open ? '' : '1')}>
            <summary>Niedokończone ({form.orders.length})</summary>
            <ul>
              {#each form.orders as order (order.id)}
                <li>
                  <span class="name">{orderName(form, order.values)}</span>
                  {#if order.changed}<span class="when">zmieniono {when(order.changed)}</span>{/if}
                  <button class="btn quiet" disabled={busy} onclick={() => onremove(form, order)}>Usuń</button>
                  <button class="btn" disabled={busy} onclick={() => onresume(form, order)}>Dokończ</button>
                </li>
              {/each}
            </ul>
          </details>
        {/if}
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
    flex-wrap: wrap;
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
  details {
    flex-basis: 100%;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
    font-size: 13.5px;
  }
  summary {
    width: fit-content;
    padding: 4px 0;
    color: var(--soft);
    font-weight: 600;
    cursor: pointer;
  }
  summary:focus-visible {
    outline: 3px solid var(--mark);
  }
  ul {
    margin: 0;
    padding: 0 0 0 16px;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .when {
    flex: none;
    color: var(--soft);
  }
  li .btn {
    flex: none;
    min-height: 32px;
    padding: 0 12px;
  }
  li .quiet {
    margin-left: auto;
    border-color: transparent;
    color: var(--soft);
  }
</style>
