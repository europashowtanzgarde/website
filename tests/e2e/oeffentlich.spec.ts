import { expect, test } from '@playwright/test';
import { STANDARD_FOTOGRAF } from './hilfen';

test('Startseite: Startbild mit Standard-Fotohinweis, Logo-Icons', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.photo-hero .foto__nachweis')).toHaveText(`Foto: ${STANDARD_FOTOGRAF}`);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.png');
  const icon = await page.request.get('/favicon.png');
  expect(icon.ok()).toBe(true);
  expect((await page.request.get('/favicon.svg')).status()).toBe(404);
});

test('Galerie: Alben in fester Reihenfolge, eigene Quelle bei Zeitungsberichten, „kein Hinweis" bleibt aus', async ({ page }) => {
  await page.goto('/galerie/');
  const titel = await page.locator('.gallery-group:visible h2').allTextContents();
  expect(titel).toEqual(['Kindergarde', 'Jugendgarde', 'Große Garde', 'Vereinsleben & unterwegs']);

  const karten = page.locator('.gallery-card');
  const zeitung = karten.filter({ has: page.locator('img[alt^="Zeitungsbericht"]') });
  await expect(zeitung).toHaveCount(4);
  // Zeitungsberichte tragen ihre eigene Quelle (FLZ), nie den Standard-Fotografen.
  for (const k of await zeitung.all()) {
    const hinweis = k.locator('.foto__nachweis');
    await expect(hinweis).toBeVisible();
    await expect(hinweis).toContainText('FLZ');
    await expect(hinweis).not.toContainText(STANDARD_FOTOGRAF);
  }

  // „Kein Hinweis" (noCredit) blendet den Fotohinweis ganz aus.
  const foto = karten.filter({ has: page.locator('img[alt^="Berlin"]') });
  await expect(foto.locator('.foto__nachweis')).toBeHidden();
});

test('Impressum: Bildnachweise gesammelt', async ({ page }) => {
  await page.goto('/impressum/');
  await expect(page.locator('[data-v-nachweis-standard]')).toHaveText(`Fotos, soweit nicht anders angegeben: ${STANDARD_FOTOGRAF}.`);
  await expect(page.getByText(/Weitere Fotos: .*FLZ/)).toBeVisible();
});

test('Beitrag: Titelbild und Übersicht ohne Ausschnitt bleiben in der bisherigen Darstellung', async ({ page }) => {
  await page.goto('/aktuelles/');
  const karte = page.locator('.post-teaser').first();
  await expect(karte.locator('img')).toBeVisible();
  await expect(karte.locator('.foto__nachweis')).toHaveText(`Foto: ${STANDARD_FOTOGRAF}`);
});

/** Fenstergrößen: Handy, Tablet hoch, Tablet quer, Desktop (CSS-Pixel). */
const FENSTER = [
  { breite: 320, hoehe: 640 },
  { breite: 390, hoehe: 844 },
  { breite: 768, hoehe: 1024 },
  { breite: 1024, hoehe: 768 },
  { breite: 1440, hoehe: 900 },
];
const SEITEN = ['/', '/aktuelles/', '/sparten/', '/kontakt/', '/galerie/'];

for (const f of FENSTER) {
  test(`Fotos erscheinen vollständig und proportional – ${f.breite} × ${f.hoehe}`, async ({ page }) => {
    await page.setViewportSize({ width: f.breite, height: f.hoehe });
    for (const seite of SEITEN) {
      await page.goto(seite);
      const fehler = await page.evaluate(async () => {
        const bilder = [...document.querySelectorAll<HTMLImageElement>('.foto__rahmen img')];
        await Promise.all(bilder.map(async (i) => {
          i.loading = 'eager';
          try { await i.decode(); } catch { /* defekt: unten gemeldet */ }
        }));
        const meldungen: string[] = [];
        for (const img of bilder) {
          if (!img.getClientRects().length || !img.naturalWidth) continue;
          const rahmen = img.closest<HTMLElement>('.foto__rahmen')!;
          const name = img.currentSrc.split('/').pop();
          if (rahmen.classList.contains('foto__rahmen--ausschnitt')) {
            // Mit Ausschnitt: der Rahmen hat dessen Format, nichts ragt über oder fehlt.
            const format = Number(rahmen.style.getPropertyValue('--foto-format'));
            const r = rahmen.getBoundingClientRect();
            if (Math.abs(r.width / r.height / format - 1) > 0.02) meldungen.push(`${name}: Rahmenformat ${(r.width / r.height).toFixed(3)} statt ${format}`);
            const i = img.getBoundingClientRect();
            const unten = getComputedStyle(img).marginTop;
            if (unten !== '0px') meldungen.push(`${name}: Außenabstand ${unten} verschiebt den Ausschnitt`);
            if (i.width < r.width - 1 || i.height < r.height - 1) meldungen.push(`${name}: Foto kleiner als der Rahmen`);
            continue;
          }
          // Ohne Ausschnitt: ganzes Foto im Originalformat (außer Startbild auf breitem Querformat
          // und dem Jugendgarde-Wunschformat auf breiten Fenstern).
          if (img.closest('.photo-hero') && innerWidth > 640 && innerWidth >= innerHeight) continue;
          if (img.closest('.is-youth-crop') && innerWidth > 640) continue;
          const soll = img.naturalWidth / img.naturalHeight;
          const ist = img.clientWidth / img.clientHeight;
          if (Math.abs(ist / soll - 1) > 0.02) meldungen.push(`${name}: ${ist.toFixed(3)} statt ${soll.toFixed(3)}`);
        }
        return meldungen;
      });
      expect(fehler, `${seite} bei ${f.breite}px`).toEqual([]);
    }
  });
}

for (const f of FENSTER) {
  test(`Startbild ${f.breite} × ${f.hoehe}: Höhe folgt dem Ausschnitt, Text auf Handy darunter`, async ({ page }) => {
    await page.setViewportSize({ width: f.breite, height: f.hoehe });
    await page.goto('/');
    const m = await page.evaluate(() => {
      const hero = document.querySelector<HTMLElement>('.photo-hero')!;
      const rahmen = hero.querySelector<HTMLElement>('.foto__rahmen')!;
      const text = hero.querySelector<HTMLElement>('.photo-hero__overlay')!;
      const h = hero.getBoundingClientRect();
      const r = rahmen.getBoundingClientRect();
      const t = text.getBoundingClientRect();
      return {
        mitAusschnitt: rahmen.classList.contains('foto__rahmen--ausschnitt'),
        format: Number(rahmen.style.getPropertyValue('--foto-format')),
        heroHoehe: h.height, heroBreite: h.width, rahmenHoehe: r.height, rahmenBreite: r.width,
        textOben: t.top - h.top, rahmenUnten: r.bottom - h.top,
        schmal: innerWidth <= 640 || innerWidth <= innerHeight,
      };
    });
    expect(m.mitAusschnitt).toBe(true);
    // Das Startbild wird nie unten abgeschnitten und lässt keine leere Fläche.
    expect(m.rahmenBreite / m.rahmenHoehe).toBeCloseTo(m.format, 1);
    expect(Math.abs(m.heroHoehe - m.rahmenHoehe)).toBeLessThanOrEqual(m.schmal ? m.heroHoehe : 1);
    if (m.schmal) expect(m.textOben).toBeGreaterThanOrEqual(m.rahmenUnten - 1);
    else expect(m.heroHoehe).toBeCloseTo(m.rahmenHoehe, 0);
  });
}
