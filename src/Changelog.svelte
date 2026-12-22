<script lang="ts">
  import { getVersion } from '@tauri-apps/api/app';

  const changes = [
    {
      title: 'Automatyczne aktualizacje',
      date: '22 grudnia 2026',
      items: [
        'Program sam sprawdza przy starcie, czy jest nowa wersja, i pobiera ją w tle. Instalujesz ją jednym kliknięciem.',
        'Numer wersji jest na górnym pasku. Po kliknięciu pokazuje tę listę zmian.',
      ],
    },
    {
      title: 'Zapamiętywanie pól i ciemny wygląd',
      date: '22 grudnia 2026',
      items: [
        'W „Edytuj pola” możesz wybrać, które pola mają zostać na następne zlecenia, nie tylko dane firmy.',
        'Jasny i ciemny wygląd. Na początku jest taki jak w Windows, a przycisk na górnym pasku go zmienia.',
      ],
    },
    {
      title: 'Pierwsza wersja',
      date: '22 grudnia 2026',
      items: ['Dodawanie formularzy PDF, wypełnianie z podglądem strony, podpis i zapis gotowego pliku PDF.'],
    },
  ];

  let dialog: HTMLDialogElement;
</script>

{#await getVersion() then version}
  <button class="btn quiet" title="Pokaż listę zmian" onclick={() => dialog.showModal()}>Wersja {version}</button>
{/await}

<dialog bind:this={dialog} aria-labelledby="changes">
  <header>
    <h2 id="changes">Co się zmieniło</h2>
    <button class="btn" onclick={() => dialog.close()}>Zamknij</button>
  </header>
  {#each changes as change (change.title)}
    <section>
      <h3>{change.title}</h3>
      <p class="note">{change.date}</p>
      <ul>
        {#each change.items as item (item)}<li>{item}</li>{/each}
      </ul>
    </section>
  {/each}
</dialog>

<style>
  dialog {
    width: min(560px, 90vw);
    max-height: 80vh;
    padding: 28px;
    border: 0;
    border-radius: 8px;
    background: var(--panel);
    color: var(--ink);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 50%);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  section {
    margin-top: 20px;
  }
  ul {
    margin: 8px 0 0;
    padding-left: 20px;
  }
  li + li {
    margin-top: 6px;
  }
</style>
