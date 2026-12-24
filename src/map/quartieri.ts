// «Bassano in 15 minuti» sulla mappa. Tre momenti:
// - tutta la città: ogni quartiere è un blocco di esagoni in rilievo, con un suo colore; più è
//   alto, più servizi si raggiungono a piedi;
// - un quartiere scelto: gli altri si abbassano a contorni, lui diventa una tessera con la città
//   disegnata sopra e i suoi servizi;
// - da un punto: l'area che si raggiunge si riempie, le strade crescono e i servizi compaiono.
import type { Metri } from '../types';
import { subito } from '../passi';
import { ICONE_SERVIZI } from '../quindici/icone';
import type { IdServizio } from '../quindici/rete';
import type { AreaQuindici, StatoDisegno, TasselliCitta } from './disegno';
import type { Palette } from './palette';
import type { Plastico } from './plastico';
import { postoFoto } from './foto';
import { inPianta, ISO_Z, metriInIso, metriInSchermo, type Camera, type Vista } from './proiezione';

/** Quanto dura l'onda dei quartieri che salgono, dal centro ai bordi, in millisecondi. */
const DURATA_ENTRATA = 1200;
const SALITA = 700;
const DURATA_STRADE = 1500;
/** Fin dove arrivano le strade che crescono: poco più di 15 minuti a piedi, in metri. */
const RAGGIO_STRADE = 1500;
/** Altezza dei blocchi, in metri: una base uguale per tutti e il resto secondo i servizi. */
const BASE_BLOCCO = 40;
const ALTEZZA_SERVIZI = 620;
/** Lo spessore della tessera del quartiere scelto, sotto il piano della città. */
const SPESSORE_TESSERA = 75;
/** Quanto si riempie attorno alle strade raggiunte, in metri. */
const ALONE = 55;
const VERDE = '#0f6b58';
const CARATTERE = '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * Da questo zoom in su i blocchi lasciano il posto alla città vera, a terra, con una tinta per
 * quartiere: chi si avvicina deve ritrovare la sua strada e la sua casa. Tornando indietro il
 * plastico riappare un poco dopo, perché sul confine non si vada avanti e indietro.
 */
const ZOOM_VERO = 0.3;
const ZOOM_PLASTICO = 0.25;

/** Di quanto si alza il quartiere sotto il cursore, in metri. */
const ALZATA_CURSORE = 110;

type P = { px: number; py: number };
/** Un ritaglio della foto e il suo posto lì dentro, in pixel CSS. */
interface Pezzo { tela: HTMLCanvasElement; x: number; y: number; l: number; h: number }
interface Gruppo { sopra: number; sotto: number; velo: number }
interface Prisma {
  e: TasselliCitta['esagoni'][number];
  g: number;
  sopra: P[];
  sotto: P[];
  terra: number;
  alto: number;
  pe: number;
}

const VERTICI = Array.from({ length: 6 }, (_, i) => ({ x: Math.cos((Math.PI / 3) * i), y: Math.sin((Math.PI / 3) * i) }));

/** Schiarisce (quanto > 0) o scurisce (quanto < 0) un colore esadecimale. */
function tono(hex: string, quanto: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number): number => Math.round(quanto >= 0 ? c + (255 - c) * quanto : c * (1 + quanto));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

/** Quanti pixel sullo schermo fa una quota in metri. */
const quotaInPixel = (metri: number, zoom: number): number => -metriInIso(0, 0, metri).sy * zoom;

/** Senza `chiudi` per le forme solo riempite, che si chiudono da sé: con tanti esagoni costa molto meno. */
function traccia(ctx: CanvasRenderingContext2D | Path2D, punti: P[], chiudi = true): void {
  punti.forEach((q, i) => (i === 0 ? ctx.moveTo(q.px, q.py) : ctx.lineTo(q.px, q.py)));
  if (chiudi) ctx.closePath();
}

function dentroForma(x: number, y: number, p: P[]): boolean {
  let d = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i].py > y !== p[j].py > y && x < ((p[j].px - p[i].px) * (y - p[i].py)) / (p[j].py - p[i].py) + p[i].px) d = !d;
  }
  return d;
}

export class DisegnoQuindici {
  /** Vero finché qualcosa si muove: chi disegna chiede un altro fotogramma. */
  inMoto = false;
  private tela: HTMLCanvasElement | null = null;
  private citta = false;
  private inizioCitta = 0;
  private inizioNomi = 0;
  private lavora = false;
  private partenza: Metri | null = null;
  private inizioStrade = 0;
  private anima = false;
  private gruppi = new Map<number, Gruppo>();
  private prismi: Prisma[] = [];
  private icone = new Map<IdServizio, Path2D>();
  /** Da dove è stata fatta l'ultima foto: lì valgono le posizioni di `prismi`. */
  private ripresa: { camera: Camera; vista: Vista; tela: HTMLCanvasElement } | null = null;
  /** I quartieri che si stanno alzando o abbassando sotto il cursore: quanto (0-1) e il loro pezzo di foto. */
  private alzati = new Map<number, { h: number; pezzo: Pezzo | null }>();
  private ultimaAlzata = 0;
  /** Dove stanno sullo schermo le icone dei servizi disegnate per ultime. */
  private posti: { x: number; y: number; mezzo: number; indici: number[] }[] = [];
  /** I servizi aperti nella scheda: la loro icona è cerchiata. */
  aperti: ReadonlySet<number> = new Set();
  /** Da 0 a 1 mentre la foto nuova prende il posto della vecchia: icone e nomi la seguono. */
  comparsa = 1;
  /** true dall'ingresso dei blocchi finché la foto con la città non li ha coperti. */
  conBlocchi = false;
  /** true se l'ultima foto dei quartieri mostra la città vera invece del plastico. */
  vero = false;
  private notte = false;

  constructor(private readonly plastico: Plastico) {}

  /** Un tocco vale come punto di partenza (true) o come scelta del quartiere (false)? */
  daVicino(zoom: number): boolean {
    return inPianta() ? zoom >= ZOOM_VERO : this.vero;
  }

  /** A questo zoom la vista d'insieme mostra la città vera? In 2D sempre: il plastico non c'è. */
  veroA(zoom: number): boolean {
    return inPianta() || zoom >= (this.vero ? ZOOM_PLASTICO : ZOOM_VERO);
  }

  /**
   * Passando dal plastico alla città vera (o al contrario) il terreno scende o sale: di quanto
   * va spostata la camera, sull'asse verticale isometrico, perché quello che sta sotto (px, py)
   * resti lì. Da chiedere prima di fare la foto nuova.
   */
  saltoIso(px: number, py: number, camera: Camera, vista: Vista): number {
    const e = this.esagonoIn(px, py, camera, vista);
    return e ? (BASE_BLOCCO + ALTEZZA_SERVIZI * e.quanto) * ISO_Z * (this.vero ? -1 : 1) : 0;
  }

  /** L'esagono disegnato sotto un punto dello schermo: conta il blocco che si vede, non il terreno. */
  esagonoIn(px: number, py: number, camera: Camera, vista: Vista): TasselliCitta['esagoni'][number] | null {
    if (!this.ripresa) return null;
    const f = postoFoto(this.ripresa, camera, vista);
    const x = (px - f.x) / f.scala;
    const y = (py - f.y) / f.scala;
    for (let i = this.prismi.length - 1; i >= 0; i--) {
      const p = this.prismi[i];
      if (dentroForma(x, y, p.sopra)) return p.e;
      for (const k of [0, 1, 2, 3, 4, 5]) {
        const j = (k + 1) % 6;
        if (dentroForma(x, y, [p.sopra[k], p.sopra[j], p.sotto[j], p.sotto[k]])) return p.e;
      }
    }
    return null;
  }

  /** Per la foto: velo, blocchi con la città sopra, area e strade, già al loro posto finale. */
  sotto(ctx: CanvasRenderingContext2D, s: StatoDisegno, notte: boolean, P: Palette): void {
    subito(this.sottoAPassi(ctx, s, notte, P));
  }

  /** Prepara in anticipo il plastico della città, senza disegnare nulla. */
  scalda(ctx: CanvasRenderingContext2D, c: TasselliCitta, P: Palette): Generator<void, void> {
    return this.plastico.prepara(ctx, c, P);
  }

  /** Come `sotto`, un pezzo per volta: intanto sullo schermo i blocchi possono già salire. */
  *sottoAPassi(ctx: CanvasRenderingContext2D, s: StatoDisegno, notte: boolean, P: Palette): Generator<void, void> {
    const q = s.quindici ?? null;
    const c = q?.citta ?? null;
    if (!c && !q?.fasce.length) return;
    if (c && !this.citta) this.inizioCitta = this.inizioNomi = performance.now();
    this.citta = !!c;
    this.notte = notte;
    const nuova = q?.partenza ?? null;
    if (nuova && (nuova.x !== this.partenza?.x || nuova.y !== this.partenza?.y)) this.inizioStrade = performance.now();
    this.partenza = nuova;
    this.anima = false;
    this.prismi = [];
    for (const a of this.alzati.values()) a.pezzo = null;
    this.ripresa = { camera: s.camera, vista: s.vista, tela: ctx.canvas };
    if (c) yield* this.blocchi(ctx, s, c, notte, P, false);
    else if (q) this.area(ctx, s, q, notte);
  }

  /** «15 minuti» si è chiuso: la prossima volta si ricomincia dall'ingresso. */
  spegni(): void {
    this.citta = false;
    this.lavora = false;
    this.vero = false;
    this.partenza = null;
    this.ripresa = null;
    this.alzati.clear();
    this.posti = [];
    this.aperti = new Set();
    this.prismi = [];
  }

  /** Le animazioni partono adesso: si chiama quando la foto è pronta, che può volerci un poco. */
  via(citta: boolean, strade: boolean): void {
    this.conBlocchi = citta;
    if (citta) {
      this.citta = true;
      this.inizioCitta = this.inizioNomi = performance.now();
    }
    if (strade) this.inizioStrade = performance.now();
  }

  /** La foto dei quartieri è in lavorazione (true) o finita (false): i nomi l'aspettano. */
  inLavoro(si: boolean): void {
    this.lavora = si;
    if (!si) this.inizioNomi = Math.max(this.inizioCitta, performance.now() - DURATA_ENTRATA + 250);
  }

  /** true finché i blocchi stanno salendo. */
  get entra(): boolean {
    return this.citta && performance.now() - this.inizioCitta < DURATA_ENTRATA;
  }

  onda(ctx: CanvasRenderingContext2D, s: StatoDisegno, notte: boolean, P: Palette): void {
    const c = s.quindici?.citta;
    if (!c) return;
    const prismi = this.prismi;
    this.anima = true;
    subito(this.blocchi(ctx, s, c, notte, P, true));
    this.prismi = prismi;
  }

  /** Di quanto è cresciuto, in metri, il cerchio che scopre le strade raggiunte; null se è fermo. */
  raggioStrade(s: StatoDisegno): number | null {
    this.anima = s.tempo !== undefined;
    const k = this.crescita();
    return s.quindici?.partenza && k < 1 ? k * RAGGIO_STRADE : null;
  }

  /** Sopra la foto, a ogni fotogramma: servizi, partenza e nomi dei quartieri. */
  sopra(ctx: CanvasRenderingContext2D, s: StatoDisegno): void {
    const q = s.quindici;
    if (!q) return;
    this.anima = s.tempo !== undefined;
    this.inMoto = false;
    // Con un quartiere scelto i nomi degli altri stanno sotto le icone, non sopra.
    const scelto = q.citta != null && (q.citta.scelto ?? null) !== null;
    this.posti = [];
    if (q.citta && !scelto) this.alza(ctx, s);
    else this.alzati.clear();
    if (q.citta && scelto) this.nomi(ctx, s, q.citta);
    this.servizi(ctx, s, q);
    if (q.partenza) this.puntoPartenza(ctx, s, q.partenza);
    if (q.citta && !scelto) this.nomi(ctx, s, q.citta);
  }

  /**
   * Il quartiere sotto il cursore si alza un poco, e quando il cursore se ne va torna giù. È il suo
   * pezzo di foto spostato in su: sotto restano i fianchi della foto, che così sembrano allungarsi.
   */
  private alza(ctx: CanvasRenderingContext2D, s: StatoDisegno): void {
    if (!this.ripresa || this.comparsa < 1 || this.vero) return;
    const sopra = s.quartiereSopra ?? -1;
    if (sopra >= 0 && !this.alzati.has(sopra)) this.alzati.set(sopra, { h: 0, pezzo: null });
    if (this.alzati.size === 0) return;
    const ora = performance.now();
    const passo = this.anima ? 1 - Math.exp(-Math.min(50, ora - this.ultimaAlzata) / 80) : 1;
    this.ultimaAlzata = ora;
    const f = postoFoto(this.ripresa, s.camera, s.vista);
    ctx.save();
    for (const [g, a] of this.alzati) {
      const voluto = g === sopra ? 1 : 0;
      a.h += (voluto - a.h) * passo;
      if (Math.abs(voluto - a.h) < 0.02) a.h = voluto;
      else this.inMoto = true;
      if (a.h === 0) {
        if (voluto === 0) this.alzati.delete(g);
        continue;
      }
      a.pezzo ??= this.ritaglia(g);
      if (!a.pezzo) continue;
      const { tela, x, y, l, h } = a.pezzo;
      const su = quotaInPixel(ALZATA_CURSORE * a.h, s.camera.zoom);
      const dove = [f.x + x * f.scala, f.y + y * f.scala - su, l * f.scala, h * f.scala] as const;
      ctx.drawImage(tela, ...dove);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.1 * a.h;
      ctx.drawImage(tela, ...dove);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /** La parte che si vede di un quartiere, ritagliata dalla foto. */
  private ritaglia(g: number): Pezzo | null {
    const r = this.ripresa;
    if (!r) return null;
    const suoi = this.prismi.filter((p) => p.g === g);
    if (suoi.length === 0) return null;
    const punti = suoi.flatMap((p) => [...p.sopra, ...p.sotto]);
    const x = Math.max(0, Math.floor(Math.min(...punti.map((q) => q.px)) - 1));
    const y = Math.max(0, Math.floor(Math.min(...punti.map((q) => q.py)) - 1));
    const l = Math.min(r.vista.larghezza, Math.ceil(Math.max(...punti.map((q) => q.px)) + 1)) - x;
    const h = Math.min(r.vista.altezza, Math.ceil(Math.max(...punti.map((q) => q.py)) + 1)) - y;
    if (l < 2 || h < 2) return null;
    const k = r.tela.width / r.vista.larghezza;
    const tela = document.createElement('canvas');
    tela.width = Math.round(l * k);
    tela.height = Math.round(h * k);
    const v = tela.getContext('2d');
    if (!v) return null;
    v.setTransform(k, 0, 0, k, -x * k, -y * k);
    // Dal fondo verso chi guarda: i blocchi degli altri cancellano quello che coprono.
    for (const p of this.prismi) {
      const forma = new Path2D();
      traccia(forma, p.sopra);
      const my = (p.sopra[0].py + p.sopra[3].py) / 2;
      for (const i of p.e.bordi) {
        const j = (i + 1) % 6;
        if ((p.sopra[i].py + p.sopra[j].py) / 2 > my) traccia(forma, [p.sopra[i], p.sopra[j], p.sotto[j], p.sotto[i]]);
      }
      v.globalCompositeOperation = p.g === g ? 'source-over' : 'destination-out';
      v.fill(forma, 'nonzero');
      if (p.g === g) v.stroke(forma);
    }
    v.globalCompositeOperation = 'source-in';
    v.setTransform(1, 0, 0, 1, 0, 0);
    v.drawImage(r.tela, -Math.round(x * k), -Math.round(y * k));
    return { tela, x, y, l, h };
  }

  /** I servizi sotto un punto dello schermo (indici in `DatiServizi.servizi`), oppure null. */
  serviziIn(x: number, y: number, agio: number): number[] | null {
    let meglio: number[] | null = null;
    let d = Infinity;
    for (const k of this.posti) {
      const fuori = Math.max(Math.abs(k.x - x), Math.abs(k.y - y)) - k.mezzo;
      const v = Math.hypot(k.x - x, k.y - y);
      if (fuori <= agio && v < d) {
        d = v;
        meglio = k.indici;
      }
    }
    return meglio;
  }

  /** Una tela a parte, grande come la mappa e già pulita. */
  private foglio(ctx: CanvasRenderingContext2D): CanvasRenderingContext2D | null {
    const t = (this.tela ??= document.createElement('canvas'));
    if (t.width !== ctx.canvas.width || t.height !== ctx.canvas.height) {
      t.width = ctx.canvas.width;
      t.height = ctx.canvas.height;
    }
    const v = t.getContext('2d');
    if (!v) return null;
    v.setTransform(1, 0, 0, 1, 0, 0);
    v.globalCompositeOperation = 'source-over';
    v.globalAlpha = 1;
    v.clearRect(0, 0, t.width, t.height);
    v.setTransform(ctx.getTransform());
    v.lineCap = 'round';
    v.lineJoin = 'round';
    return v;
  }

  private posa(ctx: CanvasRenderingContext2D): void {
    if (!this.tela) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.tela, 0, 0);
    ctx.restore();
  }

  // --- tutta la città ------------------------------------------------------------

  private *blocchi(ctx: CanvasRenderingContext2D, s: StatoDisegno, c: TasselliCitta, notte: boolean, P: Palette, leggero: boolean): Generator<void, void> {
    if (c.esagoni.length === 0) return;
    const piatta = inPianta();
    if (!piatta && !leggero) yield* this.plastico.prepara(ctx, c, P);
    const scelto = c.scelto ?? null;
    if (!leggero) this.vero = scelto === null && this.veroA(s.camera.zoom);
    const vero = this.vero;
    // Le altezze: intere nella vista d'insieme, a terra se ne è scelto uno.
    const visti = new Set<number>();
    this.gruppi.clear();
    for (const e of c.esagoni) {
      const g = e.gruppo;
      if (visti.has(g)) continue;
      visti.add(g);
      this.gruppi.set(
        g,
        scelto === null
          ? { sopra: vero ? 0 : BASE_BLOCCO + ALTEZZA_SERVIZI * e.quanto, sotto: 0, velo: vero ? 1 : 0 }
          : { sopra: 0, sotto: g === scelto ? -SPESSORE_TESSERA : 0, velo: 1 },
      );
    }
    const cx = c.esagoni.reduce((t, e) => t + e.x, 0) / c.esagoni.length;
    const cy = c.esagoni.reduce((t, e) => t + e.y, 0) / c.esagoni.length;
    const raggio = c.esagoni.reduce((t, e) => Math.max(t, Math.hypot(e.x - cx, e.y - cy)), 1);
    const passato = performance.now() - this.inizioCitta;
    const r = c.lato * 1.006;
    const margine = c.lato * s.camera.zoom * 2 + 120;
    this.prismi = c.esagoni
      .map((e): Prisma => {
        const g = e.gruppo;
        const q = this.gruppi.get(g) as Gruppo;
        const ritardo = (Math.hypot(e.x - cx, e.y - cy) / raggio) * (DURATA_ENTRATA - SALITA);
        const t = this.anima ? Math.min(1, Math.max(0, (passato - ritardo) / SALITA)) : 1;
        const pe = 1 - Math.pow(1 - t, 3);
        const alto = q.sotto + (q.sopra - q.sotto) * pe;
        const punti = (z: number): P[] => VERTICI.map((v) => metriInSchermo(e.x + v.x * r, e.y + v.y * r, z, s.camera, s.vista));
        return { e, g, sopra: punti(alto), sotto: punti(q.sotto), terra: metriInSchermo(e.x, e.y, 0, s.camera, s.vista).py, alto, pe };
      })
      .filter((p) => p.sopra[0].px > -margine && p.sopra[0].px < s.vista.larghezza + margine && p.sotto[0].py > -margine && p.sopra[0].py < s.vista.altezza + margine)
      .sort((a, b) => a.terra - b.terra);
    const prismi = this.prismi;
    const veloDi = (g: number): number => this.gruppi.get(g)?.velo ?? 0;
    const entrata = this.anima ? Math.min(1, passato / 350) : 1;

    // 1. La città attorno si schiarisce; dentro il quartiere scelto resta intera.
    if (!leggero && !vero) {
      const v = this.foglio(ctx);
      if (!v) return;
      // Attorno al quartiere scelto le strade vicine devono restare riconoscibili.
      v.globalAlpha = (scelto !== null ? 0.45 : notte ? 0.62 : 0.72) * entrata;
      v.fillStyle = notte ? '#101728' : '#f7f3ea';
      v.fillRect(0, 0, s.vista.larghezza, s.vista.altezza);
      v.globalAlpha = 1;
      if (scelto !== null) {
        const buco = new Path2D();
        for (const p of prismi) if (p.g === scelto) traccia(buco, p.sopra, false);
        v.globalCompositeOperation = 'destination-out';
        v.globalAlpha = veloDi(scelto);
        v.fill(buco, 'nonzero');
      }
      this.posa(ctx);
    }

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // 2. L'ombra a terra, in tre passate sempre più larghe: morbida senza filtri.
    const z = s.camera.zoom;
    for (const k of vero || piatta ? [] : [1, 2, 3]) {
      const ombra = new Path2D();
      for (const p of prismi) {
        if (scelto !== null && p.g !== scelto) continue;
        traccia(ombra, p.sotto.map((q) => ({ px: q.px + k * z * 34 * p.pe, py: q.py + k * z * 22 * p.pe })), false);
      }
      ctx.fillStyle = notte ? 'rgba(0, 0, 0, 0.16)' : 'rgba(52, 40, 30, 0.075)';
      ctx.fill(ombra, 'nonzero');
    }

    // 3. I blocchi, dal fondo verso chi guarda: fianchi pieni e piano pieno.
    let fatti = 0;
    for (const p of prismi) {
      if (!leggero && ++fatti % 6 === 0) yield;
      if (p.pe <= 0.01) continue;
      const { e, sopra, sotto } = p;
      const velo = veloDi(p.g);
      const suo = p.g === scelto;
      const forza = suo ? 1 : 1 - velo;
      if (forza > 0.01) {
        ctx.globalAlpha = forza;
        const mx = (sopra[0].px + sopra[3].px) / 2;
        const my = (sopra[0].py + sopra[3].py) / 2;
        for (const i of e.bordi) {
          const k = (i + 1) % 6;
          if ((sopra[i].py + sopra[k].py) / 2 <= my) continue;
          // La luce viene da sinistra: tre toni netti, come un plastico.
          const lato = ((sopra[i].px + sopra[k].px) / 2 - mx) / Math.max(1, Math.abs(sopra[0].px - sopra[3].px));
          const colore = tono(e.colore, lato > 0.12 ? -0.42 : lato < -0.12 ? -0.2 : -0.31);
          ctx.fillStyle = colore;
          ctx.strokeStyle = colore;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          traccia(ctx, [sopra[i], sopra[k], sotto[k], sotto[i]]);
          ctx.fill();
          ctx.stroke();
        }
      }
      const piano = suo ? 1 - velo : forza;
      if (piano > 0.01) {
        ctx.globalAlpha = piano;
        // Il prato del plastico ha la tinta del quartiere, chiara: sopra ci stanno il verde vero,
        // le strade e la Brenta.
        ctx.fillStyle = tono(e.colore, notte ? -0.52 : 0.5);
        ctx.beginPath();
        traccia(ctx, sopra);
        ctx.fill();
        const suolo = leggero ? null : this.plastico.suolo(s, p.alto);
        if (suolo) {
          ctx.fillStyle = suolo;
          ctx.fill();
        }
        ctx.strokeStyle = notte ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (const i of e.bordi) {
          const k = (i + 1) % 6;
          ctx.moveTo(sopra[i].px, sopra[i].py);
          ctx.lineTo(sopra[k].px, sopra[k].py);
        }
        ctx.stroke();
        if (!leggero) this.plastico.sopraEsagono(ctx, s, e, p.alto, P);
      }
    }
    ctx.globalAlpha = 1;
    const alti = vero ? 0 : scelto === null ? 1 : 1 - veloDi(scelto);
    if (alti > 0.01 && !leggero) {
      this.plastico.simboli(ctx, s, (x, y) => {
        let vicino: Prisma | null = null;
        let d = c.lato;
        for (const p of prismi) {
          const v = Math.hypot(p.e.x - x, p.e.y - y);
          if (v < d) [d, vicino] = [v, p];
        }
        return vicino && (vicino as Prisma).pe > 0.95 ? (vicino as Prisma).alto : null;
      }, alti);
    }

    if (vero) this.plastico.riquadri.length = 0;
    // 4. Con la città vera, o un quartiere scelto: una tinta leggera e il contorno di tutti, lui per ultimo.
    if (scelto !== null || vero) {
      // Più ci si avvicina, più i colori tornano quelli della mappa di sempre.
      const tinta0 = 0.18 - 0.12 * Math.min(1, Math.max(0, Math.log(s.camera.zoom / ZOOM_VERO) / Math.log(4)));
      // In 2D i blocchi alti non ci sono: da lontano chi ha più servizi ha il colore più pieno.
      const vicino = Math.min(1, Math.max(0, Math.log(s.camera.zoom / 0.12) / Math.log(8)));
      const tintaPiatta = (quanto: number): number => (0.14 + 0.5 * quanto) * (1 - vicino) + 0.07 * vicino;
      const ordine = [...visti].sort((a, b) => Number(a === scelto) - Number(b === scelto));
      for (const g of ordine) {
        const suoi = prismi.filter((p) => p.g === g);
        if (!suoi.length) continue;
        const velo = veloDi(g);
        const tinta = new Path2D();
        const contorno = new Path2D();
        for (const p of suoi) {
          traccia(tinta, p.sopra, false);
          for (const i of p.e.bordi) {
            const k = (i + 1) % 6;
            contorno.moveTo(p.sopra[i].px, p.sopra[i].py);
            contorno.lineTo(p.sopra[k].px, p.sopra[k].py);
          }
        }
        ctx.fillStyle = suoi[0].e.colore;
        ctx.globalAlpha = (g === scelto ? 0.1 : vero ? (piatta ? tintaPiatta(suoi[0].e.quanto) : tinta0) : 0.2) * velo;
        ctx.fill(tinta, 'nonzero');
        ctx.globalAlpha = velo;
        if (g === scelto || vero) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = vero ? 4.5 : 5.5;
          ctx.stroke(contorno);
        }
        ctx.strokeStyle = tono(suoi[0].e.colore, -0.15);
        ctx.lineWidth = g === scelto ? 3 : vero ? 2.2 : 1.6;
        ctx.stroke(contorno);
        // Da vicino bastano le case della mappa di sempre, che si riconoscono; da lontano si alzano.
        if (g === scelto && s.camera.zoom < ZOOM_VERO && !piatta) this.plastico.quartiere(ctx, s, g, P, velo);
      }
    }
    ctx.restore();
  }

  /** I cartellini bianchi: il nome e, in grassetto, la media. Se si toccano, uno si sposta. */
  private nomi(ctx: CanvasRenderingContext2D, s: StatoDisegno, c: TasselliCitta): void {
    if (this.lavora) {
      this.inMoto = true;
      return;
    }
    const passato = performance.now() - this.inizioNomi;
    const comparsa = this.anima ? Math.min(1, Math.max(0, (passato - DURATA_ENTRATA + 250) / 250)) : 1;
    if (this.anima && comparsa < 1) this.inMoto = true;
    if (comparsa <= 0) return;
    const scelto = c.scelto ?? null;
    const sopraCursore = s.quartiereSopra ?? -1;
    const stretto = s.vista.larghezza < 720;
    // Da lontano i cartellini sono piccoli, e su telefono c'è solo il nome: sotto si deve vedere
    // la città. I numeri stanno nell'elenco e tornano avvicinandosi.
    const lontano = s.camera.zoom < 0.2;
    const soloNome = stretto && s.camera.zoom < 0.12;
    const m = soloNome ? 9 : lontano ? 10.5 : 12;
    const alto = m * (lontano ? 1.6 : 1.9);
    const occupati: { x: number; y: number; l: number; a: number }[] = [];
    if (scelto === null && this.ripresa) {
      const f = postoFoto(this.ripresa, s.camera, s.vista);
      for (const r of this.plastico.riquadri) occupati.push({ x: f.x + r.x * f.scala, y: f.y + r.y * f.scala, l: r.l * f.scala, a: r.a * f.scala });
    }
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const peso = (g?: number): number => (g === scelto ? 2 : g === sopraCursore ? 1 : 0);
    // A parità, prima i quartieri con più servizi: stanno in centro, dove i nomi si affollano.
    const altezza = (g: number): number => c.esagoni.find((e) => e.gruppo === g)?.quanto ?? 0;
    const elenco = [...c.nomi].sort((a, b) => peso(b.gruppo) - peso(a.gruppo) || altezza(b.gruppo) - altezza(a.gruppo));
    const pronti: (() => void)[] = [];
    for (const n of elenco) {
      const z = (this.gruppi.get(n.gruppo)?.sopra ?? 0) + ALZATA_CURSORE * (this.alzati.get(n.gruppo)?.h ?? 0);
      const p = this.postoNome(n, z, s);
      if (p.px < -90 || p.px > s.vista.larghezza + 90 || p.py < -20 || p.py > s.vista.altezza + 20) continue;
      // Il nome del quartiere scelto è già nella scheda: sulla tessera lascia posto ai servizi.
      if (n.gruppo === scelto) continue;
      const acceso = n.gruppo === sopraCursore;
      const media = scelto === null && !soloNome ? n.etichetta : '';
      ctx.font = `800 ${m}px ${CARATTERE}`;
      const lMedia = media ? ctx.measureText(media).width : 0;
      ctx.font = `600 ${m}px ${CARATTERE}`;
      const lNome = ctx.measureText(n.nome).width;
      // Il posto libero più vicino al centro del quartiere. Troppo lontano il nome sembrerebbe di
      // un altro: allora resta solo il numero, e se non ci sta nemmeno quello, niente.
      const cerca = (l: number, giri: number): { x: number; y: number } | null => {
        let meglio = Infinity;
        let esito: { x: number; y: number } | null = null;
        for (let dy = -giri; dy <= giri; dy += 0.2) {
          for (let dx = -giri; dx <= giri; dx += 0.5) {
            // Vicino al bordo dello schermo il cartellino resta dentro.
            const x = Math.min(Math.max(p.px - l / 2, 6), s.vista.larghezza - l - 6) + dx * alto;
            const y = p.py - alto / 2 + dy * alto;
            const quanto = Math.hypot(dx * 0.6, dy);
            if (quanto >= meglio || x < 4 || x + l > s.vista.larghezza - 4) continue;
            if (occupati.some((o) => x < o.x + o.l + 3 && o.x < x + l + 3 && y < o.y + o.a + 3 && o.y < y + alto + 3)) continue;
            meglio = quanto;
            esito = { x: Math.round(x), y: Math.round(y) };
          }
        }
        return esito;
      };
      let nome = n.nome;
      let largo = lNome + (lMedia ? lMedia + m * 0.55 : 0) + m * 1.5;
      let posto = cerca(largo, 1.4);
      if (!posto && media) {
        nome = '';
        largo = lMedia + m * 1.1;
        posto = cerca(largo, 1);
      }
      if (!posto) continue;
      const { x, y } = posto;
      occupati.push({ x, y, l: largo, a: alto });
      pronti.push(() => {
        ctx.globalAlpha = comparsa * (scelto !== null && !acceso ? 0.85 : 1);
        ctx.shadowColor = 'rgba(30, 22, 16, 0.26)';
        ctx.shadowBlur = lontano ? 5 : 9;
        ctx.shadowOffsetY = lontano ? 1 : 2;
        ctx.fillStyle = acceso ? tono(n.colore, -0.12) : lontano ? 'rgba(255, 255, 255, 0.92)' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(x, y, largo, alto, 6);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = acceso ? '#ffffff' : '#2a211b';
        ctx.font = `600 ${m}px ${CARATTERE}`;
        if (nome) ctx.fillText(nome, x + m * 0.75, y + alto / 2 + 0.5);
        if (media) {
          ctx.font = `800 ${m}px ${CARATTERE}`;
          ctx.fillText(media, nome ? x + m * 1.3 + lNome : x + m * 0.55, y + alto / 2 + 0.5);
        }
      });
    }
    if (scelto === null) this.riferimenti(ctx, s, c, occupati, comparsa);
    // Al contrario: il più importante si disegna per ultimo, sopra gli altri.
    for (const d of pronti.reverse()) d();
    ctx.restore();
  }

  /** Il centro del quartiere; da vicino, se è fuori dallo schermo, il suo esagono più in vista. */
  private postoNome(n: TasselliCitta['nomi'][number], z: number, s: StatoDisegno): P {
    const p = metriInSchermo(n.x, n.y, z, s.camera, s.vista);
    const { larghezza: l, altezza: a } = s.vista;
    if (!this.vero || (p.px > 0 && p.px < l && p.py > 0 && p.py < a)) return p;
    let meglio = p;
    let d = Infinity;
    for (const { g, e } of this.prismi) {
      if (g !== n.gruppo) continue;
      const q = metriInSchermo(e.x, e.y, 0, s.camera, s.vista);
      const v = Math.hypot(q.px - l / 2, q.py - a / 2);
      if (v < d && q.px > 20 && q.px < l - 20 && q.py > 20 && q.py < a - 20) [d, meglio] = [v, q];
    }
    return meglio;
  }

  /** I luoghi che tutti conoscono, per capire dove si è: solo il nome, senza cartellino. */
  private riferimenti(ctx: CanvasRenderingContext2D, s: StatoDisegno, c: TasselliCitta, occupati: { x: number; y: number; l: number; a: number }[], alfa: number): void {
    const m = s.camera.zoom < 0.2 ? 10.5 : 12.5;
    const luoghi: { nome: string; px: number; py: number }[] = [];
    if (this.vero) {
      for (const l of this.plastico.luoghi) {
        const p = metriInSchermo(l.x, l.y, 0, s.camera, s.vista);
        luoghi.push({ nome: l.nome, px: p.px, py: p.py + 4 });
      }
    } else if (this.ripresa) {
      const f = postoFoto(this.ripresa, s.camera, s.vista);
      for (const r of this.plastico.riquadri) luoghi.push({ nome: r.nome, px: f.x + (r.x + r.l / 2) * f.scala, py: f.y + (r.y + r.a) * f.scala });
    }
    for (const l of [...this.plastico.stazione, ...(c.luoghi ?? [])]) {
      let quota = 0;
      if (!this.vero) {
        let d = c.lato;
        for (const p of this.prismi) {
          const v = Math.hypot(p.e.x - l.x, p.e.y - l.y);
          if (v < d) [d, quota] = [v, p.alto];
        }
      }
      luoghi.push({ nome: l.nome, ...metriInSchermo(l.x, l.y, quota, s.camera, s.vista) });
    }
    ctx.font = `700 ${m}px ${CARATTERE}`;
    ctx.lineJoin = 'round';
    for (const l of luoghi) {
      const largo = ctx.measureText(l.nome).width;
      const r = { x: l.px - largo / 2, y: l.py, l: largo, a: m * 1.3 };
      if (r.x < 4 || r.x + r.l > s.vista.larghezza - 4 || r.y < 4 || r.y > s.vista.altezza) continue;
      if (occupati.some((o) => r.x < o.x + o.l && o.x < r.x + r.l && r.y + 2 < o.y + o.a && o.y < r.y + r.a)) continue;
      occupati.push(r);
      ctx.globalAlpha = alfa;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = this.notte ? 'rgba(16, 20, 38, 0.92)' : 'rgba(255, 252, 244, 0.95)';
      ctx.strokeText(l.nome, r.x, r.y + r.a / 2);
      ctx.fillStyle = this.notte ? '#fff3dc' : '#4a2418';
      ctx.fillText(l.nome, r.x, r.y + r.a / 2);
    }
    ctx.globalAlpha = 1;
  }

  // --- da un punto -----------------------------------------------------------------

  /** Quanto sono cresciute le strade dalla partenza: da 0 a 1, con una frenata alla fine. */
  private crescita(): number {
    if (!this.anima || !this.partenza) return 1;
    const t = Math.min(1, (performance.now() - this.inizioStrade) / DURATA_STRADE);
    if (t < 1) this.inMoto = true;
    return 1 - Math.pow(1 - t, 2.2);
  }

  private area(ctx: CanvasRenderingContext2D, s: StatoDisegno, q: AreaQuindici, notte: boolean): void {
    const percorsi = q.fasce.map((linee) => {
      const p = new Path2D();
      for (const t of linee) {
        for (let i = 0; i < t.length; i += 2) {
          const c = metriInSchermo(t[i], t[i + 1], 0, s.camera, s.vista);
          if (i === 0) p.moveTo(c.px, c.py);
          else p.lineTo(c.px, c.py);
        }
      }
      return p;
    });
    const tutte = percorsi[percorsi.length - 1];
    const largo = Math.max(16, ALONE * 2 * s.camera.zoom * 0.8);
    // Il velo chiaro con il bordo dell'area; dentro l'area la città resta intera.
    const v = this.foglio(ctx);
    if (!v) return;
    v.globalAlpha = notte ? 0.55 : 0.58;
    v.fillStyle = notte ? '#101728' : '#f7f3ea';
    v.fillRect(0, 0, s.vista.larghezza, s.vista.altezza);
    v.globalAlpha = 1;
    v.save();
    v.strokeStyle = '#ffffff';
    v.lineWidth = largo + 9;
    v.stroke(tutte);
    v.strokeStyle = VERDE;
    v.lineWidth = largo + 5;
    v.stroke(tutte);
    v.globalCompositeOperation = 'destination-out';
    v.lineWidth = largo;
    v.stroke(tutte);
    v.globalCompositeOperation = 'source-over';
    v.strokeStyle = VERDE;
    v.globalAlpha = notte ? 0.34 : 0.26;
    v.stroke(tutte);
    v.restore();
    this.posa(ctx);
    // Le strade sopra l'area: più scure quelle vicine.
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const linea = Math.min(4.5, Math.max(1.3, s.camera.zoom * 3.4));
    const toni = ['#0b4f41', '#178068', '#3fa88d'];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = linea + 1.8;
    ctx.stroke(tutte);
    ctx.lineWidth = linea;
    for (let i = percorsi.length - 1; i >= 0; i--) {
      ctx.strokeStyle = toni[Math.min(i, 2)];
      ctx.stroke(percorsi[i]);
    }
    ctx.restore();
  }

  private puntoPartenza(ctx: CanvasRenderingContext2D, s: StatoDisegno, m: Metri): void {
    const p = metriInSchermo(m.x, m.y, 0, s.camera, s.vista);
    ctx.save();
    ctx.shadowColor = 'rgba(20, 15, 10, 0.4)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    for (const [r, colore] of [[14, '#ffffff'], [11, '#221a15'], [8, '#ffffff'], [6, '#221a15']] as const) {
      ctx.fillStyle = colore;
      ctx.beginPath();
      ctx.arc(p.px, p.py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = 'transparent';
    }
    ctx.restore();
  }

  // --- servizi ---------------------------------------------------------------------

  private servizi(ctx: CanvasRenderingContext2D, s: StatoDisegno, q: AreaQuindici): void {
    if (q.servizi.length === 0) return;
    const crescita = this.crescita();
    const raggio = crescita * RAGGIO_STRADE;
    const stretto = s.vista.larghezza < 720;
    const lato = stretto ? 18 : 29;
    // Le icone compaiono insieme alla foto nuova.
    const velo = this.comparsa;
    // Chi starebbe sopra un altro ci si unisce: una tessera con più disegni e il numero.
    const mucchi: { x: number; y: number; tutti: { id: IdServizio; colore: string }[]; indici: number[]; scala: number }[] = [];
    const partenza = q.partenza ? metriInSchermo(q.partenza.x, q.partenza.y, 0, s.camera, s.vista) : null;
    const ordinati = [...q.servizi].sort((a, b) => Number(b.vicino ?? false) - Number(a.vicino ?? false));
    for (const m of ordinati) {
      const c = metriInSchermo(m.x, m.y, 0, s.camera, s.vista);
      if (c.px < -20 || c.px > s.vista.larghezza + 20 || c.py < -20 || c.py > s.vista.altezza + 20) continue;
      let scala = 1;
      if (q.partenza && crescita < 1) {
        const t = (raggio - Math.hypot(m.x - q.partenza.x, m.y - q.partenza.y)) / 170;
        if (t <= 0) continue;
        scala = t >= 1 ? 1 : 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);
      }
      // La partenza resta scoperta: chi le sta sopra si scosta di quanto basta.
      if (partenza && Math.hypot(c.px - partenza.px, c.py - partenza.py) < lato * 0.95) {
        const a = Math.atan2(c.py - partenza.py || -1, c.px - partenza.px);
        c.px = partenza.px + Math.cos(a) * lato * 1.05;
        c.py = partenza.py + Math.sin(a) * lato * 1.05;
      }
      const vicino = mucchi.find((k) => Math.abs(k.x - c.px) < lato * 1.02 && Math.abs(k.y - c.py) < lato * 1.02);
      if (vicino) {
        vicino.tutti.push({ id: m.id, colore: m.colore });
        vicino.indici.push(m.i);
        vicino.scala = Math.max(vicino.scala, scala);
      } else mucchi.push({ x: c.px, y: c.py, tutti: [{ id: m.id, colore: m.colore }], indici: [m.i], scala });
    }
    const aperto = (k: { indici: number[] }): boolean => k.indici.some((i) => this.aperti.has(i));
    // L'icona aperta nella scheda si disegna per ultima, più grande e cerchiata.
    mucchi.sort((a, b) => Number(aperto(a)) - Number(aperto(b)) || a.y - b.y);
    this.posti = velo < 0.5 ? [] : mucchi.map((k) => ({ x: k.x, y: k.y, mezzo: lato / 2, indici: k.indici }));
    ctx.save();
    ctx.globalAlpha = velo;
    for (const k of mucchi) {
      ctx.save();
      ctx.translate(k.x, k.y);
      const suo = aperto(k);
      ctx.scale(k.scala * (suo ? 1.3 : 1), k.scala * (suo ? 1.3 : 1));
      const mezzo = lato / 2;
      if (suo) {
        ctx.fillStyle = '#221a15';
        ctx.beginPath();
        ctx.roundRect(-mezzo - 3, -mezzo - 3, lato + 6, lato + 6, lato * 0.24 + 3);
        ctx.fill();
      }
      const tipi = [...new Map(k.tutti.map((t) => [t.id, t])).values()];
      ctx.shadowColor = 'rgba(30, 20, 12, 0.35)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(-mezzo, -mezzo, lato, lato, lato * 0.24);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      if (tipi.length === 1) this.disegnino(ctx, tipi[0], 0, 0, lato - (stretto ? 2.5 : 3.5));
      else {
        const p = lato / 2 - (stretto ? 1.6 : 3);
        tipi.slice(0, 4).forEach((t, i) => {
          const riga = tipi.length === 2 ? 0 : i < 2 ? -1 : 1;
          this.disegnino(ctx, t, (i % 2 ? 1 : -1) * (p / 2 + 0.6), riga * (p / 2 + 0.6), p);
        });
      }
      if (k.tutti.length > 1) {
        const testo = String(k.tutti.length);
        if (stretto) {
          ctx.translate(mezzo, -mezzo);
          ctx.scale(0.76, 0.76);
          ctx.translate(-mezzo, mezzo);
        }
        ctx.font = `800 10.5px ${CARATTERE}`;
        const l = Math.max(16, ctx.measureText(testo).width + 9);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(mezzo - l / 2 - 2.5, -mezzo - 9.5, l + 3, 19, 9.5);
        ctx.fill();
        ctx.fillStyle = '#a8322a';
        ctx.beginPath();
        ctx.roundRect(mezzo - l / 2 - 1, -mezzo - 8, l, 16, 8);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(testo, mezzo - 1, -mezzo + 0.5);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /** Un quadratino colorato con il disegno bianco del servizio. */
  private disegnino(ctx: CanvasRenderingContext2D, t: { id: IdServizio; colore: string }, x: number, y: number, lato: number): void {
    let forma = this.icone.get(t.id);
    if (!forma) {
      forma = new Path2D(ICONE_SERVIZI[t.id]);
      this.icone.set(t.id, forma);
    }
    ctx.fillStyle = t.colore;
    ctx.beginPath();
    ctx.roundRect(x - lato / 2, y - lato / 2, lato, lato, lato * 0.22);
    ctx.fill();
    ctx.save();
    const k = (lato * 0.72) / 24;
    ctx.translate(x - 12 * k, y - 12 * k);
    ctx.scale(k, k);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = lato < 15 ? 2.8 : 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(forma);
    ctx.restore();
  }
}
