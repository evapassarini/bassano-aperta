#!/usr/bin/env node
// Farmacie e scuole dalle liste ufficiali, per «A 15 minuti a piedi»:
// - farmacie: elenco del Ministero della Salute (dati.salute.gov.it), con le coordinate;
// - scuole statali e paritarie: anagrafe del Ministero dell'Istruzione e del Merito
//   (dati.istruzione.it), senza coordinate: la posizione si cerca dall'indirizzo con Nominatim
//   (OpenStreetMap), una richiesta al secondo, e si tiene in scripts/cache/indirizzi-scuole.json
//   così alla corsa dopo non si richiede.
// Scrive public/data/servizi-ufficiali.json, che scripts/dati-servizi.mjs unisce ai servizi di
// OpenStreetMap. Licenza dei dati: IODL 2.0.
//
// Uso:   node scripts/dati-ufficiali.mjs

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIQUADRO } from './lib/geo.mjs';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const USCITA = join(RADICE, 'public', 'data', 'servizi-ufficiali.json');
const CACHE_INDIRIZZI = join(RADICE, 'scripts', 'cache', 'indirizzi-scuole.json');
const UA = 'bassano-aperta/0.1 (progetto civico open source)';

const SALUTE = 'https://www.dati.salute.gov.it';
const ISTRUZIONE = 'https://dati.istruzione.it/opendata/opendata/catalogo/elements1/';

/** I comuni che stanno, almeno in parte, nel riquadro della mappa. */
const COMUNI = new Set(['BASSANO DEL GRAPPA', 'CASSOLA', "ROMANO D'EZZELINO", 'POVE DEL GRAPPA', 'NOVE', 'CARTIGLIANO', "ROSA'"]);

const dentro = (lat, lon) => lat >= RIQUADRO.sud && lat <= RIQUADRO.nord && lon >= RIQUADRO.ovest && lon <= RIQUADRO.est;
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function testo(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180_000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}

/** Un CSV semplice con virgolette; `sep` è il separatore. */
export function leggiCsv(contenuto, sep) {
  const righe = [];
  let campo = '';
  let riga = [];
  let virgolette = false;
  for (let i = 0; i < contenuto.length; i++) {
    const c = contenuto[i];
    if (virgolette) {
      if (c === '"' && contenuto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') virgolette = false;
      else campo += c;
    } else if (c === '"') virgolette = true;
    else if (c === sep) {
      riga.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && contenuto[i + 1] === '\n') i++;
      riga.push(campo);
      righe.push(riga);
      riga = [];
      campo = '';
    } else campo += c;
  }
  if (campo || riga.length) {
    riga.push(campo);
    righe.push(riga);
  }
  const [testa, ...resto] = righe.filter((r) => r.length > 1);
  return resto.map((r) => Object.fromEntries(testa.map((k, i) => [k.trim(), (r[i] ?? '').trim()])));
}

/** «VIA DEL CRISTO, 96» → «Via del Cristo 96». */
export function indirizzoLeggibile(s) {
  return maiuscoleIniziali(s.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ' ').trim());
}

/**
 * Un indirizzo dell'anagrafe pronto per Nominatim: «VIA GIOVANNI XXIII8» → «VIA GIOVANNI XXIII 8»,
 * senza «N.», senza quello che segue un trattino («- INGR. VIA FOZA», «- FRAZ. MARCHESANE»).
 */
export function pulisciIndirizzo(s) {
  return s
    .replace(/\s+-.*$/, '')
    .replace(/\bN\.\s*/gi, '')
    .replace(/([A-Za-zÀ-ù'])(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** «VIA MONS. RODOLFI» → «Via Monsignor Rodolfi»; «S.G. BOSCO» → «San Giovanni Bosco»; «D AQUINO» → «d'Aquino». */
export function sciogliAbbreviazioni(via) {
  return via
    .replace(/\bMONS\.\s*(?:[A-Z]\.\s*)?/gi, 'Monsignor ')
    .replace(/\bS\.\s*G\.\s*/gi, 'San Giovanni ')
    .replace(/\bGEN\.\s*/gi, 'Generale ')
    .replace(/\b([A-Z])\.\s*(?=[A-Z]{2,})/g, '')
    .replace(/\b([A-Z]{2,})\.(?=[A-Z])/g, '$1 ')
    .replace(/\bD ([AEIOU])/g, "D'$1")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Che tipo di scuola, per «A 15 minuti a piedi»: 'infanzia', 'scuola' o null (sedi senza alunni). */
export function tipoScuola(grado) {
  const g = grado.toUpperCase();
  if (g.includes('INFANZIA')) return 'infanzia';
  if (g.includes('ISTITUTO COMPRENSIVO') || g.includes('CENTRO TERRITORIALE')) return null;
  return 'scuola';
}

/** Lettere accentate rotte («CÃ\u00a0» → «Cà») e apostrofi al posto dell'accento («LIBERTA'» → «LIBERTÀ»). */
export function accenti(t) {
  let r = t;
  if (/Ã./.test(r)) r = Buffer.from(r, 'latin1').toString('utf8');
  const tonde = { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', I: 'Ì', O: 'Ò', U: 'Ù' };
  // Solo in parole di tre lettere o più: «Ca'» resta com'è.
  return r.replace(/([A-Za-z]{2,})([aeiouAEIOU])'(?=\s|$|,)/g, (_, testa, v) => testa + tonde[v]);
}

const SIGLE = {
  LC: 'Liceo classico', LS: 'Liceo scientifico', ITI: 'Istituto tecnico', ITET: 'Istituto tecnico',
  IPSAA: 'Istituto professionale', IPSCT: 'Istituto professionale', IPSIA: 'Istituto professionale',
  IIS: 'Istituto superiore',
};

const PICCOLE = new Set(['di', 'del', 'della', 'dei', 'delle', 'da', 'de', 'e', 'al', 'alla', 'in']);

/** «CA' BARONCELLO» → «Ca' Baroncello»; le sigle brevi senza vocali («IIS», «IC») restano maiuscole. */
function maiuscoleIniziali(t) {
  return t
    .toLowerCase()
    .split(' ')
    .map((p, i) => {
      if (i > 0 && PICCOLE.has(p)) return p;
      if (/^[a-z]{2,4}$/.test(p) && !/[aeiou]/.test(p)) return p.toUpperCase();
      if (/^[ivxl]+$/.test(p) && p.length > 1) return p.toUpperCase();
      return p.replace(/(^|[.'’-])([a-zà-ù])/g, (_, a, l) => a + l.toUpperCase());
    })
    .join(' ');
}

/**
 * Il nome di una scuola dall'anagrafe, leggibile: il tipo di scuola, poi il nome proprio.
 * «SC.MAT.PARITARIA."MADONNA DELLA SALUTE"» → «Scuola dell'infanzia Madonna della Salute»;
 * «BASSANO - S. EUSEBIO» (infanzia) → «Scuola dell'infanzia S. Eusebio».
 */
export function nomeScuola(nome, grado) {
  const g = grado.toUpperCase();
  const tipo = g.includes('INFANZIA')
    ? "Scuola dell'infanzia"
    : g.includes('PRIMARIA')
      ? 'Scuola primaria'
      : g.includes('PRIMO GRADO')
        ? 'Scuola media'
        : null;
  if (/\bSERALE\b/i.test(nome)) return null; // il corso serale sta nella stessa scuola del diurno
  let t = accenti(nome)
    .replace(/["“”«»]/g, ' ')
    .replace(/^IC\s*\d+\s+BASSANO\s+SM\s+/i, '')
    .replace(/^BASSANO\s+R\.?'?\s*BRENTA/i, 'RONDÒ BRENTA')
    .replace(/^SC\.\s*SEC\.\s*I\s*GR\.\s*/i, '')
    .replace(/^SCUOLA SECONDARIA I G\.\s*-?\s*/i, '')
    .replace(/\s*-?\s*(BASSANO DEL (GRAPPA|GR\.)|ROMANO D'EZZ\.)\s*$/i, '')
    .replace(/\s*-\s*ETS$/i, '')
    .replace(/^(BASSANO|ROMANO D'EZZ\.?|ROSA'|CASSOLA|NOVE|POVE DEL GRAPPA|CARTIGLIANO)\s*-\s*/i, '')
    .replace(/\s*-\s*(BASSANO|ROSA'|NOVE)\b.*$/i, '')
    .replace(/\s+ETS$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (tipo) {
    t = t
      .replace(/^(SC\.?\s*MAT\.?|SCUOLA MATERNA|SCUOLA (DELL'?)?INFANZIA|ASILO( NIDO)?|SC\.?\s*ELEM\.?|SCUOLA (PRIMARIA|ELEMENTARE)|SMS|S\.M\.S\.|SCUOLA MEDIA|SCUOLA SEC\.? (DI )?PRIMO GRADO)\b\.?\s*/i, '')
      .replace(/^(NON\s+STAT\.?|PARIT(ARIA)?\.?|PARROCCHIALE|STATALE)\s*/gi, '')
      .replace(/^(NON\s+STAT\.?|PARIT(ARIA)?\.?|PARROCCHIALE|STATALE)\s*/gi, '')
      .replace(/^PAR\.\s*/i, '')
      .replace(/^[-.\s]+/, '')
      .replace(/\s*-\s*/g, ' - ')
      .trim();
    return t ? `${tipo} ${maiuscoleIniziali(t)}` : tipo;
  }
  const [prima, ...resto] = t.split(' ');
  if (SIGLE[prima.toUpperCase()]) return `${SIGLE[prima.toUpperCase()]} ${maiuscoleIniziali(resto.join(' '))}`;
  return maiuscoleIniziali(t);
}

async function farmacie() {
  const pagina = await testo(`${SALUTE}/it/dataset/farmacie/`);
  const file = pagina.match(/\/sites\/default\/files\/opendata\/FRM_FARMA_5_\d+\.csv/)?.[0];
  if (!file) throw new Error('elenco delle farmacie non trovato');
  const righe = leggiCsv(await testo(SALUTE + file), ';');
  const tenute = [];
  for (const r of righe) {
    if (r.data_fine_validita && r.data_fine_validita !== '-') continue;
    if (!COMUNI.has(r.comune)) continue;
    const lat = Number(r.latitudine.replace(',', '.'));
    const lon = Number(r.longitudine.replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !dentro(lat, lon)) continue;
    // Il nome registrato è spesso quello della società o del titolare: si mostra la via.
    const via = r.indirizzo && r.indirizzo !== '-' ? indirizzoLeggibile(accenti(r.indirizzo)) : null;
    tenute.push({ c: 'farmacia', n: via ? `Farmacia, ${via}` : 'Farmacia', lat, lon, fonte: 'salute', codice: r.cod_farmacia });
  }
  console.log(`  farmacie: ${tenute.length} (da ${file.split('/').pop()})`);
  return { file: file.split('/').pop(), voci: tenute };
}

async function scuole() {
  const catalogo = await testo(`${ISTRUZIONE}?area=Scuole`);
  const ultimo = (prefisso) =>
    [...new Set(catalogo.match(new RegExp(`${prefisso}\\d+\\.csv`, 'g')) ?? [])].sort().pop();
  const statali = ultimo('SCUANAGRAFESTAT');
  const paritarie = ultimo('SCUANAGRAFEPAR');
  if (!statali || !paritarie) throw new Error('anagrafe delle scuole non trovata');
  const righe = [
    ...leggiCsv(await testo(ISTRUZIONE + statali), ','),
    ...leggiCsv(await testo(ISTRUZIONE + paritarie), ','),
  ].filter((r) => COMUNI.has(r.DESCRIZIONECOMUNE));

  let cache = {};
  try {
    cache = JSON.parse(await readFile(CACHE_INDIRIZZI, 'utf8'));
  } catch {
    cache = {};
  }
  const tenute = [];
  const perse = [];
  for (const r of righe) {
    const c = tipoScuola(r.DESCRIZIONETIPOLOGIAGRADOISTRUZIONESCUOLA);
    const nome = nomeScuola(r.DENOMINAZIONESCUOLA, r.DESCRIZIONETIPOLOGIAGRADOISTRUZIONESCUOLA);
    if (!c || !nome) continue;
    const via = pulisciIndirizzo(r.INDIRIZZOSCUOLA);
    const chiave = `${via}, ${r.CAPSCUOLA} ${r.DESCRIZIONECOMUNE}`;
    if (!cache[chiave]) {
      // Prima la ricerca per campi (via e comune), poi quella libera, che perdona di più.
      const sciolta = sciogliAbbreviazioni(via);
      const senzaNumero = sciolta.replace(/\s+\d+.*$/, '');
      const tentativi = [
        { street: via, city: r.DESCRIZIONECOMUNE, country: 'Italia' },
        { q: `${via}, ${r.DESCRIZIONECOMUNE}, Italia` },
        { street: sciolta, city: r.DESCRIZIONECOMUNE, country: 'Italia' },
        // Ultima prova: la via senza numero (il punto cade a metà via).
        { street: senzaNumero, city: r.DESCRIZIONECOMUNE, country: 'Italia' },
      ];
      cache[chiave] = null;
      for (const t of tentativi) {
        const q = new URLSearchParams({ ...t, format: 'jsonv2', limit: '1' });
        const risposta = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(30_000),
        });
        await pausa(1100);
        if (!risposta.ok) throw new Error(`Nominatim: HTTP ${risposta.status}`);
        const trovati = await risposta.json();
        if (trovati[0]) {
          cache[chiave] = { lat: Number(trovati[0].lat), lon: Number(trovati[0].lon), tipo: trovati[0].addresstype ?? trovati[0].type };
          break;
        }
      }
    }
    const pos = cache[chiave];
    // Solo posizioni al numero civico o alla via: un risultato sul comune intero non serve.
    if (pos && !dentro(pos.lat, pos.lon)) continue; // fuori dalla mappa: non serve
    if (!pos || ['city', 'town', 'village', 'municipality', 'county', 'postcode'].includes(pos.tipo)) {
      perse.push(`${r.DENOMINAZIONESCUOLA} (${chiave})`);
      continue;
    }
    const doppio = tenute.some((t) => t.c === c && Math.abs(t.lat - pos.lat) < 1e-4 && Math.abs(t.lon - pos.lon) < 1e-4);
    if (!doppio) tenute.push({ c, n: nome, lat: pos.lat, lon: pos.lon, fonte: 'istruzione', codice: r.CODICESCUOLA });
  }
  await mkdir(dirname(CACHE_INDIRIZZI), { recursive: true });
  await writeFile(CACHE_INDIRIZZI, JSON.stringify(cache, null, 1) + '\n');
  console.log(`  scuole: ${tenute.length} con la posizione, ${perse.length} senza`);
  for (const p of perse) console.log(`    senza posizione: ${p}`);
  return { file: [statali, paritarie], voci: tenute };
}

async function principale() {
  const f = await farmacie();
  const s = await scuole();
  if (f.voci.length < 5 || s.voci.length < 20) throw new Error('liste ufficiali troppo corte');
  const uscita = {
    generato: new Date().toISOString(),
    fonti: [
      { nome: 'Ministero della Salute, elenco delle farmacie', url: `${SALUTE}/it/dataset/farmacie/`, file: f.file, licenza: 'IODL 2.0' },
      { nome: "Ministero dell'Istruzione e del Merito, anagrafe delle scuole", url: `${ISTRUZIONE}?area=Scuole`, file: s.file, licenza: 'IODL 2.0' },
    ],
    servizi: [...f.voci, ...s.voci],
  };
  const temporaneo = `${USCITA}.tmp`;
  await writeFile(temporaneo, JSON.stringify(uscita, null, 1) + '\n');
  await rename(temporaneo, USCITA);
  console.log(`Scritto ${USCITA}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  principale().catch((errore) => {
    console.error(errore.message);
    process.exit(1);
  });
}
