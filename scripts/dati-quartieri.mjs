#!/usr/bin/env node
// I quartieri di Bassano per la vista «Tutta la città» di «A 15 minuti a piedi».
// OpenStreetMap non ha i confini dei quartieri come aree pronte: si chiede a Nominatim (la ricerca
// degli indirizzi di OpenStreetMap) a che quartiere appartiene ogni punto di una griglia, un punto
// al secondo. Le risposte restano in scripts/cache/quartieri-griglia.json: una corsa ripetuta chiede
// solo i punti mancanti. Il sito assegna poi a ogni esagono il quartiere del punto più vicino.
// Scrive public/data/quartieri.json. Dati OpenStreetMap, licenza ODbL.
//
// Uso:   node scripts/dati-quartieri.mjs

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIQUADRO, inMetri } from './lib/geo.mjs';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const USCITA = join(RADICE, 'public', 'data', 'quartieri.json');
const CACHE = join(RADICE, 'scripts', 'cache', 'quartieri-griglia.json');
const UA = 'bassano-aperta/0.1 (progetto civico open source)';
/** Passo della griglia, in gradi: circa 300 m. */
const PASSO_LAT = 0.0027;
const PASSO_LON = 0.0039;

/** L'asse della Brenta in città, in metri locali [y, x], da sud a nord (dalla mappa di base). */
const BRENTA = [[-700, -795], [-536, -620], [-400, -490], [-238, -351], [-100, -307], [61, -262], [359, -281], [658, -266], [900, -251]];

/**
 * Per il centro OpenStreetMap non ha un nome di quartiere, e Nominatim risponde con il più vicino:
 * Angarano, che però sta tutto sulla riva ovest. A est della Brenta quei punti sono il centro.
 */
export function correggiCentro(nome, x, y) {
  if (nome !== 'Angarano') return nome;
  const [primo, ultimo] = [BRENTA[0], BRENTA[BRENTA.length - 1]];
  let asse = y <= primo[0] ? primo[1] : ultimo[1];
  for (let i = 1; i < BRENTA.length; i++) {
    const [y0, x0] = BRENTA[i - 1];
    const [y1, x1] = BRENTA[i];
    if (y >= y0 && y <= y1) asse = x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
  }
  return x > asse ? 'Centro storico' : nome;
}

const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Il quartiere da un indirizzo di Nominatim: il livello «suburb» (San Vito, San Marco…), poi
 * «quarter»; il nome della città non conta. Null se non c'è.
 */
export function quartiereDi(indirizzo) {
  if (!indirizzo) return null;
  const città = indirizzo.city ?? indirizzo.town ?? indirizzo.village ?? null;
  for (const chiave of ['suburb', 'quarter', 'city_district']) {
    const v = indirizzo[chiave];
    if (v && v !== città) return v;
  }
  return null;
}

async function chiedi(lat, lon) {
  const q = new URLSearchParams({ lat: String(lat), lon: String(lon), format: 'jsonv2', zoom: '16', addressdetails: '1' });
  for (let tentativo = 0; tentativo < 4; tentativo++) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${q}`, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'it' },
        signal: AbortSignal.timeout(25_000),
      });
      if (r.ok) {
        const j = await r.json();
        return { quartiere: quartiereDi(j.address), comune: j.address?.city ?? j.address?.town ?? j.address?.village ?? null };
      }
    } catch {
      // rete lenta: si riprova
    }
    await pausa(3000 * (tentativo + 1));
  }
  return undefined;
}

async function principale() {
  let cache = {};
  try {
    cache = JSON.parse(await readFile(CACHE, 'utf8'));
  } catch {
    cache = {};
  }
  const punti = [];
  for (let lat = RIQUADRO.sud + PASSO_LAT / 2; lat < RIQUADRO.nord; lat += PASSO_LAT)
    for (let lon = RIQUADRO.ovest + PASSO_LON / 2; lon < RIQUADRO.est; lon += PASSO_LON)
      punti.push([Number(lat.toFixed(5)), Number(lon.toFixed(5))]);
  let chiesti = 0;
  for (const [lat, lon] of punti) {
    const chiave = `${lat},${lon}`;
    if (chiave in cache) continue;
    const esito = await chiedi(lat, lon);
    await pausa(1100);
    if (esito === undefined) continue;
    cache[chiave] = esito;
    if (++chiesti % 20 === 0) {
      await mkdir(dirname(CACHE), { recursive: true });
      await writeFile(CACHE, JSON.stringify(cache, null, 1) + '\n');
      console.log(`  ${Object.keys(cache).length}/${punti.length}`);
    }
  }
  await mkdir(dirname(CACHE), { recursive: true });
  await writeFile(CACHE, JSON.stringify(cache, null, 1) + '\n');

  // Solo i punti di Bassano con un quartiere; gli altri comuni restano senza nome.
  const campioni = [];
  for (const [lat, lon] of punti) {
    const v = cache[`${lat},${lon}`];
    if (!v || !v.quartiere || !/Bassano/i.test(v.comune ?? '')) continue;
    const [x, y] = inMetri(lon, lat);
    campioni.push({ q: correggiCentro(v.quartiere, x, y), x: Math.round(x), y: Math.round(y) });
  }
  const nomi = [...new Set(campioni.map((c) => c.q))].sort((a, b) => a.localeCompare(b, 'it'));
  console.log(`  punti: ${punti.length}, con quartiere: ${campioni.length}, quartieri: ${nomi.length}`);
  console.log(`  ${nomi.join(', ')}`);
  if (nomi.length < 3) throw new Error('troppo pochi quartieri: Nominatim non ha risposto bene');
  const uscita = {
    generato: new Date().toISOString(),
    fonte: { nome: 'OpenStreetMap (Nominatim)', url: 'https://www.openstreetmap.org/copyright', licenza: 'ODbL 1.0' },
    nomi,
    campioni: campioni.map((c) => [nomi.indexOf(c.q), c.x, c.y]),
  };
  const tmp = `${USCITA}.tmp`;
  await writeFile(tmp, JSON.stringify(uscita) + '\n');
  await rename(tmp, USCITA);
  console.log(`Scritto ${USCITA}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  principale().catch((errore) => {
    console.error(errore.message);
    process.exit(1);
  });
}
