// I percorsi a piedi e in bici: i dati di public/data/percorsi.json (li prepara
// scripts/dati-percorsi.mjs) e le parole con cui si raccontano. Solo funzioni pure.

export type ComePercorso = 'piedi' | 'bici';
export type GruppoPercorsi = 'brenta' | 'bici' | 'escursioni' | 'cammini';

export interface Percorso {
  id: string;
  gruppo: GruppoPercorsi;
  come: ComePercorso[];
  nome: string;
  testo: string;
  /** Il segnavia, per esempio «CAI 760». */
  segno?: string;
  /** «da Asolo a Bassano»; manca quando lo dice già il nome. */
  dove?: string;
  km?: number;
  /** Metri di dislivello in salita. */
  salita?: number;
  /** Il tempo di cammino in un senso, in minuti. */
  minuti?: number;
  sito?: string;
  /** L'elemento di OpenStreetMap, per esempio «relation/32302». */
  osm?: string;
  /** Le parti che stanno dentro la mappa: linee piatte [x0, y0, x1, y1, ...] in metri locali. */
  mappa: number[][];
  /** Il tracciato entro 24 km da Bassano, semplificato, per il disegno nella scheda. */
  schizzo: number[][];
}

export interface DatiPercorsi {
  generato: string;
  /** Il corso della Brenta, per orientarsi nel disegno. */
  brenta: number[][];
  /** Città (g 0), cittadine (1) e paesi (2) attorno, dai più grandi e vicini. */
  paesi: { n: string; g: number; x: number; y: number }[];
  percorsi: Percorso[];
}

export const GRUPPI: { id: GruppoPercorsi; nome: string }[] = [
  { id: 'brenta', nome: 'Lungo la Brenta' },
  { id: 'escursioni', nome: 'Escursioni sulle colline e in montagna' },
  { id: 'bici', nome: 'Piste e giri in bici' },
  { id: 'cammini', nome: 'Cammini di più giorni' },
];

export const chilometri = (km: number): string => `${km.toLocaleString('it-IT', { maximumFractionDigits: 1 })} km`;

export function durata(minuti: number): string {
  const ore = Math.floor(minuti / 60);
  const resto = minuti % 60;
  if (ore === 0) return `${resto} min`;
  const h = ore === 1 ? '1 ora' : `${ore} ore`;
  return resto === 0 ? h : `${h} e ${resto} min`;
}

/** La riga sotto il nome: da dove a dove, quanto è lungo, quanto ci vuole. */
export function inBreve(p: Percorso): string {
  const dove = p.dove ? p.dove[0].toUpperCase() + p.dove.slice(1) : null;
  return [dove, p.km ? chilometri(p.km) : null, p.minuti ? durata(p.minuti) : null].filter(Boolean).join(' · ');
}

export function filtraPercorsi(percorsi: readonly Percorso[], come: ComePercorso | null): Percorso[] {
  return come ? percorsi.filter((p) => p.come.includes(come)) : [...percorsi];
}

export interface Riquadro {
  x: number;
  y: number;
  lato: number;
}

/** Il quadrato (in metri, y verso nord) che contiene le linee con un po' d'aria attorno. */
export function riquadroDi(linee: readonly number[][]): Riquadro {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of linee) {
    for (let i = 0; i < l.length; i += 2) {
      x0 = Math.min(x0, l[i]);
      x1 = Math.max(x1, l[i]);
      y0 = Math.min(y0, l[i + 1]);
      y1 = Math.max(y1, l[i + 1]);
    }
  }
  const lato = Math.max(x1 - x0, y1 - y0, 1500) * 1.3;
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, lato };
}

/** Un paese nel disegno: posizione da 0 a 1 e da che parte del punto sta la scritta. */
export interface PaeseDisegnato {
  n: string;
  x: number;
  y: number;
  sinistra: boolean;
}

/**
 * I paesi da scrivere nel disegno: pochi, dai più importanti. Le scritte stanno dentro il
 * disegno e non si coprono tra loro; dove si può non coprono nemmeno il tracciato.
 */
export function paesiNelDisegno(paesi: DatiPercorsi['paesi'], r: Riquadro, linee: readonly number[][] = [], quanti = 8): PaeseDisegnato[] {
  const inU = (x: number): number => (x - r.x) / r.lato + 0.5;
  const inV = (y: number): number => 0.5 - (y - r.y) / r.lato;
  const occupati: [number, number, number, number][] = [];
  const punti = linee.flatMap((l) => l.flatMap((x, i) => (i % 2 ? [] : [[inU(x), inV(l[i + 1])]])));
  const scelti: PaeseDisegnato[] = [];
  for (const p of paesi) {
    if (scelti.length >= quanti) break;
    const u = inU(p.x);
    const v = inV(p.y);
    if (u < 0.02 || u > 0.98 || v < 0.05 || v > 0.95) continue;
    const largo = p.n.length * 0.0215 + 0.03;
    const libera = ([a, b, c, d]: [number, number, number, number]): boolean =>
      a > 0.01 && c < 0.99 && !occupati.some((o) => a < o[2] && c > o[0] && b < o[3] && d > o[1]);
    const lati = ([false, true] as const)
      .map((sinistra) => ({ sinistra, box: [sinistra ? u - largo : u - 0.01, v - 0.03, sinistra ? u + 0.01 : u + largo, v + 0.03] as [number, number, number, number] }))
      .filter((l) => libera(l.box))
      .map((l) => ({ ...l, sopra: punti.filter(([a, b]) => a > l.box[0] && a < l.box[2] && b > l.box[1] && b < l.box[3]).length }))
      .sort((a, b) => a.sopra - b.sopra);
    if (!lati[0]) continue;
    occupati.push(lati[0].box);
    scelti.push({ n: p.n, x: u, y: v, sinistra: lati[0].sinistra });
  }
  return scelti;
}

/** Il riquadro del disegno: si allarga finché non compare almeno un paese per orientarsi. */
export function riquadroDisegno(p: Percorso, paesi: DatiPercorsi['paesi']): Riquadro {
  const r = riquadroDi(p.schizzo);
  for (let i = 0; i < 6 && paesiNelDisegno(paesi, r, p.schizzo).length < 2; i++) r.lato *= 1.2;
  return r;
}
