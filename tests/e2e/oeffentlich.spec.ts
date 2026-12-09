import { expect, test } from '@playwright/test';

test('Startseite: Startbild mit abweichendem Fotohinweis, Logo-Icons', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.photo-hero .foto__nachweis')).toHaveText('Foto: HahGold Fotografie');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.png');
  const icon = await page.request.get('/favicon.png');
  expect(icon.ok()).toBe(true);
  expect((await page.request.get('/favicon.svg')).status()).toBe(404);
});

test('Galerie: Alben in fester Reihenfolge, Standard-Fotohinweis, keine Hinweise bei Zeitungsberichten', async ({ page }) => {
  await page.goto('/galerie/');
  const titel = await page.locator('.gallery-group:visible h2').allTextContents();
  expect(titel).toEqual(['Kindergarde', 'Jugendgarde', 'Große Garde', 'Vereinsleben & unterwegs']);

  const karten = page.locator('.gallery-card');
  const zeitung = karten.filter({ has: page.locator('img[alt^="Zeitungsbericht"]') });
  await expect(zeitung).toHaveCount(4);
  for (const k of await zeitung.all()) await expect(k.locator('.foto__nachweis')).toBeHidden();

  const foto = karten.filter({ has: page.locator('img[alt^="Berlin"]') });
  await expect(foto.locator('.foto__nachweis')).toHaveText('Foto: Hartmut');
});

test('Impressum: Bildnachweise gesammelt', async ({ page }) => {
  await page.goto('/impressum/');
  await expect(page.locator('[data-v-nachweis-standard]')).toHaveText(/Fotos, soweit nicht anders angegeben: Hartmut\./);
  await expect(page.getByText(/Weitere Fotos: .*HahGold Fotografie/)).toBeVisible();
});

test('Beitrag: Titelbild und Übersicht ohne Ausschnitt bleiben in der bisherigen Darstellung', async ({ page }) => {
  await page.goto('/aktuelles/');
  const karte = page.locator('.post-teaser').first();
  await expect(karte.locator('img')).toBeVisible();
  await expect(karte.locator('.foto__nachweis')).toHaveText('Foto: Hartmut');
});
