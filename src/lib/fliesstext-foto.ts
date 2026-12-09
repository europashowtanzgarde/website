/**
 * Fotos im Fließtext eines Beitrags.
 *
 * Gespeichert wird weiterhin lesbares Markdown. Ausschnitt, Fotohinweis und
 * Bildunterschrift stehen im Titel des Bildes:
 *
 *   ![Beschreibung](/uploads/foto.webp "foto:%7B%22crop%22%3A…%7D")
 *
 * Beim Bauen wandelt `rehypeFliesstextFotos` solche Bilder in dieselbe
 * Darstellung wie `FotoRahmen.astro` um (Ausschnitt + Fotohinweis). Die
 * Redaktions-Vorschau nutzt `fliesstextFotoHtml` für dasselbe Ergebnis.
 *
 * Erlaubt sind nur Bilder aus /uploads/ – alles andere wird verworfen, damit
 * über den Fließtext keine fremden Inhalte eingebunden werden können.
 */
import {
  fotoBereinigen, fotoAngabenGueltig, fotoNachweis, fotoVariablen, type FotoAngaben,
} from './foto';

const PRAEFIX = 'foto:';
const MAX_UNTERSCHRIFT = 300;

export interface FliesstextFoto {
  src: string;
  alt: string;
  foto?: FotoAngaben;
  caption?: string;
}

export function erlaubteFotoQuelle(src: string | undefined | null): src is string {
  return typeof src === 'string' && /^\/uploads\/[A-Za-z0-9._-]+\.(webp|jpe?g|png|avif)$/i.test(src);
}

/** Titel-Attribut des Markdown-Bildes. */
export function fotoTitelKodieren(foto: FotoAngaben | undefined, caption?: string): string {
  const daten: Record<string, unknown> = { ...(fotoBereinigen(foto) ?? {}) };
  const text = caption?.trim();
  if (text) daten.caption = text.slice(0, MAX_UNTERSCHRIFT);
  return Object.keys(daten).length ? PRAEFIX + encodeURIComponent(JSON.stringify(daten)) : '';
}

/** Liest Ausschnitt und Bildunterschrift aus dem Titel; Ungültiges entfällt. */
export function fotoTitelLesen(titel: string | undefined | null): { foto?: FotoAngaben; caption?: string } {
  if (!titel?.startsWith(PRAEFIX)) return {};
  try {
    const roh = JSON.parse(decodeURIComponent(titel.slice(PRAEFIX.length))) as Record<string, unknown>;
    const caption = typeof roh.caption === 'string' ? roh.caption.slice(0, MAX_UNTERSCHRIFT) : undefined;
    delete roh.caption;
    return { foto: fotoAngabenGueltig(roh) ? fotoBereinigen(roh) : undefined, caption };
  } catch {
    return {};
  }
}

/** Markdown-Zeile für ein Foto im Fließtext. */
export function fotoMarkdown(f: FliesstextFoto): string {
  const alt = f.alt.replace(/[\r\n]+/g, ' ').replace(/[[\]\\]/g, '\\$&');
  const titel = fotoTitelKodieren(f.foto, f.caption);
  return `![${alt}](${f.src}${titel ? ` "${titel}"` : ''})`;
}

// --- Gemeinsame Bestandteile --------------------------------------------------

function bestandteile(f: FliesstextFoto, standard: string) {
  const stil = Object.entries(fotoVariablen(f.foto)).map(([k, v]) => `${k}:${v}`).join(';');
  return {
    rahmenKlasse: stil ? 'foto__rahmen foto__rahmen--ausschnitt' : 'foto__rahmen',
    stil,
    nachweis: fotoNachweis(f.foto, standard, 'verein'),
    caption: f.caption?.trim() ?? '',
  };
}

const maskieren = (s: string) =>
  s.replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z]!);

/** HTML-Text für die Vorschau (der Text ist bereits gefiltert). */
export function fliesstextFotoHtml(f: FliesstextFoto, standard: string, anzeigeQuelle = f.src): string {
  const b = bestandteile(f, standard);
  return `<figure class="foto fliesstext-foto" data-foto-art="verein">`
    + `<div class="${b.rahmenKlasse}"${b.stil ? ` style="${maskieren(b.stil)}"` : ''}>`
    + `<img src="${maskieren(anzeigeQuelle)}" alt="${maskieren(f.alt)}" loading="lazy" decoding="async"></div>`
    + (b.nachweis ? `<small class="foto__nachweis">${maskieren(b.nachweis)}</small>` : '')
    + (b.caption ? `<figcaption>${maskieren(b.caption)}</figcaption>` : '')
    + `</figure>`;
}

// --- Markdown-Plugin (beim Bauen) ---------------------------------------------

interface HastKnoten {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastKnoten[];
}

const element = (tagName: string, properties: Record<string, unknown>, children: HastKnoten[] = []): HastKnoten =>
  ({ type: 'element', tagName, properties, children });
const text = (value: string): HastKnoten => ({ type: 'text', value });

function figur(f: FliesstextFoto, standard: string): HastKnoten {
  const b = bestandteile(f, standard);
  const kinder: HastKnoten[] = [
    element('div', { className: b.rahmenKlasse.split(' '), ...(b.stil ? { style: b.stil } : {}) }, [
      element('img', { src: f.src, alt: f.alt, loading: 'lazy', decoding: 'async' }),
    ]),
  ];
  if (b.nachweis) kinder.push(element('small', { className: ['foto__nachweis'] }, [text(b.nachweis)]));
  if (b.caption) kinder.push(element('figcaption', {}, [text(b.caption)]));
  return element('figure', { className: ['foto', 'fliesstext-foto'], dataFotoArt: 'verein' }, kinder);
}

const istBild = (k: HastKnoten) => k.type === 'element' && k.tagName === 'img';
const istLeer = (k: HastKnoten) => k.type === 'text' && !k.value?.trim();

/**
 * Rehype-Plugin. Muss NACH rehype-sanitize laufen: Es erzeugt selbst nur
 * feste, unbedenkliche Elemente und verwirft Bilder aus fremden Quellen.
 */
export function rehypeFliesstextFotos(optionen: { standard: () => string }) {
  return (baum: HastKnoten) => {
    const standard = optionen.standard();
    const umbauen = (knoten: HastKnoten) => {
      if (!knoten.children) return;
      knoten.children = knoten.children.flatMap((kind): HastKnoten[] => {
        // Ein Absatz, der nur aus einem Bild besteht, wird zur Abbildung.
        if (kind.type === 'element' && kind.tagName === 'p' && kind.children?.some(istBild)
          && kind.children.every((k) => istBild(k) || istLeer(k))) {
          return kind.children.filter(istBild).map((bild) => ersetzen(bild, standard)).filter(Boolean) as HastKnoten[];
        }
        if (istBild(kind)) return [ersetzen(kind, standard)].filter(Boolean) as HastKnoten[];
        umbauen(kind);
        return [kind];
      });
    };
    umbauen(baum);
  };
}

function ersetzen(bild: HastKnoten, standard: string): HastKnoten | null {
  const p = bild.properties ?? {};
  const src = String(p.src ?? '');
  if (!erlaubteFotoQuelle(src)) return null;
  const { foto, caption } = fotoTitelLesen(typeof p.title === 'string' ? p.title : '');
  return figur({ src, alt: String(p.alt ?? ''), foto, caption }, standard);
}
