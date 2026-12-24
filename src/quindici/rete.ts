// «A 15 minuti a piedi»: il calcolo. Da un punto di partenza si cammina lungo la rete pedonale
// (strade e sentieri di OpenStreetMap, preparati da scripts/dati-servizi.mjs) e si trova, per
// ogni tipo di servizio, il più vicino e quanti minuti servono. Solo funzioni pure: la pagina
// sta in src/ui/quindici.ts, il disegno sulla mappa in src/map/quartieri.ts.
import { subito } from '../passi';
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
export const CATEGORIE_SERVIZI: readonly { id: IdServizio; nome: string; breve: string; colore: string }[] = [
  { id: 'farmacia', nome: 'Farmacia', breve: 'Farmacia', colore: '#178f6b' },
  { id: 'medico', nome: 'Medico o ambulatorio', breve: 'Medico', colore: '#2f6fb3' },
  { id: 'ospedale', nome: 'Ospedale', breve: 'Ospedale', colore: '#c23b3b' },
  { id: 'infanzia', nome: 'Nido o scuola dell’infanzia', breve: 'Nido e infanzia', colore: '#e0882a' },
  { id: 'scuola', nome: 'Scuola', breve: 'Scuola', colore: '#7b52ad' },
  { id: 'supermercato', nome: 'Supermercato', breve: 'Supermercato', colore: '#0f6f8c' },
  { id: 'alimentari', nome: 'Alimentari, forno, frutta', breve: 'Alimentari', colore: '#a8612a' },
  { id: 'parco', nome: 'Parco', breve: 'Parco', colore: '#5f9e3a' },
  { id: 'fermata', nome: 'Fermata del bus', breve: 'Bus', colore: '#4a5563' },
  { id: 'posta', nome: 'Ufficio postale', breve: 'Posta', colore: '#c49a00' },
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
export function esagoni(...cosa: Parameters<typeof esagoniAPassi>): Esagono[] {
  return subito(esagoniAPassi(...cosa));
}

/** Lo stesso conto, che si può fare un esagono per volta. */
export function* esagoniAPassi(
  dati: DatiServizi,
  rete: Rete,
  passo: Passo = 'normale',
  quartieri: DatiQuartieri | null = null,
  lato = LATO_ESAGONO,
): Generator<void, Esagono[]> {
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
      yield;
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

/** Un colore per quartiere: servono a distinguere i vicini, non dicono quanti servizi ci sono. */
const COLORI_QUARTIERI = [
  '#3f9c93', '#4f8fc0', '#e3a63a', '#d9603f', '#7f9f45', '#c65b7c', '#3b9a8b', '#8e6bb0',
  '#e08a4f', '#5f78b8', '#4b9bb5', '#a9548c', '#8a7bc4', '#dcb544', '#4f9d6b',
];

export function coloreQuartiere(indice: number): string {
  return COLORI_QUARTIERI[indice % COLORI_QUARTIERI.length];
}

/** Quello che la mappa disegna per «Tutta la città» (vedi TasselliCitta in src/map/disegno.ts). */
export interface Citta {
  lato: number;
  /**
   * `bordi`: i lati (0–5) senza accanto un esagono dello stesso quartiere; `gruppo`: indice in
   * DatiQuartieri.nomi; `quanto` (0–1): la media dei servizi del quartiere, cioè quanto è alto.
   */
  esagoni: { x: number; y: number; colore: string; bordi: number[]; gruppo: number; quanto: number }[];
  /** Il quartiere scelto: diventa una tessera con la città sopra, gli altri si abbassano. */
  scelto?: number | null;
  nomi: { nome: string; x: number; y: number; etichetta: string; colore: string; gruppo: number }[];
}

/** «8,8» */
export function conVirgola(n: number): string {
  return n.toFixed(1).replace('.', ',');
}

export interface RigaQuartiere {
  /** Indice in DatiQuartieri.nomi. */
  gruppo: number;
  nome: string;
  /** Quanti tipi di servizio, in media, a 15 minuti dai suoi esagoni. */
  media: number;
  esagoni: number;
  /** Per ogni tipo, la parte del quartiere (0–1) da cui è oltre i 15 minuti: prima chi manca di più. */
  mancanze: { id: IdServizio; quota: number }[];
}

const mancanzeDi = (es: readonly Esagono[]): RigaQuartiere['mancanze'] =>
  CATEGORIE_SERVIZI.map(({ id }) => ({ id, quota: es.filter((e) => e.mancanti.includes(id)).length / Math.max(1, es.length) }))
    .filter((r) => r.quota > 0)
    .sort((a, b) => b.quota - a.quota);

/** I quartieri con almeno due esagoni, da quello con meno servizi vicini a quello con di più. */
export function classificaQuartieri(tutti: readonly Esagono[], quartieri: DatiQuartieri): RigaQuartiere[] {
  return quartieri.nomi
    .map((nome, gruppo) => {
      const suoi = tutti.filter((e) => e.quartiere === gruppo);
      return { gruppo, nome, esagoni: suoi.length, media: suoi.reduce((t, e) => t + e.tipi, 0) / Math.max(1, suoi.length), mancanze: mancanzeDi(suoi) };
    })
    .filter((r) => r.esagoni >= 2)
    .sort((a, b) => a.media - b.media || a.nome.localeCompare(b.nome, 'it'));
}

/** Quanti servizi devono mancare perché una zona entri nel dato di apertura. */
export const MANCANZE_IN_APERTURA = 3;

/** Il dato di apertura, su tutte le zone dei quartieri: non conta gli abitanti, che non abbiamo. */
export function datoCitta(tutti: readonly Esagono[]): { zone: number; quota: number; mancanze: RigaQuartiere['mancanze'] } {
  const dentro = tutti.filter((e) => e.quartiere >= 0);
  const scoperte = dentro.filter((e) => e.mancanti.length >= MANCANZE_IN_APERTURA).length;
  return { zone: dentro.length, quota: scoperte / Math.max(1, dentro.length), mancanze: mancanzeDi(dentro) };
}

/**
 * I quartieri come blocchi: ogni quartiere è l'insieme dei suoi esagoni piccoli, tutti dello
 * stesso colore e della stessa altezza. Gli esagoni senza quartiere restano fuori.
 */
export function blocchiQuartieri(tutti: readonly Esagono[], quartieri: DatiQuartieri, lato = LATO_ESAGONO): Citta {
  const classifica = classificaQuartieri(tutti, quartieri);
  const riga = new Map(classifica.map((r) => [r.gruppo, r]));
  const dentro = tutti.filter((e) => riga.has(e.quartiere));
  // Confronto con un margine: i centri sono numeri con la virgola e non coincidono mai del tutto.
  const vicinoA = (x: number, y: number): Esagono | undefined => dentro.find((e) => Math.abs(e.x - x) < lato / 4 && Math.abs(e.y - y) < lato / 4);
  const apotema = (lato * Math.sqrt(3)) / 2;
  const blocchi = dentro.map((e) => {
    const bordi: number[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      const vicino = vicinoA(e.x + 2 * apotema * Math.cos(a), e.y + 2 * apotema * Math.sin(a));
      if (vicino?.quartiere !== e.quartiere) bordi.push(k);
    }
    const quanto = (riga.get(e.quartiere)?.media ?? 0) / CATEGORIE_SERVIZI.length;
    return { x: e.x, y: e.y, colore: coloreQuartiere(e.quartiere), bordi, gruppo: e.quartiere, quanto };
  });
  const nomi = classifica.map((r) => {
    const suoi = dentro.filter((e) => e.quartiere === r.gruppo);
    const cx = suoi.reduce((t, e) => t + e.x, 0) / suoi.length;
    const cy = suoi.reduce((t, e) => t + e.y, 0) / suoi.length;
    // Il nome va sull'esagono più vicino al centro: così cade dentro il quartiere.
    const dove = suoi.reduce((a, b) => (Math.hypot(a.x - cx, a.y - cy) <= Math.hypot(b.x - cx, b.y - cy) ? a : b));
    return { nome: r.nome, x: dove.x, y: dove.y, etichetta: conVirgola(r.media), colore: coloreQuartiere(r.gruppo), gruppo: r.gruppo };
  });
  return { lato, esagoni: blocchi, nomi };
}

/** I servizi che stanno dentro un quartiere: contano quelli il cui esagono più vicino è suo. */
export function serviziNelQuartiere(servizi: readonly ServizioDati[], citta: Citta, gruppo: number): ServizioDati[] {
  return servizi.filter((s) => {
    let g = -1;
    let meglio = citta.lato;
    for (const e of citta.esagoni) {
      const d = Math.hypot(e.x - s.x, e.y - s.y);
      if (d < meglio) {
        meglio = d;
        g = e.gruppo;
      }
    }
    return g === gruppo;
  });
}

/** I gruppi della scheda «da un punto». */
export const GRUPPI_SERVIZI: readonly { nome: string; tipi: IdServizio[] }[] = [
  { nome: 'Salute', tipi: ['farmacia', 'medico', 'ospedale'] },
  { nome: 'Scuole', tipi: ['infanzia', 'scuola'] },
  { nome: 'Spesa', tipi: ['supermercato', 'alimentari'] },
  { nome: 'Ogni giorno', tipi: ['fermata', 'parco', 'posta'] },
];

/** I servizi di un tipo entro 15 minuti, dal più vicino; lo stesso nome conta una volta sola. */
export function raggiunti(servizi: readonly ServizioDati[], distanze: Float64Array, passo: Passo, id: IdServizio): { servizio: ServizioDati; minuti: number }[] {
  const visti = new Set<string>();
  return servizi
    .filter((s) => s.c === id)
    .map((servizio) => ({ servizio, metri: (distanze[servizio.nodo] ?? Infinity) + servizio.fuori }))
    .filter((r) => r.metri <= MINUTI * PASSO[passo])
    .sort((a, b) => a.metri - b.metri)
    .filter(({ servizio: { n } }) => {
      if (n === null) return true;
      if (visti.has(n)) return false;
      visti.add(n);
      return true;
    })
    .map((r) => ({ servizio: r.servizio, minuti: minutiPer(r.metri, passo) }));
}
