/**
 * Läuft IN der Redaktions-Vorschau (/admin/preview/<ansicht>/, im iframe).
 *
 * Die Seite ist mit den echten Layouts und Komponenten gebaut. Dieses Skript
 * empfängt den ungespeicherten Formularstand aus der Redaktion und setzt ihn
 * in die vorhandenen Elemente ein (Ankerpunkte `data-v…`). Es speichert und
 * veröffentlicht nichts.
 *
 * Sicherheit: Nachrichten werden nur vom eigenen Ursprung und nur vom
 * einbettenden Fenster angenommen. Text wird ausschließlich als Text gesetzt;
 * der Fließtext eines Beitrags läuft durch denselben engen Filter wie beim
 * Bauen der Website (nur Formatierungen der Werkzeugleiste und Fotos aus
 * /uploads/).
 */
import { marked } from 'marked';
import { fotoNachweis, fotoVariablen, type FotoAngaben, type NachweisArt } from '../lib/foto';
import { erlaubteFotoQuelle, fliesstextFotoHtml, fotoTitelLesen } from '../lib/fliesstext-foto';
import { bildLaden } from '../lib/bildadresse';
import { typografieAnwenden } from '../lib/typografie';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Daten = Record<string, any>;
export interface Entwurf {
  art: 'beitrag' | 'termin' | 'garde' | 'galerie' | 'chronik' | 'startseite' | 'einstellungen';
  id?: string;
  daten: Daten;
  text?: string;
}

const eltern = window.parent !== window ? window.parent : null;
let standardNachweis = document.body.dataset.vorschauNachweis ?? '';

/** Nur beim ersten Einsetzen zum bearbeiteten Eintrag scrollen – nicht bei jedem Tastendruck. */
let erstesMal = true;
const hinScrollen = (el: Element, block: ScrollLogicalPosition = 'center') => {
  if (erstesMal) el.scrollIntoView({ block });
};

const melden = (typ: string, extra: Daten = {}) => eltern?.postMessage({ typ, ...extra }, location.origin);
const alle = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  [...root.querySelectorAll<T & Element>(sel)] as T[];
const eins = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector(sel) as T | null;

// --- Grundbausteine ----------------------------------------------------------

function textSetzen(root: ParentNode, schluessel: string, wert: unknown, leerVerstecken = false) {
  for (const el of alle(`[data-v="${schluessel}"]`, root)) {
    const text = wert == null ? '' : String(wert);
    el.textContent = text;
    if (leerVerstecken) el.hidden = !text.trim();
  }
}

function zeileZeigen(root: ParentNode, schluessel: string, sichtbar: boolean) {
  for (const el of alle(`[data-v-zeile="${schluessel}"]`, root)) el.hidden = !sichtbar;
}

function linkSetzen(el: HTMLElement | null, ziel: string | undefined) {
  if (!(el instanceof HTMLAnchorElement)) return;
  const wert = (ziel ?? '').trim();
  if (/^(https?:|mailto:|tel:|\/)/i.test(wert)) el.setAttribute('href', wert);
  else el.removeAttribute('href');
}

const UTC = { timeZone: 'UTC' } as const;
const datum = (iso: unknown): Date | undefined => {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
};
const fmt = (d: Date | undefined, o: Intl.DateTimeFormatOptions) =>
  d ? new Intl.DateTimeFormat('de-DE', { ...UTC, ...o }).format(d) : '';
const datumLang = (d?: Date) => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
const heute = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

/** Hinweisleiste oben in der Vorschau, z. B. für Entwürfe. */
function hinweis(text: string) {
  let leiste = eins('#vorschau-hinweis');
  if (!leiste) {
    leiste = document.createElement('p');
    leiste.id = 'vorschau-hinweis';
    leiste.setAttribute('role', 'status');
    // Am unteren Rand festgesetzt: Die Leiste schiebt die Seite nicht nach unten
    // und verdeckt weder Kopfzeile noch Bildanfang – Umbruch und Höhe bleiben
    // wie auf der Website.
    leiste.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483000;margin:0;padding:.6rem 1rem;'
      + 'background:#fff4c2;color:#3d3200;font:600 .95rem/1.35 system-ui,sans-serif;text-align:center;'
      + 'border-top:1px solid #e3cf6b;pointer-events:none';
    document.body.append(leiste);
  }
  leiste.textContent = text;
  leiste.hidden = !text;
}

// --- Fotos -------------------------------------------------------------------

interface Bild {
  src?: string;
  alt?: string;
  foto?: FotoAngaben;
}

function nachweisSetzen(fotoEl: HTMLElement, foto: FotoAngaben | undefined) {
  const klein = eins('.foto__nachweis', fotoEl);
  if (!klein) return;
  const art = (fotoEl.dataset.fotoArt as NachweisArt) ?? 'verein';
  const text = fotoNachweis(foto, standardNachweis, art);
  klein.textContent = text;
  klein.hidden = !text;
}

/** Setzt Foto, Ausschnitt und Fotohinweis in ein `.foto`-Element. */
function fotoSetzen(fotoEl: HTMLElement | null, bild: Bild) {
  if (!fotoEl) return;
  const img = eins<HTMLImageElement>('img', fotoEl);
  const rahmen = eins('.foto__rahmen', fotoEl);
  if (!img || !rahmen) return;
  if (bild.src) bildLaden(img, bild.src, () => melden('redaktion-bild-fehler'));
  img.alt = bild.alt ?? '';
  img.hidden = !bild.src;

  for (const name of ['--foto-format', '--foto-breite', '--foto-hoehe', '--foto-x', '--foto-y']) {
    rahmen.style.removeProperty(name);
  }
  const variablen = fotoVariablen(bild.foto);
  const mitAusschnitt = Object.keys(variablen).length > 0;
  for (const [k, v] of Object.entries(variablen)) rahmen.style.setProperty(k, v);
  rahmen.classList.toggle('foto__rahmen--ausschnitt', mitAusschnitt);

  fotoEl.dataset.fotoEigen = bild.foto?.credit ?? '';
  if (bild.foto?.noCredit) fotoEl.dataset.fotoOhne = '';
  else delete fotoEl.dataset.fotoOhne;
  nachweisSetzen(fotoEl, bild.foto);
}

/** Fotohinweise der ganzen Seite nach geändertem Standard neu berechnen. */
function alleNachweiseNeu() {
  for (const fotoEl of alle('.foto')) {
    nachweisSetzen(fotoEl, {
      credit: fotoEl.dataset.fotoEigen || undefined,
      noCredit: fotoEl.dataset.fotoOhne !== undefined,
    });
  }
}

/** Eine `.foto`-Vorlage mit den Stil-Kennungen der Komponente beschaffen. */
function fotoVorlage(): HTMLElement | null {
  const tpl = eins<HTMLTemplateElement>('template[data-vorlage="karussell"]');
  const ausVorlage = tpl ? eins('.foto', tpl.content) : null;
  return (ausVorlage ?? eins('.cms-foto'))?.cloneNode(true) as HTMLElement | null;
}

// --- Fließtext ---------------------------------------------------------------

const ERLAUBT = new Set(['P', 'BR', 'STRONG', 'EM', 'UL', 'OL', 'LI', 'H2', 'H3', 'H4', 'A', 'BLOCKQUOTE', 'IMG']);

function fliesstext(markdown: string): DocumentFragment {
  const roh = new DOMParser().parseFromString(String(marked.parse(markdown ?? '', { async: false })), 'text/html');
  // Wie beim Bauen der Website: typografische Anführungszeichen und Striche.
  typografieAnwenden(roh.body);
  const ziel = document.createDocumentFragment();
  const kopieren = (knoten: Node, eltern: Node) => {
    if (knoten.nodeType === Node.TEXT_NODE) {
      eltern.appendChild(document.createTextNode(knoten.textContent ?? ''));
      return;
    }
    if (!(knoten instanceof Element)) return;
    if (!ERLAUBT.has(knoten.tagName)) {
      // Unbekanntes Element auflösen, Text behalten (wie rehype-sanitize).
      knoten.childNodes.forEach((k) => kopieren(k, eltern));
      return;
    }
    if (knoten.tagName === 'IMG') {
      const src = knoten.getAttribute('src');
      if (!erlaubteFotoQuelle(src)) return;
      const { foto, caption } = fotoTitelLesen(knoten.getAttribute('title'));
      const huelle = document.createElement('div');
      huelle.innerHTML = fliesstextFotoHtml({ src, alt: knoten.getAttribute('alt') ?? '', foto, caption }, standardNachweis);
      const figur = huelle.firstElementChild!;
      const img = eins<HTMLImageElement>('img', figur);
      if (img) bildLaden(img, src, () => melden('redaktion-bild-fehler'));
      eltern.appendChild(figur);
      return;
    }
    const kopie = document.createElement(knoten.tagName);
    if (knoten.tagName === 'A') linkSetzen(kopie, knoten.getAttribute('href') ?? '');
    knoten.childNodes.forEach((k) => kopieren(k, kopie));
    // Ein Absatz nur mit Foto wird – wie beim Bauen – zur Abbildung.
    if (kopie.tagName === 'P' && kopie.children.length === 1 && kopie.firstElementChild?.tagName === 'FIGURE'
      && !kopie.textContent?.trim().replace(kopie.firstElementChild.textContent ?? '', '')) {
      eltern.appendChild(kopie.firstElementChild);
      return;
    }
    eltern.appendChild(kopie);
  };
  roh.body.childNodes.forEach((k) => kopieren(k, ziel));
  return ziel;
}

// --- Listen ------------------------------------------------------------------

/** Den Eintrag des Entwurfs in einer Liste finden oder aus einer Vorlage anlegen. */
function eintragBeschaffen(liste: HTMLElement, id: string | undefined, vorlageSelektor: string): HTMLElement | null {
  const vorhanden = eins('[data-entwurf]', document)
    ?? (id ? alle(`[data-eintrag]`).find((el) => el.dataset.eintrag === id && el.matches(vorlageSelektor)) : undefined);
  if (vorhanden) {
    vorhanden.dataset.entwurf = '';
    if (vorhanden.parentElement !== liste) liste.append(vorhanden);
    return vorhanden;
  }
  const vorlage = eins(vorlageSelektor);
  if (!vorlage) return null;
  const neu = vorlage.cloneNode(true) as HTMLElement;
  neu.dataset.entwurf = '';
  neu.dataset.eintrag = id ?? '';
  liste.append(neu);
  return neu;
}

function sortieren(liste: HTMLElement, vergleich: (a: HTMLElement, b: HTMLElement) => number) {
  const kinder = [...liste.children].filter((k) => k instanceof HTMLElement && k.dataset.eintrag !== undefined) as HTMLElement[];
  const sortiert = [...kinder].sort(vergleich);
  if (sortiert.some((k, i) => k !== kinder[i])) {
    const anker = kinder.at(-1)?.nextSibling ?? null;
    for (const k of sortiert) liste.insertBefore(k, anker);
  }
  return sortiert;
}

// --- Beitrag -----------------------------------------------------------------

function beitragDetail(e: Entwurf) {
  const d = e.daten;
  const tag = datum(d.date);
  textSetzen(document, 'title', d.title || 'Neuer Beitrag');
  textSetzen(document, 'datum', d.dateLabel || datumLang(tag));
  for (const el of alle('[data-v="datum"]')) {
    el.hidden = Boolean(d.hideDate);
    el.setAttribute('datetime', d.date ?? '');
  }
  const lead = String(d.lead ?? '');
  textSetzen(document, 'lead', lead);
  textSetzen(document, 'leadImContent', lead);
  zeigeWenn('[data-v="lead"]', Boolean(lead) && !d.leadImContent);
  zeigeWenn('[data-v="leadImContent"]', Boolean(lead) && Boolean(d.leadImContent));
  eins('.post')?.classList.toggle('has-lead-im-content', Boolean(lead) && Boolean(d.leadImContent));

  const behaelter = eins('[data-v-bilder]');
  if (behaelter) {
    const bilder: Bild[] = d.cover
      ? [{ src: d.cover, alt: d.coverAlt, foto: d.coverFoto },
        ...((d.gallery ?? []) as Daten[]).map((g) => ({ src: g.image, alt: g.alt, foto: g.foto }))]
      : [];
    behaelter.hidden = bilder.length === 0;
    bilderEinsetzen(behaelter, bilder, String(d.title ?? ''));
  }

  const prosa = eins('[data-v-html="text"]');
  if (prosa) prosa.replaceChildren(fliesstext(e.text ?? ''));
  hinweis(d.draft ? 'Entwurf: Dieser Beitrag erscheint erst, wenn „Entwurf" ausgeschaltet und gespeichert ist.' : '');
}

function zeigeWenn(selektor: string, sichtbar: boolean) {
  for (const el of alle(selektor)) el.hidden = !sichtbar;
}

let letzteBilder = '';
function bilderEinsetzen(behaelter: HTMLElement, bilder: Bild[], titel: string) {
  const schluessel = JSON.stringify(bilder);
  if (schluessel === letzteBilder) return;
  letzteBilder = schluessel;
  const tpl = eins<HTMLTemplateElement>('template[data-vorlage="karussell"]');
  if (!tpl) return;
  if (bilder.length > 1) {
    const karussell = tpl.content.firstElementChild!.cloneNode(true) as HTMLElement;
    karussell.setAttribute('aria-label', `Bilder zum Beitrag ${titel}`);
    const buehne = eins('.image-carousel__stage', karussell)!;
    const muster = eins('[data-slide]', buehne)!;
    buehne.replaceChildren(...bilder.map((b, i) => {
      const folie = muster.cloneNode(true) as HTMLElement;
      folie.hidden = i !== 0;
      fotoSetzen(eins('.foto', folie), b);
      return folie;
    }));
    const gesamt = eins('[data-total]', karussell);
    if (gesamt) gesamt.textContent = String(bilder.length);
    behaelter.replaceChildren(karussell);
  } else if (bilder.length === 1) {
    const foto = fotoVorlage();
    if (!foto) return;
    fotoSetzen(foto, bilder[0]);
    behaelter.replaceChildren(foto);
  } else {
    behaelter.replaceChildren();
  }
}

function beitragKarten(e: Entwurf, liste: HTMLElement, maxAnzahl?: number, hervorheben = false) {
  const d = e.daten;
  const karte = eintragBeschaffen(liste, e.id, '.post-teaser');
  if (!karte) return;
  karte.dataset.datum = d.date ?? '';
  textSetzen(karte, 'title', d.title || 'Neuer Beitrag');
  textSetzen(karte, 'description', d.description ?? '');
  const zeit = eins('[data-v="datum"]', karte);
  if (zeit) {
    zeit.textContent = d.dateLabel || datumLang(datum(d.date));
    zeit.hidden = Boolean(d.hideDate);
  }
  const medien = eins('.post-teaser__media', karte);
  if (medien && d.cover) {
    let foto = eins('.foto', medien);
    if (!foto) {
      foto = fotoVorlage();
      if (foto) medien.replaceChildren(foto);
    }
    fotoSetzen(foto, { src: d.cover, alt: '', foto: d.coverFoto });
  }
  const sortiert = sortieren(liste, (a, b) => (b.dataset.datum ?? '').localeCompare(a.dataset.datum ?? ''));
  sortiert.forEach((k, i) => {
    if (hervorheben) k.classList.toggle('is-featured', i === 0);
    if (maxAnzahl) k.hidden = i >= maxAnzahl;
  });
  hinScrollen(karte);
  hinweis(d.draft ? 'Entwurf: Dieser Beitrag erscheint erst nach dem Veröffentlichen in der Übersicht.' : '');
}

function beitrag(e: Entwurf) {
  if (eins('[data-v-html="text"]')) return beitragDetail(e);
  const uebersicht = eins('.posts-page__list');
  if (uebersicht) return beitragKarten(e, uebersicht, undefined, true);
  const startseite = eins('[data-v-liste="beitraege"]');
  if (startseite) return beitragKarten(e, startseite, 3);
}

// --- Termin ------------------------------------------------------------------

function termin(e: Entwurf) {
  const d = e.daten;
  const kommend = eins('[data-v-liste="kommend"]');
  const rueckblick = eins('[data-v-liste="rueckblick"]');
  if (!kommend) return;
  // Auf der Startseite gibt es nur „Kommende Termine“ (die nächsten vier).
  const nurKommende = !rueckblick;
  const beginn = datum(d.date);
  const ende = datum(d.endDate);
  const vergangen = (d.endDate || d.date || '9999') < heute;
  const liste = vergangen && rueckblick ? rueckblick : kommend;
  const karte = eintragBeschaffen(liste, e.id, '.event');
  if (!karte) return;
  karte.dataset.datum = d.date ?? '';
  karte.classList.toggle('is-past', vergangen);
  karte.dataset.versteckt = d.public === false || (nurKommende && vergangen) ? '1' : '';
  karte.hidden = karte.dataset.versteckt === '1';

  textSetzen(karte, 'title', d.title || 'Neuer Termin');
  textSetzen(karte, 'location', d.location ?? '');
  const uhr = eins('[data-v-uhrzeit="time"]', karte);
  if (uhr) uhr.textContent = d.time ? `${d.time} Uhr` : '';
  zeileZeigen(karte, 'time', Boolean(d.time));
  textSetzen(karte, 'description', d.description ?? '', true);

  const zeit = eins('time[data-v-datum]', karte);
  if (zeit && beginn) {
    const gleicherMonat = ende && ende.getUTCFullYear() === beginn.getUTCFullYear() && ende.getUTCMonth() === beginn.getUTCMonth();
    const tag = (x: Date) => fmt(x, { day: '2-digit' });
    const monat = (x: Date) => fmt(x, { month: 'short' }).replace('.', '');
    const lang = zeit.dataset.vDatum === 'lang';
    const tagText = gleicherMonat && ende ? `${tag(beginn)} – ${tag(ende)}` : tag(beginn);
    const monatText = lang ? fmt(beginn, { month: 'long' }) : ende && !gleicherMonat ? `${monat(beginn)}–${monat(ende)}` : monat(beginn);
    zeit.setAttribute('datetime', d.date);
    const [spanne, abk] = [eins('span', zeit), eins('abbr', zeit)];
    if (spanne) spanne.textContent = tagText;
    if (abk) { abk.textContent = monatText; abk.title = monatText; }
  }

  const sortiertKommend = sortieren(kommend, (a, b) => (a.dataset.datum ?? '').localeCompare(b.dataset.datum ?? ''));
  if (rueckblick) sortieren(rueckblick, (a, b) => (b.dataset.datum ?? '').localeCompare(a.dataset.datum ?? ''));
  if (nurKommende) {
    // Startseite: nur die nächsten vier öffentlichen Termine.
    let sichtbar = 0;
    for (const k of sortiertKommend) k.hidden = k.dataset.versteckt === '1' || ++sichtbar > 4;
  }
  const hatSichtbare = (l: HTMLElement) => [...l.children].some((k) => !(k as HTMLElement).hidden);
  const leer = eins('[data-v-leer="kommend"]');
  if (leer) leer.hidden = hatSichtbare(kommend);
  kommend.hidden = !hatSichtbare(kommend);
  const programm = eins('[data-v-block="termine"]');
  if (programm) programm.hidden = !hatSichtbare(kommend);
  const block = eins('[data-v-block="rueckblick"]');
  if (block && rueckblick) block.hidden = !hatSichtbare(rueckblick);
  if (!karte.hidden) hinScrollen(karte);
  hinweis(d.public === false ? 'Nicht öffentlich: Dieser Termin erscheint nicht auf der Website.' : '');
}

// --- Garde -------------------------------------------------------------------

function garde(e: Entwurf) {
  const d = e.daten;
  const liste = eins('[data-v-liste="garden"]');
  if (!liste) return;
  const karte = eintragBeschaffen(liste, e.id, '.group-profile');
  if (!karte) return;
  karte.dataset.reihenfolge = String(d.order ?? 99);
  textSetzen(karte, 'name', d.name || 'Neue Garde');
  textSetzen(karte, 'description', d.description ?? '');
  textSetzen(karte, 'ageGroup', d.ageGroup ?? '', true);
  textSetzen(karte, 'trainingTime', d.trainingTime ?? '');
  textSetzen(karte, 'contact', d.contact ?? '');
  zeileZeigen(karte, 'trainingTime', Boolean(d.trainingTime));
  zeileZeigen(karte, 'contact', Boolean(d.contact));
  const fakten = eins('.group-profile__facts', karte);
  if (fakten) fakten.hidden = !d.trainingTime && !d.contact;
  const medien = eins('.group-profile__media', karte);
  if (medien && d.image) {
    let foto = eins('.foto', medien);
    if (!foto) {
      foto = fotoVorlage();
      if (foto) medien.replaceChildren(foto);
    }
    fotoSetzen(foto, { src: d.image, alt: d.imageAlt, foto: d.foto });
  }
  const interesse = eins('.interest', liste);
  sortieren(liste, (a, b) => Number(a.dataset.reihenfolge) - Number(b.dataset.reihenfolge)
    || (eins('[data-v="name"]', a)?.textContent ?? '').localeCompare(eins('[data-v="name"]', b)?.textContent ?? '', 'de'));
  if (interesse) liste.append(interesse);
  hinScrollen(karte);
}

// --- Galerie -----------------------------------------------------------------

function galerie(e: Entwurf) {
  const d = e.daten;
  const bereich = alle('section[data-eintrag]').find((s) => s.dataset.eintrag === e.id);
  const raster = bereich ? eins('[data-v-liste="images"]', bereich) : null;
  const muster = eins('.gallery-card');
  if (!bereich || !raster || !muster) return;
  const bilder = (d.images ?? []) as Daten[];
  bereich.hidden = bilder.length === 0;
  const schluessel = JSON.stringify(bilder);
  if (raster.dataset.entwurf === schluessel) return;
  raster.dataset.entwurf = schluessel;
  raster.replaceChildren(...bilder.map((b) => {
    const karte = muster.cloneNode(true) as HTMLElement;
    karte.classList.toggle('is-youth-crop', Boolean(b.crop169) && !b.foto?.crop);
    const f = b.foto as FotoAngaben | undefined;
    const format = f?.crop && f.ratio ? (f.ratio * f.crop.width) / f.crop.height : b.crop169 ? 16 / 9 : f?.ratio;
    karte.style.setProperty('--image-ratio', String(format ?? 1.5));
    const foto = eins('.foto', karte);
    fotoSetzen(foto, { src: b.image, alt: b.alt, foto: f });
    const img = foto ? eins<HTMLImageElement>('img', foto) : null;
    if (img && !format) {
      img.addEventListener('load', () => karte.style.setProperty('--image-ratio', String(img.naturalWidth / img.naturalHeight)), { once: true });
    }
    return karte;
  }));
  hinScrollen(bereich, 'start');
}

// --- Chronik -----------------------------------------------------------------

function chronik(e: Entwurf) {
  const d = e.daten;
  const liste = eins('ol.timeline');
  if (!liste) return;
  const eintrag = eintragBeschaffen(liste, e.id, 'ol.timeline > li');
  if (!eintrag) return;
  eintrag.dataset.jahr = String(d.year ?? '');
  textSetzen(eintrag, 'year', d.year ?? '');
  textSetzen(eintrag, 'title', d.title || 'Neuer Eintrag');
  textSetzen(eintrag, 'text', d.text ?? '');
  eins('[data-v="title"]', eintrag)?.classList.toggle('timeline__title--nowrap', Boolean(d.nowrap));
  sortieren(liste, (a, b) => (a.dataset.jahr ?? '').localeCompare(b.dataset.jahr ?? '', 'de'));
  hinScrollen(eintrag);
}

// --- Startseite --------------------------------------------------------------

function startseite(e: Entwurf) {
  const s = (e.daten.startseite ?? {}) as Daten;
  const a = (e.daten.anlass ?? {}) as Daten;

  fotoSetzen(eins('[data-v-foto="heroImage"]'), { src: s.heroImage, alt: s.heroImageAlt, foto: s.heroFoto });
  textSetzen(document, 'heroKicker', s.heroKicker ?? '', true);

  const notiz = (s.notice ?? {}) as Daten;
  const band = eins('[data-v-block="notice"]');
  if (band) band.hidden = !(notiz.enabled && String(notiz.text ?? '').trim());
  textSetzen(document, 'notice.text', notiz.text ?? '');
  const link = eins('[data-v-link="notice.link"]');
  if (link) {
    link.textContent = notiz.linkLabel ?? '';
    linkSetzen(link, notiz.link);
    link.hidden = !(notiz.link && notiz.linkLabel);
  }

  const block = eins('[data-v-block="anlass"]');
  if (block) block.hidden = !a.enabled;
  zeileZeigen(document, 'anlass.image', Boolean(a.image));
  if (a.image) fotoSetzen(eins('[data-v-foto="anlass.image"]'), { src: a.image, alt: a.imageAlt, foto: a.foto });
  textSetzen(document, 'anlass.eyebrow', a.eyebrow ?? '', true);
  textSetzen(document, 'anlass.title', a.title ?? '');
  textSetzen(document, 'anlass.text', a.text ?? '', true);
  textSetzen(document, 'anlass.footnote', a.footnote ?? '', true);
  const fakten = eins('[data-v-fakten="anlass.facts"]');
  if (fakten) {
    const liste = ((a.facts ?? []) as Daten[]).filter((f) => f.label || f.value);
    const muster = fakten.firstElementChild;
    if (muster) {
      fakten.replaceChildren(...(liste.length ? liste : [{}]).map((f) => {
        const zeile = muster.cloneNode(true) as HTMLElement;
        const dt = eins('dt', zeile);
        const dd = eins('dd', zeile);
        if (dt) dt.textContent = f.label ?? '';
        if (dd) dd.textContent = f.value ?? '';
        return zeile;
      }));
    }
    fakten.hidden = liste.length === 0;
  }
}

// --- Website-Einstellungen ---------------------------------------------------

function einstellungen(e: Entwurf) {
  const d = e.daten;
  if (typeof d.photoCredit === 'string' && d.photoCredit !== standardNachweis) {
    standardNachweis = d.photoCredit;
    alleNachweiseNeu();
  }
  for (const feld of ['name', 'claim', 'email', 'location', 'footerText']) textSetzen(document, feld, d[feld] ?? '');
  for (const el of alle('[data-v-mail="email"]')) linkSetzen(el, d.email ? `mailto:${d.email}` : '');

  const k = (d.kontakt ?? {}) as Daten;
  const absaetze = eins('[data-v-absaetze="kontakt.intro"]');
  if (absaetze) {
    const muster = absaetze.firstElementChild ?? document.createElement('p');
    absaetze.replaceChildren(...((k.intro ?? []) as string[]).map((t) => {
      const p = muster.cloneNode(false) as HTMLElement;
      p.textContent = t;
      return p;
    }));
  }
  const zeilen = (el: HTMLElement | null, texte: string[]) => {
    if (!el) return;
    el.replaceChildren();
    texte.forEach((t, i) => {
      if (i > 0) el.append(document.createElement('br'));
      el.append(document.createTextNode(t));
    });
  };
  const adresse = (k.adresse ?? []) as string[];
  zeilen(eins('[data-v-zeilen="kontakt.adresse"]'), adresse);
  zeileZeigen(document, 'kontakt.adresse', adresse.length > 0);
  const telefon = ((k.telefon ?? []) as Daten[]).filter((t) => t.name && t.nummer);
  zeilen(eins('[data-v-telefon="kontakt.telefon"]'), telefon.map((t) => `${t.name}: ${t.nummer}`));
  zeileZeigen(document, 'kontakt.telefon', telefon.length > 0);
  const insta = (d.social ?? {}).instagram as string | undefined;
  linkSetzen(eins('[data-v-link="social.instagram"]'), insta);
  zeileZeigen(document, 'social.instagram', Boolean(insta));
  zeileZeigen(document, 'kontakt.bild', Boolean(k.bild));
  if (k.bild) fotoSetzen(eins('[data-v-foto="kontakt.bild"]'), { src: k.bild, alt: k.bildAlt, foto: k.foto });

  const standard = eins('[data-v-nachweis-standard]');
  if (standard) {
    const name = String(d.photoCredit ?? '').trim().replace(/^Fotos?\s*:?\s+/i, '');
    standard.textContent = name
      ? `Fotos, soweit nicht anders angegeben: ${name}.`
      : 'Die Bildnachweise stehen direkt beim jeweiligen Foto.';
  }
  const imp = (d.impressum ?? {}) as Daten;
  for (const feld of ['verein', 'vertretenDurch', 'strasse', 'plzOrt', 'register']) {
    textSetzen(document, `impressum.${feld}`, imp[feld] ?? '');
  }
}

// --- Verdrahtung -------------------------------------------------------------

const BEREICHE: Record<Entwurf['art'], (e: Entwurf) => void> = {
  beitrag, termin, garde, galerie, chronik, startseite, einstellungen,
};

if (eltern) {
  document.documentElement.dataset.redaktionsvorschau = '';

  // Der iframe scrollt immer; ein klassischer Scrollbalken (Windows: 15 px)
  // verengte die Seite und ließe Zeilen anders umbrechen als auf dem Handy mit
  // schwebendem Balken. Scrollen per Rad, Touch und Tastatur bleibt möglich.
  const balken = document.createElement('style');
  balken.textContent = 'html:root{scrollbar-width:none}html::-webkit-scrollbar{display:none}';
  document.head.append(balken);

  // Links und Formulare führen in der Vorschau nirgendwohin.
  document.addEventListener('click', (ev) => {
    const link = (ev.target as Element | null)?.closest?.('a[href]');
    if (link && !link.getAttribute('href')?.startsWith('#')) ev.preventDefault();
  });
  document.addEventListener('submit', (ev) => ev.preventDefault());
  // Escape schließt die Vorschau auch, wenn der Fokus im iframe liegt.
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') melden('redaktion-vorschau-schliessen');
  });

  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin || ev.source !== eltern) return;
    const nachricht = ev.data as { typ?: string; entwurf?: Entwurf };
    if (nachricht?.typ !== 'redaktion-entwurf' || !nachricht.entwurf) return;
    const { entwurf } = nachricht;
    try {
      const anwenden = BEREICHE[entwurf.art];
      if (!anwenden) throw new Error(`Unbekannter Bereich: ${entwurf.art}`);
      anwenden(entwurf);
      erstesMal = false;
      melden('redaktion-vorschau-aktualisiert', { breite: document.documentElement.clientWidth });
    } catch (fehler) {
      console.error('Vorschau konnte nicht aktualisiert werden', fehler);
      melden('redaktion-vorschau-fehler');
    }
  });

  melden('redaktion-vorschau-bereit', { breite: document.documentElement.clientWidth });
}
