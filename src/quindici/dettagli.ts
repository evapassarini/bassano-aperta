// «A 15 minuti a piedi»: che cos'è, precisamente, un servizio toccato sulla mappa. Solo funzioni
// pure; i dati li prepara scripts/dati-dettagli.mjs, la scheda sta in src/ui/quindici.ts.
import type { ServizioDati } from './rete';

export type Gestore = 'svt' | 'busitalia' | 'mom';

/** Una linea che passa da una fermata, in una direzione. */
export interface LineaBus {
  n: string;
  verso: string;
  g?: Gestore;
}

export interface VoceDettagli {
  linee?: LineaBus[];
  via?: string;
  sito?: string;
  tipo?: string;
}

/** public/data/servizi-dettagli.json: le voci per elemento OpenStreetMap ("node/123"). */
export interface DatiDettagli {
  generato: string;
  voci: Record<string, VoceDettagli>;
}

export const GESTORI: Record<Gestore, { nome: string; url: string }> = {
  svt: { nome: 'SVT', url: 'https://www.svt.vi.it/' },
  busitalia: { nome: 'Busitalia Veneto', url: 'https://www.fsbusitalia.it/it/veneto.html' },
  mom: { nome: 'MOM', url: 'https://mobilitadimarca.it/' },
};

/** Il nome come lo si dice: «Bassano - Viale Asiago 3^» diventa «Viale Asiago 3ª». */
export function nomePulito(s: Pick<ServizioDati, 'c' | 'n'>): string | null {
  if (!s.n) return null;
  if (s.c !== 'fermata') return s.n;
  return s.n.replace(/^Bassano\s+-\s+/i, '').replace(/(\d)\^/g, '$1ª');
}

/** Un posto da mostrare: di solito un servizio solo; le due paline di una fermata stanno insieme. */
export interface PostoServizio {
  indici: number[];
  c: ServizioDati['c'];
  nome: string | null;
}

/** I servizi sotto un'icona, con le paline che hanno lo stesso nome unite in una fermata. */
export function raggruppaServizi(servizi: readonly ServizioDati[], indici: readonly number[]): PostoServizio[] {
  const posti: PostoServizio[] = [];
  for (const i of indici) {
    const s = servizi[i];
    if (!s) continue;
    const nome = nomePulito(s);
    const gia = s.c === 'fermata' && nome ? posti.find((p) => p.c === 'fermata' && p.nome === nome) : undefined;
    if (gia) gia.indici.push(i);
    else posti.push({ indici: [i], c: s.c, nome });
  }
  return posti;
}

/** Le linee di una fermata, una riga per numero con tutte le direzioni. */
export function lineeDelPosto(posto: PostoServizio, servizi: readonly ServizioDati[], voci: DatiDettagli['voci']): { n: string; versi: string[]; g?: Gestore }[] {
  const righe: { n: string; versi: string[]; g?: Gestore }[] = [];
  for (const i of posto.indici) {
    for (const l of voci[servizi[i].osm ?? '']?.linee ?? []) {
      const riga = righe.find((r) => r.n === l.n && r.g === l.g);
      if (!riga) righe.push({ n: l.n, versi: [l.verso], g: l.g });
      else if (!riga.versi.includes(l.verso)) riga.versi.push(l.verso);
    }
  }
  const urbana = (n: string): number => (/^\d$/.test(n) ? 0 : 1);
  return righe.sort((a, b) => urbana(a.n) - urbana(b.n) || a.n.localeCompare(b.n, 'it', { numeric: true }));
}
