/**
 * Bildfelder der Redaktion.
 *
 *  - `einzelbild`: ein Foto (Titelbild, Startbild, Gardefoto …)
 *  - `bildliste`:  mehrere Fotos mit Reihenfolge (Galerie, weitere Bilder)
 *
 * Beide zeigen das Foto so beschnitten, wie es auf der Website erscheint, und
 * bieten dieselben Aktionen. Sortiert wird über sichtbare Knöpfe statt Ziehen:
 * Ziehen über lange Listen ist mit dem Finger kaum zu treffen und mit der
 * Tastatur gar nicht möglich (WCAG 2.5.7).
 */
import { bilderHochladen, type HochgeladenesBild } from './admin-kern';
import { ausschnittBearbeiten, fotoZusammenfassung, ganzesFoto, nachweisFeld, type Format } from './admin-foto';
import { bildLaden, apiBildAdresse } from '../lib/bildadresse';
import { fotoVariablen, type FotoAngaben, type NachweisArt } from '../lib/foto';

type Ordner = 'uploads' | 'galerie';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, klasse = '', text = '') => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
};

const knopf = (text: string, klasse = 'adm-knopf adm-knopf--leise', label?: string) => {
  const b = el('button', klasse, text);
  b.type = 'button';
  if (label) {
    b.setAttribute('aria-label', label);
    b.title = label;
  }
  return b;
};

/** Miniatur mit genau dem gespeicherten Ausschnitt. */
export function miniatur(referenz: string, foto: FotoAngaben | undefined, klasse = 'adm-miniatur'): HTMLElement {
  const huelle = el('div', klasse);
  const rahmen = el('div', 'foto__rahmen');
  const vars = fotoVariablen(foto);
  if (Object.keys(vars).length) {
    rahmen.classList.add('foto__rahmen--ausschnitt');
    for (const [k, v] of Object.entries(vars)) rahmen.style.setProperty(k, v);
  } else {
    huelle.classList.add('ist-ganz');
  }
  const img = el('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  bildLaden(img, referenz, () => huelle.classList.add('ist-defekt'));
  rahmen.append(img);
  huelle.append(rahmen);
  return huelle;
}

/** Vorschaubild als großer Knopf: Antippen öffnet den Zuschnitt. */
function bildKnopf(bild: HTMLElement, label: string, tun: () => void): HTMLButtonElement {
  const b = knopf('', 'adm-bildkarte__bildknopf', label);
  b.append(bild);
  b.addEventListener('click', tun);
  return b;
}

function dateiwahl(mehrere: boolean, gewaehlt: (dateien: File[]) => void): () => void {
  const input = el('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = mehrere;
  input.hidden = true;
  document.body.append(input);
  input.addEventListener('change', () => {
    const dateien = [...(input.files ?? [])];
    input.value = '';
    if (dateien.length) gewaehlt(dateien);
  });
  return () => input.click();
}

/** Fotos auf die Fläche ziehen – nur als Zusatz, die Knöpfe bleiben der Hauptweg. */
function ablegenErlauben(flaeche: HTMLElement, gewaehlt: (dateien: File[]) => void) {
  flaeche.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    flaeche.classList.add('ist-ablage');
  });
  flaeche.addEventListener('dragleave', () => flaeche.classList.remove('ist-ablage'));
  flaeche.addEventListener('drop', (e) => {
    flaeche.classList.remove('ist-ablage');
    const dateien = [...(e.dataTransfer?.files ?? [])].filter((d) => d.type.startsWith('image/'));
    if (!dateien.length) return;
    e.preventDefault();
    gewaehlt(dateien);
  });
}

function fehlerText(fehler: { name: string; meldung: string }[]): string {
  if (fehler.length === 1) return `„${fehler[0].name}" wurde nicht hochgeladen: ${fehler[0].meldung}`;
  return `${fehler.length} Fotos wurden nicht hochgeladen (${fehler.map((f) => f.name).join(', ')}). ${fehler[0].meldung}`;
}

// --- Einzelbild ----------------------------------------------------------------

export interface Einzelbild {
  image: string;
  foto?: FotoAngaben;
}

export interface EinzelbildOptionen {
  ordner?: Ordner;
  art?: NachweisArt;
  empfohlen?: Format;
  /** z. B. „Titelbild" */
  name: string;
  /** Darf leer sein (Knopf „Entfernen"). */
  entfernbar?: boolean;
  beiAenderung: () => void;
}

export function einzelbild(ziel: HTMLElement, o: EinzelbildOptionen) {
  let wert: Einzelbild | null = null;
  const name = o.name;
  ziel.classList.add('adm-bildfeld');
  const meldung = el('p', 'adm-bildfeld__meldung');
  meldung.setAttribute('role', 'status');
  const fehlerZeile = el('p', 'adm-feld__fehler');
  fehlerZeile.setAttribute('role', 'alert');
  fehlerZeile.hidden = true;

  const waehlen = dateiwahl(false, hochladen);
  ablegenErlauben(ziel, hochladen);

  async function hochladen(dateien: File[]) {
    fehlerZeile.hidden = true;
    meldung.textContent = 'Foto wird verkleinert und hochgeladen …';
    ziel.setAttribute('aria-busy', 'true');
    const { bilder, fehler } = await bilderHochladen(dateien.slice(0, 1), o.ordner ?? 'uploads', () => {});
    ziel.removeAttribute('aria-busy');
    if (fehler.length || !bilder[0]) {
      meldung.textContent = '';
      fehlerZeile.textContent = `${fehlerText(fehler)} Das bisherige Foto bleibt erhalten.`;
      fehlerZeile.hidden = false;
      return;
    }
    // Fotohinweis des bisherigen Fotos nicht übernehmen: anderes Foto, andere Quelle.
    wert = { image: bilder[0].referenz, foto: ganzesFoto(bilder[0].ratio) };
    zeichnen();
    o.beiAenderung();
    meldung.textContent = 'Foto hochgeladen – es wird ganz gezeigt. Prüfe bei Bedarf den Ausschnitt.';
    ziel.querySelector<HTMLButtonElement>('[data-aktion="ausschnitt"]')?.focus();
  }

  async function bearbeiten() {
    if (!wert) return;
    const ergebnis = await ausschnittBearbeiten({
      quelle: apiBildAdresse(wert.image),
      foto: wert.foto,
      art: o.art,
      empfohlen: o.empfohlen,
      titel: `${name}: Ausschnitt bearbeiten`,
    });
    if (!ergebnis) return;
    wert = { ...wert, foto: ergebnis.foto };
    zeichnen();
    o.beiAenderung();
    meldung.textContent = 'Ausschnitt übernommen. Gespeichert wird er mit „Speichern".';
    ziel.querySelector<HTMLButtonElement>('[data-aktion="ausschnitt"]')?.focus();
  }

  function zeichnen() {
    ziel.replaceChildren();
    if (!wert) {
      const leer = knopf(`${name} wählen`, 'adm-bildfeld__leer');
      leer.addEventListener('click', waehlen);
      const klein = el('small', '', 'Foto vom Gerät auswählen. Es wird vor dem Hochladen verkleinert.');
      leer.append(klein);
      ziel.append(leer, meldung, fehlerZeile);
      return;
    }
    const karte = el('div', 'adm-bildkarte');
    const bild = bildKnopf(miniatur(wert.image, wert.foto, 'adm-bildkarte__bild'), `Ausschnitt von ${name} bearbeiten`, bearbeiten);
    const info = el('div', 'adm-bildkarte__info');
    info.append(
      el('p', 'adm-bildkarte__zusammenfassung', `Ausschnitt: ${fotoZusammenfassung(wert.foto)}`),
      nachweisFeld(wert.foto, o.art ?? 'verein', (n) => {
        if (!wert) return;
        wert = { ...wert, foto: { ...wert.foto, ...n } };
        o.beiAenderung();
      }),
    );
    const aktionen = el('div', 'adm-bildkarte__aktionen');
    const ausschnitt = knopf('Ausschnitt bearbeiten', 'adm-knopf');
    ausschnitt.dataset.aktion = 'ausschnitt';
    ausschnitt.addEventListener('click', bearbeiten);
    const anderes = knopf('Anderes Foto');
    anderes.addEventListener('click', waehlen);
    aktionen.append(ausschnitt, anderes);
    if (o.entfernbar) {
      const weg = knopf('Entfernen', 'adm-knopf adm-knopf--leise adm-knopf--gefahr');
      weg.addEventListener('click', () => {
        const vorher = wert;
        wert = null;
        zeichnen();
        o.beiAenderung();
        rueckgaengigAnbieten(ziel, `${name} entfernt.`, () => {
          wert = vorher;
          zeichnen();
          o.beiAenderung();
        });
      });
      aktionen.append(weg);
    }
    info.append(aktionen);
    karte.append(bild, info);
    ziel.append(karte, meldung, fehlerZeile);
  }

  zeichnen();
  return {
    setzen(neu: Einzelbild | null) {
      wert = neu ? { ...neu } : null;
      meldung.textContent = '';
      fehlerZeile.hidden = true;
      zeichnen();
    },
    lesen: (): Einzelbild | null => (wert ? { ...wert } : null),
  };
}

function rueckgaengigAnbieten(ziel: HTMLElement, text: string, tun: () => void) {
  ziel.querySelector(':scope > .adm-rueckgaengig')?.remove();
  const leiste = el('div', 'adm-rueckgaengig');
  leiste.setAttribute('role', 'status');
  leiste.append(el('span', '', text));
  const k = knopf('Rückgängig', 'adm-knopf adm-knopf--leise adm-knopf--klein');
  k.addEventListener('click', () => {
    leiste.remove();
    tun();
  });
  leiste.append(k);
  ziel.prepend(leiste);
  k.focus();
}

// --- Bildliste -----------------------------------------------------------------

export interface Listenbild {
  image: string;
  alt?: string;
  caption?: string;
  foto?: FotoAngaben;
  [weitere: string]: unknown;
}

export interface BildlisteOptionen {
  ordner?: Ordner;
  art?: NachweisArt;
  empfohlen?: Format;
  /** Feld für eine Bildunterschrift anzeigen. */
  unterschrift?: boolean;
  /** Wie ein frisch hochgeladenes Bild angelegt wird. */
  neu?: (h: HochgeladenesBild) => Listenbild;
  beiAenderung: () => void;
  /** Beschriftung des Hinzufügen-Knopfs. */
  hinzufuegenText?: string;
}

let listenZaehler = 0;

export function bildliste(ziel: HTMLElement, o: BildlisteOptionen) {
  const id = `bl-${++listenZaehler}`;
  let liste: Listenbild[] = [];
  ziel.classList.add('adm-bildliste');

  const kopf = el('div', 'adm-bildliste__kopf');
  const hinzu = knopf(o.hinzufuegenText ?? '+ Fotos hinzufügen', 'adm-knopf');
  const hinweis = el('p', 'adm-feld__hinweis', 'Neue Fotos kommen an den Anfang – in der Reihenfolge, in der du sie auswählst.');
  kopf.append(hinzu, hinweis);
  const fortschritt = el('p', 'adm-fortschritt');
  fortschritt.hidden = true;
  const ansage = el('p', 'adm-nur-vorlesen');
  ansage.setAttribute('aria-live', 'polite');
  const fehlerZeile = el('p', 'adm-feld__fehler');
  fehlerZeile.setAttribute('role', 'alert');
  fehlerZeile.hidden = true;
  const ol = el('ol', 'adm-bildliste__liste');
  const leer = el('p', 'adm-leer', 'Noch keine Fotos.');
  ziel.append(kopf, fortschritt, fehlerZeile, ansage, leer, ol);

  const waehlen = dateiwahl(true, hochladen);
  hinzu.addEventListener('click', waehlen);
  ablegenErlauben(ziel, hochladen);

  let laeuft = false;
  async function hochladen(dateien: File[]) {
    if (laeuft) return;
    laeuft = true;
    hinzu.disabled = true;
    fehlerZeile.hidden = true;
    fortschritt.hidden = false;
    let position = 0;
    const { bilder, fehler } = await bilderHochladen(
      dateien,
      o.ordner ?? 'uploads',
      (fertig, gesamt, name) => {
        fortschritt.textContent = fertig < gesamt
          ? `Foto ${fertig + 1} von ${gesamt} wird verkleinert und hochgeladen … (${name})`
          : '';
      },
      (h) => {
        // Sofort einfügen, damit man den Fortschritt sieht – in Auswahlreihenfolge oben.
        const bild = o.neu ? o.neu(h) : { image: h.referenz, alt: '', foto: ganzesFoto(h.ratio) };
        liste.splice(position++, 0, bild);
        zeichnen();
        o.beiAenderung();
      },
    );
    laeuft = false;
    hinzu.disabled = false;
    fortschritt.hidden = true;
    if (bilder.length) {
      ansage.textContent = `${bilder.length} ${bilder.length === 1 ? 'Foto' : 'Fotos'} oben eingefügt.`;
    }
    if (fehler.length) {
      fehlerZeile.textContent = `${fehlerText(fehler)} Die übrigen Fotos sind eingefügt.`;
      fehlerZeile.hidden = false;
    }
  }

  function verschieben(von: number, nach: number, aktion: string) {
    if (nach < 0 || nach >= liste.length || von === nach) return;
    const [bild] = liste.splice(von, 1);
    liste.splice(nach, 0, bild);
    zeichnen();
    o.beiAenderung();
    ansage.textContent = `Foto jetzt an Position ${nach + 1} von ${liste.length}.`;
    // Fokus folgt dem Foto; ist der Knopf dort deaktiviert, auf einen Nachbarn.
    const eintrag = ol.children[nach] as HTMLElement | undefined;
    const ziel = eintrag?.querySelector<HTMLButtonElement>(`[data-aktion="${aktion}"]:not(:disabled)`)
      ?? eintrag?.querySelector<HTMLButtonElement>('[data-aktion]:not(:disabled)');
    ziel?.focus();
  }

  function entfernen(i: number) {
    const [weg] = liste.splice(i, 1);
    zeichnen();
    o.beiAenderung();
    rueckgaengigAnbieten(ziel, 'Foto entfernt.', () => {
      liste.splice(Math.min(i, liste.length), 0, weg);
      zeichnen();
      o.beiAenderung();
      (ol.children[i] as HTMLElement | undefined)?.querySelector<HTMLButtonElement>('[data-aktion="ausschnitt"]')?.focus();
    });
  }

  async function bearbeiten(i: number) {
    const bild = liste[i];
    const ergebnis = await ausschnittBearbeiten({
      quelle: apiBildAdresse(bild.image),
      foto: bild.foto,
      art: o.art,
      empfohlen: o.empfohlen,
      titel: `Foto ${i + 1}: Ausschnitt bearbeiten`,
    });
    if (!ergebnis) return;
    bild.foto = ergebnis.foto;
    zeichnen();
    o.beiAenderung();
    (ol.children[i] as HTMLElement | undefined)?.querySelector<HTMLButtonElement>('[data-aktion="ausschnitt"]')?.focus();
  }

  function zeichnen() {
    leer.hidden = liste.length > 0;
    ol.replaceChildren(
      ...liste.map((bild, i) => {
        const li = el('li', 'adm-bildkarte adm-bildkarte--liste');
        const titel = `Foto ${i + 1} von ${liste.length}`;
        li.setAttribute('aria-label', titel);
        const kopf = el('div', 'adm-bildkarte__bild-spalte');
        kopf.append(
          bildKnopf(miniatur(bild.image, bild.foto, 'adm-bildkarte__bild'), `Ausschnitt von Foto ${i + 1} bearbeiten`, () => bearbeiten(i)),
          el('span', 'adm-bildkarte__nr', String(i + 1)),
        );

        const info = el('div', 'adm-bildkarte__info');
        const altId = `${id}-alt-${i}`;
        const altFeld = el('div', 'adm-feld adm-feld--eng');
        const altLabel = el('label', '', 'Bildbeschreibung');
        altLabel.htmlFor = altId;
        const alt = el('input');
        alt.type = 'text';
        alt.id = altId;
        alt.value = bild.alt ?? '';
        alt.placeholder = 'Was ist zu sehen?';
        alt.autocomplete = 'off';
        alt.addEventListener('input', () => {
          bild.alt = alt.value;
          o.beiAenderung();
        });
        altFeld.append(altLabel, alt);
        info.append(altFeld);

        if (o.unterschrift) {
          const capId = `${id}-cap-${i}`;
          const capFeld = el('div', 'adm-feld adm-feld--eng');
          const capLabel = el('label', '', 'Bildunterschrift (optional)');
          capLabel.htmlFor = capId;
          const cap = el('input');
          cap.type = 'text';
          cap.id = capId;
          cap.value = bild.caption ?? '';
          cap.autocomplete = 'off';
          cap.addEventListener('input', () => {
            bild.caption = cap.value || undefined;
            o.beiAenderung();
          });
          capFeld.append(capLabel, cap);
          info.append(capFeld);
        }

        info.append(
          nachweisFeld(bild.foto, o.art ?? 'verein', (n) => {
            bild.foto = { ...bild.foto, ...n };
            o.beiAenderung();
          }),
          el('p', 'adm-bildkarte__zusammenfassung', `Ausschnitt: ${fotoZusammenfassung(bild.foto)}`),
        );

        const aktionen = el('div', 'adm-bildkarte__aktionen');
        const ausschnitt = knopf('Ausschnitt bearbeiten', 'adm-knopf adm-knopf--leise', `Ausschnitt von Foto ${i + 1} bearbeiten`);
        ausschnitt.textContent = 'Ausschnitt bearbeiten';
        ausschnitt.dataset.aktion = 'ausschnitt';
        ausschnitt.addEventListener('click', () => bearbeiten(i));

        const sortieren = el('div', 'adm-bildkarte__sortieren');
        sortieren.setAttribute('role', 'group');
        sortieren.setAttribute('aria-label', `Reihenfolge von Foto ${i + 1}`);
        const ganzOben = knopf('⤒', 'adm-icon', 'Ganz nach oben');
        ganzOben.dataset.aktion = 'ganz-oben';
        ganzOben.disabled = i === 0;
        ganzOben.addEventListener('click', () => verschieben(i, 0, 'ganz-oben'));
        const hoch = knopf('↑', 'adm-icon', 'Nach oben');
        hoch.dataset.aktion = 'hoch';
        hoch.disabled = i === 0;
        hoch.addEventListener('click', () => verschieben(i, i - 1, 'hoch'));
        const runter = knopf('↓', 'adm-icon', 'Nach unten');
        runter.dataset.aktion = 'runter';
        runter.disabled = i === liste.length - 1;
        runter.addEventListener('click', () => verschieben(i, i + 1, 'runter'));
        const weg = knopf('✕', 'adm-icon adm-icon--gefahr', `Foto ${i + 1} entfernen`);
        weg.dataset.aktion = 'entfernen';
        weg.addEventListener('click', () => entfernen(i));
        sortieren.append(ganzOben, hoch, runter, weg);

        aktionen.append(ausschnitt, sortieren);
        info.append(aktionen);
        li.append(kopf, info);
        return li;
      }),
    );
  }

  zeichnen();
  return {
    setzen(neu: Listenbild[]) {
      liste = neu.map((b) => ({ ...b }));
      fehlerZeile.hidden = true;
      ziel.querySelector('.adm-rueckgaengig')?.remove();
      zeichnen();
    },
    lesen: (): Listenbild[] => liste.map((b) => ({ ...b })),
  };
}
