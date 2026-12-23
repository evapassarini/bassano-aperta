#!/usr/bin/env node
// «A 15 minuti a piedi», la scheda di un singolo servizio: per i servizi di
// public/data/servizi.json chiede a OpenStreetMap via, sito e tipo di negozio, e per le fermate
// le linee che ci passano con la loro direzione. Scrive public/data/servizi-dettagli.json
// (tipo DatiDettagli in src/quindici/dettagli.ts).
//
// Uso:   node scripts/dati-dettagli.mjs     (dopo scripts/dati-servizi.mjs)
// OSM_CACHE=<cartella> salva lì le risposte di Overpass e le riusa alla corsa successiva.
//
// Orari di apertura, telefoni e prezzi non si prendono: cambiano, e una mappa ferma direbbe il falso.
// Dei servizi con il nome di una persona non si prende il sito, che quel nome lo direbbe.

import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chiediOverpass, nomeDi } from './dati-servizi.mjs';

const DATI = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const USCITA = join(DATI, 'servizi-dettagli.json');

/** Il gestore con un nome solo: in OpenStreetMap è scritto in molti modi. */
export function gestoreDi(t) {
  const testo = `${t.operator ?? ''} ${t.network ?? ''}`;
  if (/vicentina|svt|servizio urbano di bassano|extraurbano di vicenza/i.test(testo)) return 'svt';
  if (/busitalia/i.test(testo)) return 'busitalia';
  if (/marca|mom/i.test(testo)) return 'mom';
  return null;
}

/** Il numero che si legge sull'autobus: «Linea 4: …» vale più del codice interno 204. */
export function numeroDi(t) {
  const nel = /^linea\s+(\d+[a-z]?)\s*:/i.exec(t.name ?? '');
  return nel ? nel[1] : (t.ref ?? '').trim();
}

/** Le linee di ogni fermata: [{ n, verso, g }], senza doppioni, prima quelle urbane. */
export function lineePerFermata(relazioni, fermate) {
  const per = new Map();
  for (const r of relazioni) {
    const t = r.tags ?? {};
    const n = numeroDi(t);
    const verso = (t.to ?? '').trim();
    if (!n || !verso) continue;
    const g = gestoreDi(t);
    for (const m of r.members ?? []) {
      const id = `${m.type}/${m.ref}`;
      if (!fermate.has(id)) continue;
      const linee = per.get(id) ?? [];
      if (!linee.some((l) => l.n === n && l.verso === verso)) linee.push({ n, verso, ...(g ? { g } : {}) });
      per.set(id, linee);
    }
  }
  const ordine = (l) => (/^\d$/.test(l.n) ? 0 : 1);
  for (const linee of per.values()) linee.sort((a, b) => ordine(a) - ordine(b) || a.n.localeCompare(b.n, 'it', { numeric: true }) || a.verso.localeCompare(b.verso, 'it'));
  return per;
}

const NEGOZI = { bakery: 'Forno e dolci', butcher: 'Macelleria', greengrocer: 'Frutta e verdura', deli: 'Gastronomia', convenience: 'Alimentari', grocery: 'Alimentari' };

/** Via, sito e tipo di negozio di un servizio, solo se ci sono. */
export function vociDi(t, categoria) {
  const voce = {};
  const via = (t['addr:street'] ?? t['addr:place'] ?? '').trim();
  if (via) {
    voce.via = [via, (t['addr:housenumber'] ?? '').trim()].filter(Boolean).join(', ');
    const comune = (t['addr:city'] ?? '').trim();
    if (comune && !/^bassano/i.test(comune)) voce.via += `, ${comune}`;
  }
  if (categoria === 'alimentari' && NEGOZI[t.shop]) voce.tipo = NEGOZI[t.shop];
  const nome = (t.name || t['name:it'] || '').trim();
  const sito = (t.website ?? t['contact:website'] ?? '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(sito) && nomeDi(t, categoria) === (nome || null)) voce.sito = sito;
  return voce;
}

async function principale() {
  const { servizi } = JSON.parse(await readFile(join(DATI, 'servizi.json'), 'utf8'));
  const fermate = new Set(servizi.filter((s) => s.c === 'fermata' && s.osm).map((s) => s.osm));
  const altri = { node: [], way: [], relation: [] };
  for (const s of servizi) if (s.osm && s.c !== 'fermata') altri[s.osm.split('/')[0]].push(s.osm.split('/')[1]);
  const nodi = [...fermate].map((f) => f.split('/')[1]).join(',');
  const relazioni = await chiediOverpass('dettagli-linee', `[out:json][timeout:90];node(id:${nodi});rel(bn)[type=route][route=bus];out body;`);
  const elementi = await chiediOverpass(
    'dettagli-voci',
    `[out:json][timeout:90];(${Object.entries(altri).filter(([, v]) => v.length).map(([k, v]) => `${k}(id:${v.join(',')});`).join('')});out tags;`,
  );
  const tag = new Map(elementi.map((e) => [`${e.type}/${e.id}`, e.tags ?? {}]));
  const linee = lineePerFermata(relazioni, fermate);
  const voci = {};
  for (const s of servizi) {
    if (!s.osm) continue;
    const voce = s.c === 'fermata' ? (linee.has(s.osm) ? { linee: linee.get(s.osm) } : {}) : vociDi(tag.get(s.osm) ?? {}, s.c);
    if (Object.keys(voce).length) voci[s.osm] = voce;
  }
  const conLinee = [...fermate].filter((f) => voci[f]).length;
  console.log(`  fermate con linee: ${conLinee} su ${fermate.size}; voci: ${Object.keys(voci).length}`);
  if (conLinee < fermate.size / 2) throw new Error('troppe fermate senza linee');
  const uscita = {
    generato: new Date().toISOString(),
    fonti: [{ nome: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', licenza: 'ODbL 1.0' }],
    voci,
  };
  await writeFile(`${USCITA}.tmp`, JSON.stringify(uscita));
  await rename(`${USCITA}.tmp`, USCITA);
  console.log(`Scritto ${USCITA}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  principale().catch((errore) => {
    console.error(errore.message);
    process.exit(1);
  });
}
