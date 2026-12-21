// «A 15 minuti a piedi»: la scheda. Si sceglie da dove partire (un tocco sulla mappa o la propria
// posizione) e la scheda dice, per ogni tipo di servizio, il più vicino e quanti minuti servono.
// Il calcolo sta in src/quindici/rete.ts; qui solo la pagina e il collegamento con la mappa.

import type { Metri } from '../types';
import {
  DISTANZA_MASSIMA_DALLA_RETE, MINUTI, MINUTI_MASSIMI, PASSO, cammina, nodoVicino, piuVicini, preparaRete, riepilogo,
  serviziEntro, trattiEntro, type DatiServizi, type Passo, type Rete,
} from '../quindici/rete';
import { el, idUnico } from './dom';
import type { PosizioneGioco } from './gioco';

export const NOME_QUINDICI = 'A 15 minuti a piedi';
export const SOTTO_QUINDICI = 'Farmacie, scuole, negozi e fermate vicino a te';

export const TESTI_QUINDICI = {
  come: 'Tocca la mappa nel punto da cui vuoi partire: si colorano le strade che fai a piedi in 15 minuti, e qui sotto trovi il servizio più vicino di ogni tipo.',
  carico: 'Carico le strade…',
  errore: 'Le strade non si sono caricate. Riprova più tardi.',
  cerco: 'Cerco la tua posizione…',
  negato: 'Il browser non ha dato la posizione. Puoi toccare la mappa nel punto da cui vuoi partire.',
  imprecisa: 'La posizione non è abbastanza precisa. Tocca la mappa nel punto da cui vuoi partire.',
  fuori: 'Qui non ci sono strade vicine: tocca un punto dentro la città.',
  nota: 'Il percorso segue strade e sentieri di OpenStreetMap, a 4,8 km/h (3,6 km/h con il passo lento). Non tiene conto di salite, attraversamenti e orari di apertura. I servizi sono quelli segnati su OpenStreetMap e possono mancarne alcuni.',
  riservatezza: 'La posizione si legge solo quando tocchi «Parti da dove sei», resta sul telefono e non viene salvata.',
};

/** «6 min», «22 min» o «più di 45 min». */
export function testoMinuti(minuti: number | null): string {
  return minuti === null ? `più di ${MINUTI_MASSIMI} min` : `${minuti} min`;
}

export interface OpzioniQuindici {
  /** Scarica public/data/servizi.json: si chiede solo quando la scheda si apre. */
  carica: () => Promise<DatiServizi>;
  posizione?: PosizioneGioco | null;
  /** Converte una posizione GPS in metri locali. */
  inMetri: (lon: number, lat: number) => Metri;
  /** Cosa disegnare sulla mappa; null per toglierlo. */
  alCambio: (area: { partenza: Metri; tratti: number[][]; servizi: Metri[] } | null) => void;
  /** Porta la mappa sul punto di partenza. */
  alVaiA?: (m: Metri) => void;
}

export interface SchedaQuindici {
  nodo: HTMLElement;
  titolo: HTMLElement;
  /** Un tocco sulla mappa: si parte da lì. */
  parti(m: Metri): void;
  distruggi(): void;
}

let datiInMemoria: { dati: DatiServizi; rete: Rete } | null = null;

export function creaSchedaQuindici(opzioni: OpzioniQuindici): SchedaQuindici {
  const idTitolo = idUnico('quindici');
  const titolo = el('h2', { class: 'scheda-nome', id: idTitolo, tabindex: '-1' }, NOME_QUINDICI);
  const stato = el('p', { class: 'quindici-stato', role: 'status' });
  const risultato = el('div', { class: 'quindici-risultato' });
  let passo: Passo = 'normale';
  let partenza: Metri | null = null;
  let fermaGps: (() => void) | null = null;
  let vivo = true;

  const dove = el('button', { type: 'button', class: 'bottone bottone-pieno quindici-dove' }, 'Parti da dove sei');
  const lento = el('button', { type: 'button', class: 'bottone quindici-lento', 'aria-pressed': 'false' }, 'Passo lento');
  lento.addEventListener('click', () => {
    passo = passo === 'normale' ? 'lento' : 'normale';
    lento.setAttribute('aria-pressed', String(passo === 'lento'));
    if (partenza) calcola(partenza, false);
  });
  dove.addEventListener('click', () => daDoveSei());

  const nodo = el(
    'article',
    { class: 'scheda quindici', 'aria-labelledby': idTitolo },
    titolo,
    el('p', { class: 'scheda-nota' }, TESTI_QUINDICI.come),
    el('p', { class: 'quindici-azioni' }, dove, lento),
    stato,
    risultato,
    el('p', { class: 'scheda-sotto' }, TESTI_QUINDICI.nota),
    el('p', { class: 'scheda-sotto' }, TESTI_QUINDICI.riservatezza),
  );

  const pronti: Promise<{ dati: DatiServizi; rete: Rete } | null> = datiInMemoria
    ? Promise.resolve(datiInMemoria)
    : (stato.textContent = TESTI_QUINDICI.carico,
      opzioni
        .carica()
        .then((dati) => {
          datiInMemoria = { dati, rete: preparaRete(dati) };
          if (vivo && !partenza) stato.textContent = '';
          return datiInMemoria;
        })
        .catch(() => {
          if (vivo) stato.textContent = TESTI_QUINDICI.errore;
          return null;
        }));

  function calcola(m: Metri, vola: boolean): void {
    void pronti.then((pronto) => {
      if (!pronto || !vivo) return;
      const { dati, rete } = pronto;
      const inizio = nodoVicino(rete, m.x, m.y);
      if (inizio.metri > DISTANZA_MASSIMA_DALLA_RETE) {
        stato.textContent = TESTI_QUINDICI.fuori;
        return;
      }
      partenza = m;
      const metriPasso = PASSO[passo];
      const distanze = cammina(rete, inizio, MINUTI_MASSIMI * metriPasso);
      const limite = MINUTI * metriPasso;
      const vicini = piuVicini(dati.servizi, distanze, passo);
      opzioni.alCambio({
        partenza: m,
        tratti: trattiEntro(dati, distanze, limite),
        servizi: serviziEntro(dati.servizi, distanze, limite).map((s) => ({ x: s.x, y: s.y })),
      });
      if (vola) opzioni.alVaiA?.(m);
      stato.textContent = '';
      const lista = el('ul', { class: 'quindici-lista', role: 'list' });
      for (const v of vicini) {
        const entro = v.minuti !== null && v.minuti <= MINUTI;
        lista.append(
          el(
            'li',
            { class: 'quindici-voce', 'data-servizio': v.id, 'data-entro': entro ? 'si' : 'no' },
            el(
              'span',
              { class: 'quindici-voce-testi' },
              el('span', { class: 'quindici-voce-nome' }, v.nome),
              el('span', { class: 'quindici-voce-sotto' }, v.servizio ? (v.servizio.n ?? 'Senza nome su OpenStreetMap') : 'Nessuno vicino'),
            ),
            el('span', { class: 'quindici-minuti' }, testoMinuti(v.minuti)),
          ),
        );
      }
      risultato.replaceChildren(el('p', { class: 'quindici-riepilogo' }, riepilogo(vicini)), lista);
    });
  }

  function daDoveSei(): void {
    fermaGps?.();
    const posizione = opzioni.posizione;
    if (!posizione) {
      stato.textContent = TESTI_QUINDICI.negato;
      return;
    }
    stato.textContent = TESTI_QUINDICI.cerco;
    let finito = false;
    const chiudi = (testo: string | null, m?: Metri): void => {
      if (finito) return;
      finito = true;
      posizione.clearWatch(guardia);
      clearTimeout(sveglia);
      fermaGps = null;
      if (m) calcola(m, true);
      else if (testo && vivo) stato.textContent = testo;
    };
    const guardia = posizione.watchPosition(
      (p) => {
        // Per partire basta una posizione entro 100 m: non è un timbro.
        if (p.coords.accuracy <= 100) chiudi(null, opzioni.inMetri(p.coords.longitude, p.coords.latitude));
      },
      (errore) => {
        if (errore.code === 1) chiudi(TESTI_QUINDICI.negato);
      },
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 },
    );
    const sveglia = setTimeout(() => chiudi(TESTI_QUINDICI.imprecisa), 15000);
    fermaGps = () => chiudi(null);
  }

  return {
    nodo,
    titolo,
    parti: (m) => calcola(m, false),
    distruggi: () => {
      vivo = false;
      fermaGps?.();
      opzioni.alCambio(null);
    },
  };
}
