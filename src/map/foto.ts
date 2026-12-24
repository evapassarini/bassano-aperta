// La mappa di «15 minuti» come fotografia. Disegnare città, quartieri e casette costa: si fa una
// volta sola, su una tela un poco più grande dello schermo. Trascinando e zoomando si sposta
// quella tela; quando ci si ferma, se serve, se ne fa una nuova.
import type { Camera, Vista } from './proiezione';
import { metriInPiano } from './proiezione';

export interface Foto {
  tela: HTMLCanvasElement;
  camera: Camera;
  /** La parte di mappa ritratta, in pixel CSS: più larga dello schermo. */
  vista: Vista;
  densita: number;
}

/** Quanto la foto è più grande dello schermo, per lato. */
export const ABBONDANZA = 1.3;
/** Oltre questo ingrandimento la foto si vedrebbe sfocata (o troppo fitta): se ne fa un'altra. */
const SCALA_MASSIMA = 1.12;
const SCALA_MINIMA = 0.8;

/** Dove cade la foto sullo schermo: angolo in alto a sinistra e scala, in pixel CSS. */
export function postoFoto(f: Pick<Foto, 'camera' | 'vista'>, camera: Camera, vista: Vista): { x: number; y: number; scala: number } {
  const scala = camera.zoom / f.camera.zoom;
  const a = metriInPiano(f.camera.x, f.camera.y);
  const b = metriInPiano(camera.x, camera.y);
  return {
    x: (a.sx - b.sx) * camera.zoom + vista.larghezza / 2 - (f.vista.larghezza / 2) * scala,
    y: (a.sy - b.sy) * camera.zoom + vista.altezza / 2 - (f.vista.altezza / 2) * scala,
    scala,
  };
}

/** true se la foto copre tutto lo schermo ed è abbastanza nitida. */
export function fotoBasta(f: Pick<Foto, 'camera' | 'vista'>, camera: Camera, vista: Vista, scalaMassima = SCALA_MASSIMA, scalaMinima = SCALA_MINIMA): boolean {
  const p = postoFoto(f, camera, vista);
  if (p.scala > scalaMassima || p.scala < scalaMinima) return false;
  return (
    p.x <= 0.5 &&
    p.y <= 0.5 &&
    p.x + f.vista.larghezza * p.scala >= vista.larghezza - 0.5 &&
    p.y + f.vista.altezza * p.scala >= vista.altezza - 0.5
  );
}

export function posaFoto(ctx: CanvasRenderingContext2D, f: Foto, camera: Camera, vista: Vista, densita: number, alfa: number): void {
  if (alfa <= 0 || f.tela.width < 1) return;
  const p = postoFoto(f, camera, vista);
  ctx.setTransform(densita, 0, 0, densita, 0, 0);
  ctx.globalAlpha = alfa;
  // Alla stessa grandezza si posa su pixel interi: resta nitida.
  const intero = Math.abs(p.scala - 1) < 1e-4;
  const x = intero ? Math.round(p.x * densita) / densita : p.x;
  const y = intero ? Math.round(p.y * densita) / densita : p.y;
  ctx.drawImage(f.tela, x, y, f.vista.larghezza * p.scala, f.vista.altezza * p.scala);
  ctx.globalAlpha = 1;
}
