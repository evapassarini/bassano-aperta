// La città sopra i quartieri di «Bassano in 15 minuti», come un plastico: case dove ci sono case,
// capannoni dove ci sono capannoni, alberi, la Brenta, i luoghi simbolo. Da lontano le case vere
// sarebbero punti: qui se ne disegna una ogni tanto, più grande del vero. Nel quartiere scelto
// invece ci sono tutti gli edifici, con la loro pianta.
import type { TipoArea } from '../types';
import type { TasselliCitta, StatoDisegno } from './disegno';
import type { Illustrazioni } from './immagini';
import { PALETTE_NOTTE, type Palette } from './palette';
import { ISO_X, ISO_Y, ISO_Z, isoInMetri, metriInIso } from './proiezione';
import { MURO_DIETRO, MURO_SINISTRO, type EdificioPronto, type Scena } from './scena';
import { FALDA_LUCE, FALDA_OMBRA, TETTO_CAPANNONE, TIMPANO_DESTRO, TIMPANO_SINISTRO } from './tetti';

type Genere = 'casa' | 'palazzo' | 'capannone' | 'chiesa' | 'albero';

interface Pezzo {
  genere: Genere;
  /** Posto in metri locali, mezzo lato della pianta e altezza dei muri. */
  x: number;
  y: number;
  lato: number;
  alto: number;
  /** Quale tinta, e se il colmo del tetto gira dall'altra parte. */
  tinta: number;
  girato: boolean;
  /** 0 per i pezzi che restano anche da molto lontano, 1 per quelli che si aggiungono. */
  rango: number;
}

/** Quanti pixel del disegno del terreno per ogni metro isometrico. */
const RISOLUZIONE = 0.42;
/** Quanto spazio, in metri, fra un pezzo e l'altro: da vicino e da molto lontano. */
const SPAZIO = 50;
const SPAZIO_LONTANO = 84;
/** Sotto questo zoom restano meno case, ma più grandi. */
const ZOOM_LONTANO = 0.085;
/** I muri del quartiere scelto si alzano un poco, per vederli anche dall'alto. */
const ALZATA = 1.9;
const TINTE = 5;

/** I luoghi simbolo che si riconoscono anche in piccolo, e quanto sono larghi sul plastico, in metri. */
const SIMBOLI: Record<string, number> = { 'castello-ezzelini': 270, 'ponte-vecchio': 230, 'torre-civica': 105, 'tempio-ossario': 240 };
/** Da lontano si coprirebbero fra loro: ne restano due, larghi almeno tanti pixel. */
const SIMBOLI_LONTANO = ['ponte-vecchio', 'tempio-ossario'];
const ZOOM_SIMBOLI = 0.17;
const SIMBOLO_MINIMO = 44;

export class Plastico {
  private pezzi = new Map<string, Pezzo[]>();
  private edifici = new Map<number, EdificioPronto[]>();
  private perCitta = '';
  private terreno: { tela: HTMLCanvasElement; x: number; y: number; P: Palette } | null = null;
  private figurine = new Map<string, { tela: HTMLCanvasElement; ax: number; ay: number }>();
  private figurineDi: Palette | null = null;
  private telaScelto: HTMLCanvasElement | null = null;
  private chiaveScelto = '';
  /** Dove stanno sullo schermo i luoghi simbolo: i nomi dei quartieri li lasciano liberi. */
  readonly riquadri: { x: number; y: number; l: number; a: number; nome: string }[] = [];
  /** I luoghi simbolo, con il loro posto in metri. */
  readonly luoghi: { nome: string; x: number; y: number }[];
  readonly stazione: { nome: string; x: number; y: number }[];

  constructor(
    private readonly scena: Scena,
    private readonly illustrazioni: Illustrazioni,
  ) {
    this.luoghi = scena.landmark.map((l) => ({ nome: l.dati.nome, x: l.x, y: l.y }));
    this.stazione = scena.punti.filter((p) => p.dati.tipo === 'stazione').map((p) => ({ nome: 'Stazione', x: p.dati.x, y: p.dati.y }));
  }

  /** Da chiamare a ogni fotogramma prima di disegnare: rifà quello che è cambiato. */
  *prepara(ctx: CanvasRenderingContext2D, c: TasselliCitta, P: Palette): Generator<void, void> {
    const chiave = `${c.esagoni.length}:${c.esagoni[0]?.x}`;
    if (chiave !== this.perCitta) {
      yield* this.distribuisci(c);
      this.perCitta = chiave;
      this.terreno = null;
      yield;
    }
    if (this.terreno?.P !== P) {
      this.terreno = this.disegnaTerreno(c, P);
    }
    if (this.figurineDi !== P) {
      this.figurineDi = P;
      this.figurine.clear();
      this.chiaveScelto = '';
    }
  }

  /** Ogni edificio e ogni albero nel suo esagono; poi, per il plastico, uno ogni tanto. */
  private *distribuisci(c: TasselliCitta): Generator<void, void> {
    const pezzi = new Map<string, Pezzo[]>();
    const edifici = new Map<number, EdificioPronto[]>();
    let giri = 0;
    const { esagoni, lato } = c;
    // Gli esagoni in caselle larghe un lato: per ogni casa se ne guardano pochi, non tutti.
    const caselle = new Map<string, number[]>();
    esagoni.forEach((e, k) => {
      const chiave = `${Math.floor(e.x / lato)}|${Math.floor(e.y / lato)}`;
      const elenco = caselle.get(chiave);
      if (elenco) elenco.push(k);
      else caselle.set(chiave, [k]);
    });
    const vicino = (x: number, y: number): { i: number; d: number } => {
      let i = -1;
      let d = lato * 1.01;
      const cx = Math.floor(x / lato);
      const cy = Math.floor(y / lato);
      for (let a = cx - 2; a <= cx + 2; a++) {
        for (let b = cy - 2; b <= cy + 2; b++) {
          for (const k of caselle.get(`${a}|${b}`) ?? []) {
            const v = Math.hypot(esagoni[k].x - x, esagoni[k].y - y);
            if (v < d) {
              d = v;
              i = k;
            }
          }
        }
      }
      return { i, d };
    };
    const simboli = this.scena.landmark.filter((l) => l.dati.id in SIMBOLI);
    const candidati: (Pezzo & { i: number; peso: number })[] = [];
    for (const e of this.scena.edifici) {
      if (++giri % 400 === 0) yield;
      const { x, y } = isoInMetri(e.cx, e.cy);
      const { i, d } = vicino(x, y);
      if (i < 0) continue;
      const g = esagoni[i].gruppo;
      const elenco = edifici.get(g);
      if (elenco) elenco.push(e);
      else edifici.set(g, [e]);
      // Vicino al bordo l'esagono davanti lo coprirebbe.
      if (d > lato * 0.76 || e.area < 45) continue;
      const altezza = e.alt / ISO_Z + e.colmo / ISO_Z;
      const capannone = e.tipo === 'industria' || e.forma === TETTO_CAPANNONE;
      const genere: Genere = e.tipo === 'chiesa' ? 'chiesa' : capannone ? 'capannone' : e.area > 420 || altezza > 12 ? 'palazzo' : 'casa';
      const mezzo = Math.sqrt(e.area) * 0.5;
      const misura =
        genere === 'capannone' ? Math.min(44, Math.max(26, mezzo * 1.25)) : genere === 'palazzo' ? Math.min(28, Math.max(21, mezzo * 1.3)) : genere === 'chiesa' ? 24 : 16 + (e.seme % 5);
      const alto = genere === 'capannone' ? 24 : genere === 'palazzo' ? Math.min(74, 26 + altezza * 2.3) : genere === 'chiesa' ? 44 : 20 + (e.seme % 9);
      // Prima le chiese e gli edifici grandi: sono quelli che fanno riconoscere un posto.
      const peso = (genere === 'chiesa' ? 1e6 : 0) + Math.min(e.area, 1500) + (e.seme % 300);
      candidati.push({ genere, x, y, lato: misura, alto, tinta: e.seme % TINTE, girato: (e.seme >> 4) % 2 === 1, rango: 1, i, peso });
    }
    candidati.sort((a, b) => b.peso - a.peso);
    const messi: Pezzo[][] = esagoni.map(() => []);
    const libero = (p: Pezzo, i: number, spazio: number, soloPrimi: boolean): boolean =>
      messi[i].every((q) => (soloPrimi && q.rango === 1) || Math.hypot(q.x - p.x, q.y - p.y) > spazio * 0.45 + (p.lato + q.lato) * 0.62) &&
      simboli.every((l) => Math.hypot(l.x - p.x, l.y - p.y) > SIMBOLI[l.dati.id] * 0.36);
    for (const p of candidati) {
      if (++giri % 400 === 0) yield;
      if (!libero(p, p.i, SPAZIO_LONTANO, false)) continue;
      p.rango = 0;
      messi[p.i].push(p);
    }
    for (const p of candidati) {
      if (++giri % 400 === 0) yield;
      if (p.rango === 1 && libero(p, p.i, SPAZIO, false)) messi[p.i].push(p);
    }
    const alberi = this.scena.alberi;
    for (let k = 0; k + 1 < alberi.length; k += 2) {
      if (++giri % 400 === 0) yield;
      const { x, y } = isoInMetri(alberi[k], alberi[k + 1]);
      const { i, d } = vicino(x, y);
      if (i < 0 || d > lato * 0.8) continue;
      const p: Pezzo = { genere: 'albero', x, y, lato: 12 + (k % 7), alto: 14, tinta: (k >> 1) % TINTE, girato: false, rango: k % 6 === 0 ? 0 : 1 };
      if (libero(p, i, 26, false)) messi[i].push(p);
    }
    messi.forEach((m, i) => {
      m.sort((a, b) => b.x + b.y - (a.x + a.y));
      pezzi.set(`${esagoni[i].x},${esagoni[i].y}`, m);
    });
    // Solo alla fine: chi disegna nel frattempo non trova mai un lavoro a metà.
    this.pezzi = pezzi;
    this.edifici = edifici;
  }

  /** Il terreno visto dall'alto: verde, strade, ferrovia e la Brenta, su fondo trasparente. */
  private disegnaTerreno(c: TasselliCitta, P: Palette): { tela: HTMLCanvasElement; x: number; y: number; P: Palette } {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const e of c.esagoni) {
      const q = metriInIso(e.x, e.y);
      minX = Math.min(minX, q.sx - c.lato * 1.1);
      maxX = Math.max(maxX, q.sx + c.lato * 1.1);
      minY = Math.min(minY, q.sy - c.lato * 0.7);
      maxY = Math.max(maxY, q.sy + c.lato * 0.7);
    }
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.ceil((maxX - minX) * RISOLUZIONE));
    tela.height = Math.max(1, Math.ceil((maxY - minY) * RISOLUZIONE));
    const v = tela.getContext('2d');
    if (v) {
      v.setTransform(RISOLUZIONE, 0, 0, RISOLUZIONE, -minX * RISOLUZIONE, -minY * RISOLUZIONE);
      v.lineCap = 'round';
      v.lineJoin = 'round';
      const linea = (p: ArrayLike<number>, chiusa: boolean): Path2D => {
        const t = new Path2D();
        for (let i = 0; i + 1 < p.length; i += 2) {
          if (i === 0) t.moveTo(p[i], p[i + 1]);
          else t.lineTo(p[i], p[i + 1]);
        }
        if (chiusa) t.closePath();
        return t;
      };
      const aree = (tipi: TipoArea[]): void => {
        for (const a of this.scena.aree) {
          if (!tipi.includes(a.tipo)) continue;
          v.fillStyle = P.aree[a.tipo];
          v.fill(linea(a.anello, true));
        }
      };
      v.globalAlpha = 0.85;
      aree(['prato', 'parco', 'bosco']);
      v.globalAlpha = 1;
      // L'acqua un poco più larga del vero: da lontano il fiume deve restare un fiume.
      for (const passata of [0, 1]) {
        for (const a of this.scena.aree) {
          if (a.tipo !== 'acqua') continue;
          const t = linea(a.anello, true);
          v.strokeStyle = v.fillStyle = passata ? P.aree.acqua : P.acquaChiara;
          v.lineWidth = passata ? 14 : 30;
          v.stroke(t);
          v.fill(t);
        }
      }
      for (const [tipo, largo] of [['secondaria', 11], ['principale', 17]] as const) {
        v.strokeStyle = P.strade[tipo].riempimento;
        v.lineWidth = largo;
        for (const s of this.scena.strade) if (s.tipo === tipo) v.stroke(linea(s.linea, false));
      }
      v.strokeStyle = P.ferrovia;
      v.lineWidth = 6;
      for (const s of this.scena.strade) if (s.tipo === 'ferrovia') v.stroke(linea(s.linea, false));
    }
    return { tela, x: minX, y: minY, P };
  }

  /**
   * Il terreno alzato alla quota data, dentro la forma già tracciata su `ctx`. Si ritaglia e si posa
   * solo il pezzo che serve: riempire con un motivo grande come la città blocca Safari.
   */
  suolo(ctx: CanvasRenderingContext2D, s: StatoDisegno, quota: number, forma: readonly { px: number; py: number }[]): void {
    if (!this.terreno) return;
    const { tela } = this.terreno;
    const z = s.camera.zoom;
    const c = metriInIso(s.camera.x, s.camera.y);
    const k = z / RISOLUZIONE;
    const ox = (this.terreno.x - c.sx) * z + s.vista.larghezza / 2;
    const oy = (this.terreno.y - c.sy - quota * ISO_Z) * z + s.vista.altezza / 2;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of forma) {
      x0 = Math.min(x0, q.px);
      y0 = Math.min(y0, q.py);
      x1 = Math.max(x1, q.px);
      y1 = Math.max(y1, q.py);
    }
    const sx = Math.max(0, Math.floor((x0 - ox) / k) - 2);
    const sy = Math.max(0, Math.floor((y0 - oy) / k) - 2);
    const l = Math.min(tela.width, Math.ceil((x1 - ox) / k) + 2) - sx;
    const a = Math.min(tela.height, Math.ceil((y1 - oy) / k) + 2) - sy;
    if (l <= 0 || a <= 0) return;
    ctx.save();
    ctx.clip();
    ctx.drawImage(tela, sx, sy, l, a, ox + sx * k, oy + sy * k, l * k, a * k);
    ctx.restore();
  }

  /** Case e alberi di un esagono, alla sua quota. */
  sopraEsagono(ctx: CanvasRenderingContext2D, s: StatoDisegno, e: { x: number; y: number }, quota: number, P: Palette): void {
    const elenco = this.pezzi.get(`${e.x},${e.y}`);
    if (!elenco) return;
    const z = s.camera.zoom;
    const c = metriInIso(s.camera.x, s.camera.y);
    const lontano = z < ZOOM_LONTANO;
    const scala = (lontano ? 1.45 : 1) * z;
    for (const p of elenco) {
      if (lontano && p.rango === 1) continue;
      const q = metriInIso(p.x, p.y, quota);
      const f = this.figurina(p, scala * s.densita, P);
      const k = scala / f.k;
      ctx.drawImage(f.tela, (q.sx - c.sx) * z + s.vista.larghezza / 2 - f.ax * k, (q.sy - c.sy) * z + s.vista.altezza / 2 - f.ay * k, f.tela.width * k, f.tela.height * k);
    }
  }

  /** I luoghi simbolo, sopra tutti i blocchi. */
  simboli(ctx: CanvasRenderingContext2D, s: StatoDisegno, quotaDi: (x: number, y: number) => number | null, alfa: number): void {
    const z = s.camera.zoom;
    const c = metriInIso(s.camera.x, s.camera.y);
    const elenco = this.scena.landmark
      .map((l, i) => ({ l, ill: this.illustrazioni.elenco[i] }))
      .filter(({ l, ill }) => ill?.immagine && (z < ZOOM_SIMBOLI ? SIMBOLI_LONTANO.includes(l.dati.id) : l.dati.id in SIMBOLI))
      .sort((a, b) => b.l.x + b.l.y - (a.l.x + a.l.y));
    this.riquadri.length = 0;
    ctx.save();
    ctx.globalAlpha = alfa;
    for (const { l, ill } of elenco) {
      const quota = quotaDi(l.x, l.y);
      const disegno = ill.copia ?? ill.immagine;
      if (quota === null || !disegno) continue;
      const largo = Math.max(z < ZOOM_SIMBOLI ? Math.min(SIMBOLO_MINIMO, s.vista.larghezza * 0.09) : 0, SIMBOLI[l.dati.id] * z);
      const alto = largo * ill.proporzione;
      const x = (l.sx - c.sx) * z + s.vista.larghezza / 2;
      const y = (l.sy - c.sy - quota * ISO_Z) * z + s.vista.altezza / 2;
      const [ax, ay] = l.dati.ancora ?? [0.5, 0.9];
      ctx.drawImage(disegno, x - largo * ax, y - alto * ay, largo, alto);
      this.riquadri.push({ x: x - largo * ax, y: y - alto * ay, l: largo, a: alto, nome: l.dati.nome });
    }
    ctx.restore();
  }

  /** Il disegno di un pezzo, tenuto pronto in poche grandezze: si riusa per tutti quelli uguali. */
  private figurina(p: Pezzo, pixelPerMetro: number, P: Palette): { tela: HTMLCanvasElement; ax: number; ay: number; k: number } {
    // La grandezza pronta è la prima potenza di due sopra quella che serve.
    const k = Math.pow(2, Math.ceil(Math.log2(Math.max(0.08, Math.min(2, pixelPerMetro)))));
    const lato = Math.round(p.lato / 4) * 4;
    const alto = Math.round(p.alto / 8) * 8;
    const chiave = `${p.genere}|${p.tinta}|${p.girato}|${lato}|${alto}|${k}`;
    let f = this.figurine.get(chiave);
    if (!f) {
      f = disegnaFigurina({ ...p, lato, alto }, k, P);
      this.figurine.set(chiave, f);
    }
    return { ...f, k };
  }

  /** Tutti gli edifici del quartiere scelto, con la pianta vera e i muri alzati. */
  quartiere(ctx: CanvasRenderingContext2D, s: StatoDisegno, g: number, P: Palette, alfa: number): void {
    const { camera, vista } = s;
    const chiave = `${g}|${camera.x}|${camera.y}|${camera.zoom}|${ctx.canvas.width}|${ctx.canvas.height}`;
    const tela = (this.telaScelto ??= document.createElement('canvas'));
    if (chiave !== this.chiaveScelto) {
      this.chiaveScelto = chiave;
      tela.width = ctx.canvas.width;
      tela.height = ctx.canvas.height;
      const v = tela.getContext('2d');
      if (!v) return;
      const k = camera.zoom * s.densita;
      const c = metriInIso(camera.x, camera.y);
      v.setTransform(k, 0, 0, k, (vista.larghezza / 2) * s.densita - c.sx * k, (vista.altezza / 2) * s.densita - c.sy * k);
      const largo = vista.larghezza / 2 / camera.zoom + 60;
      const alto = vista.altezza / 2 / camera.zoom + 60;
      // `scena.edifici` è già dal più lontano al più vicino, ma si riordina: costa poco.
      const elenco = (this.edifici.get(g) ?? []).filter((e) => Math.abs(e.cx - c.sx) < largo && Math.abs(e.cy - c.sy) < alto);
      elenco.sort((a, b) => a.cy - b.cy);
      for (const e of elenco) disegnaEdificio(v, e, P);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alfa;
    ctx.drawImage(tela, 0, 0);
    ctx.restore();
  }
}

function tono(hex: string, quanto: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) {
    // Di notte le tinte arrivano già come rgb(...): si leggono i tre numeri.
    const n = (hex.match(/\d+/g) ?? ['120', '100', '80']).map(Number);
    return `rgb(${n.slice(0, 3).map((c) => Math.round(quanto >= 0 ? c + (255 - c) * quanto : c * (1 + quanto))).join(', ')})`;
  }
  const n = parseInt(m[1], 16);
  return `rgb(${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(quanto >= 0 ? c + (255 - c) * quanto : c * (1 + quanto))).join(', ')})`;
}

function disegnaEdificio(v: CanvasRenderingContext2D, e: EdificioPronto, P: Palette): void {
  const { anello, lati } = e;
  const n = lati.length;
  const alto = e.alt * ALZATA;
  const capannone = e.tipo === 'industria' || e.forma === TETTO_CAPANNONE;
  const muro = (capannone ? P.intonacoIndustria : e.tipo === 'chiesa' ? P.pietra : P.intonaci)[e.seme % (capannone ? P.intonacoIndustria.length : e.tipo === 'chiesa' ? P.pietra.length : P.intonaci.length)];
  const tetto = capannone ? P.tettoIndustria[e.seme % P.tettoIndustria.length] : P.tetti[e.seme % P.tetti.length];
  const sinistro = muro;
  const destro = tono(muro, -0.24);
  for (let j = 0; j < (e.ordineMuri?.length ?? n); j++) {
    const i = e.ordineMuri ? e.ordineMuri[j] : j;
    if (lati[i] === MURO_DIETRO) continue;
    const k = (i + 1) % n;
    v.fillStyle = lati[i] === MURO_SINISTRO ? sinistro : destro;
    v.beginPath();
    v.moveTo(anello[i * 2], anello[i * 2 + 1]);
    v.lineTo(anello[k * 2], anello[k * 2 + 1]);
    v.lineTo(anello[k * 2], anello[k * 2 + 1] - alto);
    v.lineTo(anello[i * 2], anello[i * 2 + 1] - alto);
    v.fill();
  }
  v.fillStyle = tetto;
  v.beginPath();
  for (let i = 0; i < n; i++) {
    if (i === 0) v.moveTo(anello[0], anello[1] - alto);
    else v.lineTo(anello[i * 2], anello[i * 2 + 1] - alto);
  }
  v.fill();
  if (!e.facce || !e.facceInfo) return;
  const su = alto - e.alt;
  let k = 0;
  for (let f = 0; f + 1 < e.facceInfo.length; f += 2) {
    const vertici = e.facceInfo[f];
    const classe = e.facceInfo[f + 1];
    v.fillStyle =
      classe === TIMPANO_SINISTRO ? sinistro : classe === TIMPANO_DESTRO ? destro : tono(tetto, classe === FALDA_LUCE ? 0.14 : classe === FALDA_OMBRA ? -0.2 : 0);
    v.beginPath();
    for (let i = 0; i < vertici; i++, k += 2) {
      if (i === 0) v.moveTo(e.facce[k], e.facce[k + 1] - su);
      else v.lineTo(e.facce[k], e.facce[k + 1] - su);
    }
    v.fill();
  }
}

/** Una casetta, un palazzo, un capannone, una chiesa o un albero, visti come tutta la mappa. */
function disegnaFigurina(p: Pezzo, k: number, P: Palette): { tela: HTMLCanvasElement; ax: number; ay: number } {
  const L = p.lato;
  const largo = (L * 2 * 1.5 + 30) * k;
  const cima = (p.genere === 'chiesa' ? 150 : p.alto + L * 1.6 + 14) * k;
  const sotto = (L * 0.9 + 12) * k;
  const tela = document.createElement('canvas');
  tela.width = Math.max(2, Math.ceil(largo));
  tela.height = Math.max(2, Math.ceil(cima + sotto));
  const ax = tela.width / 2;
  const ay = tela.height - sotto;
  const v = tela.getContext('2d');
  if (!v) return { tela, ax, ay };
  v.lineJoin = 'round';
  const pt = (x: number, y: number, z: number): [number, number] => [ax + (x - y) * ISO_X * k, ay - (x + y) * ISO_Y * k - z * ISO_Z * k];
  const faccia = (colore: string, ...v3: [number, number, number][]): void => {
    v.fillStyle = colore;
    v.strokeStyle = colore;
    v.lineWidth = 0.4;
    v.beginPath();
    v3.forEach((q, i) => (i === 0 ? v.moveTo(...pt(...q)) : v.lineTo(...pt(...q))));
    v.closePath();
    v.fill();
    v.stroke();
  };
  // L'ombra a terra, verso destra.
  v.fillStyle = 'rgba(50, 36, 24, 0.22)';
  v.beginPath();
  v.ellipse(ax + L * 0.45 * k, ay + L * 0.12 * k, L * 1.35 * k, L * 0.66 * k, 0, 0, Math.PI * 2);
  v.fill();
  if (p.genere === 'albero') {
    const colore = P.chiome[p.tinta % P.chiome.length];
    v.fillStyle = P.tronco;
    v.fillRect(ax - 1.6 * k, ay - 9 * k, 3.2 * k, 10 * k);
    const r = L * 0.8 * k;
    for (const [dx, dy, rr, t] of [[0, 0, 1, -0.16], [-0.16, -0.14, 0.82, 0], [-0.3, -0.34, 0.42, 0.18]] as const) {
      v.fillStyle = tono(colore, t);
      v.beginPath();
      v.arc(ax + dx * r, ay - 9 * k - r * 0.8 + dy * r, r * rr, 0, Math.PI * 2);
      v.fill();
    }
    return { tela, ax, ay };
  }
  const capannone = p.genere === 'capannone';
  let muro = capannone ? P.intonacoIndustria[p.tinta % P.intonacoIndustria.length] : p.genere === 'chiesa' ? P.pietra[0] : P.intonaci[p.tinta];
  let tetto = capannone ? P.tettoIndustria[p.tinta % P.tettoIndustria.length] : P.tetti[p.tinta];
  const notte = P === PALETTE_NOTTE;
  if (notte) {
    // In piccolo le tinte della notte si confonderebbero con il prato: un poco più chiare.
    muro = tono(muro, 0.2);
    tetto = tono(tetto, 0.1);
  }
  // La pianta: un rettangolo, più lungo nel verso del colmo.
  const a = p.girato ? L * 0.8 : L;
  const b = p.girato ? L : L * 0.8;
  const h = p.alto;
  const sinistro = muro;
  const destro = tono(muro, -0.24);
  faccia(sinistro, [-a, b, 0], [-a, -b, 0], [-a, -b, h], [-a, b, h]);
  faccia(destro, [-a, -b, 0], [a, -b, 0], [a, -b, h], [-a, -b, h]);
  // Finestre: due file sui palazzi, una sulle case; di notte alcune accese.
  if (!capannone && (notte || k * L > 3)) {
    const file = Math.max(1, Math.floor(h / 22));
    for (let f = 0; f < file; f++) {
      const z = (h * (f + 0.35)) / file;
      for (const t of [-0.55, 0.1]) {
        const su = notte ? 12 : 8;
        const accesa = notte && (p.tinta + f + (t > 0 ? 1 : 0)) % 3 !== 0;
        const vetro = notte ? (accesa ? '#ffd58a' : '#1b2036') : 'rgba(84, 62, 46, 0.62)';
        faccia(vetro, [-a, b * t, z], [-a, b * (t + 0.38), z], [-a, b * (t + 0.38), z + su], [-a, b * t, z + su]);
        faccia(vetro, [a * t, -b, z], [a * (t + 0.38), -b, z], [a * (t + 0.38), -b, z + su], [a * t, -b, z + su]);
      }
    }
  }
  // Il tetto sporge un poco; il colmo corre lungo il lato lungo.
  const s = 1.12;
  const [A, B] = [a * s, b * s];
  const colmo = h + L * (capannone ? 0.28 : 0.72);
  if (p.girato) {
    faccia(destro, [-a, -b, h], [a, -b, h], [0, -b, colmo]);
    faccia(tono(tetto, -0.22), [A, -B, h], [A, B, h], [0, B, colmo], [0, -B, colmo]);
    faccia(tono(tetto, 0.1), [-A, -B, h], [-A, B, h], [0, B, colmo], [0, -B, colmo]);
  } else {
    faccia(sinistro, [-a, -b, h], [-a, b, h], [-a, 0, colmo]);
    faccia(tono(tetto, 0.12), [-A, B, h], [A, B, h], [A, 0, colmo], [-A, 0, colmo]);
    faccia(tono(tetto, -0.14), [-A, -B, h], [A, -B, h], [A, 0, colmo], [-A, 0, colmo]);
  }
  if (p.genere === 'chiesa') {
    // Il campanile, accanto alla facciata.
    const t = 8;
    const [x, y, z] = [-a - 4, b + 4, 96];
    faccia(tono(muro, 0.05), [x - t, y + t, 0], [x - t, y - t, 0], [x - t, y - t, z], [x - t, y + t, z]);
    faccia(destro, [x - t, y - t, 0], [x + t, y - t, 0], [x + t, y - t, z], [x - t, y - t, z]);
    faccia(tono(tetto, 0.08), [x - t - 2, y + t + 2, z], [x - t - 2, y - t - 2, z], [x, y, z + 26]);
    faccia(tono(tetto, -0.2), [x - t - 2, y - t - 2, z], [x + t + 2, y - t - 2, z], [x, y, z + 26]);
  }
  return { tela, ax, ay };
}
