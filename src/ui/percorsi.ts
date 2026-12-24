// «Percorsi a piedi e in bici»: l'elenco e la scheda di un percorso. La mappa disegna la parte
// di tracciato che le sta dentro; quello che continua fuori lo mostra il disegno nella scheda.

import type { Metri } from '../types';
import { GRUPPI, chilometri, durata, filtraPercorsi, inBreve, paesiNelDisegno, riquadroDisegno } from '../percorsi';
import type { ComePercorso, DatiPercorsi, Percorso } from '../percorsi';
import { el, icona, idUnico, linkEsterno, soli, svg } from './dom';

export const NOME_PERCORSI = 'Percorsi a piedi e in bici';
export const SOTTO_PERCORSI = 'Lungo la Brenta, sulle colline e in montagna';

export interface OpzioniPercorsi {
  carica: () => Promise<DatiPercorsi>;
  /** Disegna il percorso sulla mappa; null lo toglie. */
  alMostra: (linee: number[][] | null, come: ComePercorso) => void;
  /** Porta la mappa sul percorso. */
  alInquadra: (punti: Metri[]) => void;
  /** Elenco o un percorso solo: su telefono la scheda cambia altezza. */
  alCambioVista?: (vista: 'elenco' | 'uno') => void;
}

export interface SchedaPercorsi {
  nodo: HTMLElement;
  titolo: HTMLElement;
  distruggi(): void;
}

const LATO = 300;

/** Il tracciato intero, con la Brenta e i paesi vicini per orientarsi. */
export function disegnoPercorso(p: Percorso, dati: Pick<DatiPercorsi, 'brenta' | 'paesi'>): SVGElement {
  const r = riquadroDisegno(p, dati.paesi);
  const px = (x: number): number => Math.round(((x - r.x) / r.lato + 0.5) * LATO * 10) / 10;
  const py = (y: number): number => Math.round((0.5 - (y - r.y) / r.lato) * LATO * 10) / 10;
  const traccia = (linee: number[][]): string =>
    linee.map((l) => l.reduce((d, _, i) => (i % 2 ? d : `${d}${i ? 'L' : 'M'}${px(l[i])} ${py(l[i + 1])}`), '')).join('');
  return svg(
    'svg',
    { class: 'percorso-disegno', viewBox: `0 0 ${LATO} ${LATO}`, role: 'img', 'aria-label': `Il tracciato: ${p.nome}` },
    svg('path', { class: 'percorso-fiume', d: traccia(dati.brenta) }),
    svg('path', { class: 'percorso-alone', d: traccia(p.schizzo) }),
    svg('path', { class: 'percorso-linea', d: traccia(p.schizzo) }),
    ...paesiNelDisegno(dati.paesi, r, p.schizzo).flatMap((q) => {
      const x = Math.round(q.x * LATO);
      const y = Math.round(q.y * LATO);
      const nome = svg('text', { class: 'percorso-paese', x: q.sinistra ? x - 6 : x + 6, y: y + 4, 'text-anchor': q.sinistra ? 'end' : 'start' });
      nome.textContent = q.n;
      return [svg('circle', { class: 'percorso-punto', cx: x, cy: y, r: 2.5 }), nome];
    }),
  );
}

const inPunti = (linee: number[][]): Metri[] => linee.flatMap((l) => l.flatMap((x, i) => (i % 2 ? [] : [{ x, y: l[i + 1] }])));

const nomeCome = (p: Percorso): string => (p.come.length > 1 ? 'A piedi e in bici' : p.come[0] === 'bici' ? 'In bici' : 'A piedi');

export function creaSchedaPercorsi(o: OpzioniPercorsi): SchedaPercorsi {
  const titolo = el('h2', { class: 'scheda-nome', id: idUnico('percorsi'), tabindex: '-1' }, NOME_PERCORSI);
  const corpo = el('div', { class: 'percorsi-corpo' }, el('p', { class: 'scheda-nota', role: 'status' }, 'Carico i percorsi…'));
  const nodo = el('div', { class: 'scheda percorsi' }, titolo, corpo);
  let vivo = true;
  let come: ComePercorso | null = null;
  let dati: DatiPercorsi | null = null;
  let ultimo: string | null = null;

  function elenco(): void {
    if (!dati) return;
    o.alMostra(null, 'piedi');
    o.alCambioVista?.('elenco');
    titolo.hidden = false;
    const filtri = ([[null, 'Tutti'], ['piedi', 'A piedi'], ['bici', 'In bici']] as const).map(([quale, nome]) => {
      const b = el('button', { type: 'button', class: 'quindici-vista', 'aria-pressed': String(come === quale), 'data-come': quale ?? 'tutti' }, nome);
      b.addEventListener('click', () => {
        come = quale;
        elenco();
        corpo.querySelector<HTMLElement>(`[data-come="${quale ?? 'tutti'}"]`)?.focus({ preventScroll: true });
      });
      return b;
    });
    const scelti = filtraPercorsi(dati.percorsi, come);
    const gruppi = GRUPPI.flatMap(({ id, nome }) => {
      const suoi = scelti.filter((p) => p.gruppo === id);
      if (suoi.length === 0) return [];
      return [
        el(
          'section',
          { class: 'percorsi-gruppo' },
          el('h3', { class: 'percorsi-gruppo-nome' }, nome),
          el('ul', { class: 'percorsi-lista' }, ...suoi.map((p) => el('li', null, voce(p)))),
        ),
      ];
    });
    corpo.replaceChildren(el('div', { class: 'quindici-viste', role: 'group', 'aria-label': 'Come vuoi andare' }, ...filtri), ...gruppi);
  }

  function voce(p: Percorso): HTMLElement {
    const breve = inBreve(p);
    const b = el(
      'button',
      { type: 'button', class: 'percorsi-voce', 'data-come': p.come[0], 'data-percorso': p.id },
      el(
        'span',
        { class: 'percorsi-voce-testi' },
        el('span', { class: 'percorsi-voce-nome' }, p.nome),
        breve ? el('span', { class: 'percorsi-voce-sotto' }, breve) : null,
      ),
      icona('avanti', 18),
    );
    b.addEventListener('click', () => apri(p));
    return b;
  }

  function apri(p: Percorso): void {
    if (!dati) return;
    ultimo = p.id;
    const indietro = el('button', { type: 'button', class: 'bottone percorso-indietro' }, icona('indietro', 18), 'Tutti i percorsi');
    indietro.addEventListener('click', () => {
      elenco();
      const v = corpo.querySelector<HTMLElement>(`[data-percorso="${ultimo}"]`);
      v?.scrollIntoView?.({ block: 'center' });
      v?.focus({ preventScroll: true });
    });
    const nome = el('h3', { class: 'percorso-nome', tabindex: '-1' }, p.nome);
    const fatto = (chiave: string, valore: string | null): HTMLElement | null =>
      valore ? el('div', { class: 'percorso-fatto' }, el('dt', null, chiave), el('dd', null, valore)) : null;
    const suMappa = p.mappa.length > 0;
    const oltre = p.schizzo.length > 0;
    corpo.replaceChildren(
      ...soli(
        indietro,
        nome,
        el('p', { class: 'scheda-sotto' }, [nomeCome(p), p.segno, p.dove].filter(Boolean).join(' · ')),
        p.km || p.salita || p.minuti
          ? el(
              'dl',
              { class: 'percorso-fatti' },
              ...soli(
                fatto(p.id === 'piste-citta' ? 'In tutto' : 'Lunghezza', p.km ? chilometri(p.km) : null),
                fatto('Salita', p.salita ? `${p.salita.toLocaleString('it-IT')} m` : null),
                fatto('Tempo', p.minuti ? durata(p.minuti) : null),
              ),
            )
          : null,
        el('p', { class: 'percorso-testo' }, p.testo),
        p.gruppo === 'escursioni' ? el('p', { class: 'scheda-nota' }, 'Prima di partire guarda il meteo e controlla che il sentiero sia aperto.') : null,
        oltre ? disegnoPercorso(p, dati) : null,
        oltre ? el('p', { class: 'scheda-nota' }, suMappa ? 'Qui sopra il tracciato attorno a Bassano. Sulla mappa vedi la parte in città.' : 'Questo percorso è fuori dalla mappa della città: lo vedi nel disegno qui sopra.') : null,
        el(
          'div',
          { class: 'percorso-link' },
          ...soli(
            p.sito ? linkEsterno(p.sito, 'Leggi di più', 'bottone') : null,
            p.osm ? linkEsterno(`https://www.openstreetmap.org/${p.osm}`, 'Tracciato completo', 'bottone') : null,
          ),
        ),
      ),
    );
    titolo.hidden = true;
    o.alCambioVista?.('uno');
    o.alMostra(suMappa ? p.mappa : null, p.come[0]);
    if (suMappa) o.alInquadra(inPunti(p.mappa));
    nome.focus({ preventScroll: true });
  }

  o.carica().then(
    (d) => {
      if (!vivo) return;
      dati = d;
      elenco();
    },
    () => {
      if (vivo) corpo.replaceChildren(el('p', { class: 'scheda-nota', role: 'status' }, 'I percorsi non si sono caricati. Riprova tra poco.'));
    },
  );

  return {
    nodo,
    titolo,
    distruggi() {
      vivo = false;
      o.alMostra(null, 'piedi');
    },
  };
}
