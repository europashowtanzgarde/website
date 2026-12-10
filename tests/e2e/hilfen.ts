/**
 * Nachgebildete Redaktions-API für die Browserprüfungen.
 *
 * Hält einen kleinen Speicher im Test, beantwortet die Aufrufe der
 * Redaktionsseiten und merkt sich, was gespeichert wurde. Fehlerfälle lassen
 * sich gezielt auslösen.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

export const FOTO = readFileSync('public/uploads/ensemble-buehne.webp');

/**
 * Standard-Fotograf der gebauten Website. Die Redaktion pflegt ihn laufend,
 * darum liest die Prüfung ihn aus den Inhalten, statt ihn festzuschreiben.
 */
export const STANDARD_FOTOGRAF: string = String(JSON.parse(readFileSync('src/data/site.json', 'utf8')).photoCredit)
  .trim().replace(/^Fotos?\s*:?\s+/i, '');

type Daten = Record<string, unknown>;

export interface Speicher {
  beitraege: Record<string, { daten: Daten; text: string }>;
  galerie: Record<string, Daten>;
  website: Daten;
  startseite: Daten;
  anlass: Record<string, Daten>;
  /** Alle Schreibzugriffe in Reihenfolge. */
  gespeichert: { pfad: string; koerper: Daten }[];
  /** Pfade, deren PUT mit Fehler beantwortet wird. */
  speichernFehler?: { pfad: RegExp; status: number; meldung: string; feld?: string }[];
  /** Dateinamen, deren Upload scheitert. */
  uploadFehler?: string[];
}

export function speicher(): Speicher {
  return {
    beitraege: {
      altstadtgenussmarkt: {
        daten: {
          title: 'Altstadtgenussmarkt',
          date: '2026-07-12',
          description: 'Kurzer Text für die Übersicht.',
          cover: '/uploads/ensemble-buehne.webp',
          coverAlt: 'Garde auf der Bühne',
          draft: false,
        },
        text: 'Erster Absatz.\n\nZweiter Absatz.',
      },
    },
    galerie: {
      kindergarde: {
        title: 'Kindergarde',
        order: 3,
        images: [
          { image: '../../assets/gallery/alt-1.webp', alt: 'Alt 1' },
          { image: '../../assets/gallery/alt-2.webp', alt: 'Alt 2' },
        ],
      },
    },
    website: {
      name: 'Europa-Show-Tanzgarde e.V.',
      shortName: 'Europa-Show-Tanzgarde',
      email: 'info@example.org',
      photoCredit: 'Hartmut',
      kontakt: { intro: ['Schreib uns.'], adresse: ['Musterstraße 1'], telefon: [] },
      social: {},
      impressum: { verein: 'Europa-Show-Tanzgarde e.V.' },
    },
    startseite: {
      heroKicker: 'seit 1981',
      heroImage: '/uploads/ensemble-buehne.webp',
      heroImageAlt: 'Garde',
      heroFoto: { credit: 'HahGold Fotografie' },
      notice: { enabled: false },
    },
    anlass: {},
    gespeichert: [],
  };
}

const json = (wert: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(wert),
});

export async function apiNachbilden(page: Page, s: Speicher): Promise<void> {
  let zaehler = 0;
  await page.route('**/admin/api/**', async (route) => {
    const anfrage = route.request();
    const url = new URL(anfrage.url());
    const pfad = url.pathname.replace(/^\/admin\/api\//, '').replace(/\/$/, '');
    const methode = anfrage.method();
    const [bereich, name] = pfad.split('/');
    const koerper = (() => {
      try {
        return anfrage.postDataJSON() as Daten;
      } catch {
        return {} as Daten;
      }
    })();

    if (bereich === 'vorschau') {
      return route.fulfill({ status: 200, contentType: 'image/webp', body: FOTO });
    }

    if (methode === 'POST' && bereich === 'medien') {
      const dateiname = String(koerper.dateiname ?? `foto-${++zaehler}.webp`).replace(/\.[a-z]+$/i, '.webp');
      if (s.uploadFehler?.some((f) => String(koerper.dateiname).startsWith(f))) {
        return route.fulfill(json({ fehler: 'Die Datei ist beschädigt.' }, 422));
      }
      const referenz = name === 'galerie' ? `../../assets/gallery/${dateiname}` : `/uploads/${dateiname}`;
      return route.fulfill(json({ dateiname, referenz }));
    }

    if (methode === 'PUT') {
      const fehler = s.speichernFehler?.find((f) => f.pfad.test(pfad));
      if (fehler) return route.fulfill(json({ fehler: fehler.meldung, feld: fehler.feld }, fehler.status));
      s.gespeichert.push({ pfad, koerper });
      const daten = koerper.daten as Daten;
      if (bereich === 'beitraege') s.beitraege[name] = { daten, text: String(koerper.text ?? '') };
      if (bereich === 'galerie') s.galerie[name] = daten;
      if (bereich === 'anlass') s.anlass[name] = daten;
      if (pfad === 'einstellungen/website') s.website = daten;
      if (pfad === 'einstellungen/startseite') s.startseite = daten;
      return route.fulfill(json({ sha: `sha-${++zaehler}` }));
    }

    if (methode === 'GET') {
      if (bereich === 'beitraege' && !name) {
        return route.fulfill(json({ eintraege: Object.entries(s.beitraege).map(([n, b]) => ({ name: n, ...b.daten })) }));
      }
      if (bereich === 'beitraege' && s.beitraege[name]) {
        return route.fulfill(json({ ...s.beitraege[name], sha: 'sha-b' }));
      }
      if (bereich === 'galerie' && !name) {
        return route.fulfill(json({ eintraege: Object.entries(s.galerie).map(([n, d]) => ({ name: n, ...d })) }));
      }
      if (bereich === 'galerie' && s.galerie[name]) return route.fulfill(json({ daten: s.galerie[name], sha: 'sha-g' }));
      if (pfad === 'einstellungen/website') return route.fulfill(json({ daten: s.website, sha: 'sha-w' }));
      if (pfad === 'einstellungen/startseite') return route.fulfill(json({ daten: s.startseite, sha: 'sha-s' }));
      if (bereich === 'anlass' && !name) {
        return route.fulfill(json({ eintraege: Object.entries(s.anlass).map(([n, d]) => ({ name: n, ...d })) }));
      }
      if (bereich === 'anlass' && s.anlass[name]) return route.fulfill(json({ daten: s.anlass[name], sha: 'sha-a' }));
      if (['termine', 'garden', 'chronik'].includes(bereich) && !name) return route.fulfill(json({ eintraege: [] }));
    }

    return route.fulfill(json({ fehler: 'Nicht gefunden.' }, 404));
  });
}

/** Testfotos zum Hochladen (gültige WebP-Dateien). */
export const dateien = (...namen: string[]) =>
  namen.map((name) => ({ name, mimeType: 'image/webp', buffer: FOTO }));

export const GERAETE = [
  { name: 'Handy', breite: 390, hoehe: 844 },
  { name: 'Tablet', breite: 768, hoehe: 1024 },
  { name: 'Desktop', breite: 1440, hoehe: 900 },
] as const;
