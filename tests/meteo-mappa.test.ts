import { describe, expect, it } from 'vitest';
import {
  cadeQualcosa,
  cheCosaCade,
  codiceMeteo,
  derivaOmbre,
  forzaVelo,
  INCLINAZIONE_MASSIMA,
  inclinazionePioggia,
  MASSIMO_FIOCCHI,
  MASSIMO_GOCCE,
  ombreInVista,
  particelle,
  quanteParticelle,
  QUOTA_FERMA,
  stessoMeteo,
  ventoDiLato,
} from '../src/map/meteo';
import type { StatoMeteo } from '../src/types';

const sereno: StatoMeteo = { cielo: 'sereno', precipitazione: 'nessuna', intensita: 0, temporale: false, ventoMs: 0, ventoDa: null };
const pioggia = (intensita: 1 | 2 | 3, ventoDa: number | null = null, ventoMs = 0): StatoMeteo => ({
  cielo: 'coperto',
  precipitazione: 'pioggia',
  intensita,
  temporale: false,
  ventoMs,
  ventoDa,
});
const neve = (intensita: 1 | 2 | 3): StatoMeteo => ({ ...pioggia(intensita), precipitazione: 'neve' });

const quante = (p: ReturnType<typeof particelle>): { gocce: number; fiocchi: number } => ({
  gocce: (p.gocce[0].length + p.gocce[1].length) / 4,
  fiocchi: (p.fiocchi[0].length + p.fiocchi[1].length + p.fiocchi[2].length) / 2,
});

describe('meteo sulla mappa: che cosa cade', () => {
  it('il temporale è pioggia forte; pioggia e neve hanno almeno intensità 1', () => {
    expect(cheCosaCade(null)).toEqual({ genere: 'nessuna', forza: 0 });
    expect(cheCosaCade(sereno)).toEqual({ genere: 'nessuna', forza: 0 });
    expect(cheCosaCade({ ...pioggia(1), temporale: true })).toEqual({ genere: 'pioggia', forza: 3 });
    expect(cheCosaCade({ ...sereno, temporale: true })).toEqual({ genere: 'pioggia', forza: 3 });
    expect(cheCosaCade({ ...pioggia(1), intensita: 0 })).toEqual({ genere: 'pioggia', forza: 1 });
    expect(cheCosaCade(neve(2))).toEqual({ genere: 'neve', forza: 2 });
    expect(cadeQualcosa(sereno)).toBe(false);
    expect(cadeQualcosa(neve(1))).toBe(true);
  });

  it('il codice per data-meteo è breve', () => {
    expect(codiceMeteo(null)).toBeUndefined();
    expect(codiceMeteo(sereno)).toBe('sereno');
    expect(codiceMeteo({ ...sereno, cielo: 'nebbia' })).toBe('nebbia');
    expect(codiceMeteo(pioggia(2))).toBe('pioggia-2');
    expect(codiceMeteo(neve(1))).toBe('neve-1');
    expect(codiceMeteo({ ...pioggia(1), temporale: true })).toBe('temporale');
  });

  it('due stati uguali campo per campo sono lo stesso meteo', () => {
    expect(stessoMeteo(null, null)).toBe(true);
    expect(stessoMeteo(sereno, null)).toBe(false);
    expect(stessoMeteo(pioggia(2, 90, 4), pioggia(2, 90, 4))).toBe(true);
    expect(stessoMeteo(pioggia(2, 90, 4), pioggia(2, 90, 5))).toBe(false);
    expect(stessoMeteo(pioggia(2, 90, 4), pioggia(2, null, 4))).toBe(false);
  });

  it('il velo c\'è con il cielo coperto e quando cade qualcosa, più forte con la pioggia forte', () => {
    expect(forzaVelo(null)).toBe(0);
    expect(forzaVelo(sereno)).toBe(0);
    expect(forzaVelo({ ...sereno, cielo: 'nuvoloso' })).toBe(0);
    expect(forzaVelo({ ...sereno, cielo: 'coperto' })).toBe(1);
    expect(forzaVelo({ ...neve(1), cielo: 'nuvoloso' })).toBeGreaterThan(0);
    expect(forzaVelo(pioggia(3))).toBeGreaterThan(forzaVelo(pioggia(1)));
    expect(forzaVelo({ ...pioggia(3), temporale: true })).toBeGreaterThan(forzaVelo(pioggia(3)));
  });
});

describe('meteo sulla mappa: vento e pioggia di traverso', () => {
  it('il vento spinge dalla parte opposta a quella da cui viene, attraverso la proiezione', () => {
    // Nord in alto a sinistra, est in alto a destra: il vento da nord spinge verso sud, cioè
    // in basso a destra; quello da ovest spinge verso est, a destra.
    expect(ventoDiLato(0)).toBeGreaterThan(0.5);
    expect(ventoDiLato(270)).toBeGreaterThan(0.5);
    expect(ventoDiLato(90)).toBeLessThan(-0.5);
    expect(ventoDiLato(180)).toBeLessThan(-0.5);
    // Da nord-ovest spinge verso sud-est, tutto di lato a destra.
    expect(ventoDiLato(315)).toBeCloseTo(1, 3);
    expect(ventoDiLato(135)).toBeCloseTo(-1, 3);
  });

  it("la pioggia si inclina con il vento, fino all'inclinazione massima", () => {
    const massima = (INCLINAZIONE_MASSIMA * Math.PI) / 180;
    expect(inclinazionePioggia(pioggia(2, 270, 6))).toBeGreaterThan(0);
    expect(inclinazionePioggia(pioggia(2, 90, 6))).toBeLessThan(0);
    expect(inclinazionePioggia(pioggia(2, 0, 6))).toBeGreaterThan(0);
    expect(inclinazionePioggia(pioggia(2, 180, 6))).toBeLessThan(0);
    // Più vento, più inclinata; mai oltre il massimo.
    expect(inclinazionePioggia(pioggia(2, 270, 10))).toBeGreaterThan(inclinazionePioggia(pioggia(2, 270, 3)));
    expect(Math.abs(inclinazionePioggia(pioggia(2, 315, 40)))).toBeLessThanOrEqual(massima + 1e-9);
    expect(Math.abs(inclinazionePioggia(pioggia(2, 315, 40)))).toBeCloseTo(massima, 3);
    // Senza vento o senza direzione la pioggia cade dritta.
    expect(inclinazionePioggia(pioggia(2, 270, 0))).toBe(0);
    expect(inclinazionePioggia(pioggia(2, null, 8))).toBe(0);
  });

  it('le righe di pioggia vanno verso il lato dove spinge il vento', () => {
    const verso = (ventoDa: number): number => {
      const p = particelle(pioggia(2, ventoDa, 10), 800, 600, 1234);
      let somma = 0;
      for (const g of p.gocce) for (let k = 0; k < g.length; k += 4) somma += Math.sign(g[k + 2] - g[k]);
      return somma;
    };
    expect(verso(270)).toBeGreaterThan(0);
    expect(verso(90)).toBeLessThan(0);
    // E scendono: la testa sta sotto la coda.
    const p = particelle(pioggia(3, 0, 5), 800, 600, 99);
    for (const g of p.gocce) for (let k = 0; k < g.length; k += 4) expect(g[k + 3]).toBeGreaterThan(g[k + 1]);
  });
});

describe('meteo sulla mappa: particelle', () => {
  it('senza pioggia né neve non ci sono particelle', () => {
    for (const stato of [null, sereno, { ...sereno, cielo: 'nebbia' as const }]) {
      expect(quanteParticelle(stato, 1400, 900)).toBe(0);
      expect(quante(particelle(stato, 1400, 900, 5000))).toEqual({ gocce: 0, fiocchi: 0 });
    }
  });

  it('il numero cresce con lo schermo e con l\'intensità, entro i massimi', () => {
    expect(quanteParticelle(pioggia(1), 1400, 900)).toBeLessThan(quanteParticelle(pioggia(2), 1400, 900));
    expect(quanteParticelle(pioggia(2), 1400, 900)).toBeLessThan(quanteParticelle(pioggia(3), 1400, 900));
    expect(quanteParticelle(pioggia(2), 400, 700)).toBeLessThan(quanteParticelle(pioggia(2), 1400, 900));
    expect(quanteParticelle(neve(1), 1400, 900)).toBeLessThan(quanteParticelle(neve(3), 1400, 900));
    expect(quanteParticelle(pioggia(3), 5000, 3000)).toBe(MASSIMO_GOCCE);
    expect(quanteParticelle(neve(3), 5000, 3000)).toBe(MASSIMO_FIOCCHI);
    expect(quanteParticelle({ ...pioggia(1), temporale: true }, 1400, 900)).toBe(quanteParticelle(pioggia(3), 1400, 900));
    for (const stato of [pioggia(3, 300, 20), neve(3)]) {
      const q = quante(particelle(stato, 5000, 3000, 777));
      expect(q.gocce).toBeLessThanOrEqual(MASSIMO_GOCCE);
      expect(q.fiocchi).toBeLessThanOrEqual(MASSIMO_FIOCCHI);
      expect(q.gocce + q.fiocchi).toBeGreaterThan(0);
    }
    // L'immagine ferma ne tiene circa il 40%.
    const tutte = quanteParticelle(pioggia(2), 1400, 900);
    expect(quanteParticelle(pioggia(2), 1400, 900, QUOTA_FERMA)).toBe(Math.round((tutte / 1) * QUOTA_FERMA));
    expect(quante(particelle(neve(2), 1400, 900, 0, QUOTA_FERMA)).fiocchi).toBe(quanteParticelle(neve(2), 1400, 900, QUOTA_FERMA));
  });

  it('dipendono solo dal tempo: lo stesso istante dà le stesse particelle, un altro istante no', () => {
    for (const stato of [pioggia(2, 200, 7), neve(2)]) {
      const a = particelle(stato, 1000, 700, 123456);
      const b = particelle(stato, 1000, 700, 123456);
      expect([...a.gocce[0], ...a.gocce[1], ...a.fiocchi[2]]).toEqual([...b.gocce[0], ...b.gocce[1], ...b.fiocchi[2]]);
      const c = particelle(stato, 1000, 700, 123756);
      expect([...a.gocce[1], ...a.fiocchi[0]]).not.toEqual([...c.gocce[1], ...c.fiocchi[0]]);
    }
  });

  it('la neve scende piano, la pioggia in fretta', () => {
    const discesa = (stato: StatoMeteo): number => {
      // Quanto scende in 20 ms la particella 0 (se nel frattempo non ricomincia dall'alto).
      const a = particelle(stato, 1000, 700, 1000);
      const b = particelle(stato, 1000, 700, 1020);
      const ya = stato.precipitazione === 'pioggia' ? a.gocce[1][3] : [...a.fiocchi].find((f) => f.length > 0)![1];
      const yb = stato.precipitazione === 'pioggia' ? b.gocce[1][3] : [...b.fiocchi].find((f) => f.length > 0)![1];
      return yb - ya;
    };
    expect(discesa(pioggia(2))).toBeGreaterThan(10);
    expect(discesa(neve(2))).toBeGreaterThan(0);
    expect(discesa(neve(2))).toBeLessThan(3);
  });

  it('con il vento di traverso restano sullo schermo: la fittezza non cambia con il vento', () => {
    // Telefono in piedi e vento forte da nord-ovest, che spinge tutto di lato: prima, così, sullo
    // schermo restava meno della metà delle gocce e dei fiocchi.
    const larghezza = 390;
    const altezza = 844;
    const istanti = 200;
    const misura = (stato: StatoMeteo) => {
      let dentro = 0;
      let lontane = 0;
      // Le x a metà altezza, in dieci colonne: una fascia più fitta di un'altra si vedrebbe.
      const colonne = new Array<number>(10).fill(0);
      for (let k = 0; k < istanti; k++) {
        const p = particelle(stato, larghezza, altezza, 1000 + k * 31337);
        const punti: [number, number][] = [];
        for (const g of p.gocce) for (let j = 0; j + 3 < g.length; j += 4) punti.push([g[j + 2], g[j + 3]]);
        for (const f of p.fiocchi) for (let j = 0; j + 1 < f.length; j += 2) punti.push([f[j], f[j + 1]]);
        for (const [x, y] of punti) {
          if (x < -40 || x > larghezza + 40) lontane++;
          if (x < 0 || x >= larghezza || y < 0 || y > altezza) continue;
          dentro++;
          if (y >= 300 && y < 600) colonne[Math.floor((x / larghezza) * 10)]++;
        }
      }
      return { dentro: dentro / istanti, lontane, colonne };
    };
    const coppie: [StatoMeteo, StatoMeteo][] = [
      [pioggia(2), pioggia(2, 315, 12)],
      [neve(2), { ...neve(2), ventoDa: 315, ventoMs: 12 }],
      [pioggia(3), pioggia(3, 0, 6)],
    ];
    for (const [calmo, ventoso] of coppie) {
      const n = quanteParticelle(calmo, larghezza, altezza);
      expect(quanteParticelle(ventoso, larghezza, altezza)).toBe(n);
      const senza = misura(calmo);
      const con = misura(ventoso);
      expect(senza.dentro).toBeGreaterThan(0.9 * n);
      expect(con.dentro).toBeGreaterThan(0.85 * n);
      expect(con.dentro).toBeGreaterThan(0.9 * senza.dentro);
      // Chi esce da un lato rientra dall'altro, appena fuori vista.
      expect(con.lontane).toBe(0);
      expect(Math.max(...con.colonne) / Math.min(...con.colonne)).toBeLessThan(1.3);
    }
  });
});

describe('meteo sulla mappa: ombre delle nuvole', () => {
  const visibile = { minX: -800, minY: -500, maxX: 800, maxY: 500 };
  const nuvoloso: StatoMeteo = { ...sereno, cielo: 'nuvoloso', ventoMs: 5, ventoDa: 270 };

  it('solo con poche o tante nuvole, e più fitte con il cielo nuvoloso', () => {
    expect(ombreInVista(null, visibile, 1)).toEqual([]);
    expect(ombreInVista(sereno, visibile, 1)).toEqual([]);
    expect(ombreInVista({ ...sereno, cielo: 'coperto' }, visibile, 1)).toEqual([]);
    expect(ombreInVista({ ...sereno, cielo: 'nebbia' }, visibile, 1)).toEqual([]);
    const largo = { minX: -6000, minY: -4000, maxX: 6000, maxY: 4000 };
    const poche = ombreInVista({ ...nuvoloso, cielo: 'poco-nuvoloso' }, largo, 1).length;
    const tante = ombreInVista(nuvoloso, largo, 1).length;
    expect(poche).toBeGreaterThan(0);
    expect(tante).toBeGreaterThan(poche);
    // Da molto lontano spariscono.
    expect(ombreInVista(nuvoloso, largo, 0.05)).toEqual([]);
  });

  it('stanno nel riquadro visibile, ferme senza tempo e uguali allo stesso istante', () => {
    const largo = { minX: -3000, minY: -2000, maxX: 3000, maxY: 2000 };
    const elenco = ombreInVista(nuvoloso, largo, 1, 50000);
    expect(elenco.length).toBeGreaterThan(0);
    for (const o of elenco) {
      expect(o.sx + o.larghezza / 2).toBeGreaterThanOrEqual(largo.minX);
      expect(o.sx - o.larghezza / 2).toBeLessThanOrEqual(largo.maxX);
      expect(o.sy + o.larghezza / 4).toBeGreaterThanOrEqual(largo.minY);
      expect(o.sy - o.larghezza / 4).toBeLessThanOrEqual(largo.maxY);
      expect(o.alfa).toBeGreaterThan(0);
      expect(o.alfa).toBeLessThanOrEqual(1);
    }
    expect(ombreInVista(nuvoloso, largo, 1, 50000)).toEqual(elenco);
    expect(ombreInVista(nuvoloso, largo, 1)).toEqual(ombreInVista(nuvoloso, largo, 1, 0));
  });

  it('scivolano con il vento, piano', () => {
    // Vento da ovest: verso est, cioè a destra e in su sullo schermo.
    const d = derivaOmbre(nuvoloso, 10000);
    expect(d.sx).toBeGreaterThan(0);
    expect(d.sy).toBeLessThan(0);
    // In dieci secondi pochi metri: tra 20 e 90 m sul terreno.
    const metri = Math.hypot(d.sx / 0.7071, d.sy / 0.35355) / Math.SQRT2;
    expect(metri).toBeGreaterThan(20);
    expect(metri).toBeLessThan(90);
    // Da est verso ovest: a sinistra.
    expect(derivaOmbre({ ...nuvoloso, ventoDa: 90 }, 10000).sx).toBeLessThan(0);
    // La griglia intera si sposta: la stessa ombra, più avanti.
    const largo = { minX: -4000, minY: -4000, maxX: 4000, maxY: 4000 };
    const prima = ombreInVista(nuvoloso, largo, 0.5, 0);
    const dopo = ombreInVista(nuvoloso, largo, 0.5, 10000);
    const o = prima[Math.floor(prima.length / 2)];
    expect(dopo.some((p) => Math.abs(p.sx - o.sx - d.sx) < 1e-6 && Math.abs(p.sy - o.sy - d.sy) < 1e-6)).toBe(true);
  });
});
