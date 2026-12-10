// Belvedere Sammy Basso, in piazza Terraglio: la statua in bronzo seduta, la doppia elica del
// DNA al suo fianco, i gradoni alle spalle e il parapetto verso il fiume.
// Rigenera public/landmarks/belvedere-sammy-basso.svg:  node scripts/landmark/luoghi/belvedere-sammy-basso.mjs
// (un argomento facoltativo = percorso di uscita alternativo, per le prove)
//
// La figura guarda a ovest, verso il fiume: nel disegno e' rivolta in basso a sinistra e se ne
// vede il fianco sud, quello in luce. La doppia elica sta alla sua sinistra, cioe' a sud; il
// posto libero sulla seduta sta a nord. La figura e' un profilo semplice, senza i tratti del viso.
// Le misure della statua sono in metri veri, poi ingrandite di K perche' si legga come luogo
// simbolo. Gradoni, pavimento e parapetto sono accennati, gia' in metri del disegno: la loro
// disposizione e' una scelta di chi disegna, da controllare sul posto.
import fs from 'fs';
// Stesse costanti di ../iso.mjs, ricopiate: iso.mjs importa geo.mjs, che all'avvio legge
// scripts/landmark/osm.json (non versionato), e senza quel file non si carica.
const S = 4; // unita' SVG per metro isometrico
const SEP = '#5b4636';
let ALZA = 0; // quota del piano su cui si sta disegnando
const P = (x, y, z = 0) => [(x - y) * 0.7071 * S, (-(x + y) * 0.35355 - (z + ALZA) * 0.8165) * S];

const K = 3; // ingrandimento della statua rispetto al vero
// Sulla mappa tutto il disegno e' poi allargato di SCALA, perche' si legga accanto agli altri luoghi.
const SCALA = 1.54;

const BRONZO = { luce: '#e6bd7e', sopra: '#d2a063', lit: '#bd8850', sh: '#9b6a3a', fondo: '#674224' };
const PIETRA = { top: '#efe6d2', lit: '#dccfb4', sh: '#c2b193' };
const PAVIMENTO = '#e9dec6';
const OUT = 0.5, IN = 0.3; // contorno esterno e linee interne

const f1 = (n) => { let s = n.toFixed(1); if (s.endsWith('.0')) s = s.slice(0, -2); return s === '-0' ? '0' : s; };
const mn = [1e9, 1e9], mx = [-1e9, -1e9];
const out = [];
const reg = (q) => { for (let i = 0; i < 2; i++) { mn[i] = Math.min(mn[i], q[i]); mx[i] = Math.max(mx[i], q[i]); } };
const dOf = (pts, open) => pts.map((q, i) => { reg(q); return (i ? 'L' : 'M') + f1(q[0]) + ' ' + f1(q[1]); }).join('') + (open ? '' : 'Z');
function put(d, fill, o = {}) {
  let s = `<path d="${d}" fill="${fill}"`;
  if (o.stroke) s += ` stroke="${o.stroke}"`;
  if (o.sw != null) s += ` stroke-width="${o.sw}"`;
  if (o.op != null) s += ` fill-opacity="${o.op}"`;
  out.push(s + '/>');
}
const NS = { stroke: 'none' };
/** Poligono nello spazio, in metri del disegno (x = est, y = nord, z = su). */
const poly = (pts, fill, o = {}) => put(dOf(pts.map((p) => P(p[0], p[1], p[2])), o.open), fill, o);
/** Scatola: si vedono il sopra, la faccia a ovest (in ombra) e la faccia a sud (in luce). */
function scatola([x0, x1], [y0, y1], [z0, z1], c, sw = OUT) {
  poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c.top, { sw });
  poly([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], c.sh, { sw });
  poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c.lit, { sw });
}
/** Ombra a terra di un'impronta rettangolare: corta, verso nord-ovest (la luce viene da sud-est). */
function ombra([x0, x1], [y0, y1], s, z = 0) {
  poly([[x1, y0, z], [x1, y1, z], [x1 - s, y1 + s, z], [x0 - s, y1 + s, z], [x0 - s, y0 + s, z], [x0, y0, z]], '#543e2a', { op: 0.17, stroke: 'none' });
}

// ------------------------------------------------------------------ pavimento, gradoni
const PX = [-4.4, 5.6], PY = [-4.2, 4.2];

// Il belvedere e' rialzato rispetto alla piazza: un terrapieno con il muro di sostegno e,
// sul lato sud, la salita che porta in cima da est verso ovest.
const QUOTA = 1.5;
const MURO = { top: PAVIMENTO, lit: '#d3c4a4', sh: '#b3a17f' };
const RAMPA = [PY[0] - 1.7, PY[0]]; // la striscia della salita, a sud del terrapieno
ombra([PX[0], PX[1]], [RAMPA[0], PY[1]], 0.5);
scatola(PX, PY, [0, QUOTA], MURO);
{
  const [x0, x1] = PX, [y0, y1] = RAMPA;
  poly([[x0, y0, 0], [x0, y1, 0], [x0, y1, QUOTA], [x0, y0, QUOTA]], MURO.sh);          // testata a ovest
  poly([[x0, y0, 0], [x1, y0, 0], [x0, y0, QUOTA]], MURO.lit);                           // fianco a sud
  poly([[x0, y0, QUOTA], [x1, y0, 0], [x1, y1, 0], [x0, y1, QUOTA]], '#e2d6bb');         // il piano della salita
  for (const t of [0.2, 0.4, 0.6, 0.8]) { const x = x0 + (x1 - x0) * t, z = QUOTA * (1 - t); poly([[x, y0, z], [x, y1, z]], 'none', { open: true, sw: 0.15, stroke: '#c9bb9b' }); }
}
ALZA = QUOTA;
poly([[PX[0], PY[0], 0], [PX[1], PY[0], 0], [PX[1], PY[1], 0], [PX[0], PY[1], 0]], PAVIMENTO, { sw: IN });
// giunti del pavimento, appena accennati
for (const x of [-2.9, -1.4, 0.1]) poly([[x, PY[0], 0], [x, PY[1], 0]], 'none', { open: true, sw: 0.15, stroke: '#cdbf9f' });

// tre gradoni che salgono verso est, alle spalle della statua
const GRADONI = [[4.2, 5.6, 1.5], [2.9, 4.2, 1.0], [1.6, 2.9, 0.5]];
ombra([1.6, 5.6], PY, 0.35);
for (const [x0, x1, z] of GRADONI) scatola([x0, x1], PY, [0, z], PIETRA);

// ------------------------------------------------------------------ la statua (metri veri per K)
// u = avanti (ovest), v = verso la sinistra della figura (sud), z = su; l'origine e' sotto il bacino
const W = (u, v, z) => P(-K * u, -K * v, K * z);
const B = { top: BRONZO.sopra, lit: BRONZO.lit, sh: BRONZO.sh };
const k = (v) => v * K;
/** Scatola in bronzo data in (u, v, z). */
const bronzo = ([u0, u1], [v0, v1], z) => scatola([-u1, -u0].map(k), [-v1, -v0].map(k), z.map(k), B);
const spazio = (pts, fill, o = {}) => put(dOf(pts.map((p) => W(p[0], p[1], p[2])), o.open), fill, o);
/** Linea spessa con il suo contorno scuro sotto, in (u, v, z). */
function braccio(pts, colore, spessore) {
  spazio(pts, 'none', { open: true, stroke: SEP, sw: spessore + 2 * IN });
  spazio(pts, 'none', { open: true, stroke: colore, sw: spessore });
}
/** Curva chiusa di Catmull-Rom campionata a segmenti. */
function cr(pts, n = 3) {
  const N = pts.length, res = [];
  for (let i = 0; i < N; i++) {
    const [a, b, c, d] = [pts[(i - 1 + N) % N], pts[i], pts[(i + 1) % N], pts[(i + 2) % N]];
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      res.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)));
    }
  }
  return res;
}

// la seduta: un piano su due appoggi. La figura sta verso sud, a nord resta un posto libero.
const SU = [-0.23, 0.22], SV = [-0.97, 0.33];
ombra([-SU[1], -SU[0]].map(k), [-SV[1], -SV[0]].map(k), 0.45);
bronzo(SU, [-0.92, -0.8], [0, 0.36]);
bronzo(SU, [0.16, 0.28], [0, 0.36]);
bronzo(SU, SV, [0.36, 0.45]);

// corpo seduto: un profilo (u, z) ripetuto a fette lungo la larghezza. Le fette lontane
// spuntano sopra le vicine e fanno le spalle e il sopra delle cosce.
const MEZZA = 0.18; // mezza larghezza del corpo
const profilo = [
  [-0.13, 0.45], [-0.16, 0.62], [-0.15, 0.82], [-0.1, 0.94], [-0.02, 0.97], [0.06, 0.93], [0.11, 0.8], [0.11, 0.64],
  [0.17, 0.585], [0.4, 0.585], [0.49, 0.57], [0.52, 0.5], [0.5, 0.3], [0.49, 0.1], [0.6, 0.055], [0.61, 0],
  [0.37, 0], [0.37, 0.4], [0.22, 0.45],
];
const DAVANTI = [4, 15]; // i punti del profilo rivolti a ovest: dal petto alla punta del piede
{
  const N = 3;
  const corpo = cr(profilo, N);
  const fette = [-1, -0.5, 0, 0.5, 1].map((t) => corpo.map(([u, z]) => W(u, t * MEZZA, z)));
  put(fette.map((f) => dOf(f)).join(''), 'none', { sw: OUT * 2 });
  fette.slice(0, -1).forEach((f) => put(dOf(f), BRONZO.sopra, NS));
  const fronte = (t) => corpo.slice(DAVANTI[0] * N, DAVANTI[1] * N + 1).map(([u, z]) => W(u, t * MEZZA, z));
  put(dOf(fronte(-1).concat(fronte(1).reverse())), BRONZO.sh, NS);
  put(dOf(fette[fette.length - 1]), BRONZO.lit, NS);
  // il solco tra le due gambe, sul sopra delle cosce e sul davanti
  spazio(corpo.slice(8 * N, 14 * N).map(([u, z]) => [u, 0, z]), 'none', { open: true, sw: IN, stroke: BRONZO.fondo });
  put(dOf(fette[fette.length - 1]), 'none', { sw: IN });
}

// testa: un ovale liscio, senza volto, con un riflesso
{
  const c = W(0, 0, 1.135);
  const rx = 0.15 * K * S, ry = 0.165 * K * S;
  reg([c[0] - rx - 1, c[1] - ry - 1]); reg([c[0] + rx + 1, c[1] + ry + 1]);
  out.push(`<ellipse cx="${f1(c[0])}" cy="${f1(c[1])}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${BRONZO.lit}"/>`);
  // lato in ombra, a ovest (a sinistra nel disegno)
  out.push(`<path d="M${f1(c[0] - rx * 0.3)} ${f1(c[1] - ry * 0.95)}A${f1(rx)} ${f1(ry)} 0 0 0 ${f1(c[0] - rx * 0.3)} ${f1(c[1] + ry * 0.95)}A${f1(rx * 0.6)} ${f1(ry)} 0 0 1 ${f1(c[0] - rx * 0.3)} ${f1(c[1] - ry * 0.95)}Z" fill="${BRONZO.sh}" stroke="none"/>`);
  out.push(`<ellipse cx="${f1(c[0] + rx * 0.3)}" cy="${f1(c[1] - ry * 0.42)}" rx="${f1(rx * 0.26)}" ry="${f1(ry * 0.2)}" fill="${BRONZO.luce}" stroke="none"/>`);
}

// la doppia elica del DNA, in piedi alla sinistra della figura: due fili e i pioli che li uniscono
const EU = 0.07, EV = 0.63, ER = 0.14, EH = 0.86;
{
  const GIRI = 1.5, N = 48;
  const punto = (t, fase) => {
    const a = fase + 2 * Math.PI * GIRI * t;
    return [EU + ER * Math.cos(a), EV + ER * Math.sin(a), EH * t];
  };
  // un punto e' vicino a chi guarda (da sud-ovest) quando u + v supera quello dell'asse
  const vicino = (p) => p[0] + p[1] > EU + EV;
  const filo = (fase) => Array.from({ length: N + 1 }, (_, i) => punto(i / N, fase));
  const fili = [filo(0.9), filo(0.9 + Math.PI)];
  /** I tratti di un filo che stanno dal lato scelto, come spezzate separate. */
  const tratti = (pts, davanti) => {
    const res = []; let cur = [];
    for (const p of pts) {
      if (vicino(p) === davanti) cur.push(p);
      else { if (cur.length > 1) res.push(cur); cur = []; }
    }
    if (cur.length > 1) res.push(cur);
    return res;
  };
  const SPESSORE = 0.46;
  ombra([-(EU + ER), -(EU - ER)].map(k), [-(EV + ER), -(EV - ER)].map(k), 0.3);
  for (const f of fili) for (const t of tratti(f, false)) braccio(t, BRONZO.sh, SPESSORE);
  for (let i = 2; i < N - 1; i += 3) spazio([fili[0][i], fili[1][i]], 'none', { open: true, stroke: BRONZO.fondo, sw: 0.3 });
  for (const f of fili) for (const t of tratti(f, true)) braccio(t, BRONZO.luce, SPESSORE);
}

// braccio sinistro: dalla spalla alla mano, appoggiata in cima alla doppia elica
braccio([[-0.02, 0.19, 0.9], [0.1, 0.42, 0.8], [EU, EV - 0.03, EH + 0.02]], BRONZO.lit, 0.1 * K * S * 0.75);

// ------------------------------------------------------------------ parapetto verso il fiume
const PARAPETTO = { top: '#e8dec7', lit: '#d5c8ab', sh: '#b8a787' };
scatola([PX[0], PX[0] + 0.35], PY, [0, 0.95], PARAPETTO);

// ------------------------------------------------------------------ scrittura
const pad = 2;
const x0 = Math.floor(mn[0] - pad), y0 = Math.floor(mn[1] - pad);
const w = Math.ceil(mx[0] + pad) - x0, h = Math.ceil(mx[1] + pad) - y0;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}">\n` +
  `<g stroke="${SEP}" stroke-width="${OUT}" stroke-linejoin="round" stroke-linecap="round">\n${out.join('\n')}\n</g>\n</svg>\n`;
const dest = process.argv[2] || new URL('../../../public/landmarks/belvedere-sammy-basso.svg', import.meta.url).pathname;
fs.writeFileSync(dest, svg);
console.log(JSON.stringify({ dest, bytes: svg.length, viewBox: [x0, y0, w, h], larghezzaMetri: +(w / S * SCALA).toFixed(1), ancora: [+(-x0 / w).toFixed(4), +(-y0 / h).toFixed(4)] }));
