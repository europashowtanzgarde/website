/**
 * Redaktions-Vorschau.
 *
 * Die Seiten unter /admin/preview/<ansicht>/ werden beim Bauen aus denselben
 * Layouts, Komponenten und Styles erzeugt wie die öffentliche Website. Im
 * Browser übernimmt `scripts/vorschau-seite.ts` den ungespeicherten Stand des
 * Formulars. Damit dort auch Elemente befüllt werden können, die auf der
 * Website gerade leer sind (z. B. ein ausgeschaltetes Hinweisband), werden sie
 * in der Vorschau versteckt mit ausgegeben. Die öffentliche Ausgabe bleibt
 * dadurch unverändert.
 */

export const VORSCHAU_PFAD = '/admin/preview/';

export function istVorschau(url: URL): boolean {
  return url.pathname.startsWith(VORSCHAU_PFAD);
}

/** Die Ansichten der Vorschau und ihre Beschriftung in der Redaktion. */
export const VORSCHAU_ANSICHTEN = {
  beitrag: 'Beitrag',
  aktuelles: 'Aktuelles – Übersicht',
  startseite: 'Startseite',
  termine: 'Termine',
  sparten: 'Sparten',
  galerie: 'Galerie',
  verein: 'Verein',
  kontakt: 'Kontakt',
  impressum: 'Impressum',
} as const;

export type VorschauAnsicht = keyof typeof VORSCHAU_ANSICHTEN;

/** Gerätegrößen der Vorschau in CSS-Pixeln. */
export const VORSCHAU_GERAETE = {
  handy: { name: 'Handy', breite: 390, hoehe: 844 },
  tablet: { name: 'Tablet', breite: 768, hoehe: 1024 },
  desktop: { name: 'Desktop', breite: 1440, hoehe: 900 },
} as const;

export type VorschauGeraet = keyof typeof VORSCHAU_GERAETE;
