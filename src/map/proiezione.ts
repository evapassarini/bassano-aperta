// Proiezione: gradi <-> metri locali <-> piano isometrico <-> pixel dello schermo.
// Solo funzioni pure, nessun accesso al DOM. Le formule sono quelle di docs/SPEC.md.

import { ORIGINE, RIQUADRO } from '../types';
import type { AreaLibera, LonLat, Metri } from '../types';

/** Metri per grado di longitudine all'equatore e per grado di latitudine. */
export const METRI_PER_GRADO_LON = 111320;
export const METRI_PER_GRADO_LAT = 110574;

/** Coefficienti dell'isometria 2:1. */
export const ISO_X = 0.7071;
export const ISO_Y = 0.35355;
export const ISO_Z = 0.8165;

const RAD = Math.PI / 180;

/** Un punto sul piano isometrico (unità: metri "schiacciati", non pixel). */
export interface Iso {
  sx: number;
  sy: number;
}

/** Un punto sullo schermo, in pixel CSS dall'angolo in alto a sinistra del canvas. */
export interface Pixel {
  px: number;
  py: number;
}

/** Camera: centro sul terreno in metri locali, zoom in pixel per unità isometrica. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** Dimensioni del canvas in pixel CSS. */
export interface Vista {
  larghezza: number;
  altezza: number;
  /** Per le foto, più larghe dello schermo: la misura vera, che decide quanto dettaglio mostrare. */
  schermo?: { larghezza: number; altezza: number };
}

export interface Rettangolo {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// --- gradi <-> metri locali -------------------------------------------------

export function lonLatInMetri(p: LonLat, origine: LonLat = ORIGINE): Metri {
  return {
    x: (p.lon - origine.lon) * METRI_PER_GRADO_LON * Math.cos(origine.lat * RAD),
    y: (p.lat - origine.lat) * METRI_PER_GRADO_LAT,
  };
}

export function metriInLonLat(m: Metri, origine: LonLat = ORIGINE): LonLat {
  return {
    lon: origine.lon + m.x / (METRI_PER_GRADO_LON * Math.cos(origine.lat * RAD)),
    lat: origine.lat + m.y / METRI_PER_GRADO_LAT,
  };
}

// --- metri locali <-> piano isometrico --------------------------------------

/** Nord in alto a sinistra, est in alto a destra; z è l'altezza dal suolo. */
export function metriInIso(x: number, y: number, z = 0): Iso {
  return { sx: (x - y) * ISO_X, sy: -(x + y) * ISO_Y - z * ISO_Z };
}

/** Inverso sul piano del terreno (z = 0). */
export function isoInMetri(sx: number, sy: number): Metri {
  const a = sx / ISO_X; // x - y
  const b = -sy / ISO_Y; // x + y
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Di quante unità isometriche sale sullo schermo un'altezza in metri. */
export function altezzaInIso(z: number): number {
  return z * ISO_Z;
}

/**
 * Chiave di profondità di un punto sul terreno: più è grande, più il punto è
 * lontano (a nord-est) e prima va disegnato.
 */
export function profondita(x: number, y: number): number {
  return x + y;
}

// --- pianta 2D ---------------------------------------------------------------

/** In 2D un metro vale tanti pixel a zoom 1, in ogni direzione: la stessa superficie dell'isometria. */
export const SCALA_PIANTA = Math.SQRT1_2;

let piatta = false;

/**
 * Passa dalla mappa isometrica alla pianta 2D di «15 minuti» e viceversa. Riguarda solo il
 * passaggio dal terreno allo schermo: le forme preparate per l'isometria non cambiano.
 */
export function impostaPianta(si: boolean): void {
  piatta = si;
}

export function inPianta(): boolean {
  return piatta;
}

/** Dal terreno al piano che si vede sullo schermo: quello isometrico oppure la pianta, dove l'altezza non conta. */
export function metriInPiano(x: number, y: number, z = 0): Iso {
  return piatta ? { sx: x * SCALA_PIANTA, sy: -y * SCALA_PIANTA } : metriInIso(x, y, z);
}

export function pianoInMetri(sx: number, sy: number): Metri {
  return piatta ? { x: sx / SCALA_PIANTA, y: -sy / SCALA_PIANTA } : isoInMetri(sx, sy);
}

// --- piano isometrico <-> schermo -------------------------------------------

export function isoInSchermo(sx: number, sy: number, camera: Camera, vista: Vista): Pixel {
  const c = metriInIso(camera.x, camera.y);
  return {
    px: vista.larghezza / 2 + (sx - c.sx) * camera.zoom,
    py: vista.altezza / 2 + (sy - c.sy) * camera.zoom,
  };
}

export function metriInSchermo(
  x: number,
  y: number,
  z: number,
  camera: Camera,
  vista: Vista,
): Pixel {
  const p = metriInPiano(x, y, z);
  const c = metriInPiano(camera.x, camera.y);
  return {
    px: vista.larghezza / 2 + (p.sx - c.sx) * camera.zoom,
    py: vista.altezza / 2 + (p.sy - c.sy) * camera.zoom,
  };
}

/** Dal pixel al punto del terreno (z = 0) che gli sta sotto. */
export function schermoInMetri(px: number, py: number, camera: Camera, vista: Vista): Metri {
  const c = metriInPiano(camera.x, camera.y);
  return pianoInMetri(
    c.sx + (px - vista.larghezza / 2) / camera.zoom,
    c.sy + (py - vista.altezza / 2) / camera.zoom,
  );
}

/** Uno spostamento in pixel tradotto in spostamento sul terreno, in metri. */
export function spostamentoInMetri(dpx: number, dpy: number, zoom: number): Metri {
  return pianoInMetri(dpx / zoom, dpy / zoom);
}

/** Il rettangolo del piano isometrico che la camera inquadra. */
export function riquadroVisibile(camera: Camera, vista: Vista, margine = 0): Rettangolo {
  const c = metriInIso(camera.x, camera.y);
  const mezzaL = vista.larghezza / 2 / camera.zoom + margine;
  const mezzaA = vista.altezza / 2 / camera.zoom + margine;
  return { minX: c.sx - mezzaL, minY: c.sy - mezzaA, maxX: c.sx + mezzaL, maxY: c.sy + mezzaA };
}

/**
 * Nuova camera con lo zoom cambiato tenendo fermo il punto del terreno che sta
 * sotto il pixel indicato (il cursore, o il centro di un pizzico).
 */
export function zoomAttorno(
  camera: Camera,
  vista: Vista,
  px: number,
  py: number,
  nuovoZoom: number,
): Camera {
  const fermo = schermoInMetri(px, py, camera, vista);
  const d = spostamentoInMetri(px - vista.larghezza / 2, py - vista.altezza / 2, nuovoZoom);
  return { x: fermo.x - d.x, y: fermo.y - d.y, zoom: nuovoZoom };
}

/** La camera che, allo zoom dato, mette il punto del terreno `m` sotto il pixel indicato. */
export function cameraConPuntoSotto(m: Metri, zoom: number, vista: Vista, px: number, py: number): Camera {
  const d = spostamentoInMetri(px - vista.larghezza / 2, py - vista.altezza / 2, zoom);
  return { x: m.x - d.x, y: m.y - d.y, zoom };
}

/** Sotto questa misura, in pixel, una fascia libera non conta: il luogo non ci starebbe. */
const LATO_LIBERO_MINIMO = 80;

/**
 * Il centro della parte di mappa che i pannelli lasciano libera: lì va messo un luogo perché
 * si veda. Senza area, o dove la fascia libera è troppo stretta, vale il centro della vista.
 */
export function centroLibero(vista: Vista, libera?: AreaLibera | null): Pixel {
  const centro = { px: vista.larghezza / 2, py: vista.altezza / 2 };
  if (!libera) return centro;
  const dentro = (v: number, massimo: number): number => (Number.isFinite(v) ? Math.min(massimo, Math.max(0, v)) : Number.NaN);
  const sinistra = dentro(libera.sinistra, vista.larghezza);
  const destra = dentro(libera.destra, vista.larghezza);
  const alto = dentro(libera.alto, vista.altezza);
  const basso = dentro(libera.basso, vista.altezza);
  if (destra - sinistra >= LATO_LIBERO_MINIMO) centro.px = (sinistra + destra) / 2;
  if (basso - alto >= LATO_LIBERO_MINIMO) centro.py = (alto + basso) / 2;
  return centro;
}

// --- area dei dati -----------------------------------------------------------

/** Il riquadro dei dati in metri locali. */
export function riquadroInMetri(
  r: { ovest: number; sud: number; est: number; nord: number } = RIQUADRO,
): Rettangolo {
  const so = lonLatInMetri({ lon: r.ovest, lat: r.sud });
  const ne = lonLatInMetri({ lon: r.est, lat: r.nord });
  return { minX: so.x, minY: so.y, maxX: ne.x, maxY: ne.y };
}

/** I quattro angoli di un rettangolo in metri, proiettati: SO, SE, NE, NO. */
export function angoliInIso(r: Rettangolo): Iso[] {
  return [
    metriInIso(r.minX, r.minY),
    metriInIso(r.maxX, r.minY),
    metriInIso(r.maxX, r.maxY),
    metriInIso(r.minX, r.maxY),
  ];
}

/**
 * Contorno delle nuvole che chiudono la mappa (vedi nuvole.ts), in metri: di quanto sta
 * dentro il bordo dei dati, di quanto ondeggia e che raggio hanno i suoi angoli.
 */
export const BORDO_NUVOLE = { rientro: 240, onda: 130, raggio: 1100 } as const;

/**
 * Di quanti metri il centro della camera deve restare dentro il bordo dei dati: oltre il
 * contorno delle nuvole non c'è nulla da vedere, quindi le nuvole possono occupare al più
 * la fascia esterna dello schermo. Mai più del 45% del lato corto dell'area, così a zoom
 * basso ci si può ancora muovere.
 */
export function margineCamera(area: Rettangolo, zoom: number, vista: Vista): number {
  const mezzo = Math.min(vista.larghezza, vista.altezza) / 2;
  // Un metro verso est o verso nord sono circa 0,79 unità sullo schermo a zoom 1.
  const metri = (0.68 * mezzo) / (Math.hypot(ISO_X, ISO_Y) * Math.max(zoom, 1e-6));
  const tetto = 0.45 * Math.min(area.maxX - area.minX, area.maxY - area.minY);
  return Math.max(0, Math.min(tetto, BORDO_NUVOLE.rientro + metri));
}

/**
 * Tiene il centro della camera dentro l'area dei dati e lo zoom tra i limiti. Con `vista`
 * il centro resta dentro il contorno delle nuvole, angoli tondi compresi, quanto basta a non
 * riempire lo schermo di sole nuvole.
 */
export function limitaCamera(
  camera: Camera,
  area: Rettangolo,
  zoomMin: number,
  zoomMax: number,
  vista?: Vista,
): Camera {
  const zoom = Math.min(zoomMax, Math.max(zoomMin, camera.zoom));
  const m = vista ? margineCamera(area, zoom, vista) : 0;
  let x = Math.min(area.maxX - m, Math.max(area.minX + m, camera.x));
  let y = Math.min(area.maxY - m, Math.max(area.minY + m, camera.y));
  const raggio = vista ? Math.max(0, BORDO_NUVOLE.raggio - m) : 0;
  if (raggio > 0) {
    // Negli angoli il limite è un arco: il centro non entra nello spicchio coperto di nuvole.
    const cx = (area.minX + area.maxX) / 2;
    const cy = (area.minY + area.maxY) / 2;
    const ax = (area.maxX - area.minX) / 2 - m - raggio;
    const ay = (area.maxY - area.minY) / 2 - m - raggio;
    const dx = Math.abs(x - cx) - ax;
    const dy = Math.abs(y - cy) - ay;
    if (ax >= 0 && ay >= 0 && dx > 0 && dy > 0) {
      const d = Math.hypot(dx, dy);
      if (d > raggio) {
        x = cx + Math.sign(x - cx) * (ax + (dx / d) * raggio);
        y = cy + Math.sign(y - cy) * (ay + (dy / d) * raggio);
      }
    }
  }
  return { x, y, zoom };
}

/** Lo zoom a cui l'intera area dei dati entra nella vista. */
export function zoomPerContenere(area: Rettangolo, vista: Vista): number {
  const a = angoliInIso(area);
  const larghezza = a[1].sx - a[3].sx; // da NO a SE
  const altezza = a[0].sy - a[2].sy; // da NE a SO
  return Math.min(vista.larghezza / larghezza, vista.altezza / altezza);
}
