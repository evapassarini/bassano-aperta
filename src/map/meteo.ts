// Meteo vivo sulla mappa: che cosa cade, da che parte spinge il vento, dove passano le ombre
// delle nuvole e dove stanno gocce e fiocchi in un dato istante. Le funzioni di calcolo sono
// pure e dipendono solo dal tempo: chi guarda due volte lo stesso istante vede la stessa cosa.
// In fondo, le poche immagini da preparare una volta sola e il disegno delle particelle.

import type { Intensita, Precipitazione, StatoMeteo } from '../types';
import { conAlfa } from './palette';
import type { ColoriMeteo } from './palette';
import { ISO_X, ISO_Y } from './proiezione';
import type { Rettangolo } from './proiezione';

/** Al più tante righe di pioggia e tanti fiocchi sullo schermo, per quanto grande sia. */
export const MASSIMO_GOCCE = 2400;
export const MASSIMO_FIOCCHI = 1600;
/** Di quanto si inclina al più la pioggia, in gradi, con il vento forte e di traverso. */
export const INCLINAZIONE_MASSIMA = 25;
/** Con questo vento, in m/s, la pioggia ha già l'inclinazione massima. */
const VENTO_PIENO_MS = 12;
/** Quante particelle restano nell'immagine ferma (meno movimento): circa il 40%. */
export const QUOTA_FERMA = 0.4;
/** Gocce e fiocchi per milione di pixel CSS, per intensità 0, 1, 2, 3. */
const GOCCE_PER_MEGAPIXEL = [0, 420, 900, 1500];
const FIOCCHI_PER_MEGAPIXEL = [0, 380, 760, 1200];
/** Raggio dei fiocchi in pixel CSS: piccoli e lontani, medi, grandi e vicini. */
export const RAGGI_FIOCCHI = [1.8, 2.8, 4] as const;
/** Ogni quanto, al più, si ridisegna la mappa per le ombre delle nuvole che passano. */
export const INTERVALLO_OMBRE_MS = 250;
/** Senza ombre in vista ci si ricontrolla ogni tanto: un'ombra può entrare nella vista. */
export const CONTROLLO_OMBRE_MS = 2000;
/** Lato della griglia delle ombre delle nuvole, in unità isometriche (circa 650 m). */
const PASSO_OMBRE = 520;
/** Le ombre sfumano allontanandosi: da questo zoom in giù non si vedono più. */
export const ZOOM_OMBRE = { da: 0.08, a: 0.18 };
/** Se la vista copre più celle di così, niente ombre (schermi enormi molto da lontano). */
const CELLE_OMBRE_MASSIME = 4000;
/**
 * Senza la direzione del vento le ombre vanno verso est, come fanno più spesso le nuvole alle
 * nostre latitudini. La pioggia invece cade dritta: inclinarla sarebbe inventare.
 */
const VENTO_DA_SENZA_DATO = 270;

/** Numero stabile tra 0 e 1 da tre interi: sempre lo stesso per gli stessi numeri. */
function caso(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(b ^ 0x6c8e9cf5, 0x85ebca6b) ^ Math.imul(c + 7, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Resto sempre positivo, anche per numeri negativi. */
function modulo(a: number, b: number): number {
  const r = a % b;
  return r < 0 ? r + b : r;
}

/**
 * Che cosa cade e quanto forte: una regola sola per particelle, velo, codice e animazione. Il
 * temporale è pioggia forte (anche se la lettura non dice pioggia); con la pioggia o la neve
 * l'intensità è almeno 1.
 */
export function cheCosaCade(stato: StatoMeteo | null): { genere: Precipitazione; forza: Intensita } {
  if (!stato) return { genere: 'nessuna', forza: 0 };
  let genere = stato.precipitazione;
  if (stato.temporale && genere === 'nessuna') genere = 'pioggia';
  if (genere !== 'pioggia' && genere !== 'neve') return { genere: 'nessuna', forza: 0 };
  const letta = Number.isFinite(stato.intensita) ? Math.round(stato.intensita) : 1;
  const forza = (stato.temporale ? 3 : Math.max(1, Math.min(3, letta))) as Intensita;
  return { genere, forza };
}

/** true se cade pioggia o neve: serve la tela delle particelle. */
export function cadeQualcosa(stato: StatoMeteo | null): boolean {
  return cheCosaCade(stato).genere !== 'nessuna';
}

/**
 * Codice breve per l'attributo data-meteo del canvas: "temporale", "pioggia-2", "neve-1", oppure
 * il cielo ("sereno", "nebbia"...). undefined senza meteo.
 */
export function codiceMeteo(stato: StatoMeteo | null): string | undefined {
  if (!stato) return undefined;
  const { genere, forza } = cheCosaCade(stato);
  if (genere === 'nessuna') return stato.cielo;
  if (genere === 'pioggia' && stato.temporale) return 'temporale';
  return `${genere}-${forza}`;
}

/** true se due stati si disegnano allo stesso modo (stessi campi, stessi valori). */
export function stessoMeteo(a: StatoMeteo | null, b: StatoMeteo | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.cielo === b.cielo &&
    a.precipitazione === b.precipitazione &&
    a.intensita === b.intensita &&
    a.temporale === b.temporale &&
    a.ventoMs === b.ventoMs &&
    a.ventoDa === b.ventoDa
  );
}

/**
 * Quanto pesa il velo del cielo coperto (moltiplica `velo.alfa` della tavolozza): 1 con il cielo
 * coperto, di più con la pioggia o la neve forte, 0 se il cielo non è coperto e non cade niente.
 */
export function forzaVelo(stato: StatoMeteo | null): number {
  if (!stato) return 0;
  const { genere, forza } = cheCosaCade(stato);
  const base = stato.cielo === 'coperto' ? 1 : 0;
  if (genere === 'nessuna') return base;
  return Math.max(base, 0.6 + 0.25 * forza + (stato.temporale ? 0.2 : 0));
}

/** Verso cui spinge il vento, in metri locali (x verso est, y verso nord), lungo 1. */
function versoDelVento(ventoDa: number): { x: number; y: number } {
  // Il vento viene DA ventoDa (0 = da nord, 90 = da est) e spinge dalla parte opposta.
  const r = (ventoDa * Math.PI) / 180;
  return { x: -Math.sin(r), y: -Math.cos(r) };
}

/**
 * Quanto il vento spinge di lato sullo schermo, tra -1 (verso sinistra) e 1 (verso destra),
 * per un vento che viene da `ventoDa` gradi. Il verso sul terreno passa per la proiezione
 * isometrica: nord in alto a sinistra, est in alto a destra. Un vento che spinge verso
 * nord-est o sud-ovest va verso il fondo o verso chi guarda, e di lato non sposta nulla.
 */
export function ventoDiLato(ventoDa: number): number {
  const v = versoDelVento(ventoDa);
  return (v.x - v.y) * ISO_X;
}

/**
 * Inclinazione della pioggia in radianti: positiva se le gocce, cadendo, vanno verso destra.
 * Cresce con il vento fino a INCLINAZIONE_MASSIMA gradi; senza direzione del vento, zero.
 */
export function inclinazionePioggia(stato: StatoMeteo): number {
  if (stato.ventoDa === null || !Number.isFinite(stato.ventoDa) || !(stato.ventoMs > 0)) return 0;
  const forza = Math.min(1, stato.ventoMs / VENTO_PIENO_MS);
  return ((INCLINAZIONE_MASSIMA * Math.PI) / 180) * forza * ventoDiLato(stato.ventoDa);
}

/** Quante gocce o quanti fiocchi per uno schermo di queste misure (pixel CSS). */
export function quanteParticelle(stato: StatoMeteo | null, larghezza: number, altezza: number, quota = 1): number {
  const { genere, forza } = cheCosaCade(stato);
  if (genere === 'nessuna' || !(larghezza > 0) || !(altezza > 0)) return 0;
  const megapixel = (larghezza * altezza) / 1e6;
  const fitte = genere === 'pioggia' ? GOCCE_PER_MEGAPIXEL[forza] : FIOCCHI_PER_MEGAPIXEL[forza];
  const massimo = genere === 'pioggia' ? MASSIMO_GOCCE : MASSIMO_FIOCCHI;
  return Math.min(massimo, Math.round(fitte * megapixel * Math.max(0, Math.min(1, quota))));
}

export interface Particelle {
  /**
   * Righe di pioggia [x0, y0, x1, y1, ...] in pixel CSS (dalla coda alla testa): prima le
   * lontane, più sottili e lente, poi le vicine.
   */
  gocce: [Float32Array, Float32Array];
  /** Fiocchi di neve [x, y, ...] in pixel CSS, per taglia: piccoli, medi, grandi (RAGGI_FIOCCHI). */
  fiocchi: [Float32Array, Float32Array, Float32Array];
}

const VUOTO = new Float32Array(0);

/**
 * Gocce o fiocchi sullo schermo all'istante `tempoMs`. Ogni particella ha numeri fissi (il suo
 * indice): cade, esce in basso e riparte dall'alto in una colonna nuova. Con il vento scorre di
 * lato, e se esce da un lato rientra dall'altro, appena fuori vista: la fittezza sullo schermo
 * non cambia con il vento. `quota` sfoltisce (QUOTA_FERMA per l'immagine ferma).
 */
export function particelle(
  stato: StatoMeteo | null,
  larghezza: number,
  altezza: number,
  tempoMs: number,
  quota = 1,
): Particelle {
  const esito: Particelle = { gocce: [VUOTO, VUOTO], fiocchi: [VUOTO, VUOTO, VUOTO] };
  const n = quanteParticelle(stato, larghezza, altezza, quota);
  if (!stato || n === 0) return esito;
  const { genere, forza } = cheCosaCade(stato);
  const t = (Number.isFinite(tempoMs) ? tempoMs : 0) / 1000;
  if (genere === 'pioggia') {
    const a = inclinazionePioggia(stato);
    const tan = Math.tan(a);
    const ux = Math.sin(a);
    const uy = Math.cos(a);
    const lontane = new Float32Array(n * 4);
    const vicine = new Float32Array(n * 4);
    let l = 0;
    let v = 0;
    for (let i = 0; i < n; i++) {
      const vicina = i % 3 === 0;
      // Righe corte: lunghe e tutte uguali sembrano trattini di una scritta che scorre.
      const lunghezza = vicina ? 17 + 9 * caso(i, 1, 11) : 9 + 6 * caso(i, 1, 11);
      // Pixel al secondo lungo la riga; con la pioggia forte un poco più svelta.
      const velocita = (vicina ? 950 + 350 * caso(i, 2, 11) : 650 + 250 * caso(i, 2, 11)) * (0.9 + 0.05 * forza);
      const corsa = altezza + 2 * lunghezza;
      const fatta = caso(i, 3, 11) * corsa + velocita * uy * t;
      const giro = Math.floor(fatta / corsa);
      const y = modulo(fatta, corsa) - lunghezza;
      // La colonna cambia a ogni caduta e il vento la fa scorrere di lato. Chi esce da un lato
      // rientra dall'altro quando è tutta fuori vista (oltre `margine`): così, con o senza vento,
      // le gocce restano tutte sullo schermo. Senza vento non scorre nulla e il margine non serve.
      const margine = tan === 0 ? 0 : lunghezza * Math.abs(ux) + 2;
      const fascia = larghezza + 2 * margine;
      const x = modulo(caso(i, giro, 12) * fascia + (y + lunghezza) * tan, fascia) - margine;
      const lista = vicina ? vicine : lontane;
      const k = vicina ? v : l;
      lista[k] = x - lunghezza * ux;
      lista[k + 1] = y - lunghezza * uy;
      lista[k + 2] = x;
      lista[k + 3] = y;
      if (vicina) v += 4;
      else l += 4;
    }
    esito.gocce = [lontane.subarray(0, l), vicine.subarray(0, v)];
    return esito;
  }
  // Neve: scende piano, ondeggia di lato e il vento la porta un poco.
  const deriva =
    stato.ventoDa !== null && Number.isFinite(stato.ventoDa) && stato.ventoMs > 0
      ? 40 * Math.min(1, stato.ventoMs / VENTO_PIENO_MS) * ventoDiLato(stato.ventoDa)
      : 0;
  const tagli = [new Float32Array(n * 2), new Float32Array(n * 2), new Float32Array(n * 2)];
  const pieni = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const h = caso(i, 0, 21);
    const taglia = h < 0.45 ? 0 : h < 0.8 ? 1 : 2;
    const raggio = RAGGI_FIOCCHI[taglia];
    // I fiocchi grandi sono più vicini: scendono e si spostano più in fretta.
    const velocita = [28, 42, 60][taglia] + [12, 16, 20][taglia] * caso(i, 1, 21);
    const spinta = deriva * [0.6, 0.8, 1][taglia];
    const corsa = altezza + 4 * raggio;
    const fatta = caso(i, 2, 21) * corsa + velocita * t;
    const giro = Math.floor(fatta / corsa);
    const y = modulo(fatta, corsa) - 2 * raggio;
    const durata = (y + 2 * raggio) / velocita;
    const ampiezza = 5 + 10 * caso(i, 3, 21);
    const pulsazione = 0.5 + 0.6 * caso(i, 4, 21);
    const fase = caso(i, 5, 21) * Math.PI * 2;
    // Come per la pioggia: il vento fa scorrere la colonna, il fiocco ondeggia, e chi esce da un
    // lato rientra dall'altro quando è tutto fuori vista (il fiocco disegnato è largo 3 raggi).
    const margine = 2 * raggio;
    const fascia = larghezza + 2 * margine;
    const x = modulo(caso(i, giro, 22) * fascia + spinta * durata + ampiezza * Math.sin(pulsazione * t + fase), fascia) - margine;
    const k = pieni[taglia];
    tagli[taglia][k] = x;
    tagli[taglia][k + 1] = y;
    pieni[taglia] = k + 2;
  }
  esito.fiocchi = [tagli[0].subarray(0, pieni[0]), tagli[1].subarray(0, pieni[1]), tagli[2].subarray(0, pieni[2])];
  return esito;
}

// --- ombre delle nuvole ------------------------------------------------------------

export interface OmbraNuvola {
  /** Centro sul piano isometrico. */
  sx: number;
  sy: number;
  /** Larghezza sul piano isometrico; l'altezza è la metà (un tondo a terra visto di sbieco). */
  larghezza: number;
  /** Quanto è scura, tra 0 e 1 (moltiplica `ombre.alfa` della tavolozza). */
  alfa: number;
}

/** Con che cielo passano ombre di nuvole, e quanto fitte: quota di celle con una nuvola. */
function fittezzaOmbre(stato: StatoMeteo | null): number {
  if (!stato) return 0;
  if (stato.cielo === 'poco-nuvoloso') return 0.3;
  if (stato.cielo === 'nuvoloso') return 0.72;
  return 0;
}

/**
 * Di quanto si sono spostate le ombre all'istante `tempoMs`, in unità isometriche: vanno
 * piano, con il vento, più svelte se il vento è forte (da 2 a 9 metri al secondo sul terreno).
 */
export function derivaOmbre(stato: StatoMeteo, tempoMs: number): { sx: number; sy: number } {
  const verso = versoDelVento(stato.ventoDa !== null && Number.isFinite(stato.ventoDa) ? stato.ventoDa : VENTO_DA_SENZA_DATO);
  const vento = Number.isFinite(stato.ventoMs) ? Math.max(0, stato.ventoMs) : 0;
  const metri = ((2 + 0.6 * Math.min(vento, VENTO_PIENO_MS)) * (Number.isFinite(tempoMs) ? tempoMs : 0)) / 1000;
  const x = verso.x * metri;
  const y = verso.y * metri;
  return { sx: (x - y) * ISO_X, sy: -(x + y) * ISO_Y };
}

/**
 * Le ombre delle nuvole che cadono nel riquadro visibile (unità isometriche). Stanno su una
 * griglia grande del mondo con posizioni fisse per cella, e la griglia intera scivola con il
 * vento. Senza `tempoMs` stanno ferme. Ogni nuvola è fatta di tre macchie morbide.
 */
export function ombreInVista(stato: StatoMeteo | null, visibile: Rettangolo, zoom: number, tempoMs?: number): OmbraNuvola[] {
  const quota = fittezzaOmbre(stato);
  if (!stato || quota === 0) return [];
  const presenza = Math.max(0, Math.min(1, (zoom - ZOOM_OMBRE.da) / (ZOOM_OMBRE.a - ZOOM_OMBRE.da)));
  if (presenza === 0) return [];
  const d = derivaOmbre(stato, tempoMs ?? 0);
  // Le celle si scelgono nel riquadro spostato all'indietro, poi le macchie si spostano avanti.
  const margine = PASSO_OMBRE * 1.2;
  const i0 = Math.floor((visibile.minX - d.sx - margine) / PASSO_OMBRE);
  const i1 = Math.floor((visibile.maxX - d.sx + margine) / PASSO_OMBRE);
  const j0 = Math.floor((visibile.minY - d.sy - margine) / PASSO_OMBRE);
  const j1 = Math.floor((visibile.maxY - d.sy + margine) / PASSO_OMBRE);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > CELLE_OMBRE_MASSIME) return [];
  const forte = stato.cielo === 'nuvoloso' ? 1 : 0.8;
  const esito: OmbraNuvola[] = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (caso(i, j, 31) >= quota) continue;
      const cx = (i + 0.15 + 0.7 * caso(i, j, 32)) * PASSO_OMBRE + d.sx;
      const cy = (j + 0.15 + 0.7 * caso(i, j, 33)) * PASSO_OMBRE + d.sy;
      const grande = PASSO_OMBRE * (0.55 + 0.35 * caso(i, j, 34));
      for (let m = 0; m < 3; m++) {
        // Tre macchie in fila un poco storta: la nuvola non è un ovale perfetto.
        const sx = cx + (m - 1) * grande * (0.32 + 0.12 * caso(i, j, 40 + m));
        const sy = cy + (caso(i, j, 50 + m) - 0.5) * grande * 0.22;
        const larghezza = grande * (m === 1 ? 0.95 : 0.62 + 0.2 * caso(i, j, 60 + m));
        if (
          sx + larghezza / 2 < visibile.minX ||
          sx - larghezza / 2 > visibile.maxX ||
          sy + larghezza / 4 < visibile.minY ||
          sy - larghezza / 4 > visibile.maxY
        ) {
          continue;
        }
        esito.push({ sx, sy, larghezza, alfa: presenza * forte * (m === 1 ? 1 : 0.8) });
      }
    }
  }
  return esito;
}

// --- immagini da preparare una volta -----------------------------------------------

function tela(larghezza: number, altezza: number): { tela: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const t = document.createElement('canvas');
  t.width = larghezza;
  t.height = altezza;
  const ctx = t.getContext('2d');
  return ctx ? { tela: t, ctx } : null;
}

/** Una macchia tonda e morbida, piena al centro: l'ombra di una nuvola, da riusare per tutte. */
export function creaOmbraNuvola(colore: string): HTMLCanvasElement | null {
  const t = tela(128, 128);
  if (!t) return null;
  const g = t.ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, conAlfa(colore, 1));
  g.addColorStop(0.45, conAlfa(colore, 0.75));
  g.addColorStop(0.8, conAlfa(colore, 0.22));
  g.addColorStop(1, conAlfa(colore, 0));
  t.ctx.fillStyle = g;
  t.ctx.fillRect(0, 0, 128, 128);
  return t.tela;
}

/**
 * La nebbia più fitta in alto: una striscia con la sfumatura dall'alto in basso, da stirare su
 * tutto lo schermo. Non dipende dalla misura dello schermo, solo dal colore.
 */
export function creaNebbia(colore: string): HTMLCanvasElement | null {
  const t = tela(4, 256);
  if (!t) return null;
  const g = t.ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, conAlfa(colore, 1));
  g.addColorStop(0.4, conAlfa(colore, 0.55));
  g.addColorStop(0.75, conAlfa(colore, 0.15));
  g.addColorStop(1, conAlfa(colore, 0));
  t.ctx.fillStyle = g;
  t.ctx.fillRect(0, 0, 4, 256);
  return t.tela;
}

/** Un fiocco di neve: chiaro e morbido, con un filo d'ombra perché si veda anche sulla carta chiara. */
export function creaFiocco(colore: string, bordo: string): HTMLCanvasElement | null {
  const t = tela(32, 32);
  if (!t) return null;
  const ombra = t.ctx.createRadialGradient(16, 17, 0, 16, 17, 16);
  ombra.addColorStop(0, conAlfa(bordo, 0.3));
  ombra.addColorStop(1, conAlfa(bordo, 0));
  t.ctx.fillStyle = ombra;
  t.ctx.fillRect(0, 0, 32, 32);
  const g = t.ctx.createRadialGradient(16, 16, 0, 16, 16, 11);
  g.addColorStop(0, conAlfa(colore, 1));
  g.addColorStop(0.55, conAlfa(colore, 0.85));
  g.addColorStop(1, conAlfa(colore, 0));
  t.ctx.fillStyle = g;
  t.ctx.fillRect(0, 0, 32, 32);
  return t.tela;
}

/**
 * Disegna gocce e fiocchi su un contesto già scalato ai pixel CSS. La pioggia è un tratto solo
 * per strato (lontane e vicine); la neve usa l'immagine `fiocco` in tre misure.
 */
export function disegnaParticelle(
  ctx: CanvasRenderingContext2D,
  p: Particelle,
  colori: ColoriMeteo,
  fiocco: HTMLCanvasElement | null,
): void {
  // Ogni goccia sfuma dalla coda alla testa: tre pezzi con tre trasparenze, un tratto per pezzo.
  // Sottili e leggere, così si legge pioggia e non righe scritte.
  const spessori = [0.9, 1.3];
  const pesi = [0.6, 1];
  const pezzi = [
    { da: 0, a: 0.4, alfa: 0.2 },
    { da: 0.4, a: 0.75, alfa: 0.55 },
    { da: 0.75, a: 1, alfa: 1 },
  ];
  ctx.strokeStyle = colori.pioggia.colore;
  ctx.lineCap = 'round';
  for (let s = 0; s < 2; s++) {
    const g = p.gocce[s];
    if (g.length === 0) continue;
    ctx.lineWidth = spessori[s];
    for (const pezzo of pezzi) {
      const percorso = new Path2D();
      for (let k = 0; k + 3 < g.length; k += 4) {
        const dx = g[k + 2] - g[k];
        const dy = g[k + 3] - g[k + 1];
        percorso.moveTo(g[k] + dx * pezzo.da, g[k + 1] + dy * pezzo.da);
        percorso.lineTo(g[k] + dx * pezzo.a, g[k + 1] + dy * pezzo.a);
      }
      ctx.globalAlpha = colori.pioggia.alfa * pesi[s] * pezzo.alfa;
      ctx.stroke(percorso);
    }
  }
  if (fiocco) {
    const pesiNeve = [0.6, 0.82, 1];
    for (let s = 0; s < 3; s++) {
      const f = p.fiocchi[s];
      if (f.length === 0) continue;
      // L'immagine ha il fiocco nel cerchio interno: il lato è circa tre volte il raggio.
      const lato = RAGGI_FIOCCHI[s] * 3;
      ctx.globalAlpha = colori.neve.alfa * pesiNeve[s];
      for (let k = 0; k + 1 < f.length; k += 2) ctx.drawImage(fiocco, f[k] - lato / 2, f[k + 1] - lato / 2, lato, lato);
    }
  }
  ctx.globalAlpha = 1;
}
