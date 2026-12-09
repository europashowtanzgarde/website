/**
 * Gemeinsame Bildlogik für Website, Redaktions-Vorschau, Redaktion und API.
 *
 * Ein Ausschnitt ist ein RECHTECK IM ORIGINALFOTO, angegeben relativ zu dessen
 * Breite und Höhe (0 … 1). Damit zeigt ein gespeicherter Ausschnitt auf jedem
 * Gerät dieselben Bildteile in denselben Proportionen – anders als
 * `object-fit: cover`, das je nach Fensterbreite unterschiedlich beschneidet.
 *
 * Wichtig: Diese Datei darf nur reines TypeScript ohne Astro- oder
 * Browser-Abhängigkeiten enthalten. Sie wird auch in der Cloudflare-Function
 * (`functions/admin/api`) und im Markdown-Plugin beim Bauen verwendet.
 */

export interface Ausschnitt {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FotoAngaben {
  /** Sichtbarer Ausschnitt relativ zum Originalfoto. */
  crop?: Ausschnitt;
  /** Seitenverhältnis des Originalfotos (Breite ÷ Höhe). */
  ratio?: number;
  /** Abweichender Fotohinweis, z. B. „HahGold Fotografie". */
  credit?: string;
  /** Kein Fotohinweis – für Logos, Flyer und historische Dokumente. */
  noCredit?: boolean;
}

/** Wie ein Foto beim Fotohinweis behandelt wird, wenn nichts eingetragen ist. */
export type NachweisArt = 'verein' | 'dokument';

export const GANZES_FOTO: Ausschnitt = Object.freeze({ x: 0, y: 0, width: 1, height: 1 });

export const MAX_NACHWEIS = 160;
export const MAX_ZOOM = 4;

const TOLERANZ = 1e-6;
const zahlOk = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const begrenzen = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const runden = (n: number) => Math.round(n * 1e5) / 1e5;

// --- Prüfung -----------------------------------------------------------------

export function gueltigerAusschnitt(wert: unknown): wert is Ausschnitt {
  if (!wert || typeof wert !== 'object' || Array.isArray(wert)) return false;
  const { x, y, width, height } = wert as Record<string, unknown>;
  if (![x, y, width, height].every((n) => zahlOk(n) && n >= 0 && n <= 1)) return false;
  const a = wert as Ausschnitt;
  return a.width > 0.01 && a.height > 0.01
    && a.x + a.width <= 1 + TOLERANZ && a.y + a.height <= 1 + TOLERANZ;
}

const ERLAUBTE_SCHLUESSEL = new Set(['crop', 'ratio', 'credit', 'noCredit']);

/** Strenge Prüfung, wie sie die API vor dem Speichern anwendet. */
export function fotoAngabenGueltig(wert: unknown): wert is FotoAngaben {
  if (!wert || typeof wert !== 'object' || Array.isArray(wert)) return false;
  const f = wert as Record<string, unknown>;
  if (Object.keys(f).some((k) => !ERLAUBTE_SCHLUESSEL.has(k))) return false;
  if (f.ratio !== undefined && !(zahlOk(f.ratio) && f.ratio > 0.05 && f.ratio < 20)) return false;
  if (f.credit !== undefined && !(typeof f.credit === 'string' && f.credit.length <= MAX_NACHWEIS)) return false;
  if (f.noCredit !== undefined && typeof f.noCredit !== 'boolean') return false;
  if (f.crop !== undefined && !(f.ratio !== undefined && gueltigerAusschnitt(f.crop))) return false;
  return true;
}

/**
 * Bereinigte Fassung zum Speichern: gerundete Zahlen, keine leeren Felder.
 * Gibt `undefined` zurück, wenn nichts übrig bleibt.
 */
export function fotoBereinigen(foto: FotoAngaben | undefined): FotoAngaben | undefined {
  if (!foto) return undefined;
  const sauber: FotoAngaben = {};
  if (zahlOk(foto.ratio) && foto.ratio > 0) sauber.ratio = runden(foto.ratio);
  if (sauber.ratio && gueltigerAusschnitt(foto.crop)) {
    const { x, y, width, height } = foto.crop;
    sauber.crop = { x: runden(x), y: runden(y), width: runden(width), height: runden(height) };
  }
  const credit = foto.credit?.trim();
  if (foto.noCredit) sauber.noCredit = true;
  else if (credit) sauber.credit = credit.slice(0, MAX_NACHWEIS);
  return Object.keys(sauber).length ? sauber : undefined;
}

// --- Geometrie ---------------------------------------------------------------

/** Seitenverhältnis des sichtbaren Ausschnitts – `undefined` ohne Ausschnitt. */
export function ausschnittFormat(foto: FotoAngaben | undefined): number | undefined {
  if (!foto?.crop || !foto.ratio) return undefined;
  return (foto.ratio * foto.crop.width) / foto.crop.height;
}

export interface FotoGeometrie {
  /** Seitenverhältnis des Rahmens. */
  format: number;
  /** Position und Größe des Fotos im Rahmen, in Prozent des Rahmens. */
  breite: number;
  hoehe: number;
  links: number;
  oben: number;
}

/**
 * Wie das Originalfoto im Rahmen liegen muss, damit genau der Ausschnitt
 * sichtbar ist. Der Rahmen hat das Format des Ausschnitts; das Foto ist um
 * 1/Breite bzw. 1/Höhe vergrößert und entsprechend verschoben.
 */
export function fotoGeometrie(foto: FotoAngaben | undefined): FotoGeometrie | undefined {
  const format = ausschnittFormat(foto);
  if (!format || !foto?.crop) return undefined;
  const { x, y, width, height } = foto.crop;
  return {
    format,
    breite: 100 / width,
    hoehe: 100 / height,
    links: (-100 * x) / width,
    oben: (-100 * y) / height,
  };
}

/** CSS-Variablen für `.foto__rahmen--ausschnitt` (siehe base.css). */
export function fotoVariablen(foto: FotoAngaben | undefined): Record<string, string> {
  const g = fotoGeometrie(foto);
  if (!g) return {};
  const p = (n: number) => `${runden(n)}%`;
  return {
    '--foto-format': String(runden(g.format)),
    '--foto-breite': p(g.breite),
    '--foto-hoehe': p(g.hoehe),
    '--foto-x': p(g.links),
    '--foto-y': p(g.oben),
  };
}

/** Dieselben Variablen als `style`-Text (für Markdown-HTML und die Vorschau). */
export function fotoStilText(foto: FotoAngaben | undefined): string {
  return Object.entries(fotoVariablen(foto)).map(([k, v]) => `${k}:${v}`).join(';');
}

// --- Bearbeitung -------------------------------------------------------------

/**
 * Größter Ausschnitt im gewünschten Format, geteilt durch `zoom`, zentriert auf
 * die Mitte des bisherigen Ausschnitts und in das Foto geschoben.
 */
export function ausschnittFuerFormat(
  bisher: Ausschnitt,
  fotoFormat: number,
  zielFormat: number,
  zoom = 1,
): Ausschnitt {
  const z = begrenzen(zoom, 1, MAX_ZOOM);
  const width = Math.min(1, zielFormat / fotoFormat) / z;
  const height = Math.min(1, fotoFormat / zielFormat) / z;
  const mitteX = bisher.x + bisher.width / 2;
  const mitteY = bisher.y + bisher.height / 2;
  return ausschnittVerschieben({ width, height, x: mitteX - width / 2, y: mitteY - height / 2 }, 0, 0);
}

/** Verschiebt den Ausschnitt und hält ihn vollständig im Foto. */
export function ausschnittVerschieben(a: Ausschnitt, dx: number, dy: number): Ausschnitt {
  return {
    width: a.width,
    height: a.height,
    x: begrenzen(a.x + dx, 0, 1 - a.width),
    y: begrenzen(a.y + dy, 0, 1 - a.height),
  };
}

/** Vergrößerung relativ zum größtmöglichen Ausschnitt desselben Formats. */
export function ausschnittZoom(a: Ausschnitt, fotoFormat: number): number {
  const format = (fotoFormat * a.width) / a.height;
  const maxBreite = Math.min(1, format / fotoFormat);
  return maxBreite / a.width;
}

// --- Fotohinweis -------------------------------------------------------------

/** Entfernt ein vorangestelltes „Foto:" / „Fotos:" aus einer Eingabe. */
export function nachweisName(text: string | undefined): string {
  return (text ?? '').trim().replace(/^Fotos?\s*:?\s+/i, '').trim();
}

/**
 * Text des Fotohinweises unter einem Foto, z. B. „Foto: Hartmut".
 *
 * Reihenfolge: ausdrücklich „kein Hinweis" → eigener Hinweis am Foto →
 * Standard aus den Website-Einstellungen (nur bei Vereinsfotos, nicht bei
 * Dokumenten, Flyern oder Logos).
 */
export function fotoNachweis(
  foto: FotoAngaben | undefined,
  standard: string | undefined,
  art: NachweisArt = 'verein',
): string {
  if (foto?.noCredit) return '';
  const name = nachweisName(foto?.credit) || (art === 'verein' ? nachweisName(standard) : '');
  return name ? `Foto: ${name}` : '';
}
