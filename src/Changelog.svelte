<script lang="ts">
  import { getVersion } from '@tauri-apps/api/app';

  const changes = [
    {
      title: 'Lepsze rozpoznawanie pól',
      date: '28 grudnia 2026',
      items: [
        'Gdy dodasz zmienioną wersję znanego formularza, program zaproponuje przeniesienie pól, nazw i ustawień. Pokaże też, co jest nowe, a czego już nie ma.',
        'Gdy dodasz wypełnioną kopię, program zaproponuje otwarcie pustego oryginału.',
        'Program czyta tekst na skanach, więc pola na nich też dostają nazwy. Działa to bez internetu.',
        'Rozpoznaje więcej rodzajów pól: ramki z nazwą w środku, tabele, [ ], „tak | nie” i „podkreślić właściwe”.',
        'Pola, których program nie jest pewny, są na liście „Pola do sprawdzenia”.',
      ],
    },
    {
      title: 'Zapamiętywanie okna',
      date: '28 grudnia 2026',
      items: [
        'Program otwiera się w tym samym miejscu i rozmiarze, w jakim był zamknięty.',
        'Na mniejszych ekranach górny pasek okna nie chowa się już poza ekranem.',
      ],
    },
    {
      title: 'Niedokończone zlecenia',
      date: '27 grudnia 2026',
      items: [
        'Zlecenie bez zapisanego pliku PDF czeka na ekranie startowym pod swoim formularzem. „Dokończ” otwiera je z danymi, które są już wpisane. Może ich być kilka naraz, a listę można zwinąć.',
        '„Nowe zlecenie” zastępuje „Wypełnij” i otwiera czyste zlecenie z zapamiętanymi polami.',
        'Po aktualizacji ostatnio wpisane dane pojawią się jako niedokończone zlecenie, nawet jeśli plik PDF był już zapisany. Możesz je usunąć.',
        'Program pyta przed usunięciem pola, które jest wypełnione w niedokończonych zleceniach.',
      ],
    },
    {
      title: 'Automatyczne aktualizacje',
      date: '27 grudnia 2026',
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
