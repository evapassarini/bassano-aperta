// «A 15 minuti a piedi»: la scheda. Si sceglie da dove partire (un tocco sulla mappa o la propria
// posizione) e la scheda dice, per ogni tipo di servizio, il più vicino e quanti minuti servono.
// Il calcolo sta in src/quindici/rete.ts; qui solo la pagina e il collegamento con la mappa.

import type { Metri } from '../types';
import type { AreaQuindici } from '../map/disegno';
import {
  CATEGORIE_SERVIZI, DISTANZA_MASSIMA_DALLA_RETE, FASCE, GRUPPI_SERVIZI, LATO_ESAGONO, MANCANZE_IN_APERTURA, MINUTI, MINUTI_MASSIMI, PASSO,
  blocchiQuartieri, cammina, classificaQuartieri, coloreQuartiere, coloreServizio, conVirgola, datoCitta, esagoni, nodoVicino, piuVicini,
  preparaRete, quartiereVicino, raggiunti, riepilogo, serviziEntro, serviziNelQuartiere, trattiEntro,
  type Citta, type DatiQuartieri, type DatiServizi, type Esagono, type IdServizio, type Passo, type Rete, type RigaQuartiere,
} from '../quindici/rete';
import { ICONE_SERVIZI } from '../quindici/icone';
import { el, icona, idUnico, svg } from './dom';
import type { PosizioneGioco } from './gioco';

export const NOME_QUINDICI = 'A 15 minuti a piedi';
export const SOTTO_QUINDICI = 'Farmacie, scuole, negozi e fermate vicino a te';

export const TESTI_QUINDICI = {
  come: 'Tocca la mappa: vedi le strade che fai a piedi in 15 minuti e i servizi che trovi.',
  carico: 'Carico le strade…',
  errore: 'Le strade non si sono caricate. Riprova più tardi.',
  cerco: 'Cerco la tua posizione…',
  negato: 'Il browser non ha dato la posizione. Puoi toccare la mappa nel punto da cui vuoi partire.',
  imprecisa: 'La posizione non è abbastanza precisa. Tocca la mappa nel punto da cui vuoi partire.',
  fuori: 'Qui non ci sono strade vicine: tocca un punto dentro la città.',
  nota: 'Il percorso segue strade e sentieri di OpenStreetMap, a 4,8 km/h (3,6 km/h con il passo lento). Non tiene conto di salite, attraversamenti e orari di apertura. Farmacie e scuole vengono dalle liste dei Ministeri; gli altri servizi da OpenStreetMap, dove alcuni possono mancare.',
  citta: 'Più un quartiere è alto, più servizi ha a 15 minuti a piedi. Toccane uno per aprirlo.',
  senzaQuartieri: 'I quartieri non si sono caricati. Riprova più tardi.',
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
  /** Inquadra i punti nella parte libera della mappa; `alto`: metri di rilievo da lasciare sopra. */
  alInquadra?: (punti: Metri[], zoomMassimo?: number, alto?: number) => void;
}

/** Gli esagoni senza le punte a ovest e a est: così la città si vede più da vicino. */
function cuore<T extends Metri>(esagoni: T[]): T[] {
  const ordinati = [...esagoni].sort((a, b) => a.x - a.y - (b.x - b.y));
  // Su telefono la mappa è stretta e alta: si taglia un poco di più, il resto si trascina.
  const via = Math.round(ordinati.length * (window.innerWidth < 720 ? 0.13 : 0.05));
  return ordinati.slice(via, ordinati.length - via);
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

/** Quanti luoghi per tipo si elencano nella scheda; gli altri si vedono sulla mappa. */
const POSTI_IN_ELENCO = 3;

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
  const come = el('p', { class: 'scheda-nota quindici-come' }, TESTI_QUINDICI.come);
  const scegliVista = (v: 'punto' | 'citta'): void => {
    vista = v;
    nodo.dataset.vista = v;
    bottonePunto.setAttribute('aria-pressed', String(v === 'punto'));
    bottoneCitta.setAttribute('aria-pressed', String(v === 'citta'));
    come.textContent = v === 'punto' ? TESTI_QUINDICI.come : TESTI_QUINDICI.citta;
    come.hidden = v === 'punto' && partenza !== null;
    dove.hidden = v === 'citta';
  };
  bottonePunto.addEventListener('click', () => {
    if (vista === 'punto') return;
    scegliVista('punto');
    risultato.replaceChildren();
    if (partenza) calcola(partenza);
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
    else if (partenza) calcola(partenza);
  });
  dove.addEventListener('click', () => daDoveSei());

  const nodo = el(
    'article',
    { class: 'scheda quindici', 'aria-labelledby': idTitolo, 'data-vista': 'punto' },
    titolo,
    el('div', { class: 'quindici-viste', role: 'group', 'aria-label': 'Vista' }, bottonePunto, bottoneCitta),
    come,
    stato,
    risultato,
    el('p', { class: 'quindici-azioni' }, dove, lento),
    el(
      'details',
      { class: 'quindici-metodo' },
      el('summary', {}, 'Come è calcolato'),
      el('p', { class: 'scheda-sotto' }, TESTI_QUINDICI.nota),
      el('p', { class: 'scheda-sotto' }, TESTI_QUINDICI.riservatezza),
    ),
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

  /** La tessera di un servizio: lo stesso disegno che sta sulla mappa. */
  function tessera(id: IdServizio): HTMLElement {
    const t = el(
      'span',
      { class: 'quindici-tessera', 'aria-hidden': 'true' },
      svg('svg', { viewBox: '0 0 24 24', focusable: 'false' }, svg('path', { d: ICONE_SERVIZI[id] })),
    );
    t.style.setProperty('--colore', coloreServizio(id));
    return t;
  }

  const breveDi = (id: IdServizio): string => CATEGORIE_SERVIZI.find((c) => c.id === id)?.breve ?? id;
  const nomeDi = (id: IdServizio): string => CATEGORIE_SERVIZI.find((c) => c.id === id)?.nome ?? id;
  const percento = (q: number): string => `${Math.round(q * 100)}%`;

  /** Il numero grande con la sua frase. */
  function dato(numero: string, frase: string, etichetta?: string): HTMLElement {
    return el(
      'p',
      { class: 'quindici-dato', 'aria-label': etichetta },
      el('strong', { class: 'quindici-dato-numero' }, numero),
      el('span', { class: 'quindici-dato-frase' }, frase),
    );
  }

  function calcola(m: Metri): void {
    quartieriInMemoria ??= (opzioni.caricaQuartieri?.() ?? Promise.resolve(null)).catch(() => null);
    void Promise.all([pronti, quartieriInMemoria]).then(([pronto, quartieri]) => {
      if (!pronto || !vivo || vista !== 'punto') return;
      const { dati, rete } = pronto;
      const inizio = nodoVicino(rete, m.x, m.y);
      if (inizio.metri > DISTANZA_MASSIMA_DALLA_RETE) {
        stato.textContent = TESTI_QUINDICI.fuori;
        return;
      }
      partenza = m;
      come.hidden = true;
      const metriPasso = PASSO[passo];
      const distanze = cammina(rete, inizio, MINUTI_MASSIMI * metriPasso);
      const vicini = piuVicini(dati.servizi, distanze, passo);
      const piuVicino = new Set(vicini.map((v) => v.servizio));
      const fasce = FASCE.map((f) => trattiEntro(dati, distanze, f * metriPasso));
      opzioni.alCambio({
        partenza: m,
        fasce,
        servizi: serviziEntro(dati.servizi, distanze, MINUTI * metriPasso).map((s) => ({
          x: s.x,
          y: s.y,
          id: s.c,
          colore: coloreServizio(s.c),
          vicino: piuVicino.has(s),
        })),
      });
      const punti: Metri[] = [m];
      for (const t of fasce[fasce.length - 1]) punti.push({ x: t[0], y: t[1] }, { x: t[t.length - 2], y: t[t.length - 1] });
      opzioni.alInquadra?.(punti, 0.9);
      stato.textContent = '';
      const g = quartiereVicino(quartieri, m.x, m.y);
      const quanti = vicini.filter((v) => v.minuti !== null && v.minuti <= MINUTI).length;
      const gruppi = GRUPPI_SERVIZI.map((gruppo) => {
        const lista = el('ul', { class: 'quindici-lista', role: 'list' });
        for (const id of gruppo.tipi) {
          const trovati = raggiunti(dati.servizi, distanze, passo, id);
          const vicino = vicini.find((v) => v.id === id);
          const posti = el('ul', { class: 'quindici-posti', role: 'list' });
          for (const r of trovati.slice(0, POSTI_IN_ELENCO)) {
            posti.append(
              el(
                'li',
                { class: 'quindici-posto' },
                el('span', { class: 'quindici-minuti' }, `${r.minuti} min`),
                el('span', { class: 'quindici-posto-nome' }, r.servizio.n ?? 'Senza nome'),
              ),
            );
          }
          if (trovati.length > POSTI_IN_ELENCO) {
            const altri = trovati.length - POSTI_IN_ELENCO;
            posti.append(el('li', { class: 'quindici-altri' }, altri === 1 ? 'e un altro sulla mappa' : `e altri ${altri} sulla mappa`));
          }
          const lontano = vicino?.servizio
            ? `Il più vicino è a ${testoMinuti(vicino.minuti)}${vicino.servizio.n ? `: ${vicino.servizio.n}` : ''}`
            : `Nessuno entro ${MINUTI_MASSIMI} minuti`;
          lista.append(
            el(
              'li',
              { class: 'quindici-voce', 'data-servizio': id, 'data-entro': trovati.length ? 'si' : 'no', 'data-fascia': String(fasciaDi(vicino?.minuti ?? null)) },
              tessera(id),
              el(
                'div',
                { class: 'quindici-voce-testi' },
                el(
                  'p',
                  { class: 'quindici-voce-nome' },
                  nomeDi(id),
                  trovati.length > 1 && el('span', { class: 'quindici-quanti' }, String(trovati.length)),
                ),
                trovati.length ? posti : el('p', { class: 'quindici-voce-sotto' }, lontano),
              ),
            ),
          );
        }
        return [el('h3', { class: 'quindici-sottotitolo' }, gruppo.nome), lista];
      });
      risultato.replaceChildren(
        el('p', { class: 'quindici-occhiello' }, 'Che cosa raggiungi da qui'),
        el('h3', { class: 'quindici-quartiere-nome' }, g >= 0 && quartieri ? quartieri.nomi[g] : 'Il punto scelto'),
        dato(`${quanti} su ${vicini.length}`, `tipi di servizio a ${MINUTI} minuti a piedi`, riepilogo(vicini)),
        ...gruppi.flat(),
      );
    });
  }

  // La vista della città già calcolata, e il quartiere scelto.
  let citta: { tutti: Esagono[]; righe: RigaQuartiere[]; dati: DatiServizi; blocchi: Citta } | null = null;
  let scelto: number | null = null;

  /** Gli esagoni con un margine attorno, da inquadrare per intero. */
  const contorno = (es: readonly Metri[]): Metri[] =>
    es.flatMap(({ x, y }) => [-LATO_ESAGONO, LATO_ESAGONO].flatMap((d) => [{ x: x + d * 0.7, y: y - d * 0.7 }, { x: x + d * 0.7, y: y + d * 0.7 }]));

  /** Il quartiere in un punto della mappa, oppure -1. */
  function quartiereIn(m: Metri): number {
    let g = -1;
    let meglio = citta?.blocchi.lato ?? 0;
    for (const e of citta?.blocchi.esagoni ?? []) {
      const d = Math.hypot(e.x - m.x, e.y - m.y);
      if (d < meglio) {
        meglio = d;
        g = e.gruppo;
      }
    }
    return g;
  }

  function mostraCitta(vola: boolean): void {
    stato.textContent = TESTI_QUINDICI.calcolo;
    quartieriInMemoria ??= (opzioni.caricaQuartieri?.() ?? Promise.resolve(null)).catch(() => null);
    void Promise.all([pronti, quartieriInMemoria]).then(([pronto, quartieri]) => {
      if (!pronto || !vivo || vista !== 'citta') return;
      if (!quartieri) {
        // Al prossimo tentativo si richiedono.
        quartieriInMemoria = null;
        stato.textContent = TESTI_QUINDICI.senzaQuartieri;
        return;
      }
      // Lascia al browser il tempo di mostrare «Calcolo…» prima del conto.
      setTimeout(() => {
        if (!vivo || vista !== 'citta') return;
        let tutti = esagoniInMemoria.get(passo);
        if (!tutti) {
          tutti = esagoni(pronto.dati, pronto.rete, passo, quartieri);
          esagoniInMemoria.set(passo, tutti);
        }
        citta = { tutti, righe: classificaQuartieri(tutti, quartieri), dati: pronto.dati, blocchi: blocchiQuartieri(tutti, quartieri) };
        stato.textContent = '';
        if (scelto !== null) scegliQuartiere(scelto, vola);
        else vistaDInsieme(vola);
      }, 30);
    });
  }

  /** Tutti i quartieri: il dato di apertura, che cosa manca di più, l'elenco. */
  function vistaDInsieme(vola: boolean): void {
    if (!citta) return;
    scelto = null;
    opzioni.alCambio({ partenza: null, fasce: [], servizi: [], citta: { ...citta.blocchi, scelto } });
    if (vola) opzioni.alInquadra?.(contorno(cuore(citta.blocchi.esagoni)), undefined, 560);
    come.hidden = false;
    const { quota, zone, mancanze } = datoCitta(citta.tutti);
    const piu = el('ul', { class: 'quindici-mancano', role: 'list' });
    for (const r of mancanze.slice(0, 3)) {
      piu.append(
        el(
          'li',
          { class: 'quindici-manca' },
          tessera(r.id),
          el('strong', { class: 'quindici-manca-quota' }, percento(r.quota)),
          el('span', { class: 'quindici-manca-nome' }, breveDi(r.id)),
        ),
      );
    }
    const lista = el('ul', { class: 'quindici-lista quindici-quartieri', role: 'list' });
    for (const q of citta.righe) {
      const mancano = q.mancanze.filter((r) => r.quota > 0.5).map((r) => breveDi(r.id).toLowerCase());
      const colore = el('span', { class: 'quindici-colore', 'aria-hidden': 'true' });
      colore.style.setProperty('--colore', coloreQuartiere(q.gruppo));
      const riga = el(
        'button',
        { type: 'button', class: 'quindici-voce quindici-voce-quartiere' },
        colore,
        el(
          'span',
          { class: 'quindici-voce-testi' },
          el('span', { class: 'quindici-voce-nome' }, q.nome),
          el('span', { class: 'quindici-voce-sotto' }, mancano.length ? `Lontani: ${mancano.join(', ')}` : 'Quasi tutto a portata di piedi'),
        ),
        el('span', { class: 'quindici-media' }, conVirgola(q.media)),
        icona('avanti', 16),
      );
      riga.addEventListener('click', () => scegliQuartiere(q.gruppo, true));
      lista.append(el('li', {}, riga));
    }
    risultato.replaceChildren(
      dato(percento(quota), `della città ha almeno ${MANCANZE_IN_APERTURA} servizi su ${CATEGORIE_SERVIZI.length} a più di ${MINUTI} minuti a piedi`),
      el('p', { class: 'scheda-sotto' }, `Il conto è sul territorio, diviso in ${zone} zone dentro i quartieri. Non conta quante persone ci abitano.`),
      el('div', { class: 'quindici-riquadro' }, el('h3', { class: 'quindici-sottotitolo' }, 'I servizi più spesso lontani'), piu),
      el('h3', { class: 'quindici-sottotitolo' }, 'I quartieri'),
      el('p', { class: 'quindici-voce-sotto' }, `Il numero dice quanti servizi su ${CATEGORIE_SERVIZI.length} ci sono in media a ${MINUTI} minuti.`),
      lista,
    );
    risultato.closest('.finestra')?.scrollTo?.({ top: 0 });
  }

  /** Un quartiere scelto: si vede la città sotto, con i suoi servizi. */
  function scegliQuartiere(g: number, vola: boolean): void {
    const riga = citta?.righe.find((r) => r.gruppo === g);
    if (!citta || !riga) return;
    scelto = g;
    const suoi = citta.blocchi.esagoni.filter((e) => e.gruppo === g);
    const dentro = serviziNelQuartiere(citta.dati.servizi, citta.blocchi, g);
    opzioni.alCambio({
      partenza: null,
      fasce: [],
      servizi: dentro.map((s) => ({ x: s.x, y: s.y, id: s.c, colore: coloreServizio(s.c) })),
      citta: { ...citta.blocchi, scelto },
    });
    if (vola) {
      opzioni.alInquadra?.(contorno(suoi), 0.8);
    }
    come.hidden = true;
    const indietro = el('button', { type: 'button', class: 'bottone quindici-indietro' }, icona('indietro', 16), el('span', {}, 'Vista d’insieme'));
    indietro.addEventListener('click', () => vistaDInsieme(true));
    const centro = citta.blocchi.nomi.find((n) => n.gruppo === g);
    const daQui = el('button', { type: 'button', class: 'bottone bottone-pieno' }, '15 minuti dal centro');
    daQui.addEventListener('click', () => {
      if (!centro) return;
      scegliVista('punto');
      risultato.replaceChildren();
      calcola({ x: centro.x, y: centro.y });
    });
    const griglia = el('ul', { class: 'quindici-griglia', role: 'list' });
    for (const c of CATEGORIE_SERVIZI) {
      const n = dentro.filter((s) => s.c === c.id).length;
      griglia.append(
        el(
          'li',
          { class: 'quindici-casella', 'data-vuota': n ? null : 'si' },
          tessera(c.id),
          el('span', { class: 'quindici-casella-nome' }, c.breve),
          el('strong', { class: 'quindici-casella-numero' }, String(n)),
        ),
      );
    }
    const lontani = el('ul', { class: 'quindici-lista', role: 'list' });
    for (const r of riga.mancanze.filter((x) => Math.round(x.quota * 100) > 0)) {
      const barra = el('span', { class: 'quindici-barra', 'aria-hidden': 'true' });
      barra.style.setProperty('--quanto', percento(r.quota));
      lontani.append(
        el(
          'li',
          { class: 'quindici-voce' },
          el('span', { class: 'quindici-voce-testi' }, el('span', { class: 'quindici-voce-nome' }, nomeDi(r.id)), barra),
          el('span', { class: 'quindici-media' }, percento(r.quota)),
        ),
      );
    }
    risultato.replaceChildren(
      el(
        'div',
        { class: 'quindici-testa' },
        indietro,
        el('p', { class: 'quindici-occhiello' }, 'Quartiere'),
        el('h3', { class: 'quindici-quartiere-nome' }, riga.nome),
        dato(conVirgola(riga.media), `servizi su ${CATEGORIE_SERVIZI.length}, in media, a ${MINUTI} minuti a piedi`),
      ),
      el('p', { class: 'quindici-azioni' }, daQui),
      el('h3', { class: 'quindici-sottotitolo' }, 'Dentro il quartiere'),
      griglia,
      ...(lontani.childElementCount
        ? [
            el('h3', { class: 'quindici-sottotitolo' }, `A più di ${MINUTI} minuti`),
            el('p', { class: 'quindici-voce-sotto' }, 'La parte del quartiere da cui il servizio è troppo lontano.'),
            lontani,
          ]
        : [el('p', { class: 'scheda-nota' }, `Da ogni zona del quartiere si raggiungono tutti i ${CATEGORIE_SERVIZI.length} tipi di servizio.`)]),
    );
    risultato.closest('.finestra')?.scrollTo?.({ top: 0 });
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
      if (m) calcola(m);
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
        if (g < 0) {
          if (scelto !== null) vistaDInsieme(true);
          return;
        }
        scegliVista('punto');
        risultato.replaceChildren();
      }
      calcola(m);
    },
    distruggi: () => {
      vivo = false;
      fermaGps?.();
      opzioni.alCambio(null);
    },
  };
}
