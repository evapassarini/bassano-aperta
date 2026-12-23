import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { lineeDelPosto, nomePulito, raggruppaServizi, type DatiDettagli } from '../src/quindici/dettagli';
import type { DatiServizi, ServizioDati } from '../src/quindici/rete';
// @ts-ignore: modulo .mjs degli script, senza tipi
import { lineePerFermata, numeroDi, vociDi } from '../scripts/dati-dettagli.mjs';

const leggi = <T>(nome: string): T => JSON.parse(readFileSync(new URL(`../public/data/${nome}`, import.meta.url), 'utf8')) as T;
const fermata = (n: string | null, osm: string): ServizioDati => ({ c: 'fermata', n, x: 0, y: 0, nodo: 0, fuori: 0, osm });

describe('la scheda di un servizio', () => {
  const servizi = [fermata('Bassano - Viale Asiago 3^', 'node/1'), { ...fermata('Prix', 'node/3'), c: 'supermercato' as const }, fermata('Bassano - Viale Asiago 3^', 'node/2'), fermata(null, 'node/4')];
  const voci: DatiDettagli['voci'] = {
    'node/1': { linee: [{ n: 'E41', verso: 'Asiago', g: 'svt' }, { n: '2', verso: 'San Michele', g: 'svt' }] },
    'node/2': { linee: [{ n: '2', verso: "Romano d'Ezzelino", g: 'svt' }] },
  };

  it('dice il nome della fermata senza il codice', () => {
    expect(nomePulito(servizi[0])).toBe('Viale Asiago 3ª');
    expect(nomePulito(fermata('Cassola - Via Roma', 'node/9'))).toBe('Cassola - Via Roma');
    expect(nomePulito(servizi[3])).toBeNull();
  });

  it('unisce le due paline della stessa fermata e tiene separato il resto', () => {
    const posti = raggruppaServizi(servizi, [0, 1, 2, 3, 99]);
    expect(posti.map((p) => p.indici)).toEqual([[0, 2], [1], [3]]);
  });

  it('una riga per linea, con le due direzioni, prima le urbane', () => {
    const [posto] = raggruppaServizi(servizi, [0, 2]);
    expect(lineeDelPosto(posto, servizi, voci).map((l) => [l.n, l.versi])).toEqual([['2', ['San Michele', "Romano d'Ezzelino"]], ['E41', ['Asiago']]]);
  });
});

describe('i dettagli dei servizi', () => {
  it('il numero è quello che si legge sul bus', () => {
    expect(numeroDi({ ref: '204', name: 'Linea 4: Bassano - Cassola' })).toBe('4');
    expect(numeroDi({ ref: 'E41', name: 'Linea extraurbana 41: Bassano - Asiago' })).toBe('E41');
  });

  it('le linee senza direzione e i doppioni non entrano', () => {
    const r = (tags: object) => ({ tags, members: [{ type: 'node', ref: 1 }] });
    const per = lineePerFermata([r({ ref: '1', to: 'Pove' }), r({ ref: '1', to: 'Pove' }), r({ ref: '9' })], new Set(['node/1']));
    expect(per.get('node/1')).toEqual([{ n: '1', verso: 'Pove' }]);
  });

  it('di uno studio con il nome di una persona non si prende il sito', () => {
    expect(vociDi({ name: 'Dott. Tal dei Tali', website: 'https://esempio.it' }, 'medico')).toEqual({});
    expect(vociDi({ name: 'Biomedica', website: 'https://esempio.it' }, 'medico')).toEqual({ sito: 'https://esempio.it' });
  });

  it('ogni voce pubblicata riguarda un servizio che c’è, e niente telefoni o orari', () => {
    const { servizi } = leggi<DatiServizi>('servizi.json');
    const { voci } = leggi<DatiDettagli>('servizi-dettagli.json');
    const noti = new Set(servizi.map((s) => s.osm));
    for (const [id, v] of Object.entries(voci)) {
      expect(noti.has(id), id).toBe(true);
      expect(Object.keys(v).filter((k) => !['linee', 'via', 'sito', 'tipo'].includes(k))).toEqual([]);
    }
    const fermate = servizi.filter((s) => s.c === 'fermata');
    expect(fermate.filter((s) => voci[s.osm ?? '']?.linee?.length).length / fermate.length).toBeGreaterThan(0.8);
  });
});
