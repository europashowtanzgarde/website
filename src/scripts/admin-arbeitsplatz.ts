/**
 * Arbeitsfläche der Redaktion: Formular und Live-Vorschau.
 *
 * Anordnung nach verfügbarem Platz (nicht nach Gerät):
 *  - ab 64rem Fensterbreite stehen Formular und Vorschau nebeneinander;
 *    die Vorschau lässt sich vergrößern oder ausblenden,
 *  - darunter öffnet „Vorschau" eine Vollbildansicht. „← Bearbeiten" (oder die
 *    Zurück-Taste des Geräts) führt an dieselbe Stelle im Formular zurück.
 *
 * Die Vorschau zeigt immer eine echte Gerätegröße (Handy 390 × 844,
 * Tablet 768 × 1024, Desktop 1440 × 900). Der iframe hat genau diese Größe;
 * „Einpassen" verkleinert ihn nur optisch, „100 %" zeigt ihn in Originalgröße
 * mit Scrollen. So bleibt die innere Layoutbreite immer die des Geräts.
 *
 * Nichts davon speichert oder veröffentlicht etwas: Der Entwurf wird nur per
 * postMessage an die Vorschauseite im selben Browser übergeben.
 */
import { VORSCHAU_ANSICHTEN, VORSCHAU_GERAETE, VORSCHAU_PFAD, type VorschauAnsicht, type VorschauGeraet } from '../lib/vorschau';

export interface VorschauEntwurf {
  art: 'beitrag' | 'termin' | 'garde' | 'galerie' | 'chronik' | 'startseite' | 'einstellungen';
  id?: string;
  daten: Record<string, unknown>;
  text?: string;
}

export interface ArbeitsplatzOptionen {
  /** Welche Seiten der Website betroffen sind; die erste ist voreingestellt. */
  ansichten: VorschauAnsicht[] | (() => VorschauAnsicht[]);
  /** Aktueller, ungespeicherter Stand des Formulars. */
  entwurf: () => VorschauEntwurf;
  /** Ob gerade ein Formular offen ist (bei Listen-Ansichten: nein). */
  aktiv?: () => boolean;
}

const BREIT = '(min-width: 64rem)';
const SPEICHER = 'redaktion:vorschau';

interface Einstellung {
  geraet: VorschauGeraet;
  massstab: 'einpassen' | '100';
  gross: boolean;
  ausgeblendet: boolean;
}

function einstellungLesen(): Einstellung {
  const standard: Einstellung = {
    // Voreinstellung nach Fenstergröße: auf dem Handy zuerst die Handyansicht.
    geraet: window.innerWidth < 600 ? 'handy' : window.innerWidth < 1200 ? 'tablet' : 'desktop',
    massstab: 'einpassen',
    gross: false,
    ausgeblendet: false,
  };
  try {
    return { ...standard, ...JSON.parse(sessionStorage.getItem(SPEICHER) ?? '{}') };
  } catch {
    return standard;
  }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, klasse = '', text = '') => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
};

const knopf = (text: string, klasse = 'adm-knopf adm-knopf--leise') => {
  const b = el('button', klasse, text);
  b.type = 'button';
  return b;
};

export interface Arbeitsplatz {
  /** Nach dem Öffnen oder Schließen eines Formulars aufrufen. */
  aktualisieren(): void;
  /** Vollbild-Vorschau öffnen (schmale Fenster) bzw. einblenden (breite). */
  oeffnen(): void;
}

export function arbeitsplatzEinrichten(o: ArbeitsplatzOptionen): Arbeitsplatz {
  const html = document.documentElement;
  const breit = window.matchMedia(BREIT);
  const einstellung = einstellungLesen();
  const merken = () => {
    try {
      sessionStorage.setItem(SPEICHER, JSON.stringify(einstellung));
    } catch {
      /* Privater Modus – dann eben ohne Merken. */
    }
  };
  const ansichten = () => (typeof o.ansichten === 'function' ? o.ansichten() : o.ansichten);
  let ansicht: VorschauAnsicht = ansichten()[0];
  let vollbild = false;
  let rueckkehr: { y: number; fokus: HTMLElement | null } | null = null;

  // --- Aufbau ---------------------------------------------------------------
  const bereich = el('aside', 'adm-vorschau');
  bereich.id = 'vorschau';
  bereich.setAttribute('aria-label', 'Vorschau der Website');
  bereich.hidden = true;

  const kopf = el('div', 'adm-vorschau__kopf');
  const zurueck = knopf('← Bearbeiten', 'adm-knopf adm-vorschau__zurueck');
  const ansichtWahl = el('select', 'adm-vorschau__ansicht');
  ansichtWahl.setAttribute('aria-label', 'Seite der Vorschau');
  const geraete = el('div', 'adm-segment');
  geraete.setAttribute('role', 'group');
  geraete.setAttribute('aria-label', 'Gerät der Vorschau');
  const geraeteKnoepfe = (Object.keys(VORSCHAU_GERAETE) as VorschauGeraet[]).map((g) => {
    const k = knopf(VORSCHAU_GERAETE[g].name, 'adm-segment__knopf');
    k.dataset.geraet = g;
    k.addEventListener('click', () => {
      einstellung.geraet = g;
      merken();
      geraetSetzen();
    });
    geraete.append(k);
    return k;
  });
  const massstab = el('div', 'adm-segment');
  massstab.setAttribute('role', 'group');
  massstab.setAttribute('aria-label', 'Maßstab der Vorschau');
  const einpassen = knopf('Einpassen', 'adm-segment__knopf');
  const hundert = knopf('100 %', 'adm-segment__knopf');
  for (const [k, wert] of [[einpassen, 'einpassen'], [hundert, '100']] as const) {
    k.addEventListener('click', () => {
      einstellung.massstab = wert;
      merken();
      skalieren();
    });
    massstab.append(k);
  }
  const gross = knopf('Vergrößern', 'adm-knopf adm-knopf--leise adm-vorschau__breit-nur');
  gross.addEventListener('click', () => {
    einstellung.gross = !einstellung.gross;
    merken();
    anordnen();
  });
  const ausblenden = knopf('Ausblenden', 'adm-knopf adm-knopf--leise adm-vorschau__breit-nur');
  ausblenden.addEventListener('click', () => {
    einstellung.ausgeblendet = true;
    merken();
    anordnen();
    document.getElementById('vorschau-knopf')?.focus();
  });
  kopf.append(zurueck, ansichtWahl, geraete, massstab, gross, ausblenden);

  const info = el('p', 'adm-vorschau__info');
  const infoText = el('span');
  const zustand = el('span', 'adm-vorschau__zustand');
  zustand.setAttribute('role', 'status');
  const erneut = knopf('Erneut laden', 'adm-knopf adm-knopf--leise adm-knopf--klein');
  erneut.hidden = true;
  info.append(infoText, zustand, erneut);

  const flaeche = el('div', 'adm-vorschau__flaeche');
  flaeche.tabIndex = -1;
  const skala = el('div', 'adm-vorschau__skala');
  const rahmen = el('iframe');
  rahmen.title = 'Vorschau der Website';
  // Kein allow-same-origin-Verzicht: Die Vorschau braucht dieselbe Herkunft
  // für den Bildabruf über die geschützte API. Formulare und Navigation
  // unterbindet die Vorschauseite selbst.
  skala.append(rahmen);
  flaeche.append(skala);
  bereich.append(kopf, info, flaeche);
  document.body.append(bereich);

  // Knopf „Vorschau" in der Aktionsleiste.
  const oeffnenKnopf = knopf('Vorschau', 'adm-knopf adm-knopf--leise');
  oeffnenKnopf.id = 'vorschau-knopf';
  oeffnenKnopf.setAttribute('aria-controls', 'vorschau');
  const leisteInnen = document.querySelector('.adm-leiste__innen');
  leisteInnen?.querySelector('.adm-knopf')?.after(oeffnenKnopf);
  oeffnenKnopf.addEventListener('click', () => oeffnen());

  // --- Vorschau laden und befüllen -----------------------------------------
  let bereit = false;
  let wartezeit: number | undefined;
  let senden: number | undefined;

  function fehler(text: string) {
    zustand.textContent = text;
    zustand.classList.add('ist-fehler');
    erneut.hidden = false;
  }

  function laden() {
    bereit = false;
    zustand.classList.remove('ist-fehler');
    zustand.textContent = 'Wird geladen …';
    erneut.hidden = true;
    rahmen.src = `${VORSCHAU_PFAD}${ansicht}/`;
    window.clearTimeout(wartezeit);
    wartezeit = window.setTimeout(() => {
      if (!bereit) fehler('Die Vorschau antwortet nicht.');
    }, 15000);
  }
  erneut.addEventListener('click', laden);

  function entwurfSenden() {
    if (!bereit || bereich.hidden) return;
    try {
      rahmen.contentWindow?.postMessage({ typ: 'redaktion-entwurf', entwurf: o.entwurf() }, location.origin);
    } catch {
      fehler('Die Vorschau konnte nicht aktualisiert werden.');
    }
  }

  function spaeterSenden() {
    window.clearTimeout(senden);
    senden = window.setTimeout(entwurfSenden, 250);
  }

  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin || ev.source !== rahmen.contentWindow) return;
    const typ = (ev.data as { typ?: string })?.typ;
    if (typ === 'redaktion-vorschau-bereit') {
      bereit = true;
      window.clearTimeout(wartezeit);
      zustand.textContent = '';
      entwurfSenden();
    } else if (typ === 'redaktion-vorschau-aktualisiert') {
      zustand.classList.remove('ist-fehler');
      zustand.textContent = 'Aktuell';
      erneut.hidden = true;
    } else if (typ === 'redaktion-vorschau-fehler') {
      fehler('Ein Teil konnte nicht dargestellt werden.');
    } else if (typ === 'redaktion-vorschau-schliessen' && vollbild) {
      schliessen();
    }
  });

  document.addEventListener('redaktion:geaendert', spaeterSenden);
  document.addEventListener('input', (e) => {
    if (!bereich.contains(e.target as Node)) spaeterSenden();
  });
  document.addEventListener('change', (e) => {
    if (!bereich.contains(e.target as Node)) spaeterSenden();
  });

  // --- Gerät und Maßstab ----------------------------------------------------
  function geraetSetzen() {
    const g = VORSCHAU_GERAETE[einstellung.geraet];
    geraeteKnoepfe.forEach((k) => k.setAttribute('aria-pressed', String(k.dataset.geraet === einstellung.geraet)));
    rahmen.width = String(g.breite);
    rahmen.height = String(g.hoehe);
    rahmen.style.width = `${g.breite}px`;
    rahmen.style.height = `${g.hoehe}px`;
    skalieren();
  }

  function skalieren() {
    const g = VORSCHAU_GERAETE[einstellung.geraet];
    einpassen.setAttribute('aria-pressed', String(einstellung.massstab === 'einpassen'));
    hundert.setAttribute('aria-pressed', String(einstellung.massstab === '100'));
    let faktor = 1;
    if (einstellung.massstab === 'einpassen') {
      const platzB = flaeche.clientWidth - 16;
      const platzH = flaeche.clientHeight - 16;
      if (platzB > 0 && platzH > 0) faktor = Math.min(1, platzB / g.breite, platzH / g.hoehe);
    }
    rahmen.style.transform = faktor === 1 ? '' : `scale(${faktor})`;
    skala.style.width = `${Math.round(g.breite * faktor)}px`;
    skala.style.height = `${Math.round(g.hoehe * faktor)}px`;
    bereich.dataset.massstab = einstellung.massstab;
    infoText.textContent = `${g.name} · ${g.breite} × ${g.hoehe} · ${Math.round(faktor * 100)} %`;
  }

  new ResizeObserver(() => {
    if (!bereich.hidden) skalieren();
  }).observe(flaeche);

  // --- Seitenauswahl ----------------------------------------------------------
  function ansichtenAufbauen() {
    const liste = ansichten();
    if (!liste.includes(ansicht)) ansicht = liste[0];
    ansichtWahl.innerHTML = '';
    for (const a of liste) {
      const option = el('option', '', VORSCHAU_ANSICHTEN[a]);
      option.value = a;
      option.selected = a === ansicht;
      ansichtWahl.append(option);
    }
    ansichtWahl.hidden = liste.length < 2;
  }
  ansichtWahl.addEventListener('change', () => {
    ansicht = ansichtWahl.value as VorschauAnsicht;
    laden();
  });

  // --- Anordnung -------------------------------------------------------------
  function anordnen() {
    const formularOffen = o.aktiv ? o.aktiv() : true;
    const nebeneinander = breit.matches && formularOffen && !einstellung.ausgeblendet;
    if (breit.matches && vollbild) vollbildBeenden(false);
    const sichtbar = formularOffen && (nebeneinander || vollbild);
    const warSichtbar = !bereich.hidden;
    bereich.hidden = !sichtbar;
    html.classList.toggle('adm-mit-vorschau', nebeneinander);
    html.classList.toggle('adm-vorschau-gross', nebeneinander && einstellung.gross);
    html.classList.toggle('adm-vorschau-vollbild', vollbild);
    gross.textContent = einstellung.gross ? 'Verkleinern' : 'Vergrößern';
    gross.setAttribute('aria-pressed', String(einstellung.gross));
    // Auf breiten Fenstern ist der Knopf nur nötig, wenn die Vorschau ausgeblendet ist.
    oeffnenKnopf.hidden = !formularOffen || nebeneinander;
    oeffnenKnopf.textContent = breit.matches ? 'Vorschau einblenden' : 'Vorschau';
    if (sichtbar) {
      if (!warSichtbar) {
        ansichtenAufbauen();
        if (!rahmen.src || !rahmen.src.includes(`/${ansicht}/`)) laden();
        else entwurfSenden();
      }
      geraetSetzen();
    }
  }

  function oeffnen() {
    if (breit.matches) {
      einstellung.ausgeblendet = false;
      merken();
      anordnen();
      flaeche.focus({ preventScroll: true });
      return;
    }
    rueckkehr = { y: window.scrollY, fokus: document.activeElement as HTMLElement | null };
    vollbild = true;
    history.pushState({ ...(history.state ?? {}), redaktionVorschau: true }, '');
    anordnen();
    entwurfSenden();
    zurueck.focus({ preventScroll: true });
  }

  function vollbildBeenden(fokusZurueck: boolean) {
    vollbild = false;
    html.classList.remove('adm-vorschau-vollbild');
    if (rueckkehr) {
      const { y, fokus } = rueckkehr;
      rueckkehr = null;
      // Erst nach dem Umbau zurückscrollen, sonst greift die alte Höhe.
      requestAnimationFrame(() => {
        window.scrollTo({ top: y });
        if (fokusZurueck && fokus?.isConnected) fokus.focus({ preventScroll: true });
      });
    }
  }

  function schliessen() {
    if (history.state?.redaktionVorschau) {
      history.back(); // löst popstate aus, das schließt
    } else {
      vollbildBeenden(true);
      anordnen();
    }
  }

  zurueck.addEventListener('click', schliessen);
  window.addEventListener('popstate', () => {
    if (!vollbild) return;
    vollbildBeenden(true);
    anordnen();
  });
  bereich.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && vollbild) {
      e.preventDefault();
      schliessen();
    }
  });
  breit.addEventListener('change', anordnen);

  anordnen();
  return {
    aktualisieren() {
      const warSichtbar = !bereich.hidden;
      anordnen();
      // Anderer Eintrag im selben Bereich: Seite neu laden, damit sie an den
      // richtigen Eintrag springt.
      if (warSichtbar && !bereich.hidden) {
        ansichtenAufbauen();
        laden();
      }
    },
    oeffnen,
  };
}
