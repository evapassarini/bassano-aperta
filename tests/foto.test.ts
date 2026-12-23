import { describe, expect, it } from 'vitest';
import { ABBONDANZA, fotoBasta, postoFoto } from '../src/map/foto';
import { metriInSchermo, spostamentoInMetri } from '../src/map/proiezione';

const vista = { larghezza: 1000, altezza: 700 };
const larga = { larghezza: vista.larghezza * ABBONDANZA, altezza: vista.altezza * ABBONDANZA };
const camera = { x: 120, y: -340, zoom: 0.4 };
const foto = { camera, vista: larga };
const spostata = (dx: number, dy: number) => {
  const d = spostamentoInMetri(dx, dy, camera.zoom);
  return { x: camera.x + d.x, y: camera.y + d.y, zoom: camera.zoom };
};

describe('la foto della mappa', () => {
  it('mette ogni punto dove lo metterebbe il disegno vero, anche spostata e ingrandita', () => {
    for (const c of [camera, spostata(90, -60), { ...spostata(-40, 30), zoom: 0.46 }]) {
      const p = postoFoto(foto, c, vista);
      const nellaFoto = metriInSchermo(300, 200, 0, camera, larga);
      const vero = metriInSchermo(300, 200, 0, c, vista);
      expect(p.x + nellaFoto.px * p.scala).toBeCloseTo(vero.px, 6);
      expect(p.y + nellaFoto.py * p.scala).toBeCloseTo(vero.py, 6);
    }
  });

  it('basta finché copre lo schermo ed è nitida', () => {
    expect(fotoBasta(foto, camera, vista)).toBe(true);
    expect(fotoBasta(foto, spostata(140, 0), vista)).toBe(true);
    expect(fotoBasta(foto, spostata(160, 0), vista)).toBe(false);
    expect(fotoBasta(foto, { ...camera, zoom: camera.zoom * 1.3 }, vista)).toBe(false);
    expect(fotoBasta(foto, { ...camera, zoom: camera.zoom * 0.7 }, vista, 1.7, 0.6)).toBe(false);
  });
});
