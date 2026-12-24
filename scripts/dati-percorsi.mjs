#!/usr/bin/env node
// Percorsi a piedi e in bici attorno a Bassano: public/data/percorsi.json.
// Tracciati e misure vengono da OpenStreetMap (Overpass API); per i sentieri CAI le misure sono
// quelle riportate lì dal CAI. I testi sono scritti a mano qui sotto, con la fonte accanto.
//
// Uso:   node scripts/dati-percorsi.mjs
// Opzione: OSM_CACHE=<cartella> salva lì le risposte e le riusa.
// Se qualcosa va storto lo script esce con codice diverso da zero e non tocca il file esistente.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const USCITA = join(RADICE, 'public', 'data', 'percorsi.json');
const CACHE = process.env.OSM_CACHE || null;
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const AGENTE = 'bassano-aperta/0.1 (progetto civico open source)';

// Stessi numeri di ORIGINE e RIQUADRO in src/types.ts.
const ORIGINE = { lon: 11.7345, lat: 45.7665 };
const RIQUADRO = { ovest: 11.7, sud: 45.736, est: 11.768, nord: 45.792 };
const M_LON = 111320 * Math.cos((ORIGINE.lat * Math.PI) / 180);
const M_LAT = 110574;
const inMetri = (lon, lat) => [(lon - ORIGINE.lon) * M_LON, (lat - ORIGINE.lat) * M_LAT];
const [X0, Y0] = inMetri(RIQUADRO.ovest, RIQUADRO.sud);
const [X1, Y1] = inMetri(RIQUADRO.est, RIQUADRO.nord);
const MAPPA = { x0: X0, y0: Y0, x1: X1, y1: Y1 };
/** Il disegnino di un percorso lungo si ferma a questa distanza da Bassano, in metri. */
const INTORNO = 24000;
const DINTORNI = { x0: -INTORNO, y0: -INTORNO, x1: INTORNO, y1: INTORNO };
const RELAZIONE_BRENTA = 2220829;

const CAI = 'http://www.caibassanograppa.com';
const CAI_MAROSTICA = 'https://caimarostica.it/';

/** `misure: false`: quelle di OpenStreetMap non sono sicure, quindi non si scrivono. */
export const PERCORSI = [
  {
    id: 'riva-sinistra', gruppo: 'brenta', come: ['piedi'], dove: 'dal Ponte Vecchio a Solagna', nome: 'A piedi fino a Solagna',
    vie: [1330880017, 1330880016, 1427054171, 1427054172, 1427054173, 207717196, 207718398, 144913025, 144913016, 144913010, 130051231, 170859099, 170859098, 727517411, 727518604, 727513252, 727513256, 916754524, 1154003361, 727513253, 211095037, 1571387023, 93480772],
    // Dal Ponte Vecchio alla riva di Solagna: delle vie si tiene solo la parte che serve.
    capi: [[-209, 120], [-1350, 5546]],
    testo: 'Si cammina sulla riva sinistra, a pochi metri dalla Brenta: prima tra edifici storici, poi nel bosco. In alcuni tratti il sentiero è sconnesso.',
    // https://www.magicoveneto.it/bassano/Valbrenta/Sentiero-del-Brenta.htm
    sito: 'https://www.magicoveneto.it/bassano/Valbrenta/Sentiero-del-Brenta.htm',
  },
  {
    id: 'riva-destra', gruppo: 'brenta', come: ['piedi'], dove: "da Sant'Eusebio a Campese", nome: 'La riva destra',
    vie: [144913006, 171228230, 171231188, 171231189, 1000855772, 1000855773, 1083144555],
    testo: "Un sentiero breve accanto alla Brenta, sulla riva destra, poco a nord della città.",
  },
  {
    id: 'ciclopista-brenta', gruppo: 'brenta', come: ['bici', 'piedi'], dove: 'da Bassano al Trentino', nome: 'Ciclopista del Brenta', relazione: 32302,
    testo: 'Risale la Valbrenta vicino al fiume e passa da Campese, Campolongo, Oliero e Valstagna. Tra Bassano e Valstagna c’è un percorso per bici e pedoni, asfaltato solo in parte; più a nord si pedala anche su strade con poco traffico. In Trentino continua come ciclabile della Valsugana.',
    sito: 'https://www.italia.it/it/italia/cosa-fare/ciclabile-valsugana-caldonazzo-bassano',
  },
  {
    id: 'piste-citta', gruppo: 'bici', come: ['bici'], nome: 'Le piste ciclabili in città', piste: true,
    testo: 'Le piste ciclabili di Bassano, tutte insieme: sulla mappa vedi dove ci sono e dove si interrompono.',
  },
  {
    id: 'carpellina', gruppo: 'bici', come: ['bici'], nome: 'Ciclabile Carpellina', vie: [113964316, 1190677226, 1190677227, 1190677228, 1190677229, 1190688435, 1190688436, 1595717050, 1595717051],
    testo: "Una pista asfaltata nella parte sud della città, dalla zona dell'ospedale verso la campagna.",
  },
  {
    id: 'ezzelina', gruppo: 'bici', come: ['bici'], nome: 'Ciclabile Ezzelina', vie: [214204098],
    testo: 'Una pista asfaltata a nord-est della città, verso Romano d’Ezzelino.',
  },
  {
    id: 'pedemontana', gruppo: 'bici', come: ['bici'], dove: 'da Monzambano a Volpago del Montello', nome: 'Ciclovia Pedemontana Alpina', relazione: 1752129, misure: false,
    testo: 'È un itinerario della rete Bicitalia ai piedi delle Prealpi. Attraversa Bassano da ovest a est.',
    sito: 'https://www.bicitalia.org/it/bicitalia/gli-itinerari-bicitalia/ciclovia-pedemontana-alpina-bicitalia-12',
  },
  {
    id: 'anello-veneto', gruppo: 'bici', come: ['bici'], nome: "L'Anello del Veneto (I2)", relazione: 1610889, misure: false,
    testo: 'Un lungo giro in bici segnato dalla Regione Veneto: parte e arriva nello stesso punto e passa da Bassano. Si può fare a pezzi, in più giorni.',
  },
  {
    id: 'alta-via-tabacco', gruppo: 'escursioni', come: ['piedi'], dove: 'da Bassano a Costa di Valstagna', nome: 'Alta Via del Tabacco', relazione: 5903636,
    testo: 'Unisce mulattiere e sentieri a mezza costa, un tempo usati da chi abitava nella valle e dai contrabbandieri di tabacco. Si divide in tre tappe da cinque a sette ore. Alcuni tratti sono umidi e scivolosi, soprattutto dopo la pioggia e d’inverno.',
    // https://www.magicoveneto.it/valsugan/AltaVia-del-Tabacco/AVT-Alta-Via-del-Tabacco-Canale-del-Brenta.htm
    sito: 'https://www.magicoveneto.it/valsugan/AltaVia-del-Tabacco/AVT-Alta-Via-del-Tabacco-Canale-del-Brenta.htm',
  },
  {
    id: 'cai-760', gruppo: 'escursioni', come: ['piedi'], nome: 'Da Sarson a Caluga', relazione: 7226010, segno: 'CAI 760',
    testo: 'Da Sarson, sulla riva destra della Brenta, si sale a Caluga, il passo tra la Valbrenta e le colline di Marostica. Da lì si continua fino alla Bocchetta Campesana.', sito: CAI_MAROSTICA,
  },
  {
    id: 'cai-762', gruppo: 'escursioni', come: ['piedi'], nome: 'Da Campese verso Rubbio', relazione: 7226024, segno: 'CAI 762',
    testo: 'Una salita lunga dal paese di Campese fino alla strada di Rubbio.', sito: CAI_MAROSTICA,
  },
  {
    id: 'cai-763', gruppo: 'escursioni', come: ['piedi'], nome: 'Da Campese al Monte Caina', relazione: 7226027, segno: 'CAI 763', senzaKm: true,
    testo: 'Sale da Campese al Monte Caina, sopra la Valbrenta. È corto ma ripido.', sito: CAI_MAROSTICA,
  },
  {
    id: 'cai-757', gruppo: 'escursioni', come: ['piedi'], nome: 'Da San Michele a Rubbio', relazione: 7229027, segno: 'CAI 757',
    testo: 'Parte da San Michele, attraversa Valrovina e sale fino a Rubbio.', sito: CAI_MAROSTICA,
  },
  {
    id: 'dal-sasso', gruppo: 'escursioni', come: ['piedi'], dove: 'da Campolongo sul Brenta', nome: 'Sentiero didattico Antonia Dal Sasso', relazione: 5954488, senzaKm: true, senzaTempo: true,
    testo: 'Un anello di circa tre ore tra i terrazzamenti dove si coltivava il tabacco, su antiche mulattiere e tra grandi castagni. Lungo il percorso ci sono pannelli che spiegano i luoghi. È una vera escursione: servono scarponcini.',
    // https://www.magicoveneto.it/valsugan/Campolongo/Gualiva-SentieroDidattico-1.htm
    sito: 'https://www.magicoveneto.it/valsugan/Campolongo/Gualiva-SentieroDidattico-1.htm',
  },
  {
    id: 'scalpellini', gruppo: 'escursioni', come: ['piedi'], dove: 'da Pove del Grappa a Priare', nome: 'Sentiero degli Scalpellini', relazione: 15088838,
    testo: 'Un sentiero breve sopra Pove del Grappa.',
  },
  {
    id: 'cai-950', gruppo: 'escursioni', come: ['piedi'], nome: 'Da Pove a Campo Solagna', relazione: 5862318, segno: 'CAI 950',
    testo: 'Dal paese di Pove si sale sul massiccio del Grappa, fino a Campo Solagna.', sito: CAI,
  },
  {
    id: 'cai-180', gruppo: 'escursioni', come: ['piedi'], nome: 'Dalla Valle Santa Felicita al Monte Grappa', relazione: 5914794, segno: 'CAI 180',
    testo: 'La salita a piedi fino alla cima del Grappa. È lunga e con molto dislivello: serve allenamento.', sito: CAI,
  },
  {
    id: 'sant-antonio', gruppo: 'cammini', come: ['piedi'], dove: 'da Bassano a Camposampiero', nome: "Cammino di Sant'Antonio", relazione: 7323039,
    testo: 'La tappa che parte da Bassano e scende in pianura fino ai santuari di Camposampiero. Il cammino continua fino a Padova.', sito: 'https://www.ilcamminodisantantonio.org/',
  },
  {
    id: 'via-romea', gruppo: 'cammini', come: ['piedi'], dove: 'da Cismon del Grappa a Polesella', nome: 'Via Romea Germanica', relazione: 14060517, misure: false,
    testo: 'Un cammino verso Roma che arriva dal Brennero. Una tappa va da Cismon del Grappa a Bassano, quella dopo da Bassano a Piazzola sul Brenta.', sito: 'https://www.viaromeagermanica.it/',
  },
  {
    id: 'beato-claudio-3', gruppo: 'cammini', come: ['piedi'], dove: 'da Asolo a Bassano', nome: 'Cammino del Beato Claudio, da Asolo', relazione: 13836644,
    testo: 'La terza tappa del cammino: da Asolo arriva a Bassano.',
  },
  {
    id: 'beato-claudio-4', gruppo: 'cammini', come: ['piedi'], dove: 'da Bassano a Colceresa', nome: 'Cammino del Beato Claudio, verso Colceresa', relazione: 13836643,
    testo: 'La quarta tappa del cammino: da Bassano va verso ovest, fino a Colceresa.',
  },
  {
    id: 'beato-enrico-7', gruppo: 'cammini', come: ['piedi'], dove: 'da Primolano a Bassano', nome: 'Cammino del Beato Enrico, da Primolano', relazione: 16659264,
    testo: 'La settima tappa del cammino: scende tutta la Valbrenta, da Primolano a Bassano.',
  },
  {
    id: 'beato-enrico-8', gruppo: 'cammini', come: ['piedi'], dove: 'da Bassano a Castelfranco Veneto', nome: 'Cammino del Beato Enrico, verso Castelfranco', relazione: 16662660,
    testo: "L'ottava tappa del cammino: da Bassano arriva a Castelfranco Veneto.",
  },
];

// --- geometria --------------------------------------------------------------------

/** Pezzi di una spezzata dentro un rettangolo (Liang-Barsky, lato per lato). */
export function ritaglia(s, r) {
  const pezzi = [];
  let corrente = null;
  for (let i = 1; i < s.length; i++) {
    const [ax, ay] = s[i - 1];
    const dx = s[i][0] - ax;
    const dy = s[i][1] - ay;
    let t0 = 0;
    let t1 = 1;
    let fuori = false;
    for (const [p, q] of [[-dx, ax - r.x0], [dx, r.x1 - ax], [-dy, ay - r.y0], [dy, r.y1 - ay]]) {
      if (p === 0) fuori ||= q < 0;
      else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
    if (fuori || t0 >= t1) {
      corrente = null;
      continue;
    }
    const a = [ax + dx * t0, ay + dy * t0];
    const b = [ax + dx * t1, ay + dy * t1];
    if (!corrente || t0 > 0) pezzi.push((corrente = [a]));
    corrente.push(b);
    if (t1 < 1) corrente = null;
  }
  return pezzi;
}

/** Unisce le spezzate che continuano una nell'altra. */
export function unisci(spezzate) {
  const chiave = ([x, y]) => `${Math.round(x)},${Math.round(y)}`;
  const uscita = [];
  const vive = new Set(spezzate.filter((s) => s.length > 1));
  const capi = new Map();
  for (const s of vive) for (const p of [s[0], s[s.length - 1]]) capi.set(chiave(p), [...(capi.get(chiave(p)) ?? []), s]);
  for (const inizio of vive) {
    vive.delete(inizio);
    let filo = inizio.slice();
    for (const _verso of [0, 1]) {
      for (;;) {
        const k = chiave(filo[filo.length - 1]);
        const dopo = (capi.get(k) ?? []).find((s) => vive.has(s));
        if (!dopo) break;
        vive.delete(dopo);
        filo.push(...(chiave(dopo[0]) === k ? dopo : dopo.slice().reverse()).slice(1));
      }
      filo.reverse();
    }
    uscita.push(filo);
  }
  return uscita;
}

/** La strada più corta tra due punti, camminando solo sulle spezzate date. */
export function strada(spezzate, da, a) {
  const chiave = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const nodi = new Map();
  for (const s of spezzate) {
    s.forEach((p, i) => {
      const n = nodi.get(chiave(p)) ?? { p, vicini: [], d: Infinity, prima: null };
      nodi.set(chiave(p), n);
      if (i > 0) {
        const m = nodi.get(chiave(s[i - 1]));
        n.vicini.push(m);
        m.vicini.push(n);
      }
    });
  }
  const lontano = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const vicino = (q) => [...nodi.values()].reduce((m, n) => (lontano(n.p, q) < lontano(m.p, q) ? n : m));
  const arrivo = vicino(a);
  const aperti = new Set([vicino(da)]);
  for (const n of aperti) n.d = 0;
  while (aperti.size) {
    const n = [...aperti].reduce((m, x) => (x.d < m.d ? x : m));
    aperti.delete(n);
    if (n === arrivo) break;
    for (const v of n.vicini) {
      const d = n.d + lontano(n.p, v.p);
      if (d < v.d) {
        v.d = d;
        v.prima = n;
        aperti.add(v);
      }
    }
  }
  if (!Number.isFinite(arrivo.d)) throw new Error('i tratti non sono collegati tra loro');
  const filo = [];
  for (let n = arrivo; n; n = n.prima) filo.push(n.p);
  return filo.reverse();
}

/** Douglas-Peucker. */
export function semplifica(s, tolleranza) {
  if (s.length < 3) return s;
  const tieni = new Set([0, s.length - 1]);
  const pila = [[0, s.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop();
    const [ax, ay] = s[a];
    const dx = s[b][0] - ax;
    const dy = s[b][1] - ay;
    const l2 = dx * dx + dy * dy;
    let peggio = tolleranza;
    let dove = -1;
    for (let i = a + 1; i < b; i++) {
      const t = l2 ? Math.min(1, Math.max(0, ((s[i][0] - ax) * dx + (s[i][1] - ay) * dy) / l2)) : 0;
      const d = Math.hypot(s[i][0] - ax - t * dx, s[i][1] - ay - t * dy);
      if (d > peggio) [peggio, dove] = [d, i];
    }
    if (dove > 0) {
      tieni.add(dove);
      pila.push([a, dove], [dove, b]);
    }
  }
  return s.filter((_, i) => tieni.has(i));
}

const lunghezza = (s) => s.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - s[i][0], p[1] - s[i][1]), 0);
const piatta = (s) => s.flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
const spezzata = (g) => (g ?? []).filter(Boolean).map((p) => inMetri(p.lon, p.lat));

/** «02:45» o «2:45» in minuti. */
export function minutiDa(t) {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// --- scarico -----------------------------------------------------------------------

async function chiedi(domanda) {
  const file = CACHE && join(CACHE, `percorsi-${createHash('sha1').update(domanda).digest('hex').slice(0, 12)}.json`);
  if (file) {
    try {
      return JSON.parse(await readFile(file, 'utf8')).elements;
    } catch {
      // Non c'è ancora: si scarica.
    }
  }
  for (let giro = 1; ; giro++) {
    try {
      const r = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: domanda }), headers: { 'User-Agent': AGENTE }, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`Overpass ha risposto ${r.status}`);
      const d = await r.json();
      if (d.remark) throw new Error(d.remark);
      if (file) {
        await mkdir(CACHE, { recursive: true });
        await writeFile(file, JSON.stringify(d));
      }
      return d.elements;
    } catch (errore) {
      if (giro >= 4) throw errore;
      await new Promise((ok) => setTimeout(ok, 5000 * giro));
    }
  }
}

async function principale() {
  const relazioni = PERCORSI.flatMap((p) => (p.relazione ? [p.relazione] : []));
  const vie = PERCORSI.flatMap((p) => p.vie ?? []);
  const elementi = [];
  // Poche relazioni per volta: insieme Overpass non ce la fa.
  const gruppi = [];
  for (let i = 0; i < relazioni.length; i += 5) gruppi.push(`relation(id:${relazioni.slice(i, i + 5).join(',')});`);
  gruppi.push(`way(id:${vie.join(',')});`, `relation(id:${RELAZIONE_BRENTA});`, 'node["place"~"^(city|town|village)$"](45.55,11.43,45.98,12.05);');
  for (const g of gruppi) elementi.push(...(await chiedi(`[out:json][timeout:50];${g}out geom;`)));
  const di = new Map(elementi.map((e) => [`${e.type}/${e.id}`, e]));
  const strati = JSON.parse(await readFile(join(RADICE, 'public', 'data', 'strati.json'), 'utf8'));

  const percorsi = PERCORSI.map((p) => {
    let spezzate = [];
    let tag = {};
    if (p.relazione) {
      const r = di.get(`relation/${p.relazione}`);
      if (!r) throw new Error(`manca la relazione ${p.relazione} (${p.nome})`);
      tag = r.tags;
      spezzate = r.members.filter((m) => m.type === 'way' && m.geometry).map((m) => spezzata(m.geometry));
    } else if (p.vie) {
      for (const id of p.vie) {
        const w = di.get(`way/${id}`);
        if (!w) throw new Error(`manca la via ${id} (${p.nome})`);
        spezzate.push(spezzata(w.geometry));
      }
      if (p.capi) spezzate = [strada(spezzate, ...p.capi)];
    } else if (p.piste) {
      const viste = new Set();
      for (const l of strati.linee) {
        if (l.tipo !== 'ciclabile' || !l.id.startsWith('ciclabile-p')) continue;
        const s = [];
        for (let i = 0; i < l.p.length; i += 2) s.push([l.p[i], l.p[i + 1]]);
        if (!viste.has(l.p.join())) spezzate.push(s);
        viste.add(l.p.join());
      }
    }
    const misurati = spezzate.reduce((t, s) => t + lunghezza(s), 0) / 1000;
    const dichiarati = Number(tag.distance);
    const km = p.misure === false || p.senzaKm ? null : Math.round((dichiarati || misurati) * 10) / 10;
    const salita = p.misure === false ? null : Number(tag.ascent) || null;
    const minuti = p.misure === false || p.senzaTempo ? null : minutiDa(tag['duration:forward']);
    const unite = unisci(spezzate);
    const mappa = unite.flatMap((s) => ritaglia(s, MAPPA)).map((s) => semplifica(s, 3)).filter((s) => lunghezza(s) > 12);
    const vicine = unite.flatMap((s) => ritaglia(s, DINTORNI));
    const xs = vicine.flat().map((q) => q[0]);
    const ys = vicine.flat().map((q) => q[1]);
    const misura = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const schizzo = p.piste ? [] : vicine.map((s) => semplifica(s, Math.max(4, misura / 300))).filter((s) => lunghezza(s) > misura / 100);
    console.log(`  ${p.id}: ${misurati.toFixed(1)} km misurati, ${tag.distance ?? '-'} dichiarati, sulla mappa ${(mappa.reduce((t, s) => t + lunghezza(s), 0) / 1000).toFixed(1)}`);
    return {
      id: p.id, gruppo: p.gruppo, come: p.come, nome: p.nome, testo: p.testo,
      ...(p.segno && { segno: p.segno }), ...(p.dove && { dove: p.dove }),
      ...(km && { km }), ...(salita && { salita }), ...(minuti && { minuti }), ...(p.sito && { sito: p.sito }),
      ...(p.relazione && { osm: `relation/${p.relazione}` }),
      mappa: mappa.map(piatta), schizzo: schizzo.map(piatta),
    };
  });

  const fiume = di.get(`relation/${RELAZIONE_BRENTA}`);
  const brenta = unisci(fiume.members.filter((m) => m.geometry && m.role !== 'side_stream').map((m) => spezzata(m.geometry)))
    .flatMap((s) => ritaglia(s, DINTORNI)).map((s) => semplifica(s, 18)).filter((s) => lunghezza(s) > 400).map(piatta);
  const paesi = elementi
    .filter((e) => e.type === 'node' && e.tags?.place && e.tags.name)
    .map((e) => ({ n: e.tags['name:it'] ?? e.tags.name, g: { city: 0, town: 1, village: 2 }[e.tags.place], m: inMetri(e.lon, e.lat) }))
    .filter(({ m: [x, y] }) => Math.abs(x) < INTORNO && Math.abs(y) < INTORNO)
    .sort((a, b) => a.g - b.g || Math.hypot(...a.m) - Math.hypot(...b.m))
    .map(({ n, g, m }) => ({ n, g, x: Math.round(m[0]), y: Math.round(m[1]) }));
  if (!brenta.length || paesi.length < 20) throw new Error('mancano la Brenta o i paesi');
  const dati = { generato: new Date().toISOString().slice(0, 10), brenta, paesi, percorsi };
  await writeFile(`${USCITA}.tmp`, `${JSON.stringify(dati)}\n`);
  await rename(`${USCITA}.tmp`, USCITA);
  console.log(`Scritto ${USCITA}: ${percorsi.length} percorsi, ${brenta.length} tratti di fiume, ${paesi.length} paesi`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principale().catch((errore) => {
    console.error(`Errore: ${errore.message}`);
    process.exit(1);
  });
}
