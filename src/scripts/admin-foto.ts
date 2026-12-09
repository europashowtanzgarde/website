/**
 * Dialog „Ausschnitt bearbeiten".
 *
 * Bedienung nach gängigen Bildzuschnitt-Werkzeugen (Fotos-Apps, Website-
 * Baukästen): Der Rahmen zeigt genau das Ergebnis auf der Website, das Foto
 * liegt dahinter und lässt sich verschieben und vergrößern. Der Teil außerhalb
 * des Rahmens bleibt abgedunkelt sichtbar, damit man weiß, was wegfällt.
 *
 * Jede Zieh- oder Zwei-Finger-Geste hat eine sichtbare Alternative:
 * Richtungsknöpfe, Plus/Minus, Schieberegler – und auf der Bildfläche die
 * Pfeiltasten (mit Umschalt größere Schritte) sowie + und −.
 */
import {
  GANZES_FOTO, MAX_ZOOM, ausschnittFormat, ausschnittFuerFormat, ausschnittVerschieben, ausschnittZoom,
  fotoBereinigen, fotoVariablen, nachweisName, type Ausschnitt, type FotoAngaben, type NachweisArt,
} from '../lib/foto';
import siteDaten from '../data/site.json';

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

export function standardNachweis(): string {
  return nachweisName((siteDaten as { photoCredit?: string }).photoCredit);
}

/** Kurzbeschreibung für die Bildkarte, z. B. „Quer 3:2 · Foto: Hartmut". */
export function fotoZusammenfassung(foto: FotoAngaben | undefined, art: NachweisArt = 'verein'): string {
  const teile: string[] = [];
  const format = ausschnittFormat(foto);
  if (!foto?.crop) teile.push('Bisherige Darstellung');
  else if (format && foto.ratio && Math.abs(format - foto.ratio) < 0.01 && foto.crop.width > 0.999) teile.push('Ganzes Foto');
  else teile.push(formatName(format));
  if (foto?.noCredit) teile.push('ohne Fotohinweis');
  else if (nachweisName(foto?.credit)) teile.push(`Foto: ${nachweisName(foto?.credit)}`);
  else if (art === 'verein' && standardNachweis()) teile.push(`Foto: ${standardNachweis()} (Standard)`);
  else teile.push('ohne Fotohinweis');
  return teile.join(' · ');
}

function formatName(format: number | undefined): string {
  if (!format) return 'Ausschnitt';
  const bekannt = FORMATE.find((f) => Math.abs(f.wert - format) < 0.01);
  if (bekannt) return bekannt.name;
  return format >= 1 ? `Ausschnitt ${format.toFixed(2).replace('.', ',')}:1` : 'Ausschnitt hoch';
}

export interface DialogOptionen {
  /** Anzeigeadresse des Originalfotos. */
  quelle: string;
  foto?: FotoAngaben;
  /** Für Fotos ohne gespeicherte Angaben (älterer Stand). */
  ratio?: number;
  art?: NachweisArt;
  /** Empfohlenes Format für diese Stelle der Website. */
  empfohlen?: Format;
  /** Zusätzliche Felder für Fotos im Fließtext. */
  beschreibung?: { alt: string; caption: string };
  titel?: string;
}

export interface DialogErgebnis {
  foto: FotoAngaben;
  alt?: string;
  caption?: string;
}

const knopf = (text: string, klasse = 'adm-knopf adm-knopf--leise', label?: string) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = klasse;
  b.textContent = text;
  if (label) {
    b.setAttribute('aria-label', label);
    b.title = label;
  }
  return b;
};

let zaehler = 0;

/** Öffnet den Dialog. Ergebnis `null` = abgebrochen. */
export function ausschnittBearbeiten(o: DialogOptionen): Promise<DialogErgebnis | null> {
  return new Promise((fertig) => {
    const id = `foto-dialog-${++zaehler}`;
    const art = o.art ?? 'verein';
    const standard = standardNachweis();
    const dialog = document.createElement('dialog');
    dialog.className = 'adm-foto-dialog';
    dialog.setAttribute('aria-labelledby', `${id}-titel`);
    dialog.innerHTML = `
      <header class="adm-foto-dialog__kopf">
        <h2 id="${id}-titel">${o.titel ?? 'Ausschnitt bearbeiten'}</h2>
        <p class="adm-feld__hinweis" id="${id}-hilfe">Foto im Rahmen verschieben und vergrößern – per Finger, Maus oder mit den Knöpfen.
          Auf der Bildfläche gehen auch Pfeiltasten sowie + und −. Der Rahmen gilt auf Handy, Tablet und Desktop gleich.</p>
      </header>
      <div class="adm-foto-dialog__haupt">
        <div class="adm-foto-buehne" tabindex="0" role="group" aria-roledescription="Bildausschnitt"
             aria-label="Bildausschnitt. Pfeiltasten verschieben, Plus und Minus vergrößern."
             aria-describedby="${id}-hilfe">
          <div class="adm-foto-buehne__rahmen foto__rahmen foto__rahmen--ausschnitt"><img alt="" draggable="false"></div>
          <p class="adm-foto-buehne__lade" role="status">Foto wird geladen …</p>
        </div>
        <div class="adm-foto-dialog__steuerung">
          <fieldset class="adm-foto-gruppe">
            <legend>Format</legend>
            <div class="adm-foto-formate" data-formate></div>
          </fieldset>
          <fieldset class="adm-foto-gruppe">
            <legend>Größe</legend>
            <div class="adm-foto-zoom">
              <span data-minus></span>
              <input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="1" aria-label="Vergrößerung">
              <span data-plus></span>
            </div>
          </fieldset>
          <fieldset class="adm-foto-gruppe">
            <legend>Verschieben</legend>
            <div class="adm-foto-pfeile" data-pfeile></div>
          </fieldset>
          <div data-beschreibung hidden>
            <div class="adm-feld">
              <label for="${id}-alt">Bildbeschreibung</label>
              <input type="text" id="${id}-alt" maxlength="200" autocomplete="off">
              <p class="adm-feld__hinweis">Was ist zu sehen? Hilft blinden Menschen und Suchmaschinen.</p>
            </div>
            <div class="adm-feld">
              <label for="${id}-caption">Bildunterschrift (optional)</label>
              <input type="text" id="${id}-caption" maxlength="300" autocomplete="off">
            </div>
          </div>
          <fieldset class="adm-foto-gruppe adm-foto-nachweis">
            <legend>Fotohinweis</legend>
            <label class="adm-schalter"><input type="radio" name="${id}-nw" value="standard">
              <span>${art === 'verein' && standard ? `Standard: „Foto: ${standard}"` : 'Kein Hinweis (Standard für Flyer und Dokumente)'}</span></label>
            <label class="adm-schalter"><input type="radio" name="${id}-nw" value="eigen"><span>Andere Quelle</span></label>
            <input type="text" class="adm-foto-nachweis__eingabe" maxlength="160" placeholder="z. B. Name der Fotografin" aria-label="Andere Quelle des Fotos">
            <label class="adm-schalter"><input type="radio" name="${id}-nw" value="ohne"><span>Kein Fotohinweis (Logo, Flyer, Dokument)</span></label>
          </fieldset>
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
    const rahmen = $<HTMLElement>('.adm-foto-buehne__rahmen');
    const bild = $<HTMLImageElement>('img');
    const lade = $<HTMLElement>('.adm-foto-buehne__lade');
    const regler = $<HTMLInputElement>('input[type=range]');
    const formate = $<HTMLElement>('[data-formate]');
    const eigenEingabe = $<HTMLInputElement>('.adm-foto-nachweis__eingabe');
    const radios = [...dialog.querySelectorAll<HTMLInputElement>(`input[name="${id}-nw"]`)];
    const altEingabe = $<HTMLInputElement>(`#${id}-alt`);
    const captionEingabe = $<HTMLInputElement>(`#${id}-caption`);

    let fotoFormat = o.foto?.ratio ?? o.ratio ?? 1;
    let a: Ausschnitt = o.foto?.crop ? { ...o.foto.crop } : { ...GANZES_FOTO };
    let bereit = false;

    // --- Fotohinweis --------------------------------------------------------
    const nachweisArt = o.foto?.noCredit ? 'ohne' : nachweisName(o.foto?.credit) ? 'eigen' : 'standard';
    radios.forEach((r) => { r.checked = r.value === nachweisArt; });
    eigenEingabe.value = nachweisName(o.foto?.credit);
    const nachweisAktualisieren = () => {
      const eigen = radios.find((r) => r.checked)?.value === 'eigen';
      eigenEingabe.hidden = !eigen;
      if (eigen && document.activeElement?.matches(`input[name="${id}-nw"]`)) eigenEingabe.focus();
    };
    radios.forEach((r) => r.addEventListener('change', nachweisAktualisieren));
    eigenEingabe.hidden = nachweisArt !== 'eigen';

    if (o.beschreibung) {
      $<HTMLElement>('[data-beschreibung]').hidden = false;
      altEingabe.value = o.beschreibung.alt;
      captionEingabe.value = o.beschreibung.caption;
    }

    // --- Format -------------------------------------------------------------
    const formatKnoepfe: { knopf: HTMLButtonElement; wert: () => number }[] = [];
    const formatHinzu = (name: string, wert: () => number, hinweis?: string) => {
      const k = knopf(name, 'adm-knopf adm-knopf--leise adm-foto-format');
      if (hinweis) {
        const klein = document.createElement('small');
        klein.textContent = hinweis;
        k.append(klein);
      }
      k.addEventListener('click', () => {
        if (!bereit) return;
        a = ausschnittFuerFormat(a, fotoFormat, wert(), 1);
        zeichnen();
      });
      formate.append(k);
      formatKnoepfe.push({ knopf: k, wert });
    };
    formatHinzu('Original', () => fotoFormat);
    if (o.empfohlen) formatHinzu(o.empfohlen.name, () => o.empfohlen!.wert, 'empfohlen');
    for (const f of FORMATE) {
      if (o.empfohlen && Math.abs(f.wert - o.empfohlen.wert) < 0.01) continue;
      formatHinzu(f.name, () => f.wert);
    }

    // --- Zeichnen -----------------------------------------------------------
    const aktuellesFormat = () => (fotoFormat * a.width) / a.height;
    function zeichnen() {
      const vars = fotoVariablen({ crop: a, ratio: fotoFormat });
      for (const [k, v] of Object.entries(vars)) rahmen.style.setProperty(k, v);
      // Rahmengröße: so groß wie möglich innerhalb der Bühne.
      const breite = buehne.clientWidth - 32;
      const hoehe = buehne.clientHeight - 32;
      const f = aktuellesFormat();
      const w = Math.max(40, Math.min(breite, hoehe * f));
      rahmen.style.setProperty('--rahmen-b', `${w}px`);
      rahmen.style.setProperty('--rahmen-h', `${w / f}px`);
      const z = ausschnittZoom(a, fotoFormat);
      regler.value = String(z);
      regler.setAttribute('aria-valuetext', `${Math.round(z * 100)} Prozent`);
      for (const { knopf: k, wert } of formatKnoepfe) {
        k.setAttribute('aria-pressed', String(Math.abs(wert() - f) < 0.005));
      }
    }

    const zoomen = (z: number) => {
      if (!bereit) return;
      a = ausschnittFuerFormat(a, fotoFormat, aktuellesFormat(), Math.min(MAX_ZOOM, Math.max(1, z)));
      zeichnen();
    };
    const schieben = (dx: number, dy: number) => {
      if (!bereit) return;
      a = ausschnittVerschieben(a, dx * a.width, dy * a.height);
      zeichnen();
    };

    regler.addEventListener('input', () => zoomen(Number(regler.value)));
    $<HTMLElement>('[data-minus]').replaceWith(Object.assign(knopf('−', 'adm-knopf adm-knopf--leise adm-foto-quadrat', 'Verkleinern'), {
      onclick: () => zoomen(ausschnittZoom(a, fotoFormat) / 1.15),
    }));
    $<HTMLElement>('[data-plus]').replaceWith(Object.assign(knopf('+', 'adm-knopf adm-knopf--leise adm-foto-quadrat', 'Vergrößern'), {
      onclick: () => zoomen(ausschnittZoom(a, fotoFormat) * 1.15),
    }));
    const pfeile = $<HTMLElement>('[data-pfeile]');
    for (const [zeichen, label, dx, dy, bereich] of [
      ['↑', 'Ausschnitt nach oben', 0, -0.1, 'hoch'], ['←', 'Ausschnitt nach links', -0.1, 0, 'links'],
      ['→', 'Ausschnitt nach rechts', 0.1, 0, 'rechts'], ['↓', 'Ausschnitt nach unten', 0, 0.1, 'runter'],
    ] as const) {
      const k = knopf(zeichen, 'adm-knopf adm-knopf--leise adm-foto-quadrat', label);
      k.dataset.richtung = bereich;
      k.addEventListener('click', () => schieben(dx, dy));
      pfeile.append(k);
    }

    // --- Zeiger: ziehen und mit zwei Fingern zoomen -------------------------
    const zeiger = new Map<number, { x: number; y: number }>();
    let start: { a: Ausschnitt; abstand?: number; zoom?: number; x: number; y: number } | null = null;
    const abstand = () => {
      const [p, q] = [...zeiger.values()];
      return Math.hypot(p.x - q.x, p.y - q.y);
    };
    buehne.addEventListener('pointerdown', (e) => {
      if (!bereit || (e.pointerType === 'mouse' && e.button !== 0)) return;
      buehne.setPointerCapture(e.pointerId);
      zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
      start = { a: { ...a }, x: e.clientX, y: e.clientY };
      if (zeiger.size === 2) Object.assign(start, { abstand: abstand(), zoom: ausschnittZoom(a, fotoFormat) });
      buehne.classList.add('ist-am-ziehen');
    });
    buehne.addEventListener('pointermove', (e) => {
      if (!start || !zeiger.has(e.pointerId)) return;
      zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (zeiger.size >= 2 && start.abstand) {
        a = ausschnittFuerFormat(a, fotoFormat, aktuellesFormat(), (start.zoom ?? 1) * (abstand() / start.abstand));
      } else {
        const w = rahmen.clientWidth || 1;
        const h = rahmen.clientHeight || 1;
        a = ausschnittVerschieben(start.a, ((start.x - e.clientX) / w) * start.a.width, ((start.y - e.clientY) / h) * start.a.height);
      }
      zeichnen();
    });
    const loslassen = (e: PointerEvent) => {
      zeiger.delete(e.pointerId);
      if (zeiger.size === 0) {
        start = null;
        buehne.classList.remove('ist-am-ziehen');
      } else {
        const [rest] = [...zeiger.values()];
        start = { a: { ...a }, x: rest.x, y: rest.y };
      }
    };
    buehne.addEventListener('pointerup', loslassen);
    buehne.addEventListener('pointercancel', loslassen);
    buehne.addEventListener('wheel', (e) => {
      if (!bereit) return;
      e.preventDefault();
      zoomen(ausschnittZoom(a, fotoFormat) * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
    }, { passive: false });
    buehne.addEventListener('keydown', (e) => {
      const schritt = e.shiftKey ? 0.25 : 0.05;
      const tasten: Record<string, () => void> = {
        ArrowLeft: () => schieben(-schritt, 0), ArrowRight: () => schieben(schritt, 0),
        ArrowUp: () => schieben(0, -schritt), ArrowDown: () => schieben(0, schritt),
        '+': () => zoomen(ausschnittZoom(a, fotoFormat) * 1.1), '=': () => zoomen(ausschnittZoom(a, fotoFormat) * 1.1),
        '-': () => zoomen(ausschnittZoom(a, fotoFormat) / 1.1),
      };
      const tun = tasten[e.key];
      if (tun) {
        e.preventDefault();
        tun();
      }
    });

    // --- Fuß ----------------------------------------------------------------
    const ganz = knopf('Ganzes Foto');
    ganz.addEventListener('click', () => {
      if (!bereit) return;
      a = { ...GANZES_FOTO };
      zeichnen();
    });
    $<HTMLElement>('[data-ganz]').replaceWith(ganz);
    const abbrechen = knopf('Abbrechen');
    abbrechen.addEventListener('click', () => schliessen(null));
    $<HTMLElement>('[data-abbrechen]').replaceWith(abbrechen);
    const uebernehmen = knopf('Übernehmen', 'adm-knopf');
    uebernehmen.disabled = true;
    uebernehmen.addEventListener('click', () => {
      const wahl = radios.find((r) => r.checked)?.value ?? 'standard';
      const eigen = nachweisName(eigenEingabe.value);
      if (wahl === 'eigen' && !eigen) {
        eigenEingabe.setCustomValidity('Bitte gib die Quelle an oder wähle eine andere Option.');
        eigenEingabe.reportValidity();
        eigenEingabe.addEventListener('input', () => eigenEingabe.setCustomValidity(''), { once: true });
        return;
      }
      const foto = fotoBereinigen({
        ratio: fotoFormat,
        crop: a,
        credit: wahl === 'eigen' ? eigen : undefined,
        noCredit: wahl === 'ohne' || undefined,
      })!;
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
      // Bei älteren Fotos ohne gespeichertes Seitenverhältnis bleibt der
      // Ausschnitt das ganze Foto.
      if (!o.foto?.crop) a = { ...GANZES_FOTO };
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
    buehne.focus();
  });
}
