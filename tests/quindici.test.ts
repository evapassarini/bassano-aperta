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
    expect(dati.fonti.map((f) => f.licenza)).toEqual(['ODbL 1.0', 'IODL 2.0', 'IODL 2.0']);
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

describe('liste ufficiali', () => {
  it('rende leggibili i nomi delle scuole', async () => {
    // @ts-ignore: modulo .mjs degli script, senza tipi
    const { nomeScuola } = await import('../scripts/dati-ufficiali.mjs');
    expect(nomeScuola('SC.MAT.PARITARIA."MADONNA DELLA SALUTE"', 'SCUOLA INFANZIA NON STATALE')).toBe("Scuola dell'infanzia Madonna della Salute");
    expect(nomeScuola('BASSANO - S. EUSEBIO', 'SCUOLA PRIMARIA')).toBe('Scuola primaria S. Eusebio');
    expect(nomeScuola('LC G.B. BROCCHI', 'LICEO CLASSICO')).toBe('Liceo classico G.B. Brocchi');
    expect(nomeScuola('IPSCT G.A. REMONDINI SERALE', 'ISTITUTO SUPERIORE')).toBeNull();
  });

  it('sistema accenti e indirizzi', async () => {
    // @ts-ignore: modulo .mjs degli script, senza tipi
    const { accenti, pulisciIndirizzo, sciogliAbbreviazioni } = await import('../scripts/dati-ufficiali.mjs');
    expect(accenti("Piazza Liberta', 40")).toBe('Piazza Libertà, 40');
    expect(accenti("CA' BARONCELLO")).toBe("CA' BARONCELLO");
    expect(accenti('Via CÃ\u00a0 Dolfin')).toBe('Via Cà Dolfin');
    expect(pulisciIndirizzo('VIA GIOVANNI XXIII8')).toBe('VIA GIOVANNI XXIII 8');
    expect(pulisciIndirizzo("VIA SS. TRINITA' N.1 - INGR. VIA FOZA N. 4")).toBe("VIA SS. TRINITA' 1");
    expect(sciogliAbbreviazioni('VIA MONS. RODOLFI 100')).toBe('VIA Monsignor RODOLFI 100');
  });

  it('unisce le liste ufficiali a OpenStreetMap', async () => {
    // @ts-ignore: modulo .mjs degli script, senza tipi
    const { unisciUfficiali } = await import('../scripts/dati-servizi.mjs');
    const osm = [
      { c: 'farmacia', n: 'Alle due Colonne', x: 0, y: 0, nodo: 1, fuori: 3, osm: 'node/1' },
      { c: 'farmacia', n: 'Erboristeria', x: 500, y: 0, nodo: 2, fuori: 3, osm: 'node/2' },
      { c: 'scuola', n: 'Scuola Mazzini', x: 1000, y: 0, nodo: 3, fuori: 3, osm: 'node/3' },
    ];
    const ufficiali = [
      { c: 'farmacia', n: 'Farmacia, Via Roma 9', x: 40, y: 30, min: 'F1' },
      { c: 'infanzia', n: "Scuola dell'infanzia Calibri", x: 2000, y: 0, min: 'S1' },
    ];
    const uniti = unisciUfficiali(osm, ufficiali);
    // La farmacia OSM vicina a quella ufficiale resta, con il suo nome e il codice.
    expect(uniti.find((s: { osm?: string }) => s.osm === 'node/1')).toMatchObject({ n: 'Alle due Colonne', min: 'F1' });
    // Quella OSM che il Ministero non conosce sparisce.
    expect(uniti.some((s: { osm?: string }) => s.osm === 'node/2')).toBe(false);
    // Le scuole OSM restano; quella ufficiale nuova si aggiunge.
    expect(uniti.map((s: { c: string }) => s.c).sort()).toEqual(['farmacia', 'infanzia', 'scuola']);
  });
});

describe('15 minuti: tutta la città', () => {
  it('copre la città di esagoni e il centro ha quasi tutto', async () => {
    const { esagoni, verticiEsagono, quartiereVicino } = await import('../src/quindici/rete');
    const dati = JSON.parse(readFileSync('public/data/servizi.json', 'utf8')) as DatiServizi;
    const inizio = performance.now();
    const tutti = esagoni(dati, preparaRete(dati));
    const tempo = performance.now() - inizio;
    expect(tutti.length).toBeGreaterThan(150);
    // Il calcolo si fa sul telefono: deve restare svelto.
    expect(tempo).toBeLessThan(4000);
    const centro = tutti.reduce((a, b) => (Math.hypot(a.x, a.y) < Math.hypot(b.x, b.y) ? a : b));
    expect(centro.tipi).toBeGreaterThanOrEqual(9);
    expect(tutti.some((e) => e.tipi <= 3)).toBe(true);
    expect(verticiEsagono(0, 0, 10)).toHaveLength(6);
    expect(quartiereVicino({ nomi: ['A', 'B'], campioni: [[0, 0, 0], [1, 1000, 0]] }, 900, 0)).toBe(1);
    expect(quartiereVicino(null, 0, 0)).toBe(-1);
    console.log(`esagoni: ${tutti.length} in ${Math.round(tempo)} ms`);
  });
});

describe('15 minuti: quartieri', () => {
  it('prende il quartiere dall indirizzo di Nominatim', async () => {
    // @ts-ignore: modulo .mjs degli script, senza tipi
    const { quartiereDi } = await import('../scripts/dati-quartieri.mjs');
    expect(quartiereDi({ suburb: 'Santa Croce', city: 'Bassano del Grappa' })).toBe('Santa Croce');
    expect(quartiereDi({ city: 'Bassano del Grappa' })).toBeNull();
  });
});

describe('15 minuti: orientarsi', () => {
  it('Angarano sta a ovest della Brenta, il centro storico a est', async () => {
    // @ts-ignore: modulo .mjs degli script, senza tipi
    const { correggiCentro } = await import('../scripts/dati-quartieri.mjs');
    expect(correggiCentro('Angarano', -105, 61)).toBe('Centro storico');
    expect(correggiCentro('Angarano', -408, 61)).toBe('Angarano');
    expect(correggiCentro('San Marco', 501, 61)).toBe('San Marco');
    const { readFileSync } = await import('node:fs');
    const { quartiereVicino } = await import('../src/quindici/rete');
    const q = JSON.parse(readFileSync('public/data/quartieri.json', 'utf8'));
    expect(q.nomi[quartiereVicino(q, 0, 0)]).toBe('Centro storico');
    expect(q.nomi[quartiereVicino(q, -420, 100)]).toBe('Angarano');
  });

  it('avvicinandosi compare la città vera, e non si va avanti e indietro sul confine', async () => {
    const { DisegnoQuindici } = await import('../src/map/quartieri');
    const d = new DisegnoQuindici({} as never);
    expect(d.veroA(0.2)).toBe(false);
    expect(d.veroA(0.28)).toBe(false);
    expect(d.veroA(0.4)).toBe(true);
    d.vero = true;
    expect(d.veroA(0.28)).toBe(true);
    expect(d.veroA(0.2)).toBe(false);
  });
});

describe('blocchiQuartieri', () => {
  it('lascia fuori gli esagoni senza quartiere e segna i lati di ogni blocco', async () => {
    const { blocchiQuartieri } = await import('../src/quindici/rete');
    const lato = 100;
    const ap = (lato * Math.sqrt(3)) / 2;
    const a = Math.PI / 6;
    const piccoli = [
      { x: 0, y: 0, tipi: 10, mancanti: [], quartiere: 0 },
      { x: 2 * ap * Math.cos(a), y: 2 * ap * Math.sin(a), tipi: 8, mancanti: [], quartiere: 0 },
      { x: -2 * ap * Math.cos(a), y: -2 * ap * Math.sin(a), tipi: 2, mancanti: [], quartiere: 1 },
      { x: -4 * ap * Math.cos(a), y: -4 * ap * Math.sin(a), tipi: 4, mancanti: [], quartiere: 1 },
      { x: 5000, y: 0, tipi: 5, mancanti: [], quartiere: -1 },
    ];
    const b = blocchiQuartieri(piccoli, { nomi: ['A', 'B'], campioni: [] }, lato);
    expect(b.esagoni).toHaveLength(4);
    // Il primo esagono tocca un vicino del suo quartiere solo sul lato 0.
    expect(b.esagoni[0].bordi).toEqual([1, 2, 3, 4, 5]);
    expect(b.nomi.map((n) => `${n.nome} ${n.etichetta}`)).toEqual(['B 3,0', 'A 9,0']);
    // Più servizi, blocco più alto.
    expect(b.esagoni[0].quanto).toBeGreaterThan(b.esagoni[2].quanto);
  });

  it('conta le zone con almeno tre servizi lontani, solo dentro i quartieri', async () => {
    const { datoCitta } = await import('../src/quindici/rete');
    const es = (mancanti: ('posta' | 'medico' | 'ospedale')[], quartiere: number) => ({ x: 0, y: 0, tipi: 10 - mancanti.length, mancanti, quartiere });
    const d = datoCitta([es(['posta', 'medico', 'ospedale'], 0), es(['ospedale'], 0), es(['posta', 'medico', 'ospedale'], -1)]);
    expect(d.zone).toBe(2);
    expect(d.quota).toBe(0.5);
    expect(d.mancanze[0]).toEqual({ id: 'ospedale', quota: 1 });
  });

  it('elenca i luoghi raggiunti dal più vicino, senza ripetere i nomi', async () => {
    const { raggiunti } = await import('../src/quindici/rete');
    const s = (n: string, nodo: number) => ({ c: 'fermata' as const, n, x: 0, y: 0, nodo, fuori: 0 });
    const r = raggiunti([s('B', 1), s('A', 0), s('A', 1), s('C', 2)], Float64Array.from([80, 160, 5000]), 'normale', 'fermata');
    expect(r.map((x) => `${x.servizio.n} ${x.minuti}`)).toEqual(['A 1', 'B 2']);
  });
});
