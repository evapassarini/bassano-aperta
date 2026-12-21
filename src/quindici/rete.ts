// «A 15 minuti a piedi»: il calcolo. Da un punto di partenza si cammina lungo la rete pedonale
// (strade e sentieri di OpenStreetMap, preparati da scripts/dati-servizi.mjs) e si trova, per
// ogni tipo di servizio, il più vicino e quanti minuti servono. Solo funzioni pure: la pagina
// sta in src/ui/quindici.ts, il disegno sulla mappa in src/map/disegno.ts.
import type { Metri } from '../types';


export type IdServizio =
  | 'farmacia'
  | 'ospedale'
  | 'medico'
  | 'infanzia'
  | 'scuola'
  | 'supermercato'
  | 'alimentari'
  | 'parco'
  | 'fermata'
  | 'posta';

export interface ServizioDati {
  /** Categoria. */
  c: IdServizio;
  /** Nome, se la fonte lo dà. */
  n: string | null;
  x: number;
  y: number;
  /** Il nodo della rete più vicino e i metri in linea d'aria fino a lì. */
  nodo: number;
  fuori: number;
  /** L'elemento OpenStreetMap, per esempio "node/123", se viene da lì. */
  osm?: string;
  /** Il codice nelle liste dei Ministeri (farmacia o scuola), se c'è. */
  min?: string;
}

/** public/data/servizi.json */
export interface DatiServizi {
  generato: string;
  fonti: { nome: string; url: string; licenza: string }[];
  /** Nodi della rete in metri locali, piatti: [x0, y0, x1, y1, ...]. */
  nodi: number[];
  /** Tratti: [nodo a, nodo b, metri, ...punti in mezzo piatti]. */
  archi: number[][];
  servizi: ServizioDati[];
}

/** Le categorie, nell'ordine della scheda: il nome della riga e come si dice «nessuno». */
/** Ogni tipo ha un colore, lo stesso sulla mappa e nella lista. */
export const CATEGORIE_SERVIZI: readonly { id: IdServizio; nome: string; colore: string }[] = [
  { id: 'farmacia', nome: 'Farmacia', colore: '#178f6b' },
  { id: 'medico', nome: 'Medico o ambulatorio', colore: '#2f6fb3' },
  { id: 'ospedale', nome: 'Ospedale', colore: '#c23b3b' },
  { id: 'infanzia', nome: 'Nido o scuola dell’infanzia', colore: '#e0882a' },
  { id: 'scuola', nome: 'Scuola', colore: '#7b52ad' },
  { id: 'supermercato', nome: 'Supermercato', colore: '#0f6f8c' },
  { id: 'alimentari', nome: 'Alimentari, forno, frutta', colore: '#a8612a' },
  { id: 'parco', nome: 'Parco', colore: '#5f9e3a' },
  { id: 'fermata', nome: 'Fermata del bus', colore: '#4a5563' },
  { id: 'posta', nome: 'Ufficio postale', colore: '#c49a00' },
];

/** Il colore di un tipo di servizio. */
export function coloreServizio(id: IdServizio): string {
  return CATEGORIE_SERVIZI.find((c) => c.id === id)?.colore ?? '#4a5563';
}

/** Le tre fasce di tempo con cui si colorano le strade: entro 5, 10 e 15 minuti. */
export const FASCE = [5, 10, 15] as const;

/** Metri al minuto: 4,8 km/h il passo normale, 3,6 km/h quello lento (come Roma Quartieri). */
export const PASSO = { normale: 80, lento: 60 } as const;
export type Passo = keyof typeof PASSO;
export const MINUTI = 15;
/** Oltre questi minuti la scheda non conta più: dice solo «più di 45 minuti». */
export const MINUTI_MASSIMI = 45;
/** Se il punto toccato è più lontano di così dalla rete, non si parte: lì non ci sono strade. */
export const DISTANZA_MASSIMA_DALLA_RETE = 250;

/** La rete pronta per camminarci sopra: per ogni nodo i vicini, in array compatti. */
export interface Rete {
  quanti: number;
  xy: Float64Array;
  /** I vicini del nodo i stanno in vicino[inizio[i] .. inizio[i + 1]). */
  inizio: Int32Array;
  vicino: Int32Array;
  metri: Float64Array;
}

export function preparaRete(dati: Pick<DatiServizi, 'nodi' | 'archi'>): Rete {
  const quanti = dati.nodi.length / 2;
  const grado = new Int32Array(quanti + 1);
  for (const [a, b] of dati.archi) {
    grado[a]++;
    grado[b]++;
  }
  const inizio = new Int32Array(quanti + 1);
  for (let i = 0; i < quanti; i++) inizio[i + 1] = inizio[i] + grado[i];
  const pos = inizio.slice(0, quanti);
  const vicino = new Int32Array(inizio[quanti]);
  const metri = new Float64Array(inizio[quanti]);
  for (const [a, b, m] of dati.archi) {
    vicino[pos[a]] = b;
    metri[pos[a]++] = m;
    vicino[pos[b]] = a;
    metri[pos[b]++] = m;
  }
  return { quanti, xy: Float64Array.from(dati.nodi), inizio, vicino, metri };
}

/** Il nodo più vicino a un punto, con la distanza in linea d'aria. */
export function nodoVicino(rete: Rete, x: number, y: number): { nodo: number; metri: number } {
  let nodo = -1;
  let d2 = Infinity;
  for (let i = 0; i < rete.quanti; i++) {
    const dx = rete.xy[i * 2] - x;
    const dy = rete.xy[i * 2 + 1] - y;
    const q = dx * dx + dy * dy;
    if (q < d2) {
      d2 = q;
      nodo = i;
    }
  }
  return { nodo, metri: Math.sqrt(d2) };
}

/**
 * Quanti metri a piedi da `partenza` a ogni nodo, fino a `limite` (oltre resta Infinity).
 * Si parte dal nodo più vicino: i metri in linea d'aria fino a lì contano già.
 */
export function cammina(rete: Rete, partenza: { nodo: number; metri: number }, limite: number): Float64Array {
  const distanze = new Float64Array(rete.quanti).fill(Infinity);
  if (partenza.nodo < 0) return distanze;
  // Una coda con priorità semplice: un mucchio binario di coppie (distanza, nodo).
  const mucchio: number[] = [];
  const spingi = (d: number, n: number): void => {
    mucchio.push(d, n);
    let i = mucchio.length / 2 - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (mucchio[p * 2] <= mucchio[i * 2]) break;
      scambia(i, p);
      i = p;
    }
  };
  const scambia = (i: number, j: number): void => {
    const d = mucchio[i * 2];
    const n = mucchio[i * 2 + 1];
    mucchio[i * 2] = mucchio[j * 2];
    mucchio[i * 2 + 1] = mucchio[j * 2 + 1];
    mucchio[j * 2] = d;
    mucchio[j * 2 + 1] = n;
  };
  const togli = (): [number, number] => {
    const d = mucchio[0];
    const n = mucchio[1];
    const ultimo = mucchio.length / 2 - 1;
    scambia(0, ultimo);
    mucchio.length -= 2;
    let i = 0;
    const quanti = mucchio.length / 2;
    for (;;) {
      const s = i * 2 + 1;
      const t = s + 1;
      let m = i;
      if (s < quanti && mucchio[s * 2] < mucchio[m * 2]) m = s;
      if (t < quanti && mucchio[t * 2] < mucchio[m * 2]) m = t;
      if (m === i) break;
      scambia(i, m);
      i = m;
    }
    return [d, n];
  };

  distanze[partenza.nodo] = partenza.metri;
  spingi(partenza.metri, partenza.nodo);
  while (mucchio.length) {
    const [d, u] = togli();
    if (d > distanze[u]) continue;
    for (let k = rete.inizio[u]; k < rete.inizio[u + 1]; k++) {
      const v = rete.vicino[k];
      const nd = d + rete.metri[k];
      if (nd < distanze[v] && nd <= limite) {
        distanze[v] = nd;
        spingi(nd, v);
      }
    }
  }
  return distanze;
}

export interface Vicino {
  id: IdServizio;
  nome: string;
  /** Il servizio più vicino a piedi, se ce n'è uno entro MINUTI_MASSIMI. */
  servizio: ServizioDati | null;
  /** Minuti a piedi, arrotondati per eccesso; null se oltre MINUTI_MASSIMI. */
  minuti: number | null;
}

/** I minuti a piedi per i metri dati, arrotondati per eccesso (almeno 1). */
export function minutiPer(metri: number, passo: Passo): number {
  return Math.max(1, Math.ceil(metri / PASSO[passo]));
}

/** Per ogni categoria il servizio più vicino a piedi. */
export function piuVicini(servizi: readonly ServizioDati[], distanze: Float64Array, passo: Passo): Vicino[] {
  return CATEGORIE_SERVIZI.map(({ id, nome }) => {
    let migliore: ServizioDati | null = null;
    let metri = Infinity;
    for (const s of servizi) {
      if (s.c !== id) continue;
      const m = (distanze[s.nodo] ?? Infinity) + s.fuori;
      if (m < metri) {
        metri = m;
        migliore = s;
      }
    }
    const minuti = Number.isFinite(metri) ? minutiPer(metri, passo) : null;
    if (minuti === null || minuti > MINUTI_MASSIMI) return { id, nome, servizio: null, minuti: null };
    return { id, nome, servizio: migliore, minuti };
  });
}

/** Tutti i servizi entro il limite, per disegnarli sulla mappa. */
export function serviziEntro(servizi: readonly ServizioDati[], distanze: Float64Array, limite: number): ServizioDati[] {
  return servizi.filter((s) => (distanze[s.nodo] ?? Infinity) + s.fuori <= limite);
}

/**
 * I pezzi di strada che si fanno entro `limite` metri, come linee in metri locali [x0, y0, ...].
 * Un tratto raggiunto solo in parte si taglia dove finisce il tempo.
 */
export function trattiEntro(dati: Pick<DatiServizi, 'nodi' | 'archi'>, distanze: Float64Array, limite: number): number[][] {
  const linee: number[][] = [];
  const xy = dati.nodi;
  for (const arco of dati.archi) {
    const [a, b, metri] = arco;
    const da = distanze[a];
    const db = distanze[b];
    if (!(da <= limite) && !(db <= limite)) continue;
    const punti = [xy[a * 2], xy[a * 2 + 1], ...arco.slice(3), xy[b * 2], xy[b * 2 + 1]];
    // Da quale capo si arriva e quanti metri del tratto si fanno.
    const fattiDaA = da <= limite ? Math.min(metri, limite - da) : 0;
    const fattiDaB = db <= limite ? Math.min(metri, limite - db) : 0;
    if (fattiDaA + fattiDaB >= metri) {
      linee.push(punti);
      continue;
    }
    if (fattiDaA > 0) linee.push(taglia(punti, fattiDaA));
    if (fattiDaB > 0) linee.push(taglia(rovescia(punti), fattiDaB));
  }
  return linee;
}

function rovescia(p: number[]): number[] {
  const r: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]);
  return r;
}

/** I primi `metri` di una linea piatta. */
export function taglia(p: number[], metri: number): number[] {
  const r = [p[0], p[1]];
  let resto = metri;
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2];
    const dy = p[i + 1] - p[i - 1];
    const l = Math.hypot(dx, dy);
    if (l >= resto) {
      const f = l > 0 ? resto / l : 0;
      r.push(p[i - 2] + dx * f, p[i - 1] + dy * f);
      return r;
    }
    r.push(p[i], p[i + 1]);
    resto -= l;
  }
  return r;
}

/** «In 15 minuti arrivi a 7 servizi su 10.» */
export function riepilogo(vicini: readonly Vicino[]): string {
  const entro = vicini.filter((v) => v.minuti !== null && v.minuti <= MINUTI).length;
  if (entro === vicini.length) return `In ${MINUTI} minuti arrivi a tutti i ${vicini.length} tipi di servizio.`;
  if (entro === 0) return `In ${MINUTI} minuti non arrivi a nessuno dei ${vicini.length} tipi di servizio.`;
  return `In ${MINUTI} minuti arrivi a ${entro} tipi di servizio su ${vicini.length}.`;
}

// --- Tutta la città: gli esagoni ----------------------------------------------------

/** Lato degli esagoni, in metri: ognuno copre poco meno di un decimo di chilometro quadrato. */
export const LATO_ESAGONO = 170;

export interface Esagono {
  /** Centro, in metri locali. */
  x: number;
  y: number;
  /** Quanti tipi di servizio si raggiungono a piedi in 15 minuti dal centro (0–10). */
  tipi: number;
  /** I tipi che mancano. */
  mancanti: IdServizio[];
  /** Indice in `nomi` del quartiere, o -1. */
  quartiere: number;
}

/** I quartieri: i nomi e dei punti campione [indice del nome, x, y] in metri locali. */
export interface DatiQuartieri {
  nomi: string[];
  campioni: [number, number, number][];
}

/** I sei vertici di un esagono con i lati in alto e in basso piatti, in metri locali. */
export function verticiEsagono(x: number, y: number, lato = LATO_ESAGONO): Metri[] {
  const v: Metri[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    v.push({ x: x + lato * Math.cos(a), y: y + lato * Math.sin(a) });
  }
  return v;
}

/** Il quartiere del campione più vicino, se è entro `massimo` metri; altrimenti -1. */
export function quartiereVicino(q: DatiQuartieri | null, x: number, y: number, massimo = 450): number {
  if (!q) return -1;
  let migliore = -1;
  let d2 = massimo * massimo;
  for (const [i, cx, cy] of q.campioni) {
    const d = (cx - x) ** 2 + (cy - y) ** 2;
    if (d < d2) {
      d2 = d;
      migliore = i;
    }
  }
  return migliore;
}

/**
 * La città divisa in esagoni: per ognuno si parte dal centro, si cammina per 15 minuti lungo le
 * strade e si contano i tipi di servizio raggiunti. Si tengono solo gli esagoni con una strada a
 * meno di `lato` metri dal centro: campi e boschi restano vuoti.
 */
export function esagoni(
  dati: DatiServizi,
  rete: Rete,
  passo: Passo = 'normale',
  quartieri: DatiQuartieri | null = null,
  lato = LATO_ESAGONO,
): Esagono[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < rete.quanti; i++) {
    const x = rete.xy[i * 2];
    const y = rete.xy[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const limite = MINUTI * PASSO[passo];
  const passoX = lato * 1.5;
  const passoY = lato * Math.sqrt(3);
  const esito: Esagono[] = [];
  for (let colonna = 0; minX + colonna * passoX <= maxX; colonna++) {
    const x = minX + colonna * passoX;
    // Le colonne dispari scendono di mezzo esagono: così si incastrano.
    const scarto = colonna % 2 ? passoY / 2 : 0;
    for (let y = minY + scarto; y <= maxY; y += passoY) {
      const inizio = nodoVicino(rete, x, y);
      if (inizio.nodo < 0 || inizio.metri > lato) continue;
      const distanze = cammina(rete, inizio, limite);
      const presi = new Set<IdServizio>();
      for (const s of dati.servizi) {
        if (presi.has(s.c)) continue;
        if ((distanze[s.nodo] ?? Infinity) + s.fuori <= limite) presi.add(s.c);
      }
      esito.push({
        x,
        y,
        tipi: presi.size,
        mancanti: CATEGORIE_SERVIZI.map((c) => c.id).filter((id) => !presi.has(id)),
        quartiere: quartiereVicino(quartieri, x, y),
      });
    }
  }
  return esito;
}

/** Il colore di un esagono: dal rosso (quasi niente a 15 minuti) al verde (tutto). */
export function coloreEsagono(tipi: number): string {
  const scala = ['#b8473a', '#b8473a', '#c9603d', '#d67a40', '#dd9445', '#e2ad4f', '#d9bf5c', '#b9c063', '#94b465', '#6ba35f', '#3f8a55'];
  return scala[Math.max(0, Math.min(10, Math.round(tipi)))];
}

/** Quello che la mappa disegna per «Tutta la città» (vedi TasselliCitta in src/map/disegno.ts). */
export interface Citta {
  lato: number;
  /** Vero quando gli esagoni si toccano e ogni quartiere è un blocco unico. */
  blocchi?: boolean;
  /** `bordi`: i lati (0–5) senza un esagono accanto, dove il blocco ha il suo fianco. */
  esagoni: { x: number; y: number; colore: string; tipi: number; etichetta?: string; bordi?: number[]; gruppo?: number }[];
  /** Il quartiere scelto (indice in DatiQuartieri.nomi): resta alzato, gli altri si abbassano. */
  scelto?: number | null;
  /** Segmenti [x0, y0, x1, y1] e, a blocchi, i due quartieri che separano. */
  confini: number[][];
  nomi: { nome: string; x: number; y: number; etichetta?: string; colore?: string; gruppo?: number }[];
}

/** Gli esagoni pronti da disegnare: colori, confini fra quartieri e un nome per quartiere. */
export function preparaCitta(tutti: readonly Esagono[], quartieri: DatiQuartieri | null, lato = LATO_ESAGONO): Citta {
  const chiave = (x: number, y: number): string => `${Math.round(x / 10)},${Math.round(y / 10)}`;
  const perPosto = new Map<string, number>();
  tutti.forEach((e, i) => perPosto.set(chiave(e.x, e.y), i));
  const confini: number[][] = [];
  const apotema = (lato * Math.sqrt(3)) / 2;
  tutti.forEach((e, i) => {
    if (e.quartiere < 0) return;
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      const j = perPosto.get(chiave(e.x + 2 * apotema * Math.cos(a), e.y + 2 * apotema * Math.sin(a)));
      if (j === undefined || j < i) continue;
      const altro = tutti[j].quartiere;
      if (altro < 0 || altro === e.quartiere) continue;
      const a0 = (Math.PI / 3) * k;
      const a1 = (Math.PI / 3) * (k + 1);
      confini.push([e.x + lato * Math.cos(a0), e.y + lato * Math.sin(a0), e.x + lato * Math.cos(a1), e.y + lato * Math.sin(a1)]);
    }
  });
  const nomi: Citta['nomi'] = [];
  if (quartieri) {
    quartieri.nomi.forEach((nome, q) => {
      const suoi = tutti.filter((e) => e.quartiere === q);
      if (suoi.length < 2) return;
      const cx = suoi.reduce((t, e) => t + e.x, 0) / suoi.length;
      const cy = suoi.reduce((t, e) => t + e.y, 0) / suoi.length;
      // Il nome va sull'esagono più vicino al centro: così cade dentro il quartiere.
      const dove = suoi.reduce((a, b) => (Math.hypot(a.x - cx, a.y - cy) <= Math.hypot(b.x - cx, b.y - cy) ? a : b));
      nomi.push({ nome, x: dove.x, y: dove.y });
    });
  }
  return { lato, esagoni: tutti.map((e) => ({ x: e.x, y: e.y, tipi: e.tipi, colore: coloreEsagono(e.tipi) })), confini, nomi };
}

/** I quartieri in classifica: quanti tipi di servizio in media a 15 minuti dai loro esagoni. */
export function classificaQuartieri(tutti: readonly Esagono[], quartieri: DatiQuartieri | null): { nome: string; media: number; esagoni: number }[] {
  if (!quartieri) return [];
  return quartieri.nomi
    .map((nome, q) => {
      const suoi = tutti.filter((e) => e.quartiere === q);
      return { nome, esagoni: suoi.length, media: suoi.length ? suoi.reduce((t, e) => t + e.tipi, 0) / suoi.length : 0 };
    })
    .filter((r) => r.esagoni >= 2)
    .sort((a, b) => b.media - a.media || a.nome.localeCompare(b.nome, 'it'));
}

/** Il lato dei tasselli grandi, uno per quartiere, in metri. */
export const LATO_QUARTIERE = 640;

/**
 * Il tabellone dei quartieri: un esagono grande per quartiere, su una griglia regolare, messo
 * nella casella libera più vicina al centro dei suoi esagoni piccoli. Il colore viene dalla media
 * dei servizi a 15 minuti. I quartieri più grandi scelgono per primi.
 */
export function tabelloneQuartieri(tutti: readonly Esagono[], quartieri: DatiQuartieri | null, lato = LATO_QUARTIERE): Citta {
  const vuoto: Citta = { lato, esagoni: [], confini: [], nomi: [] };
  if (!quartieri) return vuoto;
  const righe = quartieri.nomi
    .map((nome, q) => {
      const suoi = tutti.filter((e) => e.quartiere === q);
      if (suoi.length < 2) return null;
      return {
        nome,
        n: suoi.length,
        x: suoi.reduce((t, e) => t + e.x, 0) / suoi.length,
        y: suoi.reduce((t, e) => t + e.y, 0) / suoi.length,
        media: suoi.reduce((t, e) => t + e.tipi, 0) / suoi.length,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, 'it'));
  // Griglia a esagoni con il lato piatto in alto: colonne distanti 1,5 lati, righe sfalsate.
  const passoX = 1.5 * lato;
  const passoY = Math.sqrt(3) * lato;
  const centroCasella = (c: number, r: number): Metri => ({ x: c * passoX, y: (r + (Math.abs(c) % 2) * 0.5) * passoY });
  const prese = new Set<string>();
  const esagoniGrandi: Citta['esagoni'] = [];
  const nomi: Citta['nomi'] = [];
  for (const q of righe) {
    const c0 = Math.round(q.x / passoX);
    const r0 = Math.round(q.y / passoY);
    let migliore: { c: number; r: number; d: number } | null = null;
    for (let c = c0 - 4; c <= c0 + 4; c++) {
      for (let r = r0 - 4; r <= r0 + 4; r++) {
        if (prese.has(`${c},${r}`)) continue;
        const m = centroCasella(c, r);
        const d = Math.hypot(m.x - q.x, m.y - q.y);
        if (!migliore || d < migliore.d) migliore = { c, r, d };
      }
    }
    if (!migliore) continue;
    prese.add(`${migliore.c},${migliore.r}`);
    const m = centroCasella(migliore.c, migliore.r);
    const tipi = Math.round(q.media);
    esagoniGrandi.push({ x: m.x, y: m.y, tipi, colore: coloreEsagono(tipi), etichetta: q.media.toFixed(1).replace('.', ',') });
    nomi.push({ nome: q.nome, x: m.x, y: m.y });
  }
  // Il tabellone si stringe attorno al suo centro, così sta tutto sullo schermo: le tessere
  // restano attaccate fra loro e ognuna resta sopra la sua zona di città.
  const stringi = 0.72;
  const cx = esagoniGrandi.reduce((t, e) => t + e.x, 0) / Math.max(1, esagoniGrandi.length);
  const cy = esagoniGrandi.reduce((t, e) => t + e.y, 0) / Math.max(1, esagoniGrandi.length);
  const sposta = <T extends Metri>(e: T): T => ({ ...e, x: cx + (e.x - cx) * stringi, y: cy + (e.y - cy) * stringi });
  return { lato: lato * stringi, esagoni: esagoniGrandi.map(sposta), confini: [], nomi: nomi.map(sposta) };
}

/**
 * I quartieri come blocchi: ogni quartiere è l'insieme dei suoi esagoni piccoli, tutti dello
 * stesso colore (la media dei servizi a 15 minuti). Gli esagoni senza quartiere restano fuori.
 * Per ogni esagono, i lati che danno sul vuoto (dove il blocco mostra il fianco) e, fra due
 * quartieri, i confini.
 */
export function blocchiQuartieri(tutti: readonly Esagono[], quartieri: DatiQuartieri | null, lato = LATO_ESAGONO): Citta {
  const vuoto: Citta = { lato, blocchi: true, esagoni: [], confini: [], nomi: [] };
  if (!quartieri) return vuoto;
  const classifica = classificaQuartieri(tutti, quartieri);
  const mediaDi = new Map(classifica.map((r) => [r.nome, r.media]));
  const dentro = tutti.filter((e) => e.quartiere >= 0 && mediaDi.has(quartieri.nomi[e.quartiere]));
  const chiave = (x: number, y: number): string => `${Math.round(x / 10)},${Math.round(y / 10)}`;
  const perPosto = new Map<string, Esagono>();
  for (const e of dentro) perPosto.set(chiave(e.x, e.y), e);
  const apotema = (lato * Math.sqrt(3)) / 2;
  const confini: number[][] = [];
  const esagoniBlocchi: Citta['esagoni'] = dentro.map((e) => {
    const bordi: number[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      const vicino = perPosto.get(chiave(e.x + 2 * apotema * Math.cos(a), e.y + 2 * apotema * Math.sin(a)));
      if (!vicino) bordi.push(k);
      else if (vicino.quartiere !== e.quartiere && vicino.quartiere > e.quartiere) {
        const a0 = (Math.PI / 3) * k;
        const a1 = (Math.PI / 3) * (k + 1);
        confini.push([e.x + lato * Math.cos(a0), e.y + lato * Math.sin(a0), e.x + lato * Math.cos(a1), e.y + lato * Math.sin(a1), e.quartiere, vicino.quartiere]);
      }
    }
    const media = mediaDi.get(quartieri.nomi[e.quartiere]) ?? 0;
    return { x: e.x, y: e.y, tipi: e.tipi, colore: coloreEsagono(media), bordi, gruppo: e.quartiere };
  });
  const nomi: Citta['nomi'] = [];
  for (const r of classifica) {
    const q = quartieri.nomi.indexOf(r.nome);
    const suoi = dentro.filter((e) => e.quartiere === q);
    const cx = suoi.reduce((t, e) => t + e.x, 0) / suoi.length;
    const cy = suoi.reduce((t, e) => t + e.y, 0) / suoi.length;
    const dove = suoi.reduce((a, b) => (Math.hypot(a.x - cx, a.y - cy) <= Math.hypot(b.x - cx, b.y - cy) ? a : b));
    nomi.push({ nome: r.nome, x: dove.x, y: dove.y, etichetta: r.media.toFixed(1).replace('.', ','), colore: coloreEsagono(r.media), gruppo: q });
  }
  return { lato, blocchi: true, esagoni: esagoniBlocchi, confini, nomi };
}
