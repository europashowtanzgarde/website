import { getCollection, type CollectionEntry } from 'astro:content';
import { nachweisName, type FotoAngaben } from './foto';
import { homepage, site } from './settings';

/**
 * Zentrale Abfrage-Helfer für Inhalte: Entwurfs-Filter, Termin-Logik,
 * Sortierungen. Kapselt zwei knifflige Details:
 *  - Entwürfe (`draft`) sind lokal sichtbar, im Build ausgeblendet.
 *  - „Kommend vs. vergangen" wird gegen HEUTE in Europe/Berlin verglichen
 *    (nicht UTC – der Build läuft auf UTC-Runnern, sonst Off-by-one abends).
 */

/** Heutiges Datum als "YYYY-MM-DD" in der Zeitzone Europe/Berlin. */
function todayInBerlin(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Datum eines Eintrags als "YYYY-MM-DD" (aus UTC-Mitternacht rekonstruiert). */
function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ---- Beiträge -------------------------------------------------------------

export async function getPublishedPosts(): Promise<CollectionEntry<'posts'>[]> {
  const posts = await getCollection('posts', ({ data }) =>
    import.meta.env.DEV ? true : !data.draft,
  );
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

// ---- Termine --------------------------------------------------------------

async function getPublicEvents(): Promise<CollectionEntry<'events'>[]> {
  return getCollection('events', ({ data }) =>
    import.meta.env.DEV ? true : data.public,
  );
}

/** Kommende (und heutige) Termine, aufsteigend nach Datum. */
export async function getUpcomingEvents(
  limit?: number,
): Promise<CollectionEntry<'events'>[]> {
  const today = todayInBerlin();
  const events = (await getPublicEvents())
    .filter((e) => dateKey(e.data.endDate ?? e.data.date) >= today)
    .sort((a, b) => a.data.date.getTime() - b.data.date.getTime());
  return typeof limit === 'number' ? events.slice(0, limit) : events;
}

/** Vergangene Termine (Rückblick), absteigend nach Datum. */
export async function getPastEvents(
  limit?: number,
): Promise<CollectionEntry<'events'>[]> {
  const today = todayInBerlin();
  const events = (await getPublicEvents())
    .filter((e) => dateKey(e.data.endDate ?? e.data.date) < today)
    .sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  return typeof limit === 'number' ? events.slice(0, limit) : events;
}

// ---- Garden / Gruppen -----------------------------------------------------

export async function getGroups(): Promise<CollectionEntry<'groups'>[]> {
  const groups = await getCollection('groups');
  return groups.sort(
    (a, b) =>
      a.data.order - b.data.order || a.data.name.localeCompare(b.data.name, 'de'),
  );
}

// ---- Galerie --------------------------------------------------------------

// ---- Bildnachweise --------------------------------------------------------

/**
 * Alle am einzelnen Foto eingetragenen Fotohinweise – für die gesammelte
 * Angabe im Impressum. Der Standard-Hinweis kommt aus den Einstellungen.
 */
export async function getBildnachweise(): Promise<string[]> {
  const fotos: (FotoAngaben | undefined)[] = [homepage.heroFoto, site.kontakt.foto];
  for (const p of await getPublishedPosts()) {
    fotos.push(p.data.coverFoto, ...p.data.gallery.map((g) => g.foto));
  }
  for (const g of await getGroups()) fotos.push(g.data.foto);
  for (const b of await getCollection('gallery')) fotos.push(...b.data.images.map((i) => i.foto));
  const anlass = await getAnlass();
  if (anlass?.enabled) fotos.push(anlass.foto);

  const namen = new Set<string>();
  for (const f of fotos) {
    const name = f?.noCredit ? '' : nachweisName(f?.credit);
    if (name) namen.add(name);
  }
  return [...namen].sort((a, b) => a.localeCompare(b, 'de'));
}

// ---- Anlass-Block & Chronik ------------------------------------------------

/**
 * Der Anlass-Block der Startseite. Es gibt genau einen; weitere Dateien im
 * Ordner werden ignoriert.
 */
export async function getAnlass(): Promise<CollectionEntry<'anlass'>['data'] | undefined> {
  const eintraege = await getCollection('anlass');
  return eintraege[0]?.data;
}

/** Vereinschronik, älteste Jahre zuerst. */
export async function getChronik(): Promise<(CollectionEntry<'chronik'>['data'] & { id: string })[]> {
  const eintraege = await getCollection('chronik');
  return eintraege
    .map((e) => ({ ...e.data, id: e.id }))
    .sort((a, b) => a.year.localeCompare(b.year, 'de'));
}

/**
 * Die Bereiche der Galerie-Seite in ihrer Anzeigereihenfolge.
 *
 * Ein Bereich ohne Bilder wird ausgelassen – sonst erschiene auf der Seite eine
 * Überschrift mit leerem Raster darunter, sobald der Vorstand einen Bereich
 * leert.
 */
export async function getGalleryBereiche(
  { mitLeeren = false }: { mitLeeren?: boolean } = {},
): Promise<(CollectionEntry<'gallery'>['data'] & { id: string })[]> {
  const bereiche = await getCollection('gallery');
  return bereiche
    .sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title, 'de'))
    .map((bereich) => ({ ...bereich.data, id: bereich.id }))
    .filter((bereich) => mitLeeren || bereich.images.length > 0);
}
