// «A 15 minuti a piedi»: la scheda. Si sceglie da dove partire (un tocco sulla mappa o la propria
// posizione) e la scheda dice, per ogni tipo di servizio, il più vicino e quanti minuti servono.
// Il calcolo sta in src/quindici/rete.ts; qui solo la pagina e il collegamento con la mappa.

import type { Metri } from '../types';
import type { AreaQuindici } from '../map/disegno';
import {
  CATEGORIE_SERVIZI, DISTANZA_MASSIMA_DALLA_RETE, FASCE, GRUPPI_SERVIZI, LATO_ESAGONO, MANCANZE_IN_APERTURA, MINUTI, MINUTI_MASSIMI, PASSO,
  blocchiQuartieri, cammina, classificaQuartieri, coloreQuartiere, coloreServizio, conVirgola, datoCitta, esagoniAPassi, nodoVicino, minutiPer, piuVicini,
  preparaRete, quartiereVicino, raggiunti, riepilogo, serviziEntro, serviziNelQuartiere, trattiEntro,
  type Citta, type DatiQuartieri, type DatiServizi, type Esagono, type IdServizio, type Passo, type Rete, type RigaQuartiere,
} from '../quindici/rete';
import { GESTORI, lineeDelPosto, nomePulito, raggruppaServizi, type DatiDettagli, type Gestore, type PostoServizio } from '../quindici/dettagli';
import { ICONE_SERVIZI } from '../quindici/icone';
import { aPassi } from '../passi';
import { el, icona, idUnico, linkEsterno, svg } from './dom';
import type { PosizioneGioco } from './gioco';

export const NOME_QUINDICI = 'A 15 minuti a piedi';
export const SOTTO_QUINDICI = 'Farmacie, scuole, negozi e fermate vicino a te';

export const TESTI_QUINDICI = {
  come: 'Tocca un punto della mappa: vedi fin dove arrivi a piedi in 15 minuti e quali servizi trovi.',
  carico: 'Carico le strade…',
  errore: 'Le strade non si sono caricate. Riprova più tardi.',
  cerco: 'Cerco la tua posizione…',
  negato: 'Non riesco a leggere la tua posizione. Tocca la mappa nel punto da cui vuoi partire.',
  imprecisa: 'La posizione non è abbastanza precisa. Tocca la mappa nel punto da cui vuoi partire.',
  fuori: 'Qui vicino non ci sono strade. Tocca un altro punto della città.',
  nota: 'I minuti sono calcolati lungo strade e sentieri, camminando a 4,8 km/h (3,6 km/h con il passo lento). Non contano le salite, le attese agli incroci e gli orari di apertura. Farmacie e scuole vengono dagli elenchi dei Ministeri, gli altri servizi da OpenStreetMap: qualcuno può mancare.',
  citta: 'I quartieri più alti sulla mappa sono quelli con più servizi vicini. Tocca un quartiere per vedere quali servizi ha. Avvicinati per trovare casa tua: toccala e vedi che cosa raggiungi a piedi da lì.',
  cittaPiatta: 'I quartieri con il colore più pieno sono quelli con più servizi vicini. Tocca un quartiere per vedere quali servizi ha. Avvicinati per trovare casa tua: toccala e vedi che cosa raggiungi a piedi da lì.',
  senzaQuartieri: 'I quartieri non si sono caricati. Riprova più tardi.',
  calcolo: 'Calcolo i percorsi a piedi in tutta la città…',
  riservatezza: 'Il sito legge la tua posizione solo quando tocchi «Parti da dove sei». La posizione resta sul tuo dispositivo e non viene salvata.',
};

/** L'ospedale lo conoscono tutti: sulla mappa dei quartieri aiuta a capire dove si è. */
const riferimenti = (dati: DatiServizi): { nome: string; x: number; y: number }[] =>
  dati.servizi.filter((s) => s.c === 'ospedale').map((s) => ({ nome: 'Ospedale', x: s.x, y: s.y }));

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
  /** Si comincia in 2D? */
  pianta?: boolean;
  /** Cosa disegnare sulla mappa; null per toglierlo. */
  alCambio: (area: AreaQuindici | null) => void;
  /** I quartieri per «Tutta la città» (public/data/quartieri.json); senza, niente nomi. */
  caricaQuartieri?: () => Promise<DatiQuartieri | null>;
  /** Linee dei bus, vie e siti dei servizi (public/data/servizi-dettagli.json); senza, solo i nomi. */
  caricaDettagli?: () => Promise<DatiDettagli | null>;
  /** Cerchia sulla mappa le icone dei servizi aperti nella scheda. */
  alServizi?: (indici: number[] | null) => void;
  /** Il punto aperto nella scheda deve restare visibile sulla mappa. */
  alMostra?: (m: Metri) => void;
  /** Il link alle indicazioni a piedi verso un punto. */
  strada?: (m: Metri) => string;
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
  /** `daVicino`: sotto il tocco c'era la città vera, quindi conta il punto e non il quartiere. */
  parti(m: Metri, daVicino?: boolean): void;
  /** Un tocco sull'icona di uno o più servizi (indici in DatiServizi.servizi): si apre la loro scheda. */
  apriServizi(indici: readonly number[]): void;
  /** Mostra la mappa in 2D (vista dall'alto) o in 3D, senza cambiare altro. */
  inPianta(si: boolean): void;
  /** Passa alla vista di tutta la città, a quartieri. */
  vediCitta(): void;
  distruggi(): void;
}

/** Quanti luoghi per tipo si elencano nella scheda; gli altri si vedono sulla mappa. */
const POSTI_IN_ELENCO = 3;

let datiInMemoria: { dati: DatiServizi; rete: Rete } | null = null;
let dettagliInMemoria: Promise<DatiDettagli | null> | null = null;
let quartieriInMemoria: Promise<DatiQuartieri | null> | null = null;
let datiInArrivo: Promise<{ dati: DatiServizi; rete: Rete }> | null = null;
const esagoniInMemoria = new Map<Passo, Esagono[]>();
const esagoniInArrivo = new Map<Passo, Promise<Esagono[]>>();

/** Le strade e i servizi: si scaricano una volta sola; se non riesce, la prossima volta si riprova. */
function caricaDati(carica: OpzioniQuindici['carica']): Promise<{ dati: DatiServizi; rete: Rete }> {
  datiInArrivo ??= carica().then(
    (dati) => (datiInMemoria = { dati, rete: preparaRete(dati) }),
    (errore: unknown) => {
      datiInArrivo = null;
      throw errore;
    },
  );
  return datiInArrivo;
}

/** I 15 minuti da ogni esagono, contati un poco per volta: la pagina non si ferma. */
function contaCitta(pronto: { dati: DatiServizi; rete: Rete }, quartieri: DatiQuartieri, passo: Passo): Promise<Esagono[]> {
  let conto = esagoniInArrivo.get(passo);
  if (!conto) {
    conto = aPassi(esagoniAPassi(pronto.dati, pronto.rete, passo, quartieri)).then((tutti) => {
      esagoniInMemoria.set(passo, tutti);
      return tutti;
    });
    esagoniInArrivo.set(passo, conto);
  }
  return conto;
}

/** Prepara «Tutta la città» prima che la si apra: dati, conti e, con `alPronta`, il disegno. */
export async function scaldaQuindici(o: Pick<OpzioniQuindici, 'carica' | 'caricaQuartieri'> & { alPronta?: (citta: Citta) => void }): Promise<void> {
  try {
    quartieriInMemoria ??= (o.caricaQuartieri?.() ?? Promise.resolve(null)).catch(() => null);
    const [pronto, quartieri] = await Promise.all([caricaDati(o.carica), quartieriInMemoria]);
    if (!quartieri) {
      quartieriInMemoria = null;
      return;
    }
    o.alPronta?.(blocchiQuartieri(await contaCitta(pronto, quartieri, 'normale'), quartieri));
  } catch {
    // Pazienza: si riproverà all'apertura.
  }
}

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
  let pianta = opzioni.pianta ?? false;
  let ultimaArea: AreaQuindici | null = null;
  /** In 2D la pianta resta anche prima di scegliere il punto. */
  const disegna = (area: AreaQuindici | null): void => {
    ultimaArea = area;
    opzioni.alCambio(pianta ? { ...(area ?? { partenza: null, fasce: [], servizi: [] }), piatta: true } : area);
  };
  const testoCome = (): string => (vista === 'punto' ? TESTI_QUINDICI.come : pianta ? TESTI_QUINDICI.cittaPiatta : TESTI_QUINDICI.citta);

  const bottonePunto = el('button', { type: 'button', class: 'quindici-vista', 'aria-pressed': 'true' }, 'Da un punto');
  const bottoneCitta = el('button', { type: 'button', class: 'quindici-vista', 'aria-pressed': 'false' }, 'Tutta la città');
  const come = el('p', { class: 'scheda-nota quindici-come' }, TESTI_QUINDICI.come);
  const scegliVista = (v: 'punto' | 'citta'): void => {
    lasciaServizio();
    vista = v;
    nodo.dataset.vista = v;
    bottonePunto.setAttribute('aria-pressed', String(v === 'punto'));
    bottoneCitta.setAttribute('aria-pressed', String(v === 'citta'));
    come.textContent = testoCome();
    come.hidden = v === 'punto' && partenza !== null;
    dove.hidden = v === 'citta';
  };
  bottonePunto.addEventListener('click', () => {
    if (vista === 'punto') return;
    scegliVista('punto');
    risultato.replaceChildren();
    if (partenza) calcola(partenza);
    else disegna(null);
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

  // Aperta già in 2D: la pianta si vede subito, prima di scegliere il punto.
  if (pianta) disegna(null);

  const pronti: Promise<{ dati: DatiServizi; rete: Rete } | null> = datiInMemoria
    ? Promise.resolve(datiInMemoria)
    : (stato.textContent = TESTI_QUINDICI.carico,
      caricaDati(opzioni.carica)
        .then((pronto) => {
          if (vivo && !partenza && vista === 'punto') stato.textContent = '';
          return pronto;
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

  /** La strada fatta dal punto di partenza, per dire quanto è lontano un servizio. */
  let distanzeOra: Float64Array | null = null;
  /** Quello che c'era nella scheda prima di aprire un servizio. */
  let sottoServizio: { nodi: Node[]; scorrimento: number } | null = null;

  function lasciaServizio(): void {
    if (!sottoServizio) return;
    sottoServizio = null;
    delete nodo.dataset.servizio;
    opzioni.alServizi?.(null);
  }

  /** Torna a quello che si vedeva prima di aprire il servizio. */
  function chiudiServizio(): void {
    const prima = sottoServizio;
    if (!prima) return;
    lasciaServizio();
    risultato.replaceChildren(...prima.nodi);
    risultato.closest('.finestra-corpo')?.scrollTo?.({ top: prima.scorrimento });
    titolo.focus({ preventScroll: true });
  }

  function apriServizi(indici: readonly number[]): void {
    dettagliInMemoria ??= (opzioni.caricaDettagli?.() ?? Promise.resolve(null)).catch(() => null);
    void Promise.all([pronti, dettagliInMemoria]).then(([pronto, dettagli]) => {
      if (!dettagli) dettagliInMemoria = null;
      if (!pronto || !vivo) return;
      const servizi = pronto.dati.servizi;
      const posti = raggruppaServizi(servizi, indici);
      if (posti.length === 0) return;
      const corpo = risultato.closest('.finestra-corpo');
      sottoServizio ??= { nodi: [...risultato.childNodes], scorrimento: corpo?.scrollTop ?? 0 };
      nodo.dataset.servizio = 'si';
      const voci = dettagli?.voci ?? {};
      if (posti.length === 1) mostraServizio(posti[0], servizi, voci, null);
      else mostraGruppo(posti, servizi, voci);
      opzioni.alMostra?.(servizi[posti[0].indici[0]]);
    });
  }

  const minutiDi = (posto: PostoServizio, servizi: DatiServizi['servizi']): number | null => {
    if (vista !== 'punto' || !distanzeOra) return null;
    const metri = Math.min(...posto.indici.map((i) => (distanzeOra?.[servizi[i].nodo] ?? Infinity) + servizi[i].fuori));
    return Number.isFinite(metri) ? minutiPer(metri, passo) : null;
  };
  const genere = (posto: PostoServizio, servizi: DatiServizi['servizi'], voci: DatiDettagli['voci']): string =>
    voci[servizi[posto.indici[0]].osm ?? '']?.tipo ?? nomeDi(posto.c);

  function indietroDa(testo: string, azione: () => void): HTMLElement {
    const b = el('button', { type: 'button', class: 'bottone quindici-indietro' }, icona('indietro', 16), el('span', {}, testo));
    b.addEventListener('click', azione);
    return b;
  }

  function mettiServizio(testa: HTMLElement, nome: HTMLElement, ...resto: Node[]): void {
    risultato.replaceChildren(testa, ...resto);
    risultato.closest('.finestra-corpo')?.scrollTo?.({ top: 0 });
    nome.focus({ preventScroll: true });
  }

  /** Più servizi sotto la stessa icona: si sceglie quale aprire. */
  function mostraGruppo(posti: PostoServizio[], servizi: DatiServizi['servizi'], voci: DatiDettagli['voci']): void {
    opzioni.alServizi?.(posti.flatMap((p) => p.indici));
    const nome = el('h3', { class: 'quindici-quartiere-nome', tabindex: '-1' }, `${posti.length} servizi in questo punto`);
    const lista = el('ul', { class: 'quindici-lista', role: 'list' });
    for (const p of posti) {
      const minuti = minutiDi(p, servizi);
      const tipo = genere(p, servizi, voci);
      const linee = p.c === 'fermata' ? lineeDelPosto(p, servizi, voci).map((l) => l.n) : [];
      const sotto = [p.nome && p.nome !== tipo ? tipo : '', linee.length === 1 ? `linea ${linee[0]}` : linee.length ? `linee ${linee.join(', ')}` : ''].filter(Boolean).join(' · ');
      const riga = el(
        'button',
        { type: 'button', class: 'quindici-voce quindici-voce-quartiere' },
        tessera(p.c),
        el(
          'span',
          { class: 'quindici-voce-testi' },
          el('span', { class: 'quindici-voce-nome' }, p.nome ?? tipo),
          sotto && el('span', { class: 'quindici-voce-sotto' }, sotto),
        ),
        minuti !== null && el('span', { class: 'quindici-media' }, `${minuti} min`),
        icona('avanti', 16),
      );
      riga.addEventListener('click', () => mostraServizio(p, servizi, voci, () => mostraGruppo(posti, servizi, voci)));
      lista.append(el('li', {}, riga));
    }
    mettiServizio(el('div', { class: 'quindici-testa' }, indietroDa('Indietro', chiudiServizio), nome), nome, lista);
  }

  /** Un servizio: che cos'è, come si chiama, quanto dista; per una fermata, le linee. */
  function mostraServizio(p: PostoServizio, servizi: DatiServizi['servizi'], voci: DatiDettagli['voci'], alGruppo: (() => void) | null): void {
    opzioni.alServizi?.(p.indici);
    const s = servizi[p.indici[0]];
    const voce = voci[s.osm ?? ''] ?? {};
    const tipo = genere(p, servizi, voci);
    const minuti = minutiDi(p, servizi);
    const nome = el('h3', { class: 'quindici-quartiere-nome', tabindex: '-1' }, p.nome ?? tipo);
    const righe = [p.nome && p.nome !== tipo ? tipo : '', minuti !== null ? `${minuti} min a piedi dal punto scelto` : ''].filter(Boolean).join(' · ');
    const testa = el(
      'div',
      { class: 'quindici-testa' },
      indietroDa('Indietro', alGruppo ?? chiudiServizio),
      el('div', { class: 'quindici-servizio-nome' }, tessera(p.c), el('div', {}, nome, righe && el('p', { class: 'quindici-voce-sotto' }, righe))),
    );
    const resto: Node[] = [];
    if (voce.via) resto.push(el('p', { class: 'quindici-servizio-via' }, voce.via));
    const siti: HTMLElement[] = [];
    if (p.c === 'fermata') {
      const linee = lineeDelPosto(p, servizi, voci);
      resto.push(el('h4', { class: 'quindici-sottotitolo' }, 'Le linee che fermano qui'));
      if (linee.length) {
        const lista = el('ul', { class: 'quindici-linee', role: 'list' });
        for (const l of linee) {
          lista.append(
            el(
              'li',
              { class: 'quindici-linea' },
              el('span', { class: 'quindici-linea-numero' }, el('span', { class: 'solo-lettori' }, 'Linea '), l.n),
              el('span', {}, `per ${l.versi.join(' e per ')}`),
            ),
          );
        }
        resto.push(lista);
      } else resto.push(el('p', { class: 'quindici-voce-sotto' }, 'Non sappiamo quali linee fermano qui.'));
      const gestori = [...new Set(linee.map((l) => l.g).filter((g): g is Gestore => !!g))];
      for (const g of gestori) siti.push(linkEsterno(GESTORI[g].url, `Orari sul sito ${GESTORI[g].nome}`, 'bottone bottone-link'));
    } else if (voce.sito) siti.push(linkEsterno(voce.sito, 'Apri il sito', 'bottone bottone-link'));
    const daQui = el('button', { type: 'button', class: 'bottone' }, 'Parti da qui');
    daQui.addEventListener('click', () => {
      if (vista !== 'punto') {
        scegliVista('punto');
        risultato.replaceChildren();
      }
      calcola({ x: s.x, y: s.y });
    });
    const strada = opzioni.strada?.(s);
    resto.push(
      el('p', { class: 'quindici-servizio-azioni' }, strada ? linkEsterno(strada, 'Indicazioni a piedi', 'bottone bottone-pieno') : null, daQui, ...siti),
    );
    mettiServizio(testa, nome, ...resto);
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
      lasciaServizio();
      partenza = m;
      come.hidden = true;
      const metriPasso = PASSO[passo];
      const distanze = cammina(rete, inizio, MINUTI_MASSIMI * metriPasso);
      distanzeOra = distanze;
      const posto = new Map(dati.servizi.map((s, i) => [s, i]));
      const vicini = piuVicini(dati.servizi, distanze, passo);
      const piuVicino = new Set(vicini.map((v) => v.servizio));
      const fasce = FASCE.map((f) => trattiEntro(dati, distanze, f * metriPasso));
      disegna({
        partenza: m,
        fasce,
        servizi: serviziEntro(dati.servizi, distanze, MINUTI * metriPasso).map((s) => ({
          x: s.x,
          y: s.y,
          id: s.c,
          colore: coloreServizio(s.c),
          vicino: piuVicino.has(s),
          i: posto.get(s) ?? -1,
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
            const riga = el(
              'button',
              { type: 'button', class: 'quindici-posto' },
              el('span', { class: 'quindici-minuti' }, `${r.minuti} min`),
              el('span', { class: 'quindici-posto-nome' }, nomePulito(r.servizio) ?? 'Senza nome'),
            );
            riga.addEventListener('click', () => apriServizi([posto.get(r.servizio) ?? -1]));
            posti.append(el('li', {}, riga));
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
        el('p', { class: 'quindici-occhiello' }, 'Che cosa raggiungi a piedi da qui'),
        el('h3', { class: 'quindici-quartiere-nome' }, g >= 0 && quartieri ? quartieri.nomi[g] : 'Il punto scelto'),
        dato(`${quanti} su ${vicini.length}`, `tipi di servizio entro ${MINUTI} minuti a piedi`, riepilogo(vicini)),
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
    if (!esagoniInMemoria.has(passo)) stato.textContent = TESTI_QUINDICI.calcolo;
    quartieriInMemoria ??= (opzioni.caricaQuartieri?.() ?? Promise.resolve(null)).catch(() => null);
    void Promise.all([pronti, quartieriInMemoria]).then(([pronto, quartieri]) => {
      if (!pronto || !vivo || vista !== 'citta') return;
      if (!quartieri) {
        // Al prossimo tentativo si richiedono.
        quartieriInMemoria = null;
        stato.textContent = TESTI_QUINDICI.senzaQuartieri;
        return;
      }
      const conPasso = passo;
      void contaCitta(pronto, quartieri, conPasso).then((tutti) => {
        if (!vivo || vista !== 'citta' || passo !== conPasso) return;
        citta = { tutti, righe: classificaQuartieri(tutti, quartieri), dati: pronto.dati, blocchi: blocchiQuartieri(tutti, quartieri) };
        stato.textContent = '';
        if (scelto !== null) scegliQuartiere(scelto, vola);
        else vistaDInsieme(vola);
      });
    });
  }

  /** Tutti i quartieri: il dato di apertura, che cosa manca di più, l'elenco. */
  function vistaDInsieme(vola: boolean): void {
    if (!citta) return;
    lasciaServizio();
    scelto = null;
    disegna({ partenza: null, fasce: [], servizi: [], citta: { ...citta.blocchi, scelto, luoghi: riferimenti(citta.dati) } });
    if (vola) opzioni.alInquadra?.(contorno(cuore(citta.blocchi.esagoni)), 0.24, 560);
    come.hidden = false;
    const { quota, mancanze } = datoCitta(citta.tutti);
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
          el('span', { class: 'quindici-voce-sotto' }, mancano.length ? `Lontani a piedi: ${mancano.join(', ')}` : 'Quasi tutti i servizi sono vicini'),
        ),
        el('span', { class: 'quindici-media' }, conVirgola(q.media)),
        icona('avanti', 16),
      );
      riga.addEventListener('click', () => scegliQuartiere(q.gruppo, true));
      lista.append(el('li', {}, riga));
    }
    risultato.replaceChildren(
      dato(percento(quota), `della città è a più di ${MINUTI} minuti a piedi da almeno ${MANCANZE_IN_APERTURA} dei ${CATEGORIE_SERVIZI.length} servizi di base`),
      el('div', { class: 'quindici-riquadro' }, el('h3', { class: 'quindici-sottotitolo' }, 'I servizi più spesso lontani'), el('p', { class: 'quindici-voce-sotto' }, `La percentuale dice quanta parte della città è a più di ${MINUTI} minuti a piedi.`), piu),
      el('h3', { class: 'quindici-sottotitolo' }, 'I quartieri'),
      el('p', { class: 'quindici-voce-sotto' }, `Il numero dice quanti dei ${CATEGORIE_SERVIZI.length} servizi raggiungi in media in ${MINUTI} minuti a piedi.`),
      lista,
    );
    risultato.closest('.finestra')?.scrollTo?.({ top: 0 });
  }

  /** Un quartiere scelto: si vede la città sotto, con i suoi servizi. */
  function scegliQuartiere(g: number, vola: boolean): void {
    const riga = citta?.righe.find((r) => r.gruppo === g);
    if (!citta || !riga) return;
    lasciaServizio();
    scelto = g;
    const suoi = citta.blocchi.esagoni.filter((e) => e.gruppo === g);
    const dentro = serviziNelQuartiere(citta.dati.servizi, citta.blocchi, g);
    const posto = new Map(citta.dati.servizi.map((s, i) => [s, i]));
    disegna({
      partenza: null,
      fasce: [],
      servizi: dentro.map((s) => ({ x: s.x, y: s.y, id: s.c, colore: coloreServizio(s.c), i: posto.get(s) ?? -1 })),
      citta: { ...citta.blocchi, scelto },
    });
    if (vola) {
      opzioni.alInquadra?.(contorno(suoi), 0.8);
    }
    come.hidden = true;
    const indietro = el('button', { type: 'button', class: 'bottone quindici-indietro' }, icona('indietro', 16), el('span', {}, 'Tutti i quartieri'));
    indietro.addEventListener('click', () => vistaDInsieme(true));
    const centro = citta.blocchi.nomi.find((n) => n.gruppo === g);
    const daQui = el('button', { type: 'button', class: 'bottone bottone-pieno' }, 'Parti da questo quartiere');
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
        dato(conVirgola(riga.media), `servizi su ${CATEGORIE_SERVIZI.length} raggiungibili in media in ${MINUTI} minuti a piedi`),
      ),
      el('p', { class: 'quindici-azioni' }, daQui),
      el('h3', { class: 'quindici-sottotitolo' }, 'Che cosa c’è nel quartiere'),
      griglia,
      ...(lontani.childElementCount
        ? [
            el('h3', { class: 'quindici-sottotitolo' }, 'I servizi lontani'),
            el('p', { class: 'quindici-voce-sotto' }, `La percentuale dice quanta parte del quartiere è a più di ${MINUTI} minuti a piedi.`),
            lontani,
          ]
        : [el('p', { class: 'scheda-nota' }, `Da tutto il quartiere raggiungi tutti i ${CATEGORIE_SERVIZI.length} servizi in ${MINUTI} minuti a piedi.`)]),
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
    apriServizi,
    parti: (m, daVicino = false) => {
      // Con un servizio aperto il tocco altrove vale come sempre, dalla scheda che c'era sotto.
      if (sottoServizio) chiudiServizio();
      // Nella vista della città: un tocco su un quartiere lo sceglie; sul quartiere già scelto
      // apre il dettaglio da quel punto; fuori dai quartieri si torna alla vista d'insieme.
      if (vista === 'citta') {
        const g = quartiereIn(m);
        // Con la città vera sotto gli occhi si tocca una casa, non un quartiere: si parte da lì.
        if (g >= 0 && g !== scelto && !daVicino) {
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
    inPianta: (si) => {
      if (si === pianta) return;
      pianta = si;
      come.textContent = testoCome();
      disegna(ultimaArea);
    },
    distruggi: () => {
      vivo = false;
      fermaGps?.();
      opzioni.alCambio(null);
    },
  };
}
