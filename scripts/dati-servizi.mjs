#!/usr/bin/env node
// «A 15 minuti a piedi»: scarica da OpenStreetMap (Overpass API) le strade e i sentieri dove si
// può camminare e i servizi del riquadro (farmacie, medici, scuole, negozi di alimentari...), e
// scrive public/data/servizi.json (tipo DatiServizi in src/quindici/rete.ts), già in metri
// locali.
//
// La rete pedonale è un grafo: i nodi sono gli incroci e le estremità delle strade, gli archi i
// tratti tra due nodi, con il disegno per colorarli sulla mappa. Ogni servizio è agganciato al
// punto più vicino della rete, con i metri che restano da fare fuori rete.
//
// Uso:   node scripts/dati-servizi.mjs
// OSM_CACHE=<cartella> salva lì le risposte di Overpass e le riusa alla corsa successiva.
//
// Se qualcosa va storto lo script esce con codice diverso da zero e non tocca il file esistente.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIQUADRO, centroide, inMetri, semplificaLinea } from './lib/geo.mjs';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const USCITA = join(RADICE, 'public', 'data', 'servizi.json');
const UFFICIALI = join(RADICE, 'public', 'data', 'servizi-ufficiali.json');
const CACHE = process.env.OSM_CACHE || null;

const SPECCHI = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const INTESTAZIONI = {
  'User-Agent': 'bassano-aperta/0.1 (progetto civico open source)',
  Accept: 'application/json',
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
};
const ATTESA_MS = 300_000;

const BBOX = `${RIQUADRO.sud},${RIQUADRO.ovest},${RIQUADRO.nord},${RIQUADRO.est}`;
const TESTA = `[out:json][timeout:180][maxsize:536870912][bbox:${BBOX}];`;

// Strade dove non si cammina: autostrade, superstrade, cantieri, piste.
const NON_PEDONALI = /^(motorway|motorway_link|trunk|trunk_link|construction|proposed|raceway|bus_guideway|escape|abandoned|razed|platform|corridor|elevator|services|rest_area)$/;

const INTERROGAZIONI = {
  percorsi: `${TESTA}way[highway];out body geom qt;`,
  servizi: `${TESTA}(
    nwr[amenity~"^(pharmacy|doctors|clinic|hospital|kindergarten|school|post_office)$"];
    nwr[healthcare~"^(doctor|clinic|centre|hospital)$"];
    nwr[shop~"^(supermarket|convenience|greengrocer|bakery|butcher|deli|grocery)$"];
    nwr[leisure=park];
    node[highway=bus_stop];
  );out tags center qt;`,
};

const CENTRO_SANITARIO = /centro socio.?sanitario/i;

/**
 * Le categorie di servizi, nell'ordine in cui compaiono nella scheda. `prendi` dice se un
 * elemento OSM ci rientra. Un elemento finisce nella prima categoria che lo prende.
 */
const CATEGORIE = [
  // Le erboristerie a volte sono segnate come farmacie: non lo sono.
  { id: 'farmacia', prendi: (t) => (t.amenity === 'pharmacy' || t.healthcare === 'pharmacy') && !/erboristeria/i.test(t.name ?? '') },
  // I centri socio sanitari a volte sono segnati come ospedali: hanno ambulatori, non reparti.
  { id: 'ospedale', prendi: (t) => (t.amenity === 'hospital' || t.healthcare === 'hospital') && !CENTRO_SANITARIO.test(t.name ?? '') },
  {
    id: 'medico',
    prendi: (t) =>
      ['doctors', 'clinic'].includes(t.amenity) || ['doctor', 'clinic', 'centre'].includes(t.healthcare) || CENTRO_SANITARIO.test(t.name ?? ''),
  },
  {
    id: 'infanzia',
    prendi: (t) => t.amenity === 'kindergarten' || (t.amenity === 'school' && (/infanzia|materna|asilo|nido/i.test(t.name ?? '') || t['isced:level'] === '0')),
  },
  // Non sono scuole: centri parrocchiali e scuole di lingue segnati come scuole.
  { id: 'scuola', prendi: (t) => t.amenity === 'school' && !/parrocchiale|cambridge/i.test(t.name ?? '') },
  { id: 'supermercato', prendi: (t) => t.shop === 'supermarket' },
  { id: 'alimentari', prendi: (t) => ['convenience', 'greengrocer', 'bakery', 'butcher', 'deli', 'grocery'].includes(t.shop) },
  { id: 'parco', prendi: (t) => t.leisure === 'park' },
  { id: 'fermata', prendi: (t) => t.highway === 'bus_stop' },
  { id: 'posta', prendi: (t) => t.amenity === 'post_office' },
];

const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function chiediOverpass(nome, interrogazione) {
  if (CACHE) {
    try {
      const dati = JSON.parse(await readFile(join(CACHE, `${nome}.json`), 'utf8'));
      console.log(`  ${nome}: ${dati.elements.length} elementi (dalla cache)`);
      return dati.elements;
    } catch {
      // niente cache: si scarica
    }
  }
  const errori = [];
  for (let giro = 1; giro <= 3; giro++) {
    for (const specchio of SPECCHI) {
      const host = new URL(specchio).host;
      try {
        const risposta = await fetch(specchio, {
          method: 'POST',
          headers: INTESTAZIONI,
          body: 'data=' + encodeURIComponent(interrogazione),
          signal: AbortSignal.timeout(ATTESA_MS),
        });
        if (!risposta.ok) throw new Error(`HTTP ${risposta.status}`);
        const testo = await risposta.text();
        const dati = JSON.parse(testo);
        if (!Array.isArray(dati.elements)) throw new Error('risposta senza "elements"');
        if (dati.remark) throw new Error(`risposta incompleta: ${dati.remark}`);
        console.log(`  ${nome}: ${dati.elements.length} elementi da ${host} (${(testo.length / 1e6).toFixed(1)} MB)`);
        if (CACHE) {
          await mkdir(CACHE, { recursive: true });
          await writeFile(join(CACHE, `${nome}.json`), testo);
        }
        return dati.elements;
      } catch (errore) {
        errori.push(`${host}: ${errore.message}`);
        console.warn(`  ${nome}: tentativo fallito (${host}: ${errore.message})`);
        await pausa(2000 * giro);
      }
    }
    await pausa(10_000 * giro);
  }
  throw new Error(`Overpass non ha risposto per "${nome}":\n    ${errori.join('\n    ')}`);
}

/** Si può camminare su questa via? */
export function pedonale(t) {
  if (!t.highway || NON_PEDONALI.test(t.highway)) return false;
  if (t.area === 'yes' && t.highway !== 'pedestrian') return false;
  const piedi = t.foot;
  if (piedi === 'no' || piedi === 'private' || piedi === 'use_sidepath') return false;
  if (['yes', 'designated', 'permissive'].includes(piedi)) return true;
  if (t.access === 'no' || t.access === 'private') return false;
  return true;
}

const tondo = (v) => Math.round(v);

/** Il grafo pedonale dalle vie OSM: nodi agli incroci e alle estremità, archi in mezzo. */
export function costruisciRete(vie) {
  // Quante vie toccano ogni nodo OSM: da 2 in su è un incrocio.
  const uso = new Map();
  for (const v of vie) {
    v.nodes.forEach((id, i) => {
      const estremo = i === 0 || i === v.nodes.length - 1;
      uso.set(id, (uso.get(id) ?? 0) + (estremo ? 2 : 1));
    });
  }
  const indice = new Map(); // id OSM → indice del nodo
  const nodi = [];
  const nodo = (id, p) => {
    let i = indice.get(id);
    if (i === undefined) {
      i = nodi.length / 2;
      indice.set(id, i);
      nodi.push(tondo(p[0]), tondo(p[1]));
    }
    return i;
  };
  const archi = [];
  for (const v of vie) {
    const punti = v.geometry.map((g) => inMetri(g.lon, g.lat));
    let inizio = 0;
    for (let k = 1; k < v.nodes.length; k++) {
      const fine = k === v.nodes.length - 1;
      if (!fine && (uso.get(v.nodes[k]) ?? 0) < 2) continue;
      const pezzo = punti.slice(inizio, k + 1);
      const a = nodo(v.nodes[inizio], pezzo[0]);
      const b = nodo(v.nodes[k], pezzo[pezzo.length - 1]);
      let metri = 0;
      for (let j = 1; j < pezzo.length; j++) metri += Math.hypot(pezzo[j][0] - pezzo[j - 1][0], pezzo[j][1] - pezzo[j - 1][1]);
      if (a !== b || metri > 0) {
        // Il disegno: solo i punti in mezzo, semplificati (le estremità sono i nodi).
        const mezzo = semplificaLinea(pezzo, 1.5).slice(1, -1);
        archi.push([a, b, Math.round(metri), ...mezzo.flatMap((p) => [tondo(p[0]), tondo(p[1])])]);
      }
      inizio = k;
    }
  }
  return { nodi, archi };
}

/** Il nodo della rete più vicino a un punto, con la distanza in linea d'aria. */
export function agganciaANodo(nodi, x, y) {
  let migliore = -1;
  let d2 = Infinity;
  for (let i = 0; i < nodi.length; i += 2) {
    const dx = nodi[i] - x;
    const dy = nodi[i + 1] - y;
    const q = dx * dx + dy * dy;
    if (q < d2) {
      d2 = q;
      migliore = i / 2;
    }
  }
  return { nodo: migliore, metri: Math.round(Math.sqrt(d2)) };
}

/** Tiene solo la parte della rete collegata al pezzo più grande: isole sconnesse non servono. */
function soloComponentePrincipale(rete) {
  const n = rete.nodi.length / 2;
  const vicini = Array.from({ length: n }, () => []);
  for (const [a, b] of rete.archi) {
    vicini[a].push(b);
    vicini[b].push(a);
  }
  const gruppo = new Int32Array(n).fill(-1);
  const grandezze = [];
  for (let s = 0; s < n; s++) {
    if (gruppo[s] !== -1) continue;
    const g = grandezze.length;
    let quanti = 0;
    const pila = [s];
    gruppo[s] = g;
    while (pila.length) {
      const u = pila.pop();
      quanti++;
      for (const v of vicini[u]) if (gruppo[v] === -1) {
        gruppo[v] = g;
        pila.push(v);
      }
    }
    grandezze.push(quanti);
  }
  const principale = grandezze.indexOf(Math.max(...grandezze));
  const nuovo = new Int32Array(n).fill(-1);
  const nodi = [];
  for (let i = 0; i < n; i++) if (gruppo[i] === principale) {
    nuovo[i] = nodi.length / 2;
    nodi.push(rete.nodi[i * 2], rete.nodi[i * 2 + 1]);
  }
  const archi = rete.archi.filter(([a]) => gruppo[a] === principale).map(([a, b, ...resto]) => [nuovo[a], nuovo[b], ...resto]);
  return { nodi, archi };
}

/**
 * Il nome da mostrare. Farmacie e studi intestati a una persona («Dr. …», «Dottor …») si chiamano
 * solo «Farmacia» o «Studio medico»: sulla mappa non mettiamo nomi di persone.
 */
export function nomeDi(t, categoria) {
  const nome = (t.name || t['name:it'] || '').trim();
  if (!nome) return null;
  if (/(^|\s)(dr|dott|dottor|dottoressa|prof)(\.|\s)/i.test(nome)) return categoria === 'farmacia' ? 'Farmacia' : 'Studio medico';
  return nome;
}

/** Entro quanti metri un servizio delle liste ufficiali e uno di OpenStreetMap sono lo stesso. */
const STESSO_POSTO = 120;

/**
 * Unisce ai servizi di OpenStreetMap quelli delle liste dei Ministeri (già in metri, con `x`, `y`).
 * - Uno ufficiale vicino a uno di OSM della stessa categoria: è lo stesso, si tiene quello di OSM
 *   (ha il nome dell'insegna) con il codice ufficiale.
 * - Uno ufficiale senza gemello: si aggiunge.
 * - Farmacie: l'elenco del Ministero è completo, quindi una farmacia OSM senza gemello ufficiale
 *   (chiusa, o un'erboristeria segnata male) si toglie.
 */
export function unisciUfficiali(serviziOsm, ufficiali) {
  const uniti = serviziOsm.map((s) => ({ ...s }));
  const presi = new Set();
  for (const u of ufficiali) {
    let migliore = -1;
    let distanza = STESSO_POSTO;
    uniti.forEach((s, i) => {
      if (s.c !== u.c || presi.has(i)) return;
      const d = Math.hypot(s.x - u.x, s.y - u.y);
      if (d <= distanza) {
        distanza = d;
        migliore = i;
      }
    });
    if (migliore >= 0) {
      presi.add(migliore);
      uniti[migliore].min = u.min;
      if (!uniti[migliore].n) uniti[migliore].n = u.n;
    } else {
      presi.add(uniti.length);
      uniti.push({ ...u });
    }
  }
  const farmacieUfficiali = ufficiali.some((u) => u.c === 'farmacia');
  return uniti.filter((s) => !(farmacieUfficiali && s.c === 'farmacia' && !s.min));
}

async function principale() {
  console.log(`Riquadro: ${BBOX}`);
  const [vieOsm, serviziOsm] = [await chiediOverpass('percorsi', INTERROGAZIONI.percorsi), await chiediOverpass('servizi', INTERROGAZIONI.servizi)];

  const vie = vieOsm.filter((v) => v.type === 'way' && Array.isArray(v.geometry) && v.geometry.length >= 2 && v.nodes?.length === v.geometry.length && pedonale(v.tags ?? {}));
  const rete = soloComponentePrincipale(costruisciRete(vie));
  console.log(`  rete: ${vie.length} vie, ${rete.nodi.length / 2} nodi, ${rete.archi.length} tratti`);

  const servizi = [];
  const visti = new Set();
  for (const e of serviziOsm) {
    const t = e.tags ?? {};
    const categoria = CATEGORIE.find((c) => c.prendi(t));
    if (!categoria) continue;
    const pos = e.type === 'node' ? { lat: e.lat, lon: e.lon } : e.center;
    if (!pos) continue;
    const [x, y] = inMetri(pos.lon, pos.lat);
    const { nodo, metri } = agganciaANodo(rete.nodi, x, y);
    const nome = nomeDi(t, categoria.id);
    // Lo stesso servizio segnato due volte (punto e area) si tiene una volta sola.
    const chiave = `${categoria.id}|${nome ?? ''}|${Math.round(x / 40)}|${Math.round(y / 40)}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    servizi.push({ c: categoria.id, n: nome, x: tondo(x), y: tondo(y), nodo, fuori: metri, osm: `${e.type}/${e.id}` });
  }
  // Farmacie e scuole delle liste dei Ministeri (scripts/dati-ufficiali.mjs), se ci sono.
  let fontiUfficiali = [];
  try {
    const uff = JSON.parse(await readFile(UFFICIALI, 'utf8'));
    fontiUfficiali = uff.fonti.map(({ nome, url, licenza }) => ({ nome, url, licenza }));
    const inMetriUff = uff.servizi.map((u) => {
      const [x, y] = inMetri(u.lon, u.lat);
      return { c: u.c, n: u.n, x: tondo(x), y: tondo(y), min: u.codice };
    });
    const uniti = unisciUfficiali(servizi, inMetriUff);
    servizi.length = 0;
    for (const s of uniti) {
      if (s.nodo === undefined) {
        const { nodo, metri } = agganciaANodo(rete.nodi, s.x, s.y);
        s.nodo = nodo;
        s.fuori = metri;
      }
      servizi.push(s);
    }
    console.log(`  liste ufficiali: ${inMetriUff.length} voci unite`);
  } catch (errore) {
    if (errore.code !== 'ENOENT') throw errore;
    console.log('  liste ufficiali assenti: si usa solo OpenStreetMap');
  }
  const conti = Object.fromEntries(CATEGORIE.map((c) => [c.id, servizi.filter((s) => s.c === c.id).length]));
  console.log('  servizi:', conti);

  // Controlli minimi: se mancano, i dati sono sbagliati e non si scrive niente.
  if (rete.nodi.length / 2 < 2000) throw new Error('rete pedonale troppo piccola');
  for (const c of ['farmacia', 'scuola', 'supermercato', 'fermata']) if (!conti[c]) throw new Error(`nessun servizio "${c}"`);

  const uscita = {
    generato: new Date().toISOString(),
    fonti: [{ nome: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', licenza: 'ODbL 1.0' }, ...fontiUfficiali],
    nodi: rete.nodi,
    archi: rete.archi,
    servizi,
  };
  await mkdir(dirname(USCITA), { recursive: true });
  const temporaneo = `${USCITA}.tmp`;
  await writeFile(temporaneo, JSON.stringify(uscita));
  await rename(temporaneo, USCITA);
  console.log(`Scritto ${USCITA} (${(JSON.stringify(uscita).length / 1e6).toFixed(2)} MB)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  principale().catch((errore) => {
    console.error(errore.message);
    process.exit(1);
  });
}
