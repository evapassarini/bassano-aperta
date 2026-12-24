import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRUPPI, durata, filtraPercorsi, inBreve, paesiNelDisegno, riquadroDi } from '../src/percorsi';
import type { DatiPercorsi, Percorso } from '../src/percorsi';
// @ts-expect-error script senza tipi
import { PERCORSI, minutiDa, ritaglia, semplifica, strada, unisci } from '../scripts/dati-percorsi.mjs';

const dati = JSON.parse(readFileSync('public/data/percorsi.json', 'utf8')) as DatiPercorsi;
const base: Percorso = { id: 'x', gruppo: 'brenta', come: ['piedi'], nome: 'X', testo: '', mappa: [], schizzo: [] };

describe('parole dei percorsi', () => {
  it('scrive i tempi per esteso', () => {
    expect(durata(45)).toBe('45 min');
    expect(durata(60)).toBe('1 ora');
    expect(durata(165)).toBe('2 ore e 45 min');
  });
  it('mette insieme solo quello che si sa', () => {
    expect(inBreve({ ...base, dove: 'da Asolo a Bassano', km: 4.5, minuti: 120 })).toBe('Da Asolo a Bassano · 4,5 km · 2 ore');
    expect(inBreve(base)).toBe('');
  });
  it('filtra: chi vale per tutti e due compare in entrambi', () => {
    const tutti: Percorso[] = [base, { ...base, id: 'y', come: ['bici'] }, { ...base, id: 'z', come: ['bici', 'piedi'] }];
    expect(filtraPercorsi(tutti, null)).toHaveLength(3);
    expect(filtraPercorsi(tutti, 'piedi').map((p) => p.id)).toEqual(['x', 'z']);
    expect(filtraPercorsi(tutti, 'bici').map((p) => p.id)).toEqual(['y', 'z']);
  });
});

describe('disegno del percorso', () => {
  it('il riquadro contiene le linee', () => {
    const r = riquadroDi([[0, 0, 4000, 1000]]);
    expect(r).toMatchObject({ x: 2000, y: 500 });
    expect(r.lato).toBeGreaterThan(4000);
  });
  it('le scritte dei paesi non si sovrappongono', () => {
    const paesi = [
      { n: 'A', g: 0, x: 0, y: 0 },
      { n: 'B', g: 2, x: 10, y: 10 },
      { n: 'C', g: 2, x: 0, y: 3000 },
      { n: 'Lontano', g: 0, x: 90000, y: 0 },
    ];
    expect(paesiNelDisegno(paesi, { x: 0, y: 0, lato: 10000 }).map((p) => p.n)).toEqual(['A', 'C']);
    // Vicino al bordo destro la scritta passa a sinistra del punto.
    expect(paesiNelDisegno([{ n: 'Bassano', g: 0, x: 4500, y: 0 }], { x: 0, y: 0, lato: 10000 })[0].sinistra).toBe(true);
  });
});

describe('dati dei percorsi', () => {
  const x = [-2680, 2605];
  const y = [-3375, 2825];
  it('ogni percorso scritto a mano è nei dati, con un gruppo e un tracciato', () => {
    expect(dati.percorsi.map((p) => p.id)).toEqual(PERCORSI.map((p: { id: string }) => p.id));
    for (const p of dati.percorsi) {
      expect(GRUPPI.some((g) => g.id === p.gruppo), p.id).toBe(true);
      expect(p.mappa.length + p.schizzo.length, p.id).toBeGreaterThan(0);
      if (p.sito) expect(p.sito, p.id).toMatch(/^https?:\/\//);
    }
  });
  it('sulla mappa resta solo ciò che le sta dentro', () => {
    for (const p of dati.percorsi) {
      for (const l of p.mappa) {
        for (let i = 0; i < l.length; i += 2) {
          expect(l[i] >= x[0] && l[i] <= x[1] && l[i + 1] >= y[0] && l[i + 1] <= y[1], `${p.id} ${l[i]},${l[i + 1]}`).toBe(true);
        }
      }
    }
  });
  it('il sentiero per Solagna è una linea sola dal Ponte Vecchio', () => {
    const p = dati.percorsi.find((q) => q.id === 'riva-sinistra')!;
    expect(p.schizzo).toHaveLength(1);
    expect(Math.hypot(p.schizzo[0][0] + 209, p.schizzo[0][1] - 120)).toBeLessThan(40);
  });
  it('testi sobri', () => {
    for (const p of dati.percorsi) expect(p.testo, p.id).not.toMatch(/!|—|–|il Brenta|suggestiv|mozzafiato|magic/i);
  });
});

describe('geometria dello script', () => {
  const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
  it('ritaglia una linea che esce e rientra', () => {
    expect(ritaglia([[5, 5], [15, 5], [15, 8], [5, 8]], r)).toEqual([[[5, 5], [10, 5]], [[10, 8], [5, 8]]]);
  });
  it('unisce i pezzi che si toccano, anche al contrario', () => {
    expect(unisci([[[0, 0], [5, 0]], [[9, 0], [5, 0]]])).toHaveLength(1);
  });
  it('semplifica i punti allineati', () => {
    expect(semplifica([[0, 0], [5, 0.1], [10, 0]], 1)).toEqual([[0, 0], [10, 0]]);
  });
  it('trova la strada e si ferma se manca un pezzo', () => {
    expect(strada([[[0, 0], [5, 0], [5, 9]], [[5, 0], [9, 0]]], [0, 0], [9, 0])).toEqual([[0, 0], [5, 0], [9, 0]]);
    expect(() => strada([[[0, 0], [1, 0]], [[5, 0], [9, 0]]], [0, 0], [9, 0])).toThrow();
  });
  it('legge i tempi del CAI', () => {
    expect(minutiDa('02:45')).toBe(165);
    expect(minutiDa(undefined)).toBeNull();
  });
});
