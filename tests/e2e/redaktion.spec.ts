import { expect, test, type Page } from '@playwright/test';
import { apiNachbilden, dateien, GERAETE, speicher, STANDARD_FOTOGRAF, type Speicher } from './hilfen';

const BREITEN = [320, 390, 768, 1024, 1440];

async function beitragOeffnen(page: Page, s: Speicher = speicher()) {
  await apiNachbilden(page, s);
  await page.goto('/admin/beitraege/');
  await page.getByRole('button', { name: '„Altstadtgenussmarkt“ bearbeiten' }).click();
  await expect(page.locator('#f-title')).toHaveValue('Altstadtgenussmarkt');
  return s;
}

/** Vorschau sichtbar machen: auf breiten Fenstern ist sie schon da. */
async function vorschauZeigen(page: Page) {
  const bereich = page.locator('#vorschau');
  const knopf = page.locator('#vorschau-knopf');
  // Erst abwarten, bis das Formular fertig aufgebaut ist: entweder steht die
  // Vorschau schon daneben (breit) oder der Knopf „Vorschau" ist da (schmal).
  await expect(page.locator('#vorschau:visible, #vorschau-knopf:visible').first()).toBeVisible();
  if (!(await bereich.isVisible())) await knopf.click();
  await expect(bereich).toBeVisible();
  await expect(bereich.locator('.adm-vorschau__zustand')).toHaveText('Aktuell');
  return bereich;
}

const innereBreite = (page: Page) =>
  page.locator('#vorschau iframe').evaluate((f) => (f as HTMLIFrameElement).contentWindow?.innerWidth);

const layoutBreite = (page: Page) =>
  page.locator('#vorschau iframe').evaluate((f) => (f as HTMLIFrameElement).contentDocument?.documentElement.clientWidth);

/** Sichtbarer Ausschnitt eines Fotos relativ zum Originalfoto. */
async function sichtbarerAusschnitt(page: Page, rahmenSelektor: string) {
  return page.locator('#vorschau iframe').evaluate((f, sel) => {
    const doc = (f as HTMLIFrameElement).contentDocument!;
    const rahmen = [...doc.querySelectorAll<HTMLElement>(sel)].find((r) => r.getClientRects().length > 0)!;
    const img = rahmen.querySelector('img')!;
    const r = rahmen.getBoundingClientRect();
    const i = img.getBoundingClientRect();
    return {
      x: (r.left - i.left) / i.width,
      y: (r.top - i.top) / i.height,
      width: r.width / i.width,
      height: r.height / i.height,
    };
  }, rahmenSelektor);
}

for (const breite of BREITEN) {
  test(`Vorschau ${breite}px: alle drei Geräte erreichbar, echte Layoutbreite`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: breite < 768 ? 760 : 900 });
    await beitragOeffnen(page);

    // Breite Fenster: Formular und Vorschau nebeneinander, sonst Knopf „Vorschau".
    if (breite >= 1024) await expect(page.locator('#vorschau')).toBeVisible();
    else await expect(page.locator('#vorschau')).toBeHidden();

    const bereich = await vorschauZeigen(page);
    for (const g of GERAETE) {
      await bereich.getByRole('button', { name: g.name, exact: true }).click();
      await expect(bereich.getByRole('button', { name: g.name, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => innereBreite(page)).toBe(g.breite);
      // Auch ohne schwebenden Scrollbalken: die Layoutbreite der Seite ist die Gerätebreite
      // (ein klassischer Balken zöge 15 px ab und ließe Zeilen anders umbrechen).
      await expect.poll(() => layoutBreite(page)).toBe(g.breite);
      const iframe = page.locator('#vorschau iframe');
      await expect(iframe).toHaveAttribute('width', String(g.breite));
      await expect(iframe).toHaveAttribute('height', String(g.hoehe));
      // Einpassen: die verkleinerte Seite passt vollständig in die Fläche.
      const skala = (await bereich.locator('.adm-vorschau__skala').boundingBox())!;
      const flaeche = (await bereich.locator('.adm-vorschau__flaeche').boundingBox())!;
      expect(skala.width).toBeLessThanOrEqual(flaeche.width + 1);
      expect(skala.height).toBeLessThanOrEqual(flaeche.height + 1);
      expect(skala.width / skala.height).toBeCloseTo(g.breite / g.hoehe, 1);
    }

    // 100 %: Originalgröße, innere Breite bleibt 1440.
    await bereich.getByRole('button', { name: '100 %' }).click();
    const gross = (await page.locator('#vorschau .adm-vorschau__skala').boundingBox())!;
    expect(Math.round(gross.width)).toBe(1440);
    expect(await innereBreite(page)).toBe(1440);

    // Kein waagrechtes Scrollen der Redaktion, Bedienelemente ≥ 48 px.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);
    const kleine = await bereich.locator('.adm-vorschau__kopf button:visible').evaluateAll((knoepfe) =>
      knoepfe.filter((k) => k.getBoundingClientRect().height < 47.5 || k.getBoundingClientRect().width < 47.5).map((k) => k.textContent));
    expect(kleine).toEqual([]);
  });
}

test('Handy: Zurück aus der Vorschau führt an dieselbe Stelle im Formular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await beitragOeffnen(page);
  const feld = page.locator('#f-coverAlt');
  await feld.fill('Geänderte Beschreibung');
  await feld.focus();
  // Die Redaktion holt fokussierte Felder sanft in die Mitte – abwarten.
  await page.waitForTimeout(800);
  const vorher = await page.evaluate(() => window.scrollY);
  expect(vorher).toBeGreaterThan(100);

  await page.locator('#vorschau-knopf').click();
  await expect(page.locator('#vorschau')).toBeVisible();
  await page.getByRole('button', { name: '← Bearbeiten' }).click();

  await expect(page.locator('#vorschau')).toBeHidden();
  // Fokus zurück auf den auslösenden Knopf (öffnet auf dem Handy keine Tastatur).
  await expect(page.locator('#vorschau-knopf')).toBeFocused();
  await expect(feld).toHaveValue('Geänderte Beschreibung');
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - vorher)).toBeLessThan(40);

  // Zurück-Taste des Geräts schließt die Vollbild-Vorschau ebenso.
  await page.locator('#vorschau-knopf').click();
  await expect(page.locator('#vorschau')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#vorschau')).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/beitraege\/$/);
});

test('Ausschnitt: gleiche Bildteile auf Handy, Tablet und Desktop – im Beitrag und in der Übersicht', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = await beitragOeffnen(page);

  await page.locator('#titelbild').getByRole('button', { name: 'Ausschnitt bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: /Ausschnitt bearbeiten/ });
  await expect(dialog.getByRole('button', { name: 'Übernehmen' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Quadrat' }).click();
  // Ecke unten rechts nach innen ziehen – das Format bleibt gesperrt.
  const ecke = (await dialog.getByRole('button', { name: /^Ecke unten rechts/ }).boundingBox())!;
  await page.mouse.move(ecke.x + ecke.width / 2, ecke.y + ecke.height / 2);
  await page.mouse.down();
  await page.mouse.move(ecke.x + ecke.width / 2 - 90, ecke.y + ecke.height / 2 - 90, { steps: 6 });
  await page.mouse.up();
  await expect(dialog.locator('.adm-foto-ergebnis')).toContainText('Quadrat');
  // Tastatur auf dem Rahmen: verschieben
  await dialog.getByRole('group', { name: /^Ausschnitt\./ }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#titelbild .adm-bildkarte__zusammenfassung')).toContainText('Quadrat');

  await page.locator('#speichern').click();
  await expect(page.locator('#meldungen')).toContainText('Gespeichert');
  const crop = (s.gespeichert[0].koerper.daten as { coverFoto: { crop: { x: number; y: number; width: number; height: number } } }).coverFoto.crop;
  expect(crop.width).toBeLessThan(1);

  // Wieder öffnen: Ausschnitt ist da.
  await page.getByRole('button', { name: '„Altstadtgenussmarkt“ bearbeiten' }).click();
  const bereich = await vorschauZeigen(page);

  for (const ansicht of ['beitrag', 'aktuelles']) {
    await bereich.locator('.adm-vorschau__ansicht').selectOption(ansicht);
    await expect(bereich.locator('.adm-vorschau__zustand')).toHaveText('Aktuell');
    const selektor = ansicht === 'beitrag' ? '[data-v-bilder] .foto__rahmen--ausschnitt' : '[data-entwurf] .foto__rahmen--ausschnitt';
    for (const g of GERAETE) {
      await bereich.getByRole('button', { name: g.name, exact: true }).click();
      await expect.poll(() => innereBreite(page)).toBe(g.breite);
      const sichtbar = await sichtbarerAusschnitt(page, selektor);
      expect(sichtbar.x).toBeCloseTo(crop.x, 2);
      expect(sichtbar.y).toBeCloseTo(crop.y, 2);
      expect(sichtbar.width).toBeCloseTo(crop.width, 2);
      expect(sichtbar.height).toBeCloseTo(crop.height, 2);
    }
  }
});

test('Galerie: Mehrfach-Upload oben in Auswahlreihenfolge, sortieren, speichern, wieder öffnen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const s = speicher();
  s.uploadFehler = ['b-kaputt'];
  await apiNachbilden(page, s);
  await page.goto('/admin/galerie/');
  await page.getByRole('button', { name: 'Kindergarde öffnen' }).click();

  const auswahl = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '+ Fotos hinzufügen' }).click();
  await (await auswahl).setFiles(dateien('a-erstes.webp', 'b-kaputt.webp', 'c-drittes.webp'));

  // Upload geht nach dem Fehler weiter; Fehler wird am Feld genannt.
  await expect(page.locator('#bilder .adm-feld__fehler')).toContainText('b-kaputt.webp');
  await expect(page.locator('#bilder .adm-bildkarte')).toHaveCount(4);

  const reihenfolge = async () => {
    await page.locator('#speichern').click();
    await expect(page.locator('#meldungen')).toContainText('Gespeichert');
    const letzte = s.gespeichert.at(-1)!.koerper.daten as { images: { image: string }[] };
    return letzte.images.map((b) => b.image.split('/').pop());
  };

  // Ohne Sortierung: neue Fotos oben, in Auswahlreihenfolge.
  expect(await reihenfolge()).toEqual(['a-erstes.webp', 'c-drittes.webp', 'alt-1.webp', 'alt-2.webp']);

  // Wieder öffnen, dann sortieren: erstes per Tastatur am Griff nach unten,
  // letztes mit dem Finger am Griff ganz nach oben ziehen.
  await page.getByRole('button', { name: 'Kindergarde öffnen' }).click();
  const karten = page.locator('#bilder .adm-bildkarte');
  await expect(karten).toHaveCount(4);
  await karten.nth(0).getByRole('button', { name: /verschieben/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(karten.nth(1).getByRole('button', { name: /verschieben/ })).toBeFocused();

  const griff = karten.nth(3).getByRole('button', { name: /verschieben/ });
  await griff.scrollIntoViewIfNeeded();
  const g = (await griff.boundingBox())!;
  const erste = (await karten.first().boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  // Erst Bewegung startet das Ziehen (Antippen blendet ◀ ▶ ein).
  await page.mouse.move(g.x + g.width / 2 + 10, g.y + g.height / 2 + 10, { steps: 2 });
  await expect(page.locator('#bilder .adm-bildliste__liste')).toHaveClass(/ist-sortieren/);
  // Im Raster an die erste Stelle: oben links auf das erste Foto.
  await page.mouse.move(erste.x + 12, erste.y + 12, { steps: 8 });
  await expect(page.locator('#bilder .adm-bildliste__liste > :first-child')).toHaveClass(/adm-bildkarte__platzhalter/);
  await page.mouse.up();
  await expect(page.locator('#bilder .adm-bildliste__liste')).not.toHaveClass(/ist-sortieren/);
  await expect(page.locator('#bilder [aria-live]')).toContainText('Position 1 von 4');
  expect(await reihenfolge()).toEqual(['alt-2.webp', 'c-drittes.webp', 'a-erstes.webp', 'alt-1.webp']);

  // Reihenfolge bleibt nach erneutem Öffnen erhalten.
  await page.getByRole('button', { name: 'Kindergarde öffnen' }).click();
  await expect(karten.first().locator('input').first()).toHaveValue('Alt 2');
});

test('Fehler beim Speichern: Eingaben bleiben erhalten, Meldung am Feld', async ({ page }) => {
  const s = speicher();
  s.speichernFehler = [{ pfad: /^beitraege\//, status: 400, meldung: 'Bitte gib einen Titel an.', feld: 'title' }];
  await page.setViewportSize({ width: 390, height: 760 });
  await beitragOeffnen(page, s);
  await page.locator('#f-description').fill('Neuer Kurztext');
  await expect(page.locator('#leiste-status')).toBeEmpty();
  await expect(page.locator('html')).toHaveClass(/adm-ungespeichert/);

  await page.locator('#speichern').click();
  await expect(page.locator('.adm-feld.hat-fehler')).toContainText('Bitte gib einen Titel an.');
  await expect(page.locator('#f-title')).toBeFocused();
  await expect(page.locator('#f-description')).toHaveValue('Neuer Kurztext');
  await expect(page.locator('#ansicht-formular')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/adm-ungespeichert/);

  // Allgemeiner Fehler ohne Feld: Meldung oben, Eingaben bleiben.
  s.speichernFehler = [{ pfad: /^beitraege\//, status: 502, meldung: 'GitHub ist gerade nicht erreichbar.' }];
  await page.locator('#speichern').click();
  await expect(page.locator('#meldungen')).toContainText('Deine Eingaben sind noch da');
  await expect(page.locator('#f-description')).toHaveValue('Neuer Kurztext');
});

test('Fotohinweise: Standard, eigene Quelle und „kein Hinweis" – in Redaktion und Vorschau', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = await beitragOeffnen(page);
  const bereich = await vorschauZeigen(page);
  const nachweis = () => page.locator('#vorschau iframe').evaluate((f) =>
    [...(f as HTMLIFrameElement).contentDocument!.querySelectorAll<HTMLElement>('[data-v-bilder] .foto__nachweis')]
      .filter((n) => !n.hidden).map((n) => n.textContent));

  // Der Fotohinweis steht direkt an der Bildkarte – nicht im Zuschnitt-Dialog.
  const karte = page.locator('#titelbild');
  const auswahl = karte.getByLabel('Fotohinweis', { exact: true });
  await expect(auswahl).toHaveValue('standard');
  await expect.poll(nachweis).toEqual([`Foto: ${STANDARD_FOTOGRAF}`]);

  await auswahl.selectOption('eigen');
  const quelle = karte.getByLabel('Fotohinweis: Quelle');
  await expect(quelle).toBeFocused();
  await quelle.fill('Anna Beispiel');
  await expect.poll(nachweis).toEqual(['Foto: Anna Beispiel']);

  await auswahl.selectOption('ohne');
  await expect(quelle).toBeHidden();
  await expect.poll(nachweis).toEqual([]);

  await page.locator('#speichern').click();
  await expect(page.locator('#meldungen')).toContainText('Gespeichert');
  expect((s.gespeichert[0].koerper.daten as { coverFoto: { noCredit?: boolean } }).coverFoto.noCredit).toBe(true);
  await expect(bereich).toBeHidden();
});

test('Galerie-Raster (Handy): Foto antippen öffnet Details, Griff antippen zeigt ◀ ▶', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const s = speicher();
  await apiNachbilden(page, s);
  await page.goto('/admin/galerie/');
  await page.getByRole('button', { name: 'Kindergarde öffnen' }).click();
  const karten = page.locator('#bilder .adm-bildkarte');
  await expect(karten).toHaveCount(2);

  // Zwei Fotos nebeneinander, Details zugeklappt.
  const [a, b] = [(await karten.nth(0).boundingBox())!, (await karten.nth(1).boundingBox())!];
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  await expect(karten.nth(1).getByLabel('Bildbeschreibung')).toBeHidden();

  // Antippen klappt Beschreibung und Fotohinweis direkt am Foto auf.
  await karten.nth(1).getByRole('button', { name: /^Foto 2 bearbeiten/ }).click();
  await expect(karten.nth(1)).toHaveClass(/ist-offen/);
  await karten.nth(1).getByLabel('Bildbeschreibung').fill('Neue Beschreibung');
  await expect(karten.nth(1).getByLabel('Fotohinweis', { exact: true })).toBeVisible();
  await karten.nth(1).getByRole('button', { name: 'Foto 2 zuklappen' }).click();
  await expect(karten.nth(1)).not.toHaveClass(/ist-offen/);
  await expect(karten.nth(1).locator('.adm-bildkarte__kurz')).toHaveText('Neue Beschreibung');

  // Ohne Ziehen sortieren: Griff antippen, dann ◀.
  await karten.nth(1).getByRole('button', { name: /verschieben/ }).click();
  await karten.nth(1).getByRole('button', { name: 'Foto 2 eins nach vorne' }).click();
  await expect(page.locator('#bilder [aria-live]')).toContainText('Position 1 von 2');
  await expect(karten.nth(0).getByRole('button', { name: 'Foto 1 eins nach hinten' })).toBeFocused();
  await page.locator('#speichern').click();
  await expect(page.locator('#meldungen')).toContainText('Gespeichert');
  const daten = s.gespeichert.at(-1)!.koerper.daten as { images: { alt: string }[] };
  expect(daten.images.map((i) => i.alt)).toEqual(['Neue Beschreibung', 'Alt 1']);
});

test('Listen: ganze Zeile öffnet den Eintrag, Entwurf ist markiert', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const s = speicher();
  (Object.values(s.beitraege)[0].daten as Record<string, unknown>).draft = true;
  await apiNachbilden(page, s);
  await page.goto('/admin/beitraege/');
  const zeile = page.locator('.adm-eintrag').first();
  await expect(zeile.locator('.adm-marke')).toHaveText('Entwurf');
  // Klick links auf den Titel (nicht auf den Pfeil) öffnet das Formular.
  await zeile.click({ position: { x: 30, y: 20 } });
  await expect(page.locator('#f-title')).toBeVisible();
  await expect(page.locator('#f-draft')).toBeChecked();
  // Status steht ganz oben im Formular.
  const status = (await page.locator('.adm-status-wahl').boundingBox())!;
  const titel = (await page.locator('#f-title').boundingBox())!;
  expect(status.y).toBeLessThan(titel.y);
});

test('Website-Einstellungen: geänderter Standard-Fotohinweis erscheint in der Impressum-Vorschau', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await apiNachbilden(page, speicher());
  await page.goto('/admin/einstellungen/');
  await expect(page.locator('#f-photoCredit')).toHaveValue('Hartmut');
  const bereich = await vorschauZeigen(page);
  await bereich.locator('.adm-vorschau__ansicht').selectOption('impressum');
  await expect(bereich.locator('.adm-vorschau__zustand')).toHaveText('Aktuell');
  await page.locator('#f-photoCredit').fill('Erika Muster');
  await expect.poll(() => page.locator('#vorschau iframe').evaluate((f) =>
    (f as HTMLIFrameElement).contentDocument!.querySelector('[data-v-nachweis-standard]')?.textContent)).toContain('Erika Muster');
});

test('Einstellungen: Fotograf steht ganz oben, Beispiel und Fotohinweis-Auswahl folgen dem Namen (Handy)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const s = speicher();
  (s.website.kontakt as Record<string, unknown>).bild = '/uploads/ensemble-buehne.webp';
  await apiNachbilden(page, s);
  await page.goto('/admin/einstellungen/');
  const feld = page.getByLabel('Name des Standard-Fotografen');
  await expect(feld).toHaveValue('Hartmut');
  // Erster Abschnitt des Formulars.
  await expect(page.locator('#formular .adm-abschnitt').first()).toHaveAttribute('id', 'fotograf');
  await expect(page.locator('#photoCredit-beispiel')).toHaveText('So steht es unter den Fotos: Foto: Hartmut');
  const auswahl = page.locator('#formular').getByLabel('Fotohinweis', { exact: true });
  await expect(auswahl.locator('option[value="standard"]')).toHaveText('Foto: Hartmut (Standard)');

  await feld.fill('Erika Muster');
  await expect(page.locator('#photoCredit-beispiel')).toHaveText('So steht es unter den Fotos: Foto: Erika Muster');
  await expect(auswahl.locator('option[value="standard"]')).toHaveText('Foto: Erika Muster (Standard)');
  await expect(page.locator('html')).toHaveClass(/adm-ungespeichert/);

  await feld.fill('');
  await expect(page.locator('#photoCredit-beispiel')).toHaveText('Vereinsfotos erscheinen ohne Fotohinweis.');
});

test('Tablet drehen: Eingaben, Gerätewahl und Vorschau bleiben erhalten', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await beitragOeffnen(page);
  await page.locator('#f-title').fill('Neuer Titel beim Drehen');
  await page.locator('#vorschau-knopf').click();
  const bereich = page.locator('#vorschau');
  await bereich.getByRole('button', { name: 'Desktop', exact: true }).click();
  await expect.poll(() => innereBreite(page)).toBe(1440);

  // Quer: genug Platz für Formular und Vorschau nebeneinander.
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.locator('html')).toHaveClass(/adm-mit-vorschau/);
  await expect(page.locator('#f-title')).toBeVisible();
  await expect(page.locator('#f-title')).toHaveValue('Neuer Titel beim Drehen');
  await expect(bereich.getByRole('button', { name: 'Desktop', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.locator('#vorschau iframe').evaluate((f) =>
    (f as HTMLIFrameElement).contentDocument?.querySelector('h1')?.textContent)).toBe('Neuer Titel beim Drehen');

  // Zurück ins Hochformat: Formular sichtbar, Vorschau wieder über den Knopf.
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator('#f-title')).toHaveValue('Neuer Titel beim Drehen');
  await expect(page.locator('#vorschau-knopf')).toBeVisible();
});
test('Zuschnitt frei: Seite ziehen, Tippen setzt den Rahmen, Ganzes Foto setzt zurück (Handy)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await beitragOeffnen(page);
  await page.locator('#titelbild').getByRole('button', { name: 'Ausschnitt von Titelbild bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: /Ausschnitt bearbeiten/ });
  await expect(dialog.getByRole('button', { name: 'Übernehmen' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Ganzes Foto' }).click();
  await expect(dialog.getByRole('button', { name: 'Frei' })).toHaveAttribute('aria-pressed', 'true');
  const ergebnis = dialog.locator('.adm-foto-ergebnis');
  await expect(ergebnis).toHaveText('Ganzes Foto');

  // Rechte Seite um ein Drittel nach innen ziehen: nur die Breite ändert sich.
  const flaeche = (await dialog.locator('.adm-zuschnitt').boundingBox())!;
  const seite = (await dialog.locator('[data-griff="e"]').boundingBox())!;
  await page.mouse.move(seite.x + seite.width / 2, seite.y + seite.height / 2);
  await page.mouse.down();
  await page.mouse.move(seite.x + seite.width / 2 - flaeche.width / 3, seite.y + seite.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(ergebnis).toContainText(/67 % × 100 %/);

  // Tippen ganz rechts ins Foto: Rahmen springt an den rechten Rand.
  await page.mouse.click(flaeche.x + flaeche.width - 4, flaeche.y + flaeche.height / 2);
  const rahmen = (await dialog.locator('.adm-zuschnitt__rahmen').boundingBox())!;
  expect(Math.abs(rahmen.x + rahmen.width - (flaeche.x + flaeche.width))).toBeLessThan(2);

  // Alle Bedienflächen ≥ 48 px, kein waagrechtes Scrollen.
  const klein = await dialog.locator('button:visible').evaluateAll((k) =>
    k.filter((b) => b.getBoundingClientRect().height < 47.5 || b.getBoundingClientRect().width < 47.5).map((b) => b.getAttribute('aria-label') ?? b.textContent));
  expect(klein).toEqual([]);

  await dialog.getByRole('button', { name: 'Ganzes Foto' }).click();
  await expect(ergebnis).toHaveText('Ganzes Foto');
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.locator('#titelbild .adm-bildkarte__zusammenfassung')).toContainText('Ganzes Foto');
});
for (const breite of [320, 390, 768, 1440]) {
  test(`Redaktions-Startseite ${breite}px: Kacheln lesbar, Schnellaktion „Neuer Termin" öffnet das Formular`, async ({ page }) => {
    await page.setViewportSize({ width: breite, height: 900 });
    await apiNachbilden(page, speicher());
    await page.goto('/admin/');
    const kacheln = page.locator('.adm-kachel');
    await expect(kacheln).toHaveCount(7);
    // Titel und Beschreibung stehen untereinander, nichts überlappt oder läuft hinaus.
    const kollisionen = await kacheln.evaluateAll((alle) => alle.flatMap((k) => {
      const t = k.querySelector('.adm-kachel__titel')!.getBoundingClientRect();
      const x = k.querySelector('.adm-kachel__text')!.getBoundingClientRect();
      const r = k.getBoundingClientRect();
      const fehler: string[] = [];
      if (x.top < t.bottom - 1) fehler.push(`${k.textContent?.trim().slice(0, 12)}: Text neben Titel`);
      if (x.right > r.right + 1 || t.right > r.right + 1) fehler.push(`${k.textContent?.trim().slice(0, 12)}: läuft hinaus`);
      if (r.height < 47.5) fehler.push('zu klein');
      return fehler;
    }));
    expect(kollisionen).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);

    await page.getByRole('link', { name: 'Neuer Termin' }).click();
    await expect(page).toHaveURL(/\/admin\/termine\/?$/);
    await expect(page.locator('#f-title')).toBeVisible();
    await expect(page.locator('#f-title')).toHaveValue('');
  });
}
test('Vorschau Startseite: Startbild folgt dem Ausschnitt, Text auf dem Handy darunter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = speicher();
  s.startseite.heroFoto = { ratio: 2.1289, crop: { x: 0, y: 0.2, width: 1, height: 0.6 } };
  await apiNachbilden(page, s);
  await page.goto('/admin/startseite/');
  const bereich = await vorschauZeigen(page);

  for (const g of GERAETE) {
    await bereich.getByRole('button', { name: g.name, exact: true }).click();
    await expect.poll(() => layoutBreite(page)).toBe(g.breite);
    const m = await page.locator('#vorschau iframe').evaluate((f) => {
      const doc = (f as HTMLIFrameElement).contentDocument!;
      const hero = doc.querySelector<HTMLElement>('.photo-hero')!;
      const rahmen = hero.querySelector<HTMLElement>('.foto__rahmen')!;
      const r = rahmen.getBoundingClientRect();
      const h = hero.getBoundingClientRect();
      const t = hero.querySelector('.photo-hero__overlay')!.getBoundingClientRect();
      return {
        mitAusschnitt: rahmen.classList.contains('foto__rahmen--ausschnitt'),
        format: Number(rahmen.style.getPropertyValue('--foto-format')),
        verhaeltnis: r.width / r.height, heroHoehe: h.height, rahmenHoehe: r.height,
        textUnterBild: t.top - h.top >= r.bottom - h.top - 1,
      };
    });
    expect(m.mitAusschnitt).toBe(true);
    expect(m.verhaeltnis).toBeCloseTo(m.format, 1);
    if (g.breite === 1440) expect(m.heroHoehe).toBeCloseTo(m.rahmenHoehe, 0);
    else expect(m.textUnterBild).toBe(true);
  }
});

test('Vorschau Beitrag: Fließtext mit typografischen Zeichen wie auf der Website, Menüpunkt Aktuelles aktiv', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await beitragOeffnen(page);
  const bereich = await vorschauZeigen(page);
  await page.locator('#editor').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Er sagte "Hallo" -- und ging...');
  await expect(bereich.locator('.adm-vorschau__zustand')).toHaveText('Aktuell');
  const prosa = page.frameLocator('#vorschau iframe').locator('.prose');
  await expect(prosa).toContainText('“Hallo” — und ging…');
  await expect(page.frameLocator('#vorschau iframe').locator('.site-nav a[aria-current="page"]')).toHaveText('Aktuelles');
});

test('Vorschau Termin: neuer Termin erscheint auch in „Kommende Termine“ der Startseite', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await apiNachbilden(page, speicher());
  await page.goto('/admin/termine/');
  await page.locator('#neu').click();
  await page.locator('#f-title').fill('Sommerfest der Garde');
  // Morgen: liegt vor allen anderen Terminen und damit unter den nächsten vier der Startseite.
  await page.locator('#f-date').fill(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  await page.locator('#f-location').fill('Festplatz');
  const bereich = await vorschauZeigen(page);
  await bereich.locator('.adm-vorschau__ansicht').selectOption('startseite');
  await expect(bereich.locator('.adm-vorschau__zustand')).toHaveText('Aktuell');
  const liste = page.frameLocator('#vorschau iframe').locator('.home-program [data-v-liste="kommend"]');
  await expect(liste.locator('.event').filter({ hasText: 'Sommerfest der Garde' })).toBeVisible();
  await expect(page.frameLocator('#vorschau iframe').locator('[data-v-block="termine"]')).toBeVisible();
});
