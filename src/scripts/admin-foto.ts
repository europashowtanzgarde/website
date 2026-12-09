/**
 * Dialog „Ausschnitt bearbeiten" und Fotohinweis-Feld.
 *
 * Bedienung wie in gängigen Bildbearbeitungen: Das ganze Foto ist zu sehen,
 * darüber liegt ein heller Rahmen. Ecken und Seiten ziehen ändert die Größe,
 * Ziehen im Rahmen verschiebt ihn, Ziehen außerhalb zieht einen neuen Rahmen
 * auf. Ein Format-Chip sperrt das Seitenverhältnis, „Frei" hebt die Sperre auf.
 *
 * Ohne Ziehen (WCAG 2.5.7): Tippen ins Foto setzt den Rahmen an diese Stelle,
 * die Format-Chips setzen den größtmöglichen Rahmen im gewählten Format,
 * „Ganzes Foto" setzt zurück. Tastatur: auf dem Rahmen verschieben die
 * Pfeiltasten, + und − ändern die Größe; auf einer Ecke bewegen die
 * Pfeiltasten diese Ecke (mit Umschalt in größeren Schritten).
 */
import {
  GANZES_FOTO, ausschnittFormat, ausschnittFuerFormat, fotoBereinigen, nachweisName,
  type Ausschnitt, type FotoAngaben, type NachweisArt,
} from '../lib/foto';
import siteDaten from '../data/site.json';
import { api } from './admin-kern';

export interface Format {
  wert: number;
  name: string;
}

export const FORMATE: Format[] = [
  { wert: 3 / 2, name: 'Quer 3:2' },
  { wert: 16 / 9, name: 'Breit 16:9' },
  { wert: 4 / 3, name: 'Quer 4:3' },
  { wert: 1, name: 'Quadrat' },
  { wert: 3 / 4, name: 'Hoch 3:4' },
];

/** Neues Foto: ganzes Bild im Originalformat. */
export function ganzesFoto(ratio: number, vorher?: FotoAngaben): FotoAngaben {
  return { ratio, crop: { ...GANZES_FOTO }, credit: vorher?.credit, noCredit: vorher?.noCredit };
}

/*
  Standard-Fotohinweis: Der Wert aus dem Build gilt nur bis zum ersten Laden
  der aktuellen Website-Einstellungen. So zeigen die Bildkarten sofort den
  in „Einstellungen → Fotograf" gespeicherten Namen, nicht erst nach dem
  nächsten Neuaufbau der Website.
*/
let aktuellerStandard: string | null = null;
const standardHoerer = new Set<() => void>();
let standardGeladen = false;

export function standardNachweis(): string {
  return aktuellerStandard ?? nachweisName((siteDaten as { photoCredit?: string }).photoCredit);
}

/** Neuen Standard übernehmen (nach dem Laden, beim Tippen, nach dem Speichern). */
export function standardNachweisSetzen(name: string | undefined) {
  aktuellerStandard = nachweisName(name);
  for (const hoerer of standardHoerer) hoerer();
}

function standardLaden() {
  if (standardGeladen) return;
  standardGeladen = true;
  api<{ daten: { photoCredit?: string } }>('einstellungen/website')
    .then(({ daten }) => {
      // Hat die Seite den Wert inzwischen selbst gesetzt (Einstellungen), gilt der.
      if (aktuellerStandard === null) standardNachweisSetzen(daten.photoCredit ?? '');
    })
    .catch(() => { /* Build-Stand bleibt als Rückfall */ });
}

/** Kurzbeschreibung des Ausschnitts für die Bildkarte, z. B. „Quer 3:2". */
export function fotoZusammenfassung(foto: FotoAngaben | undefined): string {
  const format = ausschnittFormat(foto);
  if (!foto?.crop) return 'Bisherige Darstellung';
  if (format && foto.ratio && Math.abs(format - foto.ratio) < 0.01 && foto.crop.width > 0.999) return 'Ganzes Foto';
  return formatName(format);
}

/** Zeile unter dem Vorschaubild, in Worten der Redaktion. */
export function zuschnittText(foto: FotoAngaben | undefined): string {
  return foto?.crop ? `Zuschnitt: ${fotoZusammenfassung(foto)}` : 'Noch nicht zugeschnitten';
}

function formatName(format: number | undefined): string {
  if (!format) return 'Ausschnitt';
  const bekannt = FORMATE.find((f) => Math.abs(f.wert - format) < 0.01);
  if (bekannt) return bekannt.name;
  return `Freier Ausschnitt ${format >= 1 ? 'quer' : 'hoch'}`;
}

// --- Fotohinweis ------------------------------------------------------------------

export type Nachweis = Pick<FotoAngaben, 'credit' | 'noCredit'>;

let feldZaehler = 0;

/**
 * Fotohinweis direkt an der Bildkarte: Auswahl plus Eingabe für eine andere
 * Quelle. Meldet jede Änderung als `{ credit?, noCredit? }`.
 */
export function nachweisFeld(
  foto: FotoAngaben | undefined,
  art: NachweisArt,
  beiAenderung: (n: Nachweis) => void,
  bezeichnung = 'Fotohinweis',
): HTMLElement {
  const id = `nachweis-${++feldZaehler}`;
  const feld = document.createElement('div');
  feld.className = 'adm-nachweis';
  feld.innerHTML = `
    <label for="${id}">${bezeichnung}</label>
    <div class="adm-nachweis__zeile">
      <select id="${id}"></select>
      <input type="text" maxlength="160" autocomplete="off" placeholder="Name der Quelle" aria-label="${bezeichnung}: Quelle">
    </div>`;
  const auswahl = feld.querySelector('select')!;
  const eingabe = feld.querySelector('input')!;

  /** Optionen hängen vom aktuellen Standard-Namen ab und folgen ihm live. */
  const optionenSetzen = () => {
    const standard = standardNachweis();
    const vorher = auswahl.value;
    const optionen = art === 'verein' && standard
      ? [['standard', `Foto: ${standard} (Standard)`], ['eigen', 'Andere Quelle …'], ['ohne', 'Kein Hinweis (Logo, Flyer, Dokument)']]
      : [['standard', 'Kein Hinweis (Standard)'], ['eigen', 'Quelle angeben …']];
    auswahl.replaceChildren(...optionen.map(([w, t]) => Object.assign(document.createElement('option'), { value: w, textContent: t })));
    if (vorher && optionen.some(([w]) => w === vorher)) auswahl.value = vorher;
  };
  optionenSetzen();
  let warImDokument = false;
  const hoerer = () => {
    if (feld.isConnected) warImDokument = true;
    // Karte wurde neu gezeichnet und das alte Feld entfernt: abmelden.
    else if (warImDokument) return void standardHoerer.delete(hoerer);
    optionenSetzen();
  };
  standardHoerer.add(hoerer);
  standardLaden();

  const eigen = nachweisName(foto?.credit);
  auswahl.value = foto?.noCredit && art === 'verein' && standardNachweis() ? 'ohne' : eigen ? 'eigen' : 'standard';
  eingabe.value = eigen;
  eingabe.hidden = auswahl.value !== 'eigen';

  const melden = () => {
    const wahl = auswahl.value;
    const name = nachweisName(eingabe.value);
    beiAenderung({
      credit: wahl === 'eigen' && name ? name : undefined,
      noCredit: wahl === 'ohne' || undefined,
    });
  };
  auswahl.addEventListener('change', () => {
    eingabe.hidden = auswahl.value !== 'eigen';
    if (!eingabe.hidden) eingabe.focus();
    melden();
  });
  eingabe.addEventListener('input', melden);
  return feld;
}

// --- Dialog -------------------------------------------------------------------

export interface DialogOptionen {
  /** Anzeigeadresse des Originalfotos. */
  quelle: string;
  foto?: FotoAngaben;
  /** Für Fotos ohne gespeicherte Angaben (älterer Stand). */
  ratio?: number;
  art?: NachweisArt;
  /** Empfohlenes Format für diese Stelle der Website. */
  empfohlen?: Format;
  /** Fotos im Fließtext haben keine Bildkarte: Beschreibung, Unterschrift
      und Fotohinweis stehen dann im Dialog. */
  beschreibung?: { alt: string; caption: string };
  titel?: string;
}

export interface DialogErgebnis {
  foto: FotoAngaben;
  alt?: string;
  caption?: string;
}

type Griff = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const GRIFFE: { griff: Griff; name: string; ecke: boolean }[] = [
  { griff: 'nw', name: 'Ecke oben links', ecke: true },
  { griff: 'n', name: 'Seite oben', ecke: false },
  { griff: 'ne', name: 'Ecke oben rechts', ecke: true },
  { griff: 'e', name: 'Seite rechts', ecke: false },
  { griff: 'se', name: 'Ecke unten rechts', ecke: true },
  { griff: 's', name: 'Seite unten', ecke: false },
  { griff: 'sw', name: 'Ecke unten links', ecke: true },
  { griff: 'w', name: 'Seite links', ecke: false },
];

/** Kleinste Rahmenseite relativ zum Foto. */
const MIN = 0.04;
const begrenzen = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Neuer Rahmen, wenn `griff` zum Punkt `p` (0…1 im Foto) gezogen wird.
 * `k` = Höhe/Breite im Foto-Koordinatensystem bei gesperrtem Format.
 */
export function griffZiehen(s: Ausschnitt, griff: Griff, p: { x: number; y: number }, k: number | null): Ausschnitt {
  const e = griff.includes('e');
  const w = griff.includes('w');
  const n = griff.includes('n');
  const sd = griff.includes('s');
  if (!k) {
    let l = s.x, r = s.x + s.width, t = s.y, b = s.y + s.height;
    if (w) l = begrenzen(p.x, 0, r - MIN);
    if (e) r = begrenzen(p.x, l + MIN, 1);
    if (n) t = begrenzen(p.y, 0, b - MIN);
    if (sd) b = begrenzen(p.y, t + MIN, 1);
    return { x: l, y: t, width: r - l, height: b - t };
  }
  const minB = Math.max(MIN, MIN / k);
  if ((e || w) && (n || sd)) {
    const sx = e ? 1 : -1;
    const sy = sd ? 1 : -1;
    const ax = sx > 0 ? s.x : s.x + s.width;
    const ay = sy > 0 ? s.y : s.y + s.height;
    const maxB = Math.min(sx > 0 ? 1 - ax : ax, (sy > 0 ? 1 - ay : ay) / k);
    const b = begrenzen(Math.max((p.x - ax) * sx, ((p.y - ay) * sy) / k), Math.min(minB, maxB), maxB);
    const h = b * k;
    return { x: sx > 0 ? ax : ax - b, y: sy > 0 ? ay : ay - h, width: b, height: h };
  }
  if (e || w) {
    const sx = e ? 1 : -1;
    const ax = sx > 0 ? s.x : s.x + s.width;
    const maxB = Math.min(sx > 0 ? 1 - ax : ax, 1 / k);
    const b = begrenzen((p.x - ax) * sx, Math.min(minB, maxB), maxB);
    const h = b * k;
    const y = begrenzen(s.y + s.height / 2 - h / 2, 0, 1 - h);
    return { x: sx > 0 ? ax : ax - b, y, width: b, height: h };
  }
  const sy = sd ? 1 : -1;
  const ay = sy > 0 ? s.y : s.y + s.height;
  const minH = minB * k;
  const maxH = Math.min(sy > 0 ? 1 - ay : ay, k);
  const h = begrenzen((p.y - ay) * sy, Math.min(minH, maxH), maxH);
  const b = h / k;
  const x = begrenzen(s.x + s.width / 2 - b / 2, 0, 1 - b);
  return { x, y: sy > 0 ? ay : ay - h, width: b, height: h };
}

let zaehler = 0;

const knopf = (text: string, klasse = 'adm-knopf adm-knopf--leise') => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = klasse;
  b.textContent = text;
  return b;
};

/** Öffnet den Dialog. Ergebnis `null` = abgebrochen. */
export function ausschnittBearbeiten(o: DialogOptionen): Promise<DialogErgebnis | null> {
  return new Promise((fertig) => {
    const id = `foto-dialog-${++zaehler}`;
    const dialog = document.createElement('dialog');
    dialog.className = 'adm-foto-dialog';
    dialog.setAttribute('aria-labelledby', `${id}-titel`);
    dialog.innerHTML = `
      <header class="adm-foto-dialog__kopf">
        <h2 id="${id}-titel">${o.titel ?? 'Ausschnitt bearbeiten'}</h2>
        <p class="adm-feld__hinweis" id="${id}-hilfe">Ecken und Seiten ziehen ändert die Größe, im Rahmen ziehen verschiebt ihn.
          Tippen ins Foto setzt den Rahmen dorthin. Was außerhalb liegt, erscheint nicht auf der Website.</p>
      </header>
      <div class="adm-foto-dialog__haupt">
        <div class="adm-foto-buehne">
          <div class="adm-zuschnitt">
            <img alt="" draggable="false">
            <div class="adm-zuschnitt__rahmen" tabindex="0" role="group" aria-roledescription="Bildausschnitt"
                 aria-label="Ausschnitt. Pfeiltasten verschieben, Plus und Minus ändern die Größe."
                 aria-describedby="${id}-hilfe"></div>
          </div>
          <p class="adm-foto-buehne__lade" role="status">Foto wird geladen …</p>
        </div>
        <div class="adm-foto-dialog__steuerung">
          <div class="adm-foto-formate" role="group" aria-label="Format des Ausschnitts" data-formate></div>
          <p class="adm-foto-ergebnis" data-ergebnis></p>
          <div class="adm-foto-felder" data-felder hidden>
            <div class="adm-feld adm-feld--eng">
              <label for="${id}-alt">Bildbeschreibung</label>
              <input type="text" id="${id}-alt" maxlength="200" autocomplete="off" placeholder="Was ist zu sehen?">
            </div>
            <div class="adm-feld adm-feld--eng">
              <label for="${id}-caption">Bildunterschrift (optional)</label>
              <input type="text" id="${id}-caption" maxlength="300" autocomplete="off">
            </div>
          </div>
        </div>
      </div>
      <footer class="adm-foto-dialog__fuss">
        <span data-ganz></span>
        <span class="adm-foto-dialog__abstand"></span>
        <span data-abbrechen></span>
        <span data-uebernehmen></span>
      </footer>`;

    const $ = <T extends HTMLElement>(s: string) => dialog.querySelector(s) as T;
    const buehne = $<HTMLElement>('.adm-foto-buehne');
    const flaeche = $<HTMLElement>('.adm-zuschnitt');
    const rahmen = $<HTMLElement>('.adm-zuschnitt__rahmen');
    const bild = $<HTMLImageElement>('img');
    const lade = $<HTMLElement>('.adm-foto-buehne__lade');
    const formate = $<HTMLElement>('[data-formate]');
    const ergebnisZeile = $<HTMLElement>('[data-ergebnis]');
    const altEingabe = $<HTMLInputElement>(`#${id}-alt`);
    const captionEingabe = $<HTMLInputElement>(`#${id}-caption`);

    let fotoFormat = o.foto?.ratio ?? o.ratio ?? 1;
    let a: Ausschnitt = o.foto?.crop ? { ...o.foto.crop } : { ...GANZES_FOTO };
    /** Gesperrtes Seitenverhältnis des Rahmens, `null` = frei. */
    let sperre: number | null = null;
    let nachweis: Nachweis = { credit: o.foto?.credit, noCredit: o.foto?.noCredit };
    let bereit = false;

    if (o.beschreibung) {
      const felder = $<HTMLElement>('[data-felder]');
      felder.hidden = false;
      altEingabe.value = o.beschreibung.alt;
      captionEingabe.value = o.beschreibung.caption;
      felder.append(nachweisFeld(o.foto, o.art ?? 'verein', (n) => { nachweis = n; }));
    }

    // --- Griffe -------------------------------------------------------------
    for (const g of GRIFFE) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `adm-zuschnitt__griff adm-zuschnitt__griff--${g.griff}${g.ecke ? ' ist-ecke' : ''}`;
      b.dataset.griff = g.griff;
      b.setAttribute('aria-label', `${g.name} – mit den Pfeiltasten verschieben`);
      // Für die Tastatur genügen die vier Ecken.
      if (!g.ecke) b.tabIndex = -1;
      rahmen.append(b);
    }

    // --- Format -------------------------------------------------------------
    const chips: { knopf: HTMLButtonElement; wert: () => number | null }[] = [];
    const chip = (name: string, wert: () => number | null, hinweis?: string) => {
      const k = knopf(name, 'adm-foto-format');
      if (hinweis) {
        const klein = document.createElement('small');
        klein.textContent = hinweis;
        k.append(klein);
      }
      k.addEventListener('click', () => {
        if (!bereit) return;
        sperre = wert();
        if (sperre) a = ausschnittFuerFormat(a, fotoFormat, sperre, 1);
        zeichnen();
      });
      formate.append(k);
      chips.push({ knopf: k, wert });
    };
    chip('Frei', () => null);
    chip('Original', () => fotoFormat);
    if (o.empfohlen) chip(o.empfohlen.name, () => o.empfohlen!.wert, 'empfohlen');
    for (const f of FORMATE) {
      if (o.empfohlen && Math.abs(f.wert - o.empfohlen.wert) < 0.01) continue;
      chip(f.name, () => f.wert);
    }

    // --- Zeichnen -----------------------------------------------------------
    const rahmenFormat = () => (fotoFormat * a.width) / a.height;
    const k = () => (sperre ? fotoFormat / sperre : null);

    function zeichnen() {
      // Foto so groß wie möglich in die Bühne einpassen.
      const stil = getComputedStyle(buehne);
      const innenB = buehne.clientWidth - parseFloat(stil.paddingLeft) - parseFloat(stil.paddingRight);
      const innenH = buehne.clientHeight - parseFloat(stil.paddingTop) - parseFloat(stil.paddingBottom);
      const b = Math.max(40, Math.min(innenB, innenH * fotoFormat));
      flaeche.style.width = `${b}px`;
      flaeche.style.height = `${b / fotoFormat}px`;
      rahmen.style.left = `${a.x * 100}%`;
      rahmen.style.top = `${a.y * 100}%`;
      rahmen.style.width = `${a.width * 100}%`;
      rahmen.style.height = `${a.height * 100}%`;
      // Bei kleinem Rahmen nur die Ecken zeigen, sonst überlagern sich die Griffe.
      rahmen.classList.toggle('ist-klein', a.width * b < 120 || (a.height * b) / fotoFormat < 120);
      for (const { knopf: c, wert } of chips) {
        const w = wert();
        c.setAttribute('aria-pressed', String(w === null ? sperre === null : sperre !== null && Math.abs(w - sperre) < 0.005));
      }
      const ganz = a.width > 0.999 && a.height > 0.999;
      ergebnisZeile.textContent = ganz
        ? 'Ganzes Foto'
        : `${formatName(rahmenFormat())} · ${Math.round(a.width * 100)} % × ${Math.round(a.height * 100)} % des Fotos`;
    }

    // --- Ziehen -------------------------------------------------------------
    type Modus =
      | { art: 'schieben'; start: Ausschnitt; px: number; py: number }
      | { art: 'griff'; start: Ausschnitt; griff: Griff }
      | { art: 'neu'; ax: number; ay: number; px: number; py: number; bewegt: boolean };
    let modus: Modus | null = null;

    const punkt = (e: PointerEvent) => {
      const r = flaeche.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };

    buehne.addEventListener('pointerdown', (e) => {
      if (!bereit || (e.pointerType === 'mouse' && e.button !== 0) || modus) return;
      const ziel = e.target as HTMLElement;
      const griff = ziel.closest<HTMLElement>('[data-griff]')?.dataset.griff as Griff | undefined;
      const p = punkt(e);
      if (griff) modus = { art: 'griff', start: { ...a }, griff };
      else if (ziel.closest('.adm-zuschnitt__rahmen')) modus = { art: 'schieben', start: { ...a }, px: p.x, py: p.y };
      else modus = { art: 'neu', ax: begrenzen(p.x, 0, 1), ay: begrenzen(p.y, 0, 1), px: e.clientX, py: e.clientY, bewegt: false };
      buehne.setPointerCapture(e.pointerId);
      buehne.classList.add('ist-am-ziehen');
      e.preventDefault();
    });

    buehne.addEventListener('pointermove', (e) => {
      if (!modus) return;
      const p = punkt(e);
      if (modus.art === 'schieben') {
        a = {
          ...a,
          x: begrenzen(modus.start.x + p.x - modus.px, 0, 1 - a.width),
          y: begrenzen(modus.start.y + p.y - modus.py, 0, 1 - a.height),
        };
      } else if (modus.art === 'griff') {
        a = griffZiehen(modus.start, modus.griff, p, k());
      } else {
        if (!modus.bewegt && Math.hypot(e.clientX - modus.px, e.clientY - modus.py) < 8) return;
        modus.bewegt = true;
        const griff = `${p.y < modus.ay ? 'n' : 's'}${p.x < modus.ax ? 'w' : 'e'}` as Griff;
        a = griffZiehen({ x: modus.ax, y: modus.ay, width: 0, height: 0 }, griff, p, k());
      }
      zeichnen();
    });

    const loslassen = (e: PointerEvent) => {
      if (!modus) return;
      if (modus.art === 'neu' && !modus.bewegt && e.type === 'pointerup') {
        // Tippen: Rahmen an diese Stelle setzen.
        a = {
          ...a,
          x: begrenzen(modus.ax - a.width / 2, 0, 1 - a.width),
          y: begrenzen(modus.ay - a.height / 2, 0, 1 - a.height),
        };
        zeichnen();
      }
      modus = null;
      buehne.classList.remove('ist-am-ziehen');
    };
    buehne.addEventListener('pointerup', loslassen);
    buehne.addEventListener('pointercancel', loslassen);

    /** Größe um den Mittelpunkt ändern, Format bleibt. */
    const skalieren = (f: number) => {
      if (!bereit) return;
      const faktor = begrenzen(f, MIN / Math.min(a.width, a.height), 1 / Math.max(a.width, a.height));
      const b = a.width * faktor;
      const h = a.height * faktor;
      a = {
        width: b,
        height: h,
        x: begrenzen(a.x + a.width / 2 - b / 2, 0, 1 - b),
        y: begrenzen(a.y + a.height / 2 - h / 2, 0, 1 - h),
      };
      zeichnen();
    };
    buehne.addEventListener('wheel', (e) => {
      if (!bereit) return;
      e.preventDefault();
      skalieren(e.deltaY < 0 ? 1.06 : 1 / 1.06);
    }, { passive: false });

    // --- Tastatur -----------------------------------------------------------
    rahmen.addEventListener('keydown', (e) => {
      if (!bereit) return;
      const schritt = e.shiftKey ? 0.05 : 0.01;
      const griff = (e.target as HTMLElement).dataset.griff as Griff | undefined;
      const richtung: Record<string, [number, number]> = {
        ArrowLeft: [-schritt, 0], ArrowRight: [schritt, 0], ArrowUp: [0, -schritt], ArrowDown: [0, schritt],
      };
      const r = richtung[e.key];
      if (r && griff) {
        const gx = griff.includes('w') ? a.x : griff.includes('e') ? a.x + a.width : a.x + a.width / 2;
        const gy = griff.includes('n') ? a.y : griff.includes('s') ? a.y + a.height : a.y + a.height / 2;
        a = griffZiehen(a, griff, { x: gx + r[0], y: gy + r[1] }, k());
        zeichnen();
      } else if (r) {
        a = { ...a, x: begrenzen(a.x + r[0], 0, 1 - a.width), y: begrenzen(a.y + r[1], 0, 1 - a.height) };
        zeichnen();
      } else if (e.key === '+' || e.key === '=') {
        skalieren(1.05);
      } else if (e.key === '-') {
        skalieren(1 / 1.05);
      } else {
        return;
      }
      e.preventDefault();
    });

    // --- Fuß ----------------------------------------------------------------
    const ganz = knopf('Ganzes Foto');
    ganz.addEventListener('click', () => {
      if (!bereit) return;
      a = { ...GANZES_FOTO };
      sperre = null;
      zeichnen();
    });
    $<HTMLElement>('[data-ganz]').replaceWith(ganz);
    const abbrechen = knopf('Abbrechen');
    abbrechen.addEventListener('click', () => schliessen(null));
    $<HTMLElement>('[data-abbrechen]').replaceWith(abbrechen);
    const uebernehmen = knopf('Übernehmen', 'adm-knopf');
    uebernehmen.disabled = true;
    uebernehmen.addEventListener('click', () => {
      const foto = fotoBereinigen({ ratio: fotoFormat, crop: a, ...nachweis })!;
      schliessen({
        foto,
        ...(o.beschreibung ? { alt: altEingabe.value.trim(), caption: captionEingabe.value.trim() } : {}),
      });
    });
    $<HTMLElement>('[data-uebernehmen]').replaceWith(uebernehmen);

    let ergebnis: DialogErgebnis | null = null;
    const zurueck = document.activeElement as HTMLElement | null;
    function schliessen(wert: DialogErgebnis | null) {
      ergebnis = wert;
      dialog.close();
    }
    dialog.addEventListener('close', () => {
      beobachter.disconnect();
      dialog.remove();
      document.documentElement.classList.remove('adm-dialog-offen');
      if (zurueck?.isConnected) zurueck.focus({ preventScroll: true });
      fertig(ergebnis);
    }, { once: true });

    const beobachter = new ResizeObserver(() => bereit && zeichnen());

    bild.addEventListener('load', () => {
      fotoFormat = bild.naturalWidth / bild.naturalHeight;
      // Ältere Fotos ohne gespeicherten Ausschnitt: ganzes Foto als Start.
      if (!o.foto?.crop) a = { ...GANZES_FOTO };
      // Passt der Rahmen zu einem Format, ist dieses gesperrt; sonst frei.
      const ganzesBild = a.width > 0.999 && a.height > 0.999;
      const passend = chips.map((c) => c.wert()).find((w) => w !== null && Math.abs(w - rahmenFormat()) < 0.01);
      sperre = ganzesBild ? null : passend ?? null;
      bereit = true;
      lade.hidden = true;
      uebernehmen.disabled = false;
      zeichnen();
      beobachter.observe(buehne);
    }, { once: true });
    bild.addEventListener('error', () => {
      lade.textContent = 'Das Foto konnte nicht geladen werden. Bitte schließe den Dialog und versuche es später erneut.';
    }, { once: true });

    document.body.append(dialog);
    document.documentElement.classList.add('adm-dialog-offen');
    dialog.showModal();
    bild.src = o.quelle;
    rahmen.focus();
  });
}
