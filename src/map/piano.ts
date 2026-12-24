// La città in 2D per «Bassano in 15 minuti»: una pianta vista dall'alto, con il nord in alto.
// Le case sono le loro impronte vere, le strade e il verde gli stessi della mappa isometrica.
// Le forme si preparano una volta, a riquadri: ogni foto disegna solo quelli in vista.
import type { TipoArea, TipoStrada } from '../types';
import type { StatoDisegno } from './disegno';
import type { Palette } from './palette';
import { isoInMetri, SCALA_PIANTA } from './proiezione';
import type { Scena } from './scena';

/** Lato dei riquadri in cui si dividono le forme, in metri. */
const LATO = 600;
/** Larghezza in metri, larghezza minima in pixel e pixel per metro da cui si disegna. */
const STRADE: Record<Exclude<TipoStrada, 'ferrovia'>, { metri: number; minimo: number; da: number }> = {
  principale: { metri: 9, minimo: 1.8, da: 0 },
  secondaria: { metri: 7, minimo: 1.2, da: 0 },
  locale: { metri: 5, minimo: 0.8, da: 0.13 },
  pedonale: { metri: 2.4, minimo: 0.7, da: 0.35 },
};
const ORDINE_STRADE = ['pedonale', 'locale', 'secondaria', 'principale'] as const;
const ORDINE_AREE: TipoArea[] = ['coltivo', 'prato', 'parco', 'bosco', 'piazza', 'acqua'];
/** Quante tinte di tetto si alternano fra le case. */
const TINTE = 4;
/** Pixel per metro da cui le case hanno contorno, ombra e tinte diverse, e da cui ci sono gli alberi. */
const DA_VICINO = 0.32;
const ALBERI_DA = 0.5;

interface Riquadro { x0: number; y0: number; x1: number; y1: number; forma: Path2D }

export class Pianta {
  private strati: Map<string, Riquadro[]> | null = null;

  constructor(private readonly scena: Scena) {}

  private prepara(): Map<string, Riquadro[]> {
    const strati = new Map<string, Map<string, Riquadro>>();
    /** Aggiunge una forma, data sul piano isometrico, al riquadro in cui cade il suo primo punto. */
    const metti = (strato: string, p: ArrayLike<number>, chiusa: boolean): void => {
      if (p.length < 4) return;
      const m = isoInMetri(p[0], p[1]);
      let suoi = strati.get(strato);
      if (!suoi) strati.set(strato, (suoi = new Map()));
      const chiave = `${Math.floor(m.x / LATO)}|${Math.floor(m.y / LATO)}`;
      let r = suoi.get(chiave);
      if (!r) suoi.set(chiave, (r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, forma: new Path2D() }));
      for (let i = 0; i + 1 < p.length; i += 2) {
        const q = isoInMetri(p[i], p[i + 1]);
        const y = -q.y;
        if (i === 0) r.forma.moveTo(q.x, y);
        else r.forma.lineTo(q.x, y);
        r.x0 = Math.min(r.x0, q.x);
        r.x1 = Math.max(r.x1, q.x);
        r.y0 = Math.min(r.y0, y);
        r.y1 = Math.max(r.y1, y);
      }
      if (chiusa) r.forma.closePath();
    };
    for (const a of this.scena.aree) metti(`area-${a.tipo}`, a.anello, true);
    for (const s of this.scena.strade) {
      metti(`strada-${s.tipo}`, s.linea, false);
      if (s.ponte && s.tipo !== 'ferrovia') metti(`ponte-${s.tipo}`, s.linea, false);
    }
    for (const e of this.scena.edifici) metti(e.tipo === 'industria' ? 'capannoni' : `case-${e.seme % TINTE}`, e.anello, true);
    const alberi = this.scena.alberi;
    for (let i = 0; i + 1 < alberi.length; i += 2) {
      // Un punto lungo quasi niente: con la penna tonda diventa la chioma.
      metti('alberi', [alberi[i], alberi[i + 1], alberi[i] + 0.01, alberi[i + 1]], false);
    }
    return (this.strati = new Map([...strati].map(([k, v]) => [k, [...v.values()]])));
  }

  disegna(ctx: CanvasRenderingContext2D, s: StatoDisegno, P: Palette): void {
    const strati = this.strati ?? this.prepara();
    const k = s.camera.zoom * SCALA_PIANTA;
    const { larghezza, altezza } = s.vista;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = P.carta;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.setTransform(s.densita, 0, 0, s.densita, 0, 0);
    ctx.translate(larghezza / 2, altezza / 2);
    ctx.scale(k, k);
    ctx.translate(-s.camera.x, s.camera.y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const mx = larghezza / 2 / k + 20;
    const my = altezza / 2 / k + 20;
    const inVista = (nome: string): Riquadro[] =>
      (strati.get(nome) ?? []).filter((r) => r.x1 > s.camera.x - mx && r.x0 < s.camera.x + mx && r.y1 > -s.camera.y - my && r.y0 < -s.camera.y + my);
    const riempi = (nome: string, colore: string): void => {
      ctx.fillStyle = colore;
      for (const r of inVista(nome)) ctx.fill(r.forma);
    };
    const traccia = (nome: string, colore: string, largo: number): void => {
      ctx.strokeStyle = colore;
      ctx.lineWidth = largo;
      for (const r of inVista(nome)) ctx.stroke(r.forma);
    };

    for (const t of ORDINE_AREE) {
      if (t === 'acqua') traccia('area-acqua', P.acquaBordo, 2 / k);
      riempi(`area-${t}`, P.aree[t]);
    }
    const largo = (t: Exclude<TipoStrada, 'ferrovia'>): number => Math.max(STRADE[t].metri, STRADE[t].minimo / k);
    const visibili = ORDINE_STRADE.filter((t) => k >= STRADE[t].da);
    // Prima tutti i bordi e poi tutti i fondi: agli incroci le strade si uniscono.
    for (const t of visibili) traccia(`strada-${t}`, P.strade[t].bordo, largo(t) + 1.6 / k);
    for (const t of visibili) traccia(`strada-${t}`, P.strade[t].riempimento, largo(t));
    traccia('strada-ferrovia', P.ferrovia, Math.max(3, 1.6 / k));
    if (k >= DA_VICINO) {
      ctx.setLineDash([5, 5]);
      traccia('strada-ferrovia', P.ferroviaTratto, 1.6);
      ctx.setLineDash([]);
    }

    const vicino = k >= DA_VICINO;
    const case_ = Array.from({ length: TINTE }, (_, i) => `case-${i}`);
    if (vicino) {
      // Un'ombra corta verso sud-est stacca le case dal terreno.
      ctx.save();
      ctx.translate(1.6, 1.6);
      for (const n of [...case_, 'capannoni']) riempi(n, P.ombra);
      ctx.restore();
    }
    case_.forEach((n, i) => riempi(n, vicino ? P.tetti[i] : P.edificiLontani));
    riempi('capannoni', P.tettoIndustria[0]);
    if (vicino) for (const n of [...case_, 'capannoni']) traccia(n, P.seppia, 0.7 / k);
    if (k >= ALBERI_DA) {
      ctx.globalAlpha = 0.85;
      traccia('alberi', P.chiome[0], 6);
      ctx.globalAlpha = 1;
    }
    // I ponti passano sopra l'acqua e sopra le strade che stanno sotto.
    for (const t of visibili) {
      ctx.lineCap = 'butt';
      traccia(`ponte-${t}`, P.ponteBordo, largo(t) + 3 / k);
      traccia(`ponte-${t}`, P.strade[t].riempimento, largo(t));
    }
    ctx.restore();
  }
}
