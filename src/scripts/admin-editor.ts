/**
 * Kleiner Formatier-Editor für Beitragstexte.
 *
 * Gespeichert wird weiterhin Markdown – die Beiträge bleiben damit in GitHub
 * lesbar und lassen sich auch dort bearbeiten. Der Editor wandelt beim Laden
 * nach HTML und beim Speichern zurück.
 *
 * Bewusst auf wenige Formate begrenzt (fett, kursiv, Listen, zwei
 * Überschriftenebenen, Link). Alles andere wird beim Einfügen verworfen –
 * sonst landet Fremd-Markup aus Word oder von Webseiten im Repository.
 * Zusätzlich filtert der Seitenaufbau noch einmal (rehype-sanitize), damit die
 * Sperre auch bei direkter Bearbeitung über GitHub greift.
 */
import { marked } from 'marked';
import TurndownService from 'turndown';
import { bilderHochladen } from './admin-kern';
import { ausschnittBearbeiten, zuschnittText, ganzesFoto, standardNachweis } from './admin-foto';
import { miniatur } from './admin-bildfeld';
import { apiBildAdresse } from '../lib/bildadresse';
import { erlaubteFotoQuelle, fotoMarkdown, fotoTitelKodieren, fotoTitelLesen } from '../lib/fliesstext-foto';
import { nachweisName, type FotoAngaben } from '../lib/foto';

const nachMarkdown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
});

// Fotos im Fließtext: Das Bedienelement im Editor wird wieder zu einer
// Markdown-Bildzeile mit Ausschnitt und Bildunterschrift im Titel.
nachMarkdown.addRule('fliesstextFoto', {
  filter: (knoten) => knoten.nodeName === 'FIGURE' && (knoten as HTMLElement).classList.contains('adm-fliesstext-foto'),
  replacement: (_inhalt, knoten) => {
    const f = knoten as HTMLElement;
    const { foto, caption } = fotoTitelLesen(f.dataset.titel);
    return `\n\n${fotoMarkdown({ src: f.dataset.src ?? '', alt: f.dataset.alt ?? '', foto, caption })}\n\n`;
  },
});

/** Erlaubte Elemente. Alles Übrige wird beim Einfügen zu reinem Text. */
const ERLAUBT = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'UL', 'OL', 'LI', 'H2', 'H3', 'A', 'BLOCKQUOTE']);

export interface EditorGriff {
  /** Aktuellen Inhalt als Markdown lesen. */
  lesen(): string;
  /** Markdown laden. */
  setzen(markdown: string): void;
  /** Vorschau-HTML für die Anzeige. */
  vorschau(): string;
}

export function editorAufbauen(
  bereich: HTMLElement,
  werkzeugleiste: HTMLElement,
  beiAenderung: () => void,
): EditorGriff {
  bereich.contentEditable = 'true';
  bereich.setAttribute('role', 'textbox');
  bereich.setAttribute('aria-multiline', 'true');

  const fotos = fotosEinrichten(bereich, beiAenderung);
  werkzeuge(werkzeugleiste, bereich, beiAenderung, fotos.einfuegen);

  bereich.addEventListener('input', beiAenderung);

  // Einfügen immer bereinigen: aus Word oder dem Web kommt sonst fremdes
  // Markup mit Schriftgrößen, Farben und teils sogar Skripten mit.
  bereich.addEventListener('paste', (e) => {
    e.preventDefault();
    const html = e.clipboardData?.getData('text/html');
    const text = e.clipboardData?.getData('text/plain') ?? '';
    const sauber = html ? saeubern(html) : escapeText(text);
    document.execCommand('insertHTML', false, sauber);
    beiAenderung();
  });

  return {
    lesen: () => nachMarkdown.turndown(bereich.innerHTML).trim(),
    setzen: (markdown: string) => {
      bereich.innerHTML = markdown.trim() ? String(marked.parse(markdown, { async: false })) : '<p></p>';
      fotos.umwandeln();
    },
    vorschau: () => bereich.innerHTML,
  };
}

function werkzeuge(leiste: HTMLElement, bereich: HTMLElement, beiAenderung: () => void, fotoEinfuegen: () => void) {
  /*
    Sichtbare Wörter statt Abkürzungen („F", „K", „Kleiner" waren unklar).
    Jede Beschriftung zeigt ihre Wirkung: „Fett" ist fett, „Kursiv" kursiv.
    Gruppen trennen Zeichen-, Absatz- und Einfüge-Befehle; aktive Formate
    werden hervorgehoben (aria-pressed).
  */
  type Werkzeug = { text: string; titel: string; klasse: string; tun: () => void; aktiv?: () => boolean };
  const block = () => (document.queryCommandValue('formatBlock') || '').toLowerCase();
  const gruppen: Werkzeug[][] = [
    [
      { text: 'Fett', titel: 'Fett', klasse: 'ist-fett', tun: () => befehl('bold'), aktiv: () => document.queryCommandState('bold') },
      { text: 'Kursiv', titel: 'Kursiv', klasse: 'ist-kursiv', tun: () => befehl('italic'), aktiv: () => document.queryCommandState('italic') },
    ],
    [
      { text: 'Überschrift', titel: 'Zwischenüberschrift', klasse: 'ist-titel', tun: () => befehl('formatBlock', 'h2'), aktiv: () => block() === 'h2' },
      { text: 'Kleine Überschrift', titel: 'Kleine Zwischenüberschrift', klasse: 'ist-untertitel', tun: () => befehl('formatBlock', 'h3'), aktiv: () => block() === 'h3' },
      { text: 'Normaler Text', titel: 'Normaler Absatz ohne Überschrift', klasse: '', tun: () => befehl('formatBlock', 'p') },
    ],
    [
      { text: '• Liste', titel: 'Aufzählung', klasse: '', tun: () => befehl('insertUnorderedList'), aktiv: () => document.queryCommandState('insertUnorderedList') },
      { text: '1. Liste', titel: 'Nummerierte Liste', klasse: '', tun: () => befehl('insertOrderedList'), aktiv: () => document.queryCommandState('insertOrderedList') },
    ],
    [
      { text: 'Link', titel: 'Markierten Text verlinken', klasse: 'ist-link', tun: () => link() },
      { text: '+ Foto', titel: 'Foto an der Schreibmarke einfügen', klasse: 'ist-foto', tun: fotoEinfuegen },
    ],
  ];

  const mitZustand: [HTMLButtonElement, () => boolean][] = [];
  const zustandZeigen = () => {
    const drin = bereich.contains(document.getSelection()?.anchorNode ?? null);
    for (const [b, aktiv] of mitZustand) b.setAttribute('aria-pressed', String(drin && aktiv()));
  };
  document.addEventListener('selectionchange', zustandZeigen);

  for (const gruppe of gruppen) {
    const g = document.createElement('div');
    g.className = 'adm-werkzeuge__gruppe';
    g.setAttribute('role', 'group');
    leiste.append(g);
    for (const k of gruppe) {
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.textContent = k.text;
    knopf.title = k.titel;
    if (k.klasse) knopf.className = k.klasse;
    if (k.titel !== k.text) knopf.setAttribute('aria-label', k.titel);
    if (k.aktiv) {
      knopf.setAttribute('aria-pressed', 'false');
      mitZustand.push([knopf, k.aktiv]);
    }

    /*
      Entscheidend: `pointerdown` abfangen und den Standard verhindern.
      Sonst verliert der Textbereich beim Antippen den markierten Text, und
      die Formatierung greift ins Leere – der klassische Fehler
      selbstgebauter Editoren, besonders auf Touch-Geräten.
    */
    knopf.addEventListener('pointerdown', (e) => e.preventDefault());
    knopf.addEventListener('click', (e) => {
      e.preventDefault();
      bereich.focus();
      k.tun();
      beiAenderung();
      zustandZeigen();
    });
    g.append(knopf);
    }
  }
}

function befehl(name: string, wert?: string) {
  document.execCommand(name, false, wert);
}

function link() {
  const auswahl = window.getSelection();
  if (!auswahl || auswahl.isCollapsed) {
    window.alert('Bitte markiere zuerst den Text, der zum Link werden soll.');
    return;
  }
  const ziel = window.prompt('Wohin soll der Link führen?', 'https://');
  if (!ziel) return;
  if (!/^(https?:|mailto:|tel:|\/)/i.test(ziel)) {
    window.alert('Bitte gib eine vollständige Adresse an, die mit https:// beginnt.');
    return;
  }
  befehl('createLink', ziel);
}

/** Fremdes HTML auf die erlaubten Elemente zurückschneiden. */
function saeubern(html: string): string {
  const vorlage = document.createElement('div');
  vorlage.innerHTML = html;

  const gehen = (knoten: Element) => {
    for (const kind of [...knoten.children]) {
      gehen(kind);
      if (!ERLAUBT.has(kind.tagName)) {
        // Element auflösen, Inhalt behalten.
        kind.replaceWith(...kind.childNodes);
        continue;
      }
      // Alle Attribute entfernen; bei Links nur eine unbedenkliche Adresse behalten.
      const href = kind.tagName === 'A' ? kind.getAttribute('href') : null;
      for (const attr of [...kind.attributes]) kind.removeAttribute(attr.name);
      if (href && /^(https?:|mailto:|tel:|\/)/i.test(href)) kind.setAttribute('href', href);
    }
  };
  gehen(vorlage);
  return vorlage.innerHTML;
}

function escapeText(text: string): string {
  const p = document.createElement('p');
  p.textContent = text;
  return p.outerHTML;
}

// --- Fotos im Fließtext ------------------------------------------------------

const knopfBauen = (text: string, aktion: string, label: string, klasse = 'adm-knopf adm-knopf--leise adm-knopf--klein') => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = klasse;
  b.textContent = text;
  b.dataset.fotoAktion = aktion;
  b.setAttribute('aria-label', label);
  b.title = label;
  return b;
};

/**
 * Ein Foto erscheint im Editor als feste Karte (nicht editierbar) mit
 * sichtbaren Knöpfen zum Bearbeiten, Verschieben und Entfernen – Ziehen ist
 * nicht nötig.
 */
function fotoKarte(src: string, alt: string, foto: FotoAngaben | undefined, caption: string | undefined): HTMLElement {
  const figur = document.createElement('figure');
  figur.className = 'adm-fliesstext-foto';
  figur.contentEditable = 'false';
  figur.dataset.src = src;
  figur.dataset.alt = alt;
  figur.dataset.titel = fotoTitelKodieren(foto, caption);
  figur.append(miniatur(src, foto, 'adm-fliesstext-foto__bild'));
  const info = document.createElement('figcaption');
  info.className = 'adm-fliesstext-foto__info';
  const titel = document.createElement('p');
  titel.className = 'adm-fliesstext-foto__titel';
  titel.textContent = alt ? `Foto: ${alt}` : 'Foto ohne Bildbeschreibung';
  const meta = document.createElement('p');
  meta.className = 'adm-bildkarte__zusammenfassung';
  const hinweis = foto?.noCredit ? 'ohne Fotohinweis'
    : nachweisName(foto?.credit) ? `Foto: ${nachweisName(foto?.credit)}`
    : standardNachweis() ? `Foto: ${standardNachweis()} (Standard)` : '';
  meta.textContent = [caption ? `Unterschrift: ${caption}` : '', zuschnittText(foto), hinweis].filter(Boolean).join(' · ');
  const knoepfe = document.createElement('div');
  knoepfe.className = 'adm-fliesstext-foto__aktionen';
  knoepfe.append(
    knopfBauen('Bearbeiten', 'bearbeiten', 'Foto bearbeiten: Ausschnitt, Beschreibung, Fotohinweis'),
    knopfBauen('↑', 'hoch', 'Foto einen Absatz nach oben', 'adm-icon'),
    knopfBauen('↓', 'runter', 'Foto einen Absatz nach unten', 'adm-icon'),
    knopfBauen('Entfernen', 'entfernen', 'Foto aus dem Text entfernen', 'adm-knopf adm-knopf--gefahr adm-knopf--klein'),
  );
  info.append(titel, meta, knoepfe);
  figur.append(info);
  return figur;
}

function fotosEinrichten(bereich: HTMLElement, beiAenderung: () => void) {
  const status = document.createElement('p');
  status.className = 'adm-fortschritt';
  status.setAttribute('role', 'status');
  bereich.closest('.adm-editor-huelle')?.after(status);

  let gemerkt: Range | null = null;
  const auswahlMerken = () => {
    const a = window.getSelection();
    gemerkt = a && a.rangeCount && bereich.contains(a.getRangeAt(0).startContainer) ? a.getRangeAt(0).cloneRange() : null;
  };

  const datei = document.createElement('input');
  datei.type = 'file';
  datei.accept = 'image/*';
  datei.hidden = true;
  document.body.append(datei);

  /** Direktes Kind des Editors, nach dem eingefügt wird. */
  const block = (r: Range | null): Element | null => {
    let k: Node | null = r?.startContainer ?? null;
    while (k && k.parentNode !== bereich) k = k.parentNode;
    return k instanceof Element ? k : null;
  };

  async function bearbeiten(figur: HTMLElement, neu = false) {
    const src = figur.dataset.src ?? '';
    const { foto, caption } = fotoTitelLesen(figur.dataset.titel);
    const ergebnis = await ausschnittBearbeiten({
      quelle: apiBildAdresse(src),
      foto,
      art: 'verein',
      titel: neu ? 'Foto im Text: Ausschnitt und Beschreibung' : 'Foto im Text bearbeiten',
      beschreibung: { alt: figur.dataset.alt ?? '', caption: caption ?? '' },
    });
    if (!ergebnis) {
      figur.querySelector<HTMLButtonElement>('[data-foto-aktion="bearbeiten"]')?.focus();
      return;
    }
    const ersatz = fotoKarte(src, ergebnis.alt ?? '', ergebnis.foto, ergebnis.caption);
    figur.replaceWith(ersatz);
    beiAenderung();
    ersatz.querySelector<HTMLButtonElement>('[data-foto-aktion="bearbeiten"]')?.focus();
  }

  datei.addEventListener('change', async () => {
    const dateien = [...(datei.files ?? [])];
    datei.value = '';
    if (!dateien.length) return;
    status.textContent = 'Foto wird verkleinert und hochgeladen …';
    const { bilder, fehler } = await bilderHochladen(dateien.slice(0, 1), 'uploads', () => {});
    if (fehler.length || !bilder[0]) {
      status.textContent = `Das Foto wurde nicht hochgeladen: ${fehler[0]?.meldung ?? 'Unbekannter Fehler.'} Dein Text bleibt erhalten.`;
      status.setAttribute('role', 'alert');
      return;
    }
    status.setAttribute('role', 'status');
    status.textContent = 'Foto eingefügt.';
    const figur = fotoKarte(bilder[0].referenz, '', ganzesFoto(bilder[0].ratio), undefined);
    const nach = block(gemerkt);
    if (nach) nach.after(figur);
    else bereich.append(figur);
    // Nach dem Foto muss man weiterschreiben können.
    if (!figur.nextElementSibling) {
      const p = document.createElement('p');
      p.append(document.createElement('br'));
      figur.after(p);
    }
    beiAenderung();
    figur.scrollIntoView({ block: 'center' });
    await bearbeiten(figur, true);
  });

  bereich.addEventListener('click', (e) => {
    const knopf = (e.target as Element).closest<HTMLButtonElement>('[data-foto-aktion]');
    const figur = knopf?.closest<HTMLElement>('.adm-fliesstext-foto');
    if (!knopf || !figur) return;
    e.preventDefault();
    const aktion = knopf.dataset.fotoAktion;
    if (aktion === 'bearbeiten') {
      bearbeiten(figur);
      return;
    }
    if (aktion === 'hoch' && figur.previousElementSibling) figur.previousElementSibling.before(figur);
    else if (aktion === 'runter' && figur.nextElementSibling) figur.nextElementSibling.after(figur);
    else if (aktion === 'entfernen') {
      const nachbar = figur.nextElementSibling ?? figur.previousElementSibling;
      figur.remove();
      status.textContent = 'Foto aus dem Text entfernt. Die Datei bleibt erhalten.';
      if (nachbar instanceof HTMLElement) {
        const r = document.createRange();
        r.selectNodeContents(nachbar);
        r.collapse(false);
        bereich.focus();
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(r);
      }
      beiAenderung();
      return;
    } else return;
    beiAenderung();
    figur.querySelector<HTMLButtonElement>(`[data-foto-aktion="${aktion}"]`)?.focus();
    status.textContent = 'Foto verschoben.';
  });

  return {
    einfuegen() {
      auswahlMerken();
      datei.click();
    },
    /** Nach dem Laden: Markdown-Bilder aus /uploads/ zu Fotokarten machen. */
    umwandeln() {
      for (const img of [...bereich.querySelectorAll('img')]) {
        const src = img.getAttribute('src');
        if (!erlaubteFotoQuelle(src)) continue;
        const { foto, caption } = fotoTitelLesen(img.getAttribute('title'));
        const karte = fotoKarte(src, img.getAttribute('alt') ?? '', foto, caption);
        const absatz = img.parentElement;
        if (absatz?.tagName === 'P' && absatz.parentElement === bereich && absatz.textContent?.trim() === '' && absatz.querySelectorAll('img').length === 1) {
          absatz.replaceWith(karte);
        } else {
          // Foto mitten im Absatz: als eigener Block danach.
          const bereichImg = document.createRange();
          bereichImg.selectNode(img);
          const oben = block(bereichImg);
          img.remove();
          if (oben) oben.after(karte);
          else bereich.append(karte);
        }
      }
    },
  };
}