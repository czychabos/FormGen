# FormGen design

## Why

The same official PDF forms are filled in again and again. Reworking an old PDF by hand is slow and leaves earlier text hidden under white patches in the file. FormGen turns an empty PDF into an entry screen once, then produces a clean PDF for every order.

## Goals

- Add any PDF form. Fields are detected, then corrected by the user once per form.
- Fill in on the left, see the exact page on the right.
- One value can fill several places, such as the date.
- Any field can be remembered for the next order. Company details are remembered by default. The signature image is optional per order.
- Every saved PDF starts from the untouched empty form, so nothing from earlier orders can leak.
- Light and dark look. It follows Windows until the user switches it in the program.
- Works offline, one person, one Windows computer, Polish interface, one small installer.
- Updates itself with one click.

## Not included

- History of finished orders, cloud sync, several users, qualified electronic signatures.

## Approaches

Setting up a form:

1. **Detect, then correct (chosen).** Little work per form, and mistakes are fixable.
2. Draw every field by hand. Simpler, but about 40 boxes for a typical form.
3. Type directly on the page. No setup, but nothing is remembered or repeated.

Building the program:

1. **Tauri 2, Svelte 5, TypeScript (chosen).** Uses the WebView2 engine that Windows already has, so the program stays small. The approved mockup carries over directly, and the logic can be tested without Windows.
2. C# with WPF. Native, but it needs the .NET runtime or a much larger file, and PDFsharp is AGPL from version 6.5.
3. Electron. Same interface code, but it ships a whole browser.

## Parts

| Part | Job |
|---|---|
| `pdf.ts`, `read.ts` | Open and draw pages with PDF.js, read glyph and line positions |
| `scan.ts` | Find lines, dotted runs and boxes in the image of a scanned page |
| `ocr.ts` | Read the text of a scanned page with Tesseract, offline |
| `match.ts` | Recognize a known form in a new PDF and carry its fields over |
| `detect.ts` | Turn positions into fields with a name, kind and group |
| `layout.ts` | Decide where each value goes. Preview and saved PDF both use it, so they match |
| `write.ts` | Write the finished PDF with pdf-lib |
| `signature.ts` | Remove the paper background from the signature image and crop it |
| `store.ts` | Keep forms and the signature in the user's app data folder |
| Svelte screens | Form list, field setup, filling in |

## Detection

- Existing fillable PDF fields are used as they are. Everything else on the page is still detected.
- Dotted or underscored runs, drawn lines with a label, empty table cells and frames, frames with their label inside, checkbox symbols, brackets and squares, "tak / nie" choices, and "podkreślić właściwe" lists.
- Text written over a dotted line counts as a value, not as a label.
- A scanned page, or one whose letters are drawn as shapes, is read with Tesseract.
- The name comes from the text to the left, then the caption below, then the previous line as a continuation.
- A caption that mentions a signature makes a signature field, with a date if the caption says so.
- Signatures of the other party, and fields a footnote reserves for someone else ("* wypełnia …"), are hidden and stay empty.
- Fields without a name, and fields the program is not sure about, are listed for checking.

## Known forms

- A new PDF is compared with every added form by the position of its words and lines. Above half in common, the program offers to carry over the fields, names, settings and remembered values.
- Words that moved together move their fields with them. A field with no line, box or text left in its place is reported as gone, and a field that was not in the known form is marked as new.
- If the new PDF is a filled-in copy, the program offers the empty original instead.

## Filling in

- Kinds: text, multi-line text, date, checkbox, choice to strike out, signature, date and signature.
- Text starts at 10 pt and shrinks to 7 pt. Below that the program warns.
- Saving stops if a required field is empty.
- Every change is saved by itself. A form can have several unfinished orders, listed under it on the start screen in a list that folds up. An order is listed once a field that is not remembered is filled in, and leaves the list when its PDF is saved. Changing it after that lists it again.
- "Nowe zlecenie" starts from the last entered remembered fields. Orders already started keep their own values.

## Data

`%APPDATA%/pl.formgen.app/forms/<id>/` holds `template.pdf` and `form.json`. `signature.png` sits next to `forms`. Nothing leaves the computer; the only connection is the update check.

## Updates

Every push to `main` builds version `0.1.<run number>`, signs the installer and uploads it with `latest.json` to `panel.lolada.tech/aktualizacje/formgen/`. FormGen checks that address at start, downloads a newer version in the background and installs it when the user clicks "Zainstaluj". The signing key exists only in the repository secrets and in the owner's backup. Without it, installed copies can't be updated.
