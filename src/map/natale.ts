// Il Natale sulla mappa: dal 1° dicembre al 6 gennaio le due piazze del centro, Libertà e
// Garibaldi, si riempiono di casette di legno dei mercatini, con il tetto rosso e le lucine,
// e in Piazza Libertà c'è un albero illuminato. È un'illustrazione, non la pianta del mercato:
// le casette stanno in file dove la piazza ha posto.

import type { Area, Edificio, Strada } from '../types';
import { caso, dentro, distanzaDalBordo, type Fontana } from './animazioni';

export interface Casetta {
  x: number;
  y: number;
  /** Direzione del lato lungo (unitaria). */
  ux: number;
  uy: number;
  /** Verso cui guarda il banco: il centro della piazza (unitaria). */
  fx: number;
  fy: number;
  /** Mezza lunghezza e mezza profondità, in metri. */
  lunga: number;
  corta: number;
  /** Per variare il colore delle lucine e lo sfasamento del luccichio. */
  seme: number;
}

/** Un filo di luci appeso di traverso sopra una via, da una facciata all'altra (metri). */
export interface Luminaria {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  seme: number;
}

export interface Natale {
  casette: Casetta[];
  albero: { x: number; y: number } | null;
  luminarie: Luminaria[];
}

/** true dal 1° dicembre al 6 gennaio compresi. */
export function inNatale(d: Date): boolean {
  const m = d.getMonth();
  return m === 11 || (m === 0 && d.getDate() <= 6);
}

/** Le piazze del mercatino: le due più grandi entro questa distanza da Piazza Libertà (metri). */
const RAGGIO_MERCATINO = 160;
const PASSO = 4.4;
/** Distanza tra una fila di casette e la successiva: in mezzo passa la gente. */
const FILE = 9;
const LUNGA = 1.6;
const CORTA = 1.15;
/** Quanto le file stanno dentro dal bordo della piazza (metri, al centro della casetta). */
const RIENTRO = 3.5;

function superficie(p: number[]): number {
  let d = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) d += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(d) / 2;
}

function centro(p: number[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let i = 0; i < p.length; i += 2) {
    x += p[i];
    y += p[i + 1];
  }
  return { x: (x * 2) / p.length, y: (y * 2) / p.length };
}

export function preparaNatale(aree: Area[], edifici: Edificio[], fontane: Fontana[], strade: Strada[] = []): Natale {
  const piazze = aree
    .filter((a) => a.t === 'piazza' && Array.isArray(a.p) && a.p.length >= 6)
    .map((a) => ({ p: a.p as number[], c: centro(a.p as number[]), s: superficie(a.p as number[]) }))
    .filter((q) => Math.hypot(q.c.x, q.c.y) < RAGGIO_MERCATINO)
    .sort((a, b) => b.s - a.s)
    .slice(0, 2);
  const casette: Casetta[] = [];
  let albero: { x: number; y: number } | null = null;

  piazze.forEach((q, n) => {
    const { p } = q;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      minX = Math.min(minX, p[i]);
      maxX = Math.max(maxX, p[i]);
      minY = Math.min(minY, p[i + 1]);
      maxY = Math.max(maxY, p[i + 1]);
    }
    const case_ = edifici.filter((e) => {
      for (let i = 0; i < e.p.length; i += 2) {
        if (e.p[i] >= minX - 4 && e.p[i] <= maxX + 4 && e.p[i + 1] >= minY - 4 && e.p[i + 1] <= maxY + 4) return true;
      }
      return false;
    });
    // Un punto è libero se sta nella piazza, lontano dalle case e dalle fontane.
    const libero = (x: number, y: number, margine: number): boolean =>
      dentro(x, y, p) &&
      distanzaDalBordo(x, y, p) >= margine &&
      fontane.every((f) => Math.hypot(f.x - x, f.y - y) > f.raggio + 3) &&
      case_.every((e) => !dentro(x, y, e.p) && distanzaDalBordo(x, y, e.p) >= 1.2) &&
      // Come per le figurine: niente subito davanti a una facciata (verso nord-est c'è una casa).
      case_.every((e) => [1.5, 3, 4.5].every((d) => !dentro(x + d * 0.7071, y + d * 0.7071, e.p)));

    // L'albero nella piazza più grande: il punto più lontano dai bordi, cercato su una griglia.
    if (n === 0) {
      let meglio = 0;
      for (let x = minX; x <= maxX; x += 2) {
        for (let y = minY; y <= maxY; y += 2) {
          if (!libero(x, y, 4)) continue;
          const d = distanzaDalBordo(x, y, p);
          if (d > meglio) {
            meglio = d;
            albero = { x, y };
          }
        }
      }
    }

    // Le casette in file parallele al lato più lungo della piazza, con i corridoi in mezzo. Il
    // banco guarda verso chi osserva la mappa (sud-ovest), così si vede la luce dentro.
    let ux = 1;
    let uy = 0;
    let lungo = 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const l = Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]);
      if (l > lungo) {
        lungo = l;
        ux = (p[i] - p[j]) / l;
        uy = (p[i + 1] - p[j + 1]) / l;
      }
    }
    let nx = -uy;
    let ny = ux;
    if (nx + ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    let minU = Infinity;
    let maxU = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      const a = p[i] * ux + p[i + 1] * uy;
      const b = p[i] * nx + p[i + 1] * ny;
      minU = Math.min(minU, a);
      maxU = Math.max(maxU, a);
      minN = Math.min(minN, b);
      maxN = Math.max(maxN, b);
    }
    let fila = 0;
    for (let b = minN + RIENTRO; b <= maxN - RIENTRO; b += FILE, fila++) {
      // Ogni fila sfalsata di mezzo passo, perché le file non sembrino una griglia.
      for (let a = minU + RIENTRO + (fila % 2) * (PASSO / 2); a <= maxU - RIENTRO; a += PASSO) {
        const x = ux * a + nx * b;
        const y = uy * a + ny * b;
        const angoli = [
          [x + ux * LUNGA + nx * CORTA, y + uy * LUNGA + ny * CORTA],
          [x - ux * LUNGA + nx * CORTA, y - uy * LUNGA + ny * CORTA],
          [x + ux * LUNGA - nx * CORTA, y + uy * LUNGA - ny * CORTA],
          [x - ux * LUNGA - nx * CORTA, y - uy * LUNGA - ny * CORTA],
        ];
        if (!libero(x, y, 2.2) || !angoli.every(([cx, cy]) => libero(cx, cy, 1.2))) continue;
        if (albero && Math.hypot(albero.x - x, albero.y - y) < 6.5) continue;
        casette.push({ x, y, ux, uy, fx: nx, fy: ny, lunga: LUNGA, corta: CORTA, seme: Math.floor(caso(n + 41, Math.round(a * 31 + b * 17)) * 1e6) });
      }
    }
  });
  return { casette, albero, luminarie: luminarie(strade, piazze.map((q) => q.p)) };
}

/** Le vie del centro con le luminarie: entro questa distanza da Piazza Libertà (metri). */
const RAGGIO_LUMINARIE = 300;
/** Un filo ogni tanti metri di via. */
const PASSO_LUMINARIE = 18;
const MEZZA_VIA: Partial<Record<Strada['t'], number>> = { pedonale: 3.2, locale: 3.6, secondaria: 4.6 };

/** I fili di luci di traverso sulle vie del centro, fuori dalle piazze del mercatino. */
function luminarie(strade: Strada[], piazze: number[][]): Luminaria[] {
  const fili: Luminaria[] = [];
  strade.forEach((s, n) => {
    const mezza = MEZZA_VIA[s.t];
    if (!mezza || s.ponte || !Array.isArray(s.p) || s.p.length < 4) return;
    let resto = PASSO_LUMINARIE / 2;
    for (let k = 0; k + 3 < s.p.length; k += 2) {
      const ax = s.p[k];
      const ay = s.p[k + 1];
      const bx = s.p[k + 2];
      const by = s.p[k + 3];
      const l = Math.hypot(bx - ax, by - ay);
      if (l === 0) continue;
      const ux = (bx - ax) / l;
      const uy = (by - ay) / l;
      for (let t = resto; t < l; t += PASSO_LUMINARIE) {
        const x = ax + ux * t;
        const y = ay + uy * t;
        resto = t + PASSO_LUMINARIE - l;
        if (Math.hypot(x, y) > RAGGIO_LUMINARIE) continue;
        if (piazze.some((p) => dentro(x, y, p))) continue;
        if (fili.some((f) => Math.hypot((f.ax + f.bx) / 2 - x, (f.ay + f.by) / 2 - y) < 10)) continue;
        fili.push({ ax: x - uy * mezza, ay: y + ux * mezza, bx: x + uy * mezza, by: y - ux * mezza, seme: Math.floor(caso(n + 7, k) * 1e6) });
      }
      if (resto < 0) resto = 0;
    }
  });
  return fili;
}

/** true se il tratto da a a b passa a meno di `margine` metri da una casetta o dall'albero. */
export function attraversaMercatino(n: Natale, ax: number, ay: number, bx: number, by: number, margine = 1): boolean {
  const vicino = (x: number, y: number, r: number): boolean => {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    return Math.hypot(ax + dx * t - x, ay + dy * t - y) < r;
  };
  if (n.albero && vicino(n.albero.x, n.albero.y, 3.5 + margine)) return true;
  return n.casette.some((c) => vicino(c.x, c.y, Math.hypot(c.lunga, c.corta) + margine));
}
