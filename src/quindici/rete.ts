// «A 15 minuti a piedi»: il calcolo. Da un punto di partenza si cammina lungo la rete pedonale
// (strade e sentieri di OpenStreetMap, preparati da scripts/dati-servizi.mjs) e si trova, per
// ogni tipo di servizio, il più vicino e quanti minuti servono. Solo funzioni pure: la pagina
// sta in src/ui/quindici.ts, il disegno sulla mappa in src/map/disegno.ts.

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
