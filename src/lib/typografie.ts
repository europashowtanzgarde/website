/**
 * Typografische Zeichen im Fließtext (Anführungszeichen, Gedankenstrich,
 * Auslassungspunkte).
 *
 * Beim Bauen der Website setzt Astro (remark-smartypants, Standard) diese
 * Zeichen. Die Redaktions-Vorschau rendert den Fließtext im Browser mit
 * `marked` und wendet dieselben Regeln hier an, damit Zeilenumbrüche und
 * Zeichen der Vorschau dem späteren Ergebnis entsprechen.
 *
 * Geprüftes Verhalten der Website (Beispiele): `"a"` → “a” (englische
 * Anführungszeichen), `'a'` → ‘a’, `it's` → it’s, `--` → — (Geviertstrich),
 * `---` bleibt, `...` → …. Code (`<code>`, `<pre>`) bleibt unverändert.
 */

/** Zeichen, nach denen ein Anführungszeichen öffnet. */
const OEFFNEND_NACH = /[\s([{<–—„]/u;

export interface TypografieStand {
  /** Letztes Zeichen vor dem nächsten Text im selben Absatz ('' am Anfang). */
  vorher: string;
}

/** Wandelt einen Text um; `stand.vorher` führt über Textknoten hinweg fort. */
export function typografie(text: string, stand: TypografieStand): string {
  let ergebnis = '';
  const zeichen = [...text.replace(/\.{3}/g, '…').replace(/(?<!-)--(?!-)/g, '—')];
  for (const z of zeichen) {
    const vorher = ergebnis ? [...ergebnis].at(-1)! : stand.vorher;
    if (z === '"') {
      ergebnis += vorher === '' || OEFFNEND_NACH.test(vorher) ? '“' : '”';
    } else if (z === "'") {
      ergebnis += vorher === '' || OEFFNEND_NACH.test(vorher) ? '‘' : '’';
    } else {
      ergebnis += z;
    }
  }
  if (ergebnis) stand.vorher = [...ergebnis].at(-1)!;
  return ergebnis;
}

const BLOECKE = new Set(['P', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'FIGURE']);

/** Wendet `typografie` auf alle Textknoten unterhalb von `wurzel` an. */
export function typografieAnwenden(wurzel: Node): void {
  const stand: TypografieStand = { vorher: '' };
  const gehe = (knoten: Node) => {
    for (const kind of [...knoten.childNodes]) {
      if (kind.nodeType === Node.TEXT_NODE) {
        kind.textContent = typografie(kind.textContent ?? '', stand);
      } else if (kind instanceof Element) {
        if (kind.tagName === 'CODE' || kind.tagName === 'PRE') {
          stand.vorher = 'x';
          continue;
        }
        if (BLOECKE.has(kind.tagName)) stand.vorher = '';
        gehe(kind);
        if (BLOECKE.has(kind.tagName)) stand.vorher = '';
      }
    }
  };
  gehe(wurzel);
}
