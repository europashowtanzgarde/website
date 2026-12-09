/**
 * Adressen, unter denen Redaktion und Vorschau ein Bild anzeigen können.
 *
 * Galeriebilder liegen unter src/assets/ und werden nicht unter ihrem Namen
 * öffentlich ausgeliefert (Astro erzeugt beim Bauen Dateien mit Prüfsummen).
 * Frisch hochgeladene Bilder unter /uploads/ sind erst nach dem nächsten
 * Neuaufbau der Website erreichbar. Beides liefert die Redaktions-API über
 * /admin/api/vorschau aus dem Repository.
 */

export function apiBildAdresse(referenz: string): string {
  if (!referenz) return '';
  if (referenz.startsWith('/uploads/')) {
    return `/admin/api/vorschau?pfad=${encodeURIComponent(`public${referenz}`)}`;
  }
  const datei = referenz.split('/').pop() ?? '';
  const ordner = referenz.includes('/gallery/') ? 'src/assets/gallery' : 'src/assets';
  return `/admin/api/vorschau?pfad=${encodeURIComponent(`${ordner}/${datei}`)}`;
}

/**
 * Bevorzugte Adresse plus Ersatz: Veröffentlichte Uploads lädt der Browser
 * direkt (schnell, gecacht); fehlt die Datei noch, springt die Anzeige auf
 * die API um.
 */
export function bildAdressen(referenz: string): { zuerst: string; ersatz?: string } {
  if (referenz.startsWith('/uploads/')) return { zuerst: referenz, ersatz: apiBildAdresse(referenz) };
  return { zuerst: apiBildAdresse(referenz) };
}

/** Setzt die Bildquelle mit automatischem Wechsel auf die Ersatzadresse. */
export function bildLaden(img: HTMLImageElement, referenz: string, beiFehler?: () => void): void {
  const { zuerst, ersatz } = bildAdressen(referenz);
  img.removeAttribute('srcset');
  img.removeAttribute('sizes');
  img.onerror = () => {
    if (ersatz && img.getAttribute('src') !== ersatz) {
      img.src = ersatz;
      return;
    }
    img.onerror = null;
    beiFehler?.();
  };
  if (img.getAttribute('src') !== zuerst) img.src = zuerst;
}
