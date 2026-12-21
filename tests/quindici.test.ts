import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CATEGORIE_SERVIZI, MINUTI, PASSO, cammina, minutiPer, nodoVicino, piuVicini, preparaRete, riepilogo, taglia, trattiEntro,
  type DatiServizi, type ServizioDati,
} from '../src/quindici/rete';
// @ts-ignore: modulo .mjs degli script, senza tipi
import { pedonale, costruisciRete, nomeDi } from '../scripts/dati-servizi.mjs';

// Una rete a T: 0 —100— 1 —100— 2, e 1 —300— 3.
const piccola = { nodi: [0, 0, 100, 0, 200, 0, 100, 300], archi: [[0, 1, 100], [1, 2, 100], [1, 3, 300, 100, 150]] };
const servizio = (c: ServizioDati['c'], nodo: number, fuori = 0): ServizioDati => ({ c, n: null, x: 0, y: 0, nodo, fuori, osm: 'node/1' });

describe('15 minuti: il cammino', () => {
  const rete = preparaRete(piccola);

  it('somma i metri lungo la rete, partendo dal nodo più vicino', () => {
    const d = cammina(rete, nodoVicino(rete, 0, 30), 10_000);
    expect(Array.from(d)).toEqual([30, 130, 230, 430]);
  });

  it('oltre il limite i nodi restano irraggiungibili', () => {
    const d = cammina(rete, { nodo: 0, metri: 0 }, 150);
    expect(d[1]).toBe(100);
    expect(d[2]).toBe(Infinity);
    expect(d[3]).toBe(Infinity);
  });

  it('i minuti: 1,2 km fanno 15 minuti a passo normale e 20 a passo lento', () => {
    expect(minutiPer(1200, 'normale')).toBe(15);
    expect(minutiPer(1200, 'lento')).toBe(20);
    expect(minutiPer(0, 'normale')).toBe(1);
    expect(PASSO.normale * MINUTI).toBe(1200);
  });

  it('per ogni categoria tiene il più vicino, contando i metri fuori rete', () => {
    const d = cammina(rete, { nodo: 0, metri: 0 }, 10_000);
    const v = piuVicini([servizio('farmacia', 2), servizio('farmacia', 1, 150), servizio('posta', 3)], d, 'normale');
    expect(v.map((x) => x.id)).toEqual(CATEGORIE_SERVIZI.map((c) => c.id));
    const farmacia = v.find((x) => x.id === 'farmacia')!;
    expect(farmacia.servizio?.nodo).toBe(2);
    expect(farmacia.minuti).toBe(3);
    expect(v.find((x) => x.id === 'posta')!.minuti).toBe(5);
    expect(v.find((x) => x.id === 'scuola')!.servizio).toBeNull();
  });

  it('taglia i tratti dove finisce il tempo', () => {
    expect(taglia([0, 0, 10, 0, 10, 10], 15)).toEqual([0, 0, 10, 0, 10, 5]);
    const d = cammina(rete, { nodo: 0, metri: 0 }, 150);
    const linee = trattiEntro(piccola, d, 150);
    expect(linee).toContainEqual([0, 0, 100, 0]);
    expect(linee).toContainEqual([100, 0, 150, 0]);
    // Del tratto verso il nodo 3 si fanno 50 m, lungo il primo pezzo che sale.
    expect(linee.some((l) => l[0] === 100 && l[1] === 0 && l[3] > 0)).toBe(true);
  });

  it('il riepilogo conta i servizi entro 15 minuti', () => {
    const tutti = CATEGORIE_SERVIZI.map(({ id, nome }) => ({ id, nome, servizio: null, minuti: 5 }));
    expect(riepilogo(tutti)).toBe('In 15 minuti arrivi a tutti i 10 tipi di servizio.');
    expect(riepilogo(tutti.map((v, i) => ({ ...v, minuti: i < 7 ? 10 : 20 })))).toBe('In 15 minuti arrivi a 7 tipi di servizio su 10.');
  });
});

describe('15 minuti: i dati di OpenStreetMap', () => {
  it('le autostrade e le vie vietate ai pedoni non contano', () => {
    expect(pedonale({ highway: 'residential' })).toBe(true);
    expect(pedonale({ highway: 'footway' })).toBe(true);
    expect(pedonale({ highway: 'motorway' })).toBe(false);
    expect(pedonale({ highway: 'primary', foot: 'no' })).toBe(false);
    expect(pedonale({ highway: 'service', access: 'private' })).toBe(false);
    expect(pedonale({ highway: 'service', access: 'private', foot: 'yes' })).toBe(true);
  });

  it('spezza le vie agli incroci', () => {
    const via = (id: number, nodes: number[], lon: number[]) => ({ nodes, geometry: lon.map((l) => ({ lon: l, lat: 45.7665 })), id });
    const rete = costruisciRete([via(1, [1, 2, 3], [11.73, 11.731, 11.732]), via(2, [2, 4], [11.731, 11.7315])]);
    expect(rete.nodi.length / 2).toBe(4);
    expect(rete.archi).toHaveLength(3);
  });

  it('non mette nomi di persone', () => {
    expect(nomeDi({ name: 'Dr. Mario Rossi' }, 'medico')).toBe('Studio medico');
    expect(nomeDi({ name: 'Farmacia Dottor Bianchi' }, 'farmacia')).toBe('Farmacia');
    expect(nomeDi({ name: 'Farmacia Pozzi' }, 'farmacia')).toBe('Farmacia Pozzi');
  });

  it('il file pubblicato è coerente', () => {
    const dati = JSON.parse(readFileSync('public/data/servizi.json', 'utf8')) as DatiServizi;
    const quanti = dati.nodi.length / 2;
    expect(quanti).toBeGreaterThan(2000);
    for (const [a, b] of dati.archi) expect(a < quanti && b < quanti).toBe(true);
    for (const s of dati.servizi) {
      expect(s.nodo).toBeLessThan(quanti);
      expect(CATEGORIE_SERVIZI.some((c) => c.id === s.c)).toBe(true);
      expect(s.n ?? '').not.toMatch(/(^|\s)(dr|dott|dottor)(\.|\s)/i);
    }
    expect(dati.fonte.licenza).toBe('ODbL 1.0');
  });

  it('da Piazza Libertà in 15 minuti si arriva a farmacia, supermercato e fermata', () => {
    const dati = JSON.parse(readFileSync('public/data/servizi.json', 'utf8')) as DatiServizi;
    const rete = preparaRete(dati);
    // Piazza Libertà, in metri locali: vicino all'origine.
    const d = cammina(rete, nodoVicino(rete, 0, 0), 3600);
    const v = piuVicini(dati.servizi, d, 'normale');
    for (const id of ['farmacia', 'supermercato', 'fermata'] as const) expect(v.find((x) => x.id === id)!.minuti).toBeLessThanOrEqual(MINUTI);
  });
});
