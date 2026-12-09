/**
 * Lokale Demo der Redaktion – ohne Cloudflare und ohne GitHub.
 *
 * Liefert den gebauten Stand aus `dist/` aus und bildet die Redaktions-API
 * im Speicher nach, vorbefüllt mit den echten Inhalten aus `src/`. Speichern
 * und Hochladen wirken nur bis zum Beenden des Servers; es wird NICHTS in das
 * Repository geschrieben und nichts veröffentlicht.
 *
 *   npm run build && node scripts/redaktion-demo.mjs   →  http://127.0.0.1:4330/admin/
 */
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize, basename } from 'node:path';
import { load as yamlLesen } from 'js-yaml';

const PORT = Number(process.env.PORT ?? 4330);
const WURZEL = process.cwd();
const DIST = join(WURZEL, 'dist');

if (!existsSync(DIST)) {
  console.error('dist/ fehlt – bitte zuerst `npm run build` ausführen.');
  process.exit(1);
}

// --- Inhalte einlesen ----------------------------------------------------------

function markdownLesen(datei) {
  const roh = readFileSync(datei, 'utf8').replace(/\r\n/g, '\n');
  const treffer = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(roh);
  if (!treffer) return { daten: {}, text: roh };
  return { daten: yamlLesen(treffer[1]) ?? {}, text: treffer[2].trim() };
}

function sammlung(ordner) {
  const pfad = join(WURZEL, 'src/content', ordner);
  const eintraege = new Map();
  if (!existsSync(pfad)) return eintraege;
  for (const datei of readdirSync(pfad).filter((d) => d.endsWith('.md'))) {
    eintraege.set(basename(datei, '.md'), markdownLesen(join(pfad, datei)));
  }
  return eintraege;
}

const json = (datei) => JSON.parse(readFileSync(join(WURZEL, datei), 'utf8'));

const SAMMLUNGEN = {
  beitraege: sammlung('posts'),
  termine: sammlung('events'),
  garden: sammlung('groups'),
  chronik: sammlung('chronik'),
  galerie: sammlung('gallery'),
  anlass: sammlung('anlass'),
};
const EINSTELLUNGEN = {
  website: json('src/data/site.json'),
  startseite: json('src/data/homepage.json'),
};
/** Hochgeladene Bilder nur im Speicher: Pfad → Inhalt. */
const UPLOADS = new Map();
let letzteAenderung = null;
let zaehler = 0;

// --- Hilfen --------------------------------------------------------------------

const TYPEN = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.xml': 'application/xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function antworten(res, status, wert) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(wert));
}

async function koerperLesen(req) {
  const teile = [];
  for await (const teil of req) teile.push(teil);
  const text = Buffer.concat(teile).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function geaendert(nachricht) {
  letzteAenderung = { nachricht, datum: new Date().toISOString() };
  console.log(`  gespeichert (nur im Speicher): ${nachricht}`);
}

// --- API -----------------------------------------------------------------------

async function api(req, res, url) {
  if (req.headers['x-redaktion'] !== '1' && req.method !== 'GET') {
    return antworten(res, 403, { fehler: 'Kopf X-Redaktion fehlt.' });
  }
  const pfad = url.pathname.replace(/^\/admin\/api\/?/, '').replace(/\/$/, '');
  const [bereich, name, ...rest] = pfad.split('/');
  const methode = req.method;

  if (bereich === 'status') return antworten(res, 200, { letzteAenderung });

  if (bereich === 'vorschau') {
    const datei = url.searchParams.get('pfad') ?? '';
    if (UPLOADS.has(datei)) {
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store' });
      return res.end(UPLOADS.get(datei));
    }
    const voll = normalize(join(WURZEL, datei));
    if (!/^(src[\\/]assets|public[\\/]uploads)/.test(datei) || !voll.startsWith(WURZEL) || !existsSync(voll)) {
      return antworten(res, 404, { fehler: 'Bild nicht gefunden.' });
    }
    res.writeHead(200, { 'Content-Type': TYPEN[extname(voll).toLowerCase()] ?? 'application/octet-stream' });
    return res.end(readFileSync(voll));
  }

  if (bereich === 'medien' && methode === 'POST') {
    const { dateiname = 'foto', inhalt = '' } = await koerperLesen(req);
    const sauber = `${String(dateiname).replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'foto'}-${++zaehler}.webp`;
    const ordner = name === 'galerie' ? 'src/assets/gallery' : 'public/uploads';
    UPLOADS.set(`${ordner}/${sauber}`, Buffer.from(inhalt, 'base64'));
    return antworten(res, 200, {
      dateiname: sauber,
      referenz: name === 'galerie' ? `../../assets/gallery/${sauber}` : `/uploads/${sauber}`,
    });
  }

  if (bereich === 'einstellungen' && EINSTELLUNGEN[name]) {
    if (methode === 'GET') return antworten(res, 200, { daten: EINSTELLUNGEN[name], sha: 'demo' });
    if (methode === 'PUT') {
      EINSTELLUNGEN[name] = (await koerperLesen(req)).daten;
      geaendert(`Einstellungen ${name}`);
      return antworten(res, 200, { sha: `demo-${++zaehler}` });
    }
  }

  const s = SAMMLUNGEN[bereich];
  if (s && rest.length === 0) {
    if (!name && methode === 'GET') {
      return antworten(res, 200, { eintraege: [...s].map(([n, e]) => ({ name: n, ...e.daten, datei: n })) });
    }
    if (name && methode === 'GET') {
      const e = s.get(name);
      return e ? antworten(res, 200, { daten: e.daten, text: e.text, sha: 'demo' }) : antworten(res, 404, { fehler: 'Nicht gefunden.' });
    }
    if (name && methode === 'PUT') {
      const k = await koerperLesen(req);
      s.set(name, { daten: k.daten, text: k.text ?? s.get(name)?.text ?? '' });
      geaendert(`${bereich}/${name}`);
      return antworten(res, 200, { sha: `demo-${++zaehler}` });
    }
    if (name && methode === 'DELETE') {
      s.delete(name);
      geaendert(`${bereich}/${name} gelöscht`);
      res.writeHead(204);
      return res.end();
    }
  }

  return antworten(res, 404, { fehler: 'Diese Aktion gibt es in der Demo nicht.' });
}

// --- Statische Dateien ---------------------------------------------------------

function statisch(res, url) {
  let pfad = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (!pfad.startsWith(DIST)) return antworten(res, 403, { fehler: 'Verboten.' });
  if (existsSync(pfad) && statSync(pfad).isDirectory()) pfad = join(pfad, 'index.html');
  if (!existsSync(pfad)) {
    // Frisch hochgeladene Bilder gibt es erst nach dem Neuaufbau – wie online.
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Nicht gefunden');
  }
  res.writeHead(200, { 'Content-Type': TYPEN[extname(pfad).toLowerCase()] ?? 'application/octet-stream' });
  res.end(readFileSync(pfad));
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/admin/api/')) return await api(req, res, url);
    return statisch(res, url);
  } catch (e) {
    console.error(e);
    antworten(res, 500, { fehler: 'Interner Fehler der Demo.' });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Redaktions-Demo: http://127.0.0.1:${PORT}/admin/`);
  console.log('Speichern wirkt nur im Speicher dieses Servers – nichts wird veröffentlicht.');
});
