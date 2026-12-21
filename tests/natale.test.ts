import { describe, expect, it } from 'vitest';
import { inNatale, preparaNatale } from '../src/map/natale';
import type { Area, Edificio, Strada } from '../src/types';

describe('Natale sulla mappa', () => {
  it('dura dal 1° dicembre al 6 gennaio', () => {
    expect(inNatale(new Date(2026, 11, 1))).toBe(true);
    expect(inNatale(new Date(2026, 11, 21))).toBe(true);
    expect(inNatale(new Date(2027, 0, 6))).toBe(true);
    expect(inNatale(new Date(2027, 0, 7))).toBe(false);
    expect(inNatale(new Date(2026, 10, 30))).toBe(false);
    expect(inNatale(new Date(2026, 6, 15))).toBe(false);
  });

  it('mette casette e albero dentro la piazza, fuori dalle case, e le luminarie sulle vie', () => {
    const piazza: Area = { t: 'piazza', p: [-40, -20, 40, -20, 40, 20, -40, 20] } as Area;
    const casa: Edificio = { p: [10, -5, 20, -5, 20, 5, 10, 5] } as Edificio;
    const via: Strada = { t: 'locale', p: [60, -100, 60, 100] };
    const n = preparaNatale([piazza], [casa], [], [via]);
    expect(n.albero).not.toBeNull();
    expect(n.casette.length).toBeGreaterThan(5);
    for (const c of n.casette) {
      expect(Math.abs(c.x)).toBeLessThan(40);
      expect(Math.abs(c.y)).toBeLessThan(20);
      expect(c.x > 10 - 1 && c.x < 20 + 1 && c.y > -6 && c.y < 6).toBe(false);
    }
    expect(n.luminarie.length).toBeGreaterThan(3);
  });
});
