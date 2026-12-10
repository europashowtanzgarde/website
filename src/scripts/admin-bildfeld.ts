/**
 * Bildfelder der Redaktion.
 *
 *  - `einzelbild`: ein Foto (Titelbild, Startbild, Gardefoto …)
 *  - `bildliste`:  mehrere Fotos mit Reihenfolge (Galerie, weitere Bilder)
 *
 * Beide zeigen das Foto so, wie es auf der Website erscheint (mit gespeichertem
 * Ausschnitt beschnitten, sonst ganz im Originalformat), und
 * bieten dieselben Aktionen. Die Liste ist ein Raster aus Vorschaubildern;
 * Details klappen am angetippten Foto auf (siehe unten).
 */
import { bilderHochladen, type HochgeladenesBild } from './admin-kern';
import { ausschnittBearbeiten, zuschnittText, ganzesFoto, nachweisFeld, standardNachweis, type Format } from './admin-foto';
import { bildLaden, apiBildAdresse } from '../lib/bildadresse';
import { fotoVariablen, nachweisName, type FotoAngaben, type NachweisArt } from '../lib/foto';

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
      el('p', 'adm-bildkarte__zusammenfassung', zuschnittText(wert.foto)),
      nachweisFeld(wert.foto, o.art ?? 'verein', (n) => {
        if (!wert) return;
        wert = { ...wert, foto: { ...wert.foto, ...n } };
        o.beiAenderung();
      }),
    );
    const aktionen = el('div', 'adm-bildkarte__aktionen');
    const ausschnitt = knopf('Ausschnitt bearbeiten');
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
//
// Raster aus Vorschaubildern statt langer Karten: Auf dem Handy stehen zwei
// Fotos nebeneinander, auf dem Rechner drei bis vier. Antippen eines Fotos
// klappt darunter über die ganze Breite Beschreibung, Fotohinweis und Zuschnitt
// auf – direkt neben dem Foto. Sortieren: am Griff ⠿ ziehen (Finger oder Maus)
// oder den Griff antippen und mit ◀ ▶ schrittweise verschieben (WCAG 2.5.7);
// Tastatur: Pfeiltasten, Pos1 und Ende auf dem Griff.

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

/** Kurzzeile unter dem Vorschaubild: welcher Fotohinweis erscheint. */
function hinweisKurz(foto: FotoAngaben | undefined, art: NachweisArt): string {
  if (foto?.noCredit) return 'ohne Fotohinweis';
  const eigen = nachweisName(foto?.credit);
  if (eigen) return `Foto: ${eigen}`;
  return art === 'verein' && standardNachweis() ? `Foto: ${standardNachweis()}` : 'ohne Fotohinweis';
}

export function bildliste(ziel: HTMLElement, o: BildlisteOptionen) {
  const id = `bl-${++listenZaehler}`;
  const art = o.art ?? 'verein';
  let liste: Listenbild[] = [];
  /** Index des aufgeklappten Fotos. */
  let offen: number | null = null;
  /** Index des Fotos, an dem ◀ ▶ eingeblendet sind. */
  let pfeileBei: number | null = null;
  ziel.classList.add('adm-bildliste');

  const kopf = el('div', 'adm-bildliste__kopf');
  const hinzu = knopf(o.hinzufuegenText ?? '+ Fotos hinzufügen', 'adm-knopf');
  const hinweis = el(
    'p',
    'adm-feld__hinweis',
    'Neue Fotos kommen an den Anfang. Foto antippen für Beschreibung, Fotohinweis und Zuschnitt. Sortieren: am Griff ⠿ ziehen oder den Griff antippen und mit ◀ ▶ verschieben.',
  );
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

  const karte = (i: number) => ol.children[i] as HTMLElement | undefined;
  const fokus = (i: number, aktion: string) =>
    karte(i)?.querySelector<HTMLElement>(`[data-aktion="${aktion}"]`)?.focus({ preventScroll: true });

  let laeuft = false;
  async function hochladen(dateien: File[]) {
    if (laeuft) return;
    laeuft = true;
    hinzu.disabled = true;
    fehlerZeile.hidden = true;
    fortschritt.hidden = false;
    offen = null;
    pfeileBei = null;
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
    if (offen !== null) offen = offen === von ? nach : null;
    if (pfeileBei !== null) pfeileBei = aktion === 'griff' ? null : nach;
    zeichnen();
    o.beiAenderung();
    ansage.textContent = `Foto jetzt an Position ${nach + 1} von ${liste.length}.`;
    // Fokus folgt dem Foto; am Anfang/Ende ist der eigene Pfeil gesperrt → der andere.
    const gegen: Record<string, string> = { vor: 'zurueck', zurueck: 'vor' };
    const ziel = karte(nach)?.querySelector<HTMLButtonElement>(`[data-aktion="${aktion}"]`);
    fokus(nach, ziel?.disabled && gegen[aktion] ? gegen[aktion] : aktion);
    karte(nach)?.scrollIntoView({ block: 'nearest' });
  }

  /** Details eines Fotos auf- oder zuklappen, ohne neu zu zeichnen (Fokus bleibt). */
  function aufklappen(i: number | null) {
    offen = i;
    [...ol.children].forEach((c, n) => {
      const li = c as HTMLElement;
      const auf = n === i;
      li.classList.toggle('ist-offen', auf);
      li.querySelector<HTMLElement>('.adm-bildkarte__info')!.hidden = !auf;
      li.querySelector<HTMLElement>('.adm-bildkarte__bildknopf')!.setAttribute('aria-expanded', String(auf));
    });
    if (i !== null) {
      karte(i)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function pfeileZeigen(i: number | null) {
    pfeileBei = i;
    [...ol.children].forEach((c, n) => {
      const li = c as HTMLElement;
      li.classList.toggle('zeigt-pfeile', n === i);
      li.querySelector<HTMLElement>('.adm-bildkarte__pfeile')!.hidden = n !== i;
      li.querySelector<HTMLElement>('[data-aktion="griff"]')!.setAttribute('aria-expanded', String(n === i));
    });
  }

  // --- Sortieren per Ziehen am Griff --------------------------------------------
  // Erst ab 6 px Bewegung wird gezogen; ein Antippen blendet ◀ ▶ ein.
  type Ziehen = {
    li: HTMLElement;
    von: number;
    platzhalter: HTMLElement;
    versatzX: number;
    versatzY: number;
    x: number;
    y: number;
    schleife: number;
  };
  let bereit: { griff: HTMLElement; x: number; y: number } | null = null;
  let zug: Ziehen | null = null;
  let nachZug = false;

  const leistenHoehe = () => {
    const kopfLeiste = document.querySelector<HTMLElement>('.adm-kopf')?.getBoundingClientRect().bottom ?? 0;
    const fussLeiste = document.querySelector<HTMLElement>('.adm-leiste')?.getBoundingClientRect().top ?? innerHeight;
    return { oben: Math.max(0, kopfLeiste), unten: Math.min(innerHeight, fussLeiste) };
  };

  function platzieren() {
    if (!zug) return;
    const { li, platzhalter, versatzX, versatzY, x, y } = zug;
    li.style.top = `${y - versatzY}px`;
    li.style.left = `${x - versatzX}px`;
    const spalten = getComputedStyle(ol).gridTemplateColumns.split(' ').filter(Boolean).length;
    const andere = [...ol.children].filter((c) => c !== li && c !== platzhalter) as HTMLElement[];
    // Lesereihenfolge: Zeile für Zeile, in der Zeile von links nach rechts.
    const vor = andere.find((c) => {
      const r = c.getBoundingClientRect();
      if (spalten < 2) return y < r.top + r.height / 2;
      return y < r.top || (y < r.bottom && x < r.left + r.width / 2);
    });
    if (vor) {
      if (platzhalter.nextElementSibling !== vor) ol.insertBefore(platzhalter, vor);
    } else if (ol.lastElementChild !== platzhalter) {
      ol.append(platzhalter);
    }
  }

  function mitscrollen() {
    if (!zug) return;
    const { oben, unten } = leistenHoehe();
    const rand = 72;
    let tempo = 0;
    if (zug.y < oben + rand) tempo = -Math.ceil((oben + rand - zug.y) / 6);
    else if (zug.y > unten - rand) tempo = Math.ceil((zug.y - (unten - rand)) / 6);
    if (tempo) {
      scrollBy(0, tempo);
      platzieren();
    }
    zug.schleife = requestAnimationFrame(mitscrollen);
  }

  function zugBeginnen(griff: HTMLElement, x: number, y: number) {
    aufklappen(null);
    pfeileZeigen(null);
    const li = griff.closest('li') as HTMLElement;
    const von = [...ol.children].indexOf(li);
    ol.classList.add('ist-sortieren');
    document.documentElement.classList.add('adm-am-ziehen');
    const r = li.getBoundingClientRect();
    const platzhalter = el('li', 'adm-bildkarte__platzhalter');
    platzhalter.setAttribute('aria-hidden', 'true');
    platzhalter.style.height = `${r.height}px`;
    li.before(platzhalter);
    li.classList.add('ist-gezogen');
    li.style.width = `${r.width}px`;
    zug = { li, von, platzhalter, versatzX: x - r.left, versatzY: y - r.top, x, y, schleife: 0 };
    platzieren();
    navigator.vibrate?.(10);
    zug.schleife = requestAnimationFrame(mitscrollen);
  }

  function zugBeenden(uebernehmen: boolean) {
    bereit = null;
    if (!zug) return;
    const { li, platzhalter, von, schleife } = zug;
    cancelAnimationFrame(schleife);
    const nach = [...ol.children].filter((c) => c !== li).indexOf(platzhalter);
    zug = null;
    nachZug = true;
    platzhalter.remove();
    li.classList.remove('ist-gezogen');
    li.removeAttribute('style');
    ol.classList.remove('ist-sortieren');
    document.documentElement.classList.remove('adm-am-ziehen');
    if (uebernehmen && nach >= 0 && nach !== von) {
      verschieben(von, nach, 'griff');
    } else {
      zeichnen();
      fokus(von, 'griff');
    }
  }

  ol.addEventListener('pointerdown', (e) => {
    const griff = (e.target as HTMLElement).closest<HTMLElement>('[data-aktion="griff"]');
    if (!griff || zug || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    nachZug = false;
    griff.setPointerCapture(e.pointerId);
    bereit = { griff, x: e.clientX, y: e.clientY };
  });
  ol.addEventListener('pointermove', (e) => {
    if (zug) {
      zug.x = e.clientX;
      zug.y = e.clientY;
      platzieren();
      return;
    }
    if (bereit && liste.length > 1 && Math.hypot(e.clientX - bereit.x, e.clientY - bereit.y) > 6) {
      zugBeginnen(bereit.griff, e.clientX, e.clientY);
      bereit = null;
    }
  });
  ol.addEventListener('pointerup', () => zugBeenden(true));
  ol.addEventListener('pointercancel', () => zugBeenden(false));
  ol.addEventListener('keydown', (e) => {
    const griff = (e.target as HTMLElement).closest<HTMLElement>('[data-aktion="griff"]');
    if (!griff || zug) return;
    const i = [...ol.children].indexOf(griff.closest('li')!);
    if (e.key === 'Escape' && pfeileBei !== null) {
      e.preventDefault();
      pfeileZeigen(null);
      return;
    }
    const ziele: Record<string, number> = {
      ArrowUp: i - 1, ArrowLeft: i - 1, ArrowDown: i + 1, ArrowRight: i + 1, Home: 0, End: liste.length - 1,
    };
    if (!(e.key in ziele)) return;
    e.preventDefault();
    verschieben(i, ziele[e.key], 'griff');
  });

  function entfernen(i: number) {
    const [weg] = liste.splice(i, 1);
    offen = null;
    pfeileBei = null;
    zeichnen();
    o.beiAenderung();
    rueckgaengigAnbieten(ziel, 'Foto entfernt.', () => {
      liste.splice(Math.min(i, liste.length), 0, weg);
      zeichnen();
      o.beiAenderung();
      fokus(i, 'oeffnen');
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
    fokus(i, 'ausschnitt');
  }

  function zeichnen() {
    leer.hidden = liste.length > 0;
    ol.replaceChildren(
      ...liste.map((bild, i) => {
        const nr = i + 1;
        const li = el('li', 'adm-bildkarte adm-bildkarte--liste');
        li.setAttribute('aria-label', `Foto ${nr} von ${liste.length}`);
        const infoId = `${id}-info-${i}`;

        // Vorschaubild: zu → Details aufklappen, auf → Zuschnitt öffnen.
        const spalte = el('div', 'adm-bildkarte__bild-spalte');
        const bildBtn = bildKnopf(miniatur(bild.image, bild.foto, 'adm-bildkarte__bild'), '', () => {
          if (offen === i) bearbeiten(i);
          else aufklappen(i);
        });
        bildBtn.dataset.aktion = 'oeffnen';
        bildBtn.setAttribute('aria-controls', infoId);
        bildBtn.setAttribute('aria-expanded', 'false');
        const bildLabel = () =>
          offen === i ? `Ausschnitt von Foto ${nr} bearbeiten` : `Foto ${nr} bearbeiten: Beschreibung, Fotohinweis, Zuschnitt`;
        bildBtn.setAttribute('aria-label', bildLabel());
        bildBtn.title = bildLabel();
        new MutationObserver(() => {
          bildBtn.setAttribute('aria-label', bildLabel());
          bildBtn.title = bildLabel();
        }).observe(li, { attributes: true, attributeFilter: ['class'] });

        const griff = knopf('', 'adm-bildkarte__griff', `Foto ${nr} von ${liste.length} verschieben – ziehen, antippen oder Pfeiltasten`);
        griff.dataset.aktion = 'griff';
        griff.setAttribute('aria-roledescription', 'Griff zum Sortieren');
        griff.setAttribute('aria-expanded', 'false');
        griff.append(el('span', 'adm-bildkarte__griff-zeichen', '⠿'), el('span', '', String(nr)));
        griff.addEventListener('click', () => {
          if (nachZug) {
            nachZug = false;
            return;
          }
          pfeileZeigen(pfeileBei === i ? null : i);
        });

        const pfeile = el('div', 'adm-bildkarte__pfeile');
        pfeile.hidden = true;
        const vor = knopf('◀', 'adm-bildkarte__pfeil', `Foto ${nr} eins nach vorne`);
        vor.dataset.aktion = 'vor';
        vor.disabled = i === 0;
        vor.addEventListener('click', () => verschieben(i, i - 1, 'vor'));
        const zurueck = knopf('▶', 'adm-bildkarte__pfeil', `Foto ${nr} eins nach hinten`);
        zurueck.dataset.aktion = 'zurueck';
        zurueck.disabled = i === liste.length - 1;
        zurueck.addEventListener('click', () => verschieben(i, i + 1, 'zurueck'));
        pfeile.append(vor, zurueck);
        spalte.append(bildBtn, griff, pfeile);

        // Kurzzeilen unter dem Vorschaubild (nur zugeklappt sichtbar).
        const unter = el('div', 'adm-bildkarte__unter');
        const altText = bild.alt?.trim();
        const kurz = el('p', `adm-bildkarte__kurz${altText ? '' : ' ist-fehlend'}`, altText || 'Beschreibung fehlt');
        const quelle = el('p', 'adm-bildkarte__quelle', hinweisKurz(bild.foto, art));
        unter.append(kurz, quelle);

        // Details direkt am Foto.
        const info = el('div', 'adm-bildkarte__info');
        info.id = infoId;
        info.hidden = true;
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
          kurz.textContent = alt.value.trim() || 'Beschreibung fehlt';
          kurz.classList.toggle('ist-fehlend', !alt.value.trim());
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
          nachweisFeld(bild.foto, art, (n) => {
            bild.foto = { ...bild.foto, ...n };
            quelle.textContent = hinweisKurz(bild.foto, art);
            o.beiAenderung();
          }),
          el('p', 'adm-bildkarte__zusammenfassung', zuschnittText(bild.foto)),
        );

        const aktionen = el('div', 'adm-bildkarte__aktionen');
        const ausschnitt = knopf('Ausschnitt bearbeiten', 'adm-knopf adm-knopf--leise', `Ausschnitt von Foto ${nr} bearbeiten`);
        ausschnitt.textContent = 'Ausschnitt bearbeiten';
        ausschnitt.dataset.aktion = 'ausschnitt';
        ausschnitt.addEventListener('click', () => bearbeiten(i));
        const weg = knopf('Entfernen', 'adm-knopf adm-knopf--leise adm-knopf--gefahr', `Foto ${nr} entfernen`);
        weg.textContent = 'Entfernen';
        weg.dataset.aktion = 'entfernen';
        weg.addEventListener('click', () => entfernen(i));
        const fertig = knopf('Fertig', 'adm-knopf adm-knopf--leise', `Foto ${nr} zuklappen`);
        fertig.textContent = 'Fertig';
        fertig.addEventListener('click', () => {
          aufklappen(null);
          fokus(i, 'oeffnen');
        });
        aktionen.append(ausschnitt, weg, fertig);
        info.append(aktionen);

        li.append(spalte, unter, info);
        return li;
      }),
    );
    if (offen !== null && offen < liste.length) aufklappen(offen);
    else offen = null;
    if (pfeileBei !== null && pfeileBei < liste.length) pfeileZeigen(pfeileBei);
    else pfeileBei = null;
  }

  zeichnen();
  return {
    setzen(neu: Listenbild[]) {
      liste = neu.map((b) => ({ ...b }));
      offen = null;
      pfeileBei = null;
      fehlerZeile.hidden = true;
      ziel.querySelector('.adm-rueckgaengig')?.remove();
      zeichnen();
    },
    lesen: (): Listenbild[] => liste.map((b) => ({ ...b })),
  };
}
