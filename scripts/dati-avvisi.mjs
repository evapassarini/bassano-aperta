#!/usr/bin/env node
// Fotografia degli avvisi sulla viabilità attorno a Bassano: legge due fonti,
// tiene solo le voci che riguardano Bassano e i comuni vicini e scrive
// public/data/avvisi.json (tipo DatiAvvisi in src/types.ts), dal più recente.
//
// Uso:   node scripts/dati-avvisi.mjs
//
// Le due fonti non permettono la lettura dal browser (niente CORS): per questo
// serve lo script. Nessuna delle due dichiara una licenza: riportiamo solo un
// testo breve (280 caratteri al massimo) e sempre il link alla fonte.
//
//   CCISS Viaggiare Informati, eventi per zona (urlCcissZona in scripts/lib/avvisi.mjs)
//     Gli eventi validi (in corso o programmati) in un riquadro attorno a Bassano, quelli della mappa di
//     https://www.cciss.it/web/cciss/situazione-della-viabilita. Teniamo quelli con
//     almeno un punto entro 12 km dal centro, al massimo 15. Tipo 'evento', con
//     `attivo: true`: la fonte li dava come validi al momento della fotografia.
//     Se questa lettura non riesce (non è un servizio documentato) si ripiega su
//     https://www.cciss.it/rss: 100 eventi in tutta Italia, di cui teniamo SS47 o
//     Valsugana insieme a Bassano, Pove, Romano, Cassola, Rosà, Marostica, Solagna,
//     Cartigliano o Nove; la SS248; la Pedemontana Veneta (SPV) con gli stessi
//     comuni; qualunque evento che nomina Bassano. Senza `attivo`: il sito li mostra
//     solo se pubblicati nelle ultime 24 ore.
//   Vi.abilità (Provincia di Vicenza), pagina «Ordinanze stradali» (ELENCO_VIABILITA in
//     scripts/lib/avvisi.mjs). Si leggono le pagine dell'elenco, dieci ordinanze l'una
//     dalla più recente, fino a quella che arriva oltre i 120 giorni (al massimo
//     PAGINE_VIABILITA pagine). Delle ordinanze che toccano Bassano del Grappa, Romano
//     d'Ezzelino, Cassola, Rosà, Pove del Grappa, Marostica, Nove, Cartigliano, Solagna,
//     Mussolente si apre anche la pagina, per il testo e il periodo dei lavori. Teniamo
//     quelle degli ultimi 120 giorni, al massimo 10, senza quelle con il periodo dei
//     lavori già finito. Tipo 'ordinanza'. Fra una pagina e l'altra c'è un secondo di pausa.
//
// Le regole stanno in scripts/lib/avvisi.mjs (funzioni pure, con test).
//
// Se una fonte non risponde:
//   - Vi.abilità: restano le ordinanze della fotografia precedente che valgono ancora
//     (ultimi 120 giorni), così non spariscono dal sito ordinanze in vigore;
//   - CCISS: gli eventi vecchi non si conservano e CCISS esce dall'elenco "fonti", così
//     la scheda può dire che mancano.
// In tutti e due i casi il file viene scritto ma lo script esce con codice 2, perché
// chi lo lancia (anche in automatico) se ne accorga. Se non rispondono tutte e due lo
// script esce con codice 1 e non tocca il file esistente.
// Solo moduli interni di Node.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GIORNI_ORDINANZE,
  FONTE_CCISS,
  FONTE_VIABILITA,
  controllaVoci,
  filtraCciss,
  filtraCcissZona,
  leggiCcissZona,
  urlCcissZona,
  filtraViabilita,
  leggiRss,
  ELENCO_VIABILITA,
  leggiElencoViabilita,
  leggiOrdinanzaViabilita,
  ordinanzaDelBassanese,
  titoloOrdinanzaViabilita,
  ordinanzePrecedenti,
  unisciAvvisi,
} from './lib/avvisi.mjs';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const USCITA = join(RADICE, 'public', 'data', 'avvisi.json');

const URL_CCISS = 'https://www.cciss.it/rss';
/** Pagine dell'elenco di Vi.abilità al massimo: dieci ordinanze l'una, circa cinque mesi. */
const PAGINE_VIABILITA = 20;
/** Pagine di ordinanze del bassanese da aprire al massimo. */
const ORDINANZE_DA_APRIRE = 25;
const INTESTAZIONI = {
  'User-Agent': 'bassano-aperta/0.1 (progetto civico open source)',
  Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8',
};

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Scarica un indirizzo: un tentativo, più uno solo di riserva dopo qualche secondo.
 * `controlla(testo)` lancia un errore se la risposta non è quella attesa.
 */
async function scarica(url, intestazioni, controlla) {
  let ultimo;
  for (let i = 0; i < 2; i++) {
    if (i > 0) await pausa(5000);
    try {
      const r = await fetch(url, { headers: intestazioni, signal: AbortSignal.timeout(45_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const testo = await r.text();
      controlla(testo);
      return testo;
    } catch (e) {
      ultimo = e;
      console.error(`[avvisi] ${url}: ${e.message}`);
    }
  }
  throw new Error(`non riesco a scaricare ${url}: ${ultimo.message}`);
}

function eFeed(testo) {
  if (!/<rss[\s>]/i.test(testo) && !/<channel[\s>]/i.test(testo)) throw new Error('la risposta non è un feed RSS');
}

/** Scarica un feed RSS. */
const scaricaFeed = (url) => scarica(url, INTESTAZIONI, eFeed);

const INTESTAZIONI_HTML = { ...INTESTAZIONI, Accept: 'text/html, application/xhtml+xml;q=0.9' };

function eElenco(testo) {
  if (leggiElencoViabilita(testo).length === 0) throw new Error('nessuna ordinanza nella pagina: struttura del sito cambiata?');
}

function eOrdinanza(testo) {
  if (leggiOrdinanzaViabilita(testo) === null) throw new Error('pagina dell\'ordinanza senza testo: struttura del sito cambiata?');
}

/**
 * Ordinanze di Vi.abilità, dalle pagine del sito. Restituisce null se il sito non risponde o
 * se una pagina non ha la forma attesa: in quel caso valgono le ordinanze della fotografia
 * precedente (vedi main).
 */
async function leggiViabilita(adesso) {
  try {
    const limite = adesso.getTime() - GIORNI_ORDINANZE * 24 * 3600 * 1000;
    const voci = [];
    const visti = new Set();
    let pagine = 0;
    for (let pagina = 1; pagina <= PAGINE_VIABILITA; pagina++) {
      if (pagina > 1) await pausa(1000);
      const qui = leggiElencoViabilita(await scarica(`${ELENCO_VIABILITA}?page=${pagina}`, INTESTAZIONI_HTML, eElenco));
      pagine = pagina;
      for (const v of qui) {
        if (visti.has(v.link)) continue;
        visti.add(v.link);
        voci.push(v);
      }
      const ultima = Date.parse(qui.at(-1)?.quando ?? '');
      if (!Number.isNaN(ultima) && ultima < limite) break;
    }
    controllaVoci(voci);

    // Le pagine delle ordinanze si aprono una per una: se una non si legge si salta, con un
    // avviso nel log, e le altre restano. La fonte conta come caduta solo se non se ne legge
    // nessuna (segno che il sito è cambiato di nuovo).
    const pagineLette = new Map();
    let fallite = 0;
    const apri = async (v) => {
      if (pagineLette.has(v.link)) return pagineLette.get(v.link);
      await pausa(1000);
      try {
        const html = await scarica(v.link, INTESTAZIONI_HTML, eOrdinanza);
        pagineLette.set(v.link, html);
        return html;
      } catch (e) {
        fallite++;
        console.error(`[avvisi] ATTENZIONE: salto l'ordinanza «${v.titolo.slice(0, 80)}»: ${e.message}`);
        pagineLette.set(v.link, null);
        return null;
      }
    };

    // Nell'elenco i titoli lunghi sono tagliati con "…": il comune può stare dopo il taglio.
    const recenti = (v) => !Number.isNaN(Date.parse(v.quando ?? '')) && Date.parse(v.quando) >= limite;
    for (const v of voci.filter((x) => recenti(x) && /…\s*$/.test(x.titolo))) {
      const html = await apri(v);
      const intero = html && titoloOrdinanzaViabilita(html);
      if (intero) v.titolo = intero;
    }

    const daAprire = voci.filter((v) => ordinanzaDelBassanese(v, adesso)).slice(0, ORDINANZE_DA_APRIRE);
    const aperte = [];
    for (const v of daAprire) {
      const html = await apri(v);
      if (html === null) continue;
      v.contenuto = leggiOrdinanzaViabilita(html);
      aperte.push(v);
    }
    if (daAprire.length > 0 && aperte.length === 0) throw new Error('nessuna pagina di ordinanza si legge: struttura del sito cambiata?');
    // Le ordinanze la cui pagina non si legge restano fuori: senza il testo non si sa se i lavori sono finiti.
    const saltate = new Set(daAprire.filter((v) => !aperte.includes(v)));
    const avvisi = filtraViabilita(voci.filter((v) => !saltate.has(v)), adesso);
    console.log(
      `[avvisi] ${FONTE_VIABILITA.nome}: ${pagine} pagine, ${voci.length} ordinanze lette, ${aperte.length}/${daAprire.length} del bassanese aperte, ${avvisi.length} tenute` +
        (fallite ? ` (${fallite} pagine non lette)` : ''),
    );
    return avvisi;
  } catch (e) {
    console.error(`[avvisi] ${FONTE_VIABILITA.nome} non disponibile: ${e.message}`);
    return null;
  }
}

/**
 * Eventi del CCISS: prima quelli della zona di Bassano, se non si riesce quelli dell'RSS
 * nazionale. Restituisce null se non risponde nessuno dei due.
 */
async function leggiCciss() {
  try {
    const testo = await scarica(urlCcissZona(), { ...INTESTAZIONI, Accept: 'application/json, text/plain;q=0.9, */*;q=0.1' }, leggiCcissZona);
    const eventi = leggiCcissZona(testo);
    const avvisi = filtraCcissZona(eventi);
    console.log(`[avvisi] ${FONTE_CCISS.nome} (zona di Bassano): ${eventi.length} eventi letti, ${avvisi.length} tenuti`);
    return avvisi;
  } catch (e) {
    // Si vede nei log del lavoro automatico, ma la fotografia resta buona: c'è l'RSS.
    console.error(`[avvisi] ATTENZIONE: eventi per zona del CCISS non disponibili (${e.message}). Uso l'RSS nazionale.`);
  }
  return leggiFonte(FONTE_CCISS, URL_CCISS, filtraCciss);
}

/** Scarica e filtra una fonte. Restituisce null se la fonte non risponde. */
async function leggiFonte(fonte, url, filtra) {
  try {
    const voci = controllaVoci(leggiRss(await scaricaFeed(url)));
    const avvisi = filtra(voci);
    console.log(`[avvisi] ${fonte.nome}: ${voci.length} voci lette, ${avvisi.length} tenute`);
    return avvisi;
  } catch (e) {
    console.error(`[avvisi] ${fonte.nome} non disponibile: ${e.message}`);
    return null;
  }
}

/** La fotografia precedente, se c'è e si legge. */
async function fotografiaPrecedente() {
  try {
    return JSON.parse(await readFile(USCITA, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  const adesso = new Date();
  const [cciss, lette] = await Promise.all([
    leggiCciss(),
    leggiViabilita(adesso),
  ]);

  if (cciss === null && lette === null) {
    throw new Error('Nessuna delle due fonti ha risposto: lascio il file esistente com\'è');
  }

  const problemi = [];
  let viabilita = lette;
  if (lette === null) {
    const vecchia = await fotografiaPrecedente();
    const eraLetta = Array.isArray(vecchia?.fonti) && vecchia.fonti.some((f) => f?.nome === FONTE_VIABILITA.nome);
    if (eraLetta) {
      viabilita = ordinanzePrecedenti(vecchia, adesso);
      problemi.push(
        `Vi.abilità non ha risposto: tengo le ${viabilita.length} ordinanze della fotografia del ${String(vecchia.generato).slice(0, 10)} che valgono ancora. Potrebbero mancare ordinanze nuove.`,
      );
    } else {
      problemi.push('Vi.abilità non ha risposto e non c\'è una fotografia precedente da cui tenere le ordinanze: il file esce senza ordinanze.');
    }
  }
  if (cciss === null) problemi.push('CCISS non ha risposto: il file esce senza eventi di traffico.');

  // In "fonti" finiscono solo le fonti che hanno risposto.
  const fonti = [];
  if (cciss !== null) fonti.push(FONTE_CCISS);
  if (viabilita !== null) fonti.push(FONTE_VIABILITA);

  const uscita = {
    generato: adesso.toISOString(),
    fonti,
    avvisi: unisciAvvisi(cciss ?? [], viabilita ?? []),
  };

  await mkdir(dirname(USCITA), { recursive: true });
  const provvisorio = USCITA + '.tmp';
  await writeFile(provvisorio, JSON.stringify(uscita, null, 2) + '\n');
  await rename(provvisorio, USCITA);

  console.log(`Scritto ${USCITA}: ${uscita.avvisi.length} avvisi`);
  for (const a of uscita.avvisi) console.log(`  ${a.quando.slice(0, 10)} [${a.tipo}] ${a.strada}`);

  if (problemi.length > 0) {
    for (const p of problemi) console.error(`\nATTENZIONE: ${p}`);
    console.error('\nLa fotografia è incompleta: rilancia lo script più tardi.');
    process.exitCode = 2;
  }
}

main().catch((e) => {
  console.error(`\nERRORE: ${e.message}`);
  process.exit(1);
});
