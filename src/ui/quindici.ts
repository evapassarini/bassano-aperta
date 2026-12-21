// «A 15 minuti a piedi»: la scheda. Si sceglie da dove partire (un tocco sulla mappa o la propria
// posizione) e la scheda dice, per ogni tipo di servizio, il più vicino e quanti minuti servono.
// Il calcolo sta in src/quindici/rete.ts; qui solo la pagina e il collegamento con la mappa.

import type { Metri } from '../types';
import type { AreaQuindici } from '../map/disegno';
import {
  DISTANZA_MASSIMA_DALLA_RETE, FASCE, MINUTI, MINUTI_MASSIMI, PASSO, cammina, coloreServizio, nodoVicino, piuVicini,
  preparaRete, riepilogo, serviziEntro, trattiEntro, type DatiServizi, type Passo, type Rete,
  classificaQuartieri, coloreEsagono, esagoni, preparaCitta, blocchiQuartieri, CATEGORIE_SERVIZI, type Citta, type DatiQuartieri, type Esagono,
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
  citta: 'Ogni quartiere è fatto di esagoni: colore e numero dicono quanti dei 10 tipi di servizio si raggiungono in media a piedi in 15 minuti. Tocca un quartiere per vederlo da vicino.',
  quartiere: 'Tocca un punto del quartiere per vedere che cosa raggiungi da lì, oppure un altro quartiere.',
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
  /** Passa alla vista di tutta la città, a quartieri. */
  vediCitta(): void;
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

  // La vista della città già calcolata: esagoni, quartieri, tabellone, e il quartiere scelto.
  let citta: { tutti: Esagono[]; quartieri: DatiQuartieri | null; tabellone: Citta } | null = null;
  let scelto: number | null = null;

  /** Il centro di un quartiere sul tabellone (dove sta il suo cartellino). */
  function centroQuartiere(g: number): Metri | null {
    const n = citta?.tabellone.nomi.find((x) => x.gruppo === g);
    return n ? { x: n.x, y: n.y } : null;
  }

  /** Il quartiere in un punto della mappa, oppure -1. */
  function quartiereIn(m: Metri): number {
    if (!citta?.tabellone.blocchi) return -1;
    let g = -1;
    let meglio = citta.tabellone.lato;
    for (const e of citta.tabellone.esagoni) {
      const d = Math.hypot(e.x - m.x, e.y - m.y);
      if (d < meglio) {
        meglio = d;
        g = e.gruppo ?? -1;
      }
    }
    return g;
  }

  function aggiornaMappa(): void {
    if (!citta) return;
    opzioni.alCambio({ partenza: null, fasce: [], servizi: [], citta: { ...citta.tabellone, scelto } });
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
        const blocchi = blocchiQuartieri(tutti, quartieri);
        citta = { tutti, quartieri, tabellone: blocchi.esagoni.length ? blocchi : preparaCitta(tutti, quartieri) };
        stato.textContent = '';
        if (scelto !== null && centroQuartiere(scelto)) {
          scegliQuartiere(scelto, false);
          return;
        }
        scelto = null;
        aggiornaMappa();
        if (vola) vistaDInsieme();
        disegnaInsieme();
      }, 30);
    });
  }

  /** Vola sul tabellone intero. */
  function vistaDInsieme(): void {
    const t = citta?.tabellone.esagoni ?? [];
    const centro = t.length
      ? { x: t.reduce((a, e) => a + e.x, 0) / t.length, y: t.reduce((a, e) => a + e.y, 0) / t.length }
      : { x: 0, y: -300 };
    // Sul telefono il tabellone deve stare in una colonna stretta: più lontano.
    opzioni.alVaiA?.(centro, window.innerWidth < 720 ? 0.11 : 0.18);
  }

  /** La scheda della vista d'insieme: la scala dei colori e la classifica dei quartieri. */
  function disegnaInsieme(): void {
    if (!citta) return;
    const { tutti, quartieri } = citta;
    come.textContent = TESTI_QUINDICI.citta;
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
      const g = quartieri ? quartieri.nomi.indexOf(q.nome) : -1;
      // Ogni riga è un bottone: porta sul quartiere, come un clic sulla mappa.
      const riga = el(
        'button',
        { type: 'button', class: 'quindici-voce quindici-voce-quartiere' },
        el('span', { class: 'quindici-voce-testi' }, el('span', { class: 'quindici-voce-nome' }, q.nome), barra),
        el('span', { class: 'quindici-media' }, `${q.media.toFixed(1).replace('.', ',')} su 10`),
      );
      riga.addEventListener('click', () => scegliQuartiere(g, true));
      lista.append(el('li', {}, riga));
    }
    const media = tutti.reduce((t, e) => t + e.tipi, 0) / Math.max(1, tutti.length);
    risultato.replaceChildren(
      legenda,
      classifica.length
        ? el('h3', { class: 'quindici-sottotitolo' }, 'I quartieri, in media')
        : el('p', { class: 'quindici-riepilogo' }, `In media ${media.toFixed(1).replace('.', ',')} tipi di servizio su 10.`),
      ...(classifica.length ? [lista] : []),
    );
  }

  /** Un quartiere scelto: si alza, gli altri si abbassano, la mappa vola su di lui. */
  function scegliQuartiere(g: number, vola: boolean): void {
    if (!citta?.quartieri || g < 0) return;
    const { tutti, quartieri } = citta;
    const suoi = tutti.filter((e) => e.quartiere === g);
    const centro = centroQuartiere(g);
    if (!suoi.length || !centro) return;
    scelto = g;
    aggiornaMappa();
    if (vola) opzioni.alVaiA?.(centro, window.innerWidth < 720 ? 0.24 : 0.34);
    const nome = quartieri.nomi[g];
    const media = suoi.reduce((t, e) => t + e.tipi, 0) / suoi.length;
    come.textContent = TESTI_QUINDICI.quartiere;
    // Che cosa manca più spesso, contato sugli esagoni del quartiere.
    const mancano = CATEGORIE_SERVIZI.map((c) => ({
      c,
      quota: suoi.filter((e) => e.mancanti.includes(c.id)).length / suoi.length,
    }))
      .filter((r) => r.quota > 0)
      .sort((a, b) => b.quota - a.quota);
    const lista = el('ul', { class: 'quindici-lista', role: 'list' });
    for (const r of mancano) {
      const pallino = el('span', { class: 'quindici-pallino', 'aria-hidden': 'true' });
      pallino.style.setProperty('--colore', r.c.colore);
      lista.append(
        el(
          'li',
          { class: 'quindici-voce' },
          el('span', { class: 'quindici-voce-testi' }, el('span', { class: 'quindici-voce-nome' }, pallino, r.c.nome)),
          el('span', { class: 'quindici-media' }, `${Math.round(r.quota * 100)}%`),
        ),
      );
    }
    const indietro = el('button', { type: 'button', class: 'bottone quindici-indietro' }, '← Vista d’insieme');
    indietro.addEventListener('click', () => {
      scelto = null;
      aggiornaMappa();
      vistaDInsieme();
      disegnaInsieme();
    });
    const daQui = el('button', { type: 'button', class: 'bottone bottone-pieno' }, 'Parti dal centro');
    daQui.addEventListener('click', () => {
      scegliVista('punto');
      risultato.replaceChildren();
      calcola(centro, true);
    });
    const numero = el('span', { class: 'quindici-numero' }, media.toFixed(1).replace('.', ','));
    numero.style.setProperty('--colore', coloreEsagono(media));
    risultato.replaceChildren(
      el('p', { class: 'quindici-azioni' }, indietro, daQui),
      el('h3', { class: 'quindici-quartiere-nome' }, nome),
      el('p', { class: 'quindici-conto' }, numero, el('span', {}, ' tipi di servizio su 10, in media, a 15 minuti a piedi')),
      mancano.length
        ? el('h3', { class: 'quindici-sottotitolo' }, 'Che cosa manca più spesso')
        : el('p', { class: 'quindici-riepilogo' }, 'Da ogni punto del quartiere si raggiungono tutti e 10 i tipi di servizio.'),
      ...(mancano.length ? [lista, el('p', { class: 'scheda-sotto' }, 'La percentuale è la parte del quartiere da cui quel servizio è oltre i 15 minuti a piedi.')] : []),
    );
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
    vediCitta: () => bottoneCitta.click(),
    parti: (m) => {
      // Nella vista della città: un tocco su un quartiere lo sceglie; sul quartiere già scelto
      // apre il dettaglio da quel punto; fuori dai quartieri si torna alla vista d'insieme.
      if (vista === 'citta') {
        const g = quartiereIn(m);
        if (g >= 0 && g !== scelto) {
          scegliQuartiere(g, true);
          return;
        }
        if (g < 0 && scelto !== null) {
          scelto = null;
          aggiornaMappa();
          vistaDInsieme();
          disegnaInsieme();
          return;
        }
        if (g < 0 && citta?.tabellone.blocchi) return;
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
