// «A 15 minuti a piedi»: la scheda. Si sceglie da dove partire (un tocco sulla mappa o la propria
// posizione) e la scheda dice, per ogni tipo di servizio, il più vicino e quanti minuti servono.
// Il calcolo sta in src/quindici/rete.ts; qui solo la pagina e il collegamento con la mappa.

import type { Metri } from '../types';
import type { AreaQuindici } from '../map/disegno';
import {
  DISTANZA_MASSIMA_DALLA_RETE, FASCE, MINUTI, MINUTI_MASSIMI, PASSO, cammina, coloreServizio, nodoVicino, piuVicini,
  preparaRete, riepilogo, serviziEntro, trattiEntro, type DatiServizi, type Passo, type Rete,
  classificaQuartieri, coloreEsagono, esagoni, preparaCitta, blocchiQuartieri, type DatiQuartieri, type Esagono,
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
  nota: 'Il percorso segue strade e sentieri di OpenStreetMap, a 4,8 km/h (3,6 km/h con il passo lento). Non tiene conto di salite, attraversamenti e orari di apertura. Farmacie e scuole vengono dalle liste dei Ministeri; gli altri servizi da OpenStreetMap, dove alcuni possono mancare.',
  citta: 'Ogni quartiere è fatto di esagoni: colore e numero dicono quanti dei 10 tipi di servizio si raggiungono in media a piedi in 15 minuti. Tocca un punto per vedere il dettaglio da lì.',
  calcolo: 'Calcolo i percorsi da tutta la città…',
  riservatezza: 'La posizione si legge solo quando tocchi «Parti da dove sei», resta sul telefono e non viene salvata.',
};

/** In che fascia cade un tempo: 0 entro 5 minuti, 1 entro 10, 2 entro 15, 3 oltre. */
export function fasciaDi(minuti: number | null): number {
  if (minuti === null) return FASCE.length;
  const i = FASCE.findIndex((f) => minuti <= f);
  return i < 0 ? FASCE.length : i;
}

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
  alCambio: (area: AreaQuindici | null) => void;
  /** I quartieri per «Tutta la città» (public/data/quartieri.json); senza, niente nomi. */
  caricaQuartieri?: () => Promise<DatiQuartieri | null>;
  /** Porta la mappa sul punto indicato; `zoom` per vedere più o meno città. */
  alVaiA?: (m: Metri, zoom?: number) => void;
}

export interface SchedaQuindici {
  nodo: HTMLElement;
  titolo: HTMLElement;
  /** Un tocco sulla mappa: si parte da lì. */
  parti(m: Metri): void;
  distruggi(): void;
}

let datiInMemoria: { dati: DatiServizi; rete: Rete } | null = null;
let quartieriInMemoria: Promise<DatiQuartieri | null> | null = null;
const esagoniInMemoria = new Map<Passo, Esagono[]>();

export function creaSchedaQuindici(opzioni: OpzioniQuindici): SchedaQuindici {
  const idTitolo = idUnico('quindici');
  const titolo = el('h2', { class: 'scheda-nome', id: idTitolo, tabindex: '-1' }, NOME_QUINDICI);
  const stato = el('p', { class: 'quindici-stato', role: 'status' });
  const risultato = el('div', { class: 'quindici-risultato' });
  let passo: Passo = 'normale';
  let partenza: Metri | null = null;
  let fermaGps: (() => void) | null = null;
  let vivo = true;
  let vista: 'punto' | 'citta' = 'punto';

  const bottonePunto = el('button', { type: 'button', class: 'quindici-vista', 'aria-pressed': 'true' }, 'Da un punto');
  const bottoneCitta = el('button', { type: 'button', class: 'quindici-vista', 'aria-pressed': 'false' }, 'Tutta la città');
  const come = el('p', { class: 'scheda-nota' }, TESTI_QUINDICI.come);
  const scegliVista = (v: 'punto' | 'citta'): void => {
    vista = v;
    bottonePunto.setAttribute('aria-pressed', String(v === 'punto'));
    bottoneCitta.setAttribute('aria-pressed', String(v === 'citta'));
    come.textContent = v === 'punto' ? TESTI_QUINDICI.come : TESTI_QUINDICI.citta;
    dove.hidden = v === 'citta';
  };
  bottonePunto.addEventListener('click', () => {
    if (vista === 'punto') return;
    scegliVista('punto');
    risultato.replaceChildren();
    if (partenza) calcola(partenza, true);
    else opzioni.alCambio(null);
  });
  bottoneCitta.addEventListener('click', () => {
    if (vista === 'citta') return;
    scegliVista('citta');
    mostraCitta(true);
  });

  const dove = el('button', { type: 'button', class: 'bottone bottone-pieno quindici-dove' }, 'Parti da dove sei');
  const lento = el('button', { type: 'button', class: 'bottone quindici-lento', 'aria-pressed': 'false' }, 'Passo lento');
  lento.addEventListener('click', () => {
    passo = passo === 'normale' ? 'lento' : 'normale';
    lento.setAttribute('aria-pressed', String(passo === 'lento'));
    if (vista === 'citta') mostraCitta(false);
    else if (partenza) calcola(partenza, false);
  });
  dove.addEventListener('click', () => daDoveSei());

  const nodo = el(
    'article',
    { class: 'scheda quindici', 'aria-labelledby': idTitolo },
    titolo,
    el('div', { class: 'quindici-viste', role: 'group', 'aria-label': 'Vista' }, bottonePunto, bottoneCitta),
    come,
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
      const piuVicino = new Set(vicini.map((v) => v.servizio).filter((x) => x !== null));
      opzioni.alCambio({
        partenza: m,
        fasce: FASCE.map((f) => trattiEntro(dati, distanze, f * metriPasso)),
        servizi: serviziEntro(dati.servizi, distanze, limite).map((s) => ({
          x: s.x,
          y: s.y,
          colore: coloreServizio(s.c),
          vicino: piuVicino.has(s),
        })),
      });
      if (vola) opzioni.alVaiA?.(m);
      stato.textContent = '';
      const lista = el('ul', { class: 'quindici-lista', role: 'list' });
      for (const v of vicini) {
        const entro = v.minuti !== null && v.minuti <= MINUTI;
        const pallino = el('span', { class: 'quindici-pallino', 'aria-hidden': 'true' });
        pallino.style.setProperty('--colore', coloreServizio(v.id));
        lista.append(
          el(
            'li',
            { class: 'quindici-voce', 'data-servizio': v.id, 'data-entro': entro ? 'si' : 'no', 'data-fascia': String(fasciaDi(v.minuti)) },
            pallino,
            el(
              'span',
              { class: 'quindici-voce-testi' },
              el('span', { class: 'quindici-voce-nome' }, v.nome),
              el('span', { class: 'quindici-voce-sotto' }, v.servizio ? (v.servizio.n ?? 'Senza nome') : 'Nessuno vicino'),
            ),
            el('span', { class: 'quindici-minuti' }, testoMinuti(v.minuti)),
          ),
        );
      }
      const quanti = vicini.filter((v) => v.minuti !== null && v.minuti <= MINUTI).length;
      // Dieci tacche, una per tipo: piene quelle che si raggiungono in 15 minuti.
      const tacche = el('span', { class: 'quindici-tacche', 'aria-hidden': 'true' });
      for (const v of vicini) {
        const t = el('span', { class: 'quindici-tacca', 'data-piena': v.minuti !== null && v.minuti <= MINUTI ? 'si' : 'no' });
        t.style.setProperty('--colore', coloreServizio(v.id));
        tacche.append(t);
      }
      const legenda = el(
        'p',
        { class: 'quindici-legenda' },
        el('span', { class: 'quindici-legenda-voce', 'data-fascia': '0' }, '5 min'),
        el('span', { class: 'quindici-legenda-voce', 'data-fascia': '1' }, '10 min'),
        el('span', { class: 'quindici-legenda-voce', 'data-fascia': '2' }, '15 min'),
      );
      risultato.replaceChildren(
        el(
          'div',
          { class: 'quindici-conto' },
          el('span', { class: 'quindici-numero', 'aria-label': riepilogo(vicini) }, `${quanti}`),
          el('span', { class: 'quindici-conto-testi' }, el('span', { class: 'quindici-riepilogo' }, `tipi di servizio su ${vicini.length} a ${MINUTI} minuti a piedi`), tacche),
        ),
        legenda,
        lista,
      );
    });
  }

  function mostraCitta(vola: boolean): void {
    stato.textContent = TESTI_QUINDICI.calcolo;
    quartieriInMemoria ??= (opzioni.caricaQuartieri?.() ?? Promise.resolve(null)).catch(() => null);
    void Promise.all([pronti, quartieriInMemoria]).then(([pronto, quartieri]) => {
      if (!pronto || !vivo || vista !== 'citta') return;
      // Lascia al browser il tempo di mostrare «Calcolo…» prima del conto.
      setTimeout(() => {
        if (!vivo || vista !== 'citta') return;
        let tutti = esagoniInMemoria.get(passo);
        if (!tutti) {
          tutti = esagoni(pronto.dati, pronto.rete, passo, quartieri);
          esagoniInMemoria.set(passo, tutti);
        }
        // Con i quartieri, un blocco di esagoni per quartiere; senza, la griglia di tutta la città.
        const tabellone = blocchiQuartieri(tutti, quartieri);
        opzioni.alCambio({ partenza: null, fasce: [], servizi: [], citta: tabellone.esagoni.length ? tabellone : preparaCitta(tutti, quartieri) });
        if (vola) {
          // Vola al centro del tabellone, così si vedono tutti i quartieri.
          const t = tabellone.esagoni;
          const centro = t.length
            ? { x: t.reduce((a, e) => a + e.x, 0) / t.length, y: t.reduce((a, e) => a + e.y, 0) / t.length }
            : { x: 0, y: -300 };
          // Sul telefono il tabellone deve stare in una colonna stretta: più lontano.
          opzioni.alVaiA?.(centro, window.innerWidth < 720 ? 0.11 : 0.18);
        }
        stato.textContent = '';
        // La scala dei colori, da 0 a 10.
        const scala = el('span', { class: 'quindici-scala', 'aria-hidden': 'true' });
        for (let i = 0; i <= 10; i++) {
          const t = el('span', { class: 'quindici-scala-passo' });
          t.style.setProperty('--colore', coloreEsagono(i));
          scala.append(t);
        }
        const legenda = el(
          'div',
          { class: 'quindici-legenda-citta' },
          scala,
          el('span', { class: 'quindici-scala-testi' }, el('span', {}, 'quasi niente'), el('span', {}, 'tutti e 10')),
        );
        const classifica = classificaQuartieri(tutti, quartieri);
        const lista = el('ul', { class: 'quindici-lista quindici-quartieri', role: 'list' });
        for (const q of classifica) {
          const barra = el('span', { class: 'quindici-barra', 'aria-hidden': 'true' });
          const pieno = el('span', { class: 'quindici-barra-piena' });
          pieno.style.setProperty('--quanto', `${Math.round(q.media * 10)}%`);
          pieno.style.setProperty('--colore', coloreEsagono(q.media));
          barra.append(pieno);
          lista.append(
            el(
              'li',
              { class: 'quindici-voce' },
              el('span', { class: 'quindici-voce-testi' }, el('span', { class: 'quindici-voce-nome' }, q.nome), barra),
              el('span', { class: 'quindici-media' }, `${q.media.toFixed(1).replace('.', ',')} su 10`),
            ),
          );
        }
        const media = tutti.reduce((t, e) => t + e.tipi, 0) / Math.max(1, tutti.length);
        risultato.replaceChildren(
          legenda,
          classifica.length
            ? el('h3', { class: 'quindici-sottotitolo' }, 'I quartieri, in media')
            : el('p', { class: 'quindici-riepilogo' }, `In media ${media.toFixed(1).replace('.', ',')} tipi di servizio su 10.`),
          ...(classifica.length ? [lista] : []),
        );
      }, 30);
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
    parti: (m) => {
      // Dalla vista della città, un tocco su un esagono apre il dettaglio da quel punto.
      if (vista === 'citta') {
        scegliVista('punto');
        risultato.replaceChildren();
        calcola(m, true);
        return;
      }
      calcola(m, false);
    },
    distruggi: () => {
      vivo = false;
      fermaGps?.();
      opzioni.alCambio(null);
    },
  };
}
