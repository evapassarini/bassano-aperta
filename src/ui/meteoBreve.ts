// Riga piccola «Meteo», in basso a sinistra sulla mappa, tra il riquadro Aria e la luce:
// "4 °C · nebbia". Resta nascosta finché non arriva la prima lettura, e se la lettura non
// riesce: la mappa allora non disegna nessun meteo. Ogni lettura (o null) va alla mappa.
// Al clic si apre la scheda «Meteo adesso». Qui nasce anche il credito di Open-Meteo che sta
// nella riga del credito della mappa, sempre in vista finché si mostrano i dati del modello.

import type { StatoMeteo } from '../types';
import { leggiMeteo } from '../live';
import { PAGINA_OPEN_METEO, riquadroMeteo } from './adesso';
import { NOME_METEO, partiMeteoBreve } from './aiuti';
import { el, idUnico, linkEsterno } from './dom';
import type { Scheda } from './scheda';

/**
 * Ogni quanto la riga rilegge il meteo, finché la pagina è aperta: 10 minuti e qualche secondo.
 * leggiMeteo tiene la lettura in memoria per 10 minuti esatti: con lo stesso passo, un timer
 * puntuale dopo uno in ritardo ritroverebbe la lettura vecchia, e il dato resterebbe di 20 minuti.
 */
export const PASSO_METEO_MS = 10 * 60 * 1000 + 15_000;
/**
 * Le fonti in breve, per il suggerimento al passaggio e per chi usa un lettore di schermo: nella
 * riga c'è posto solo per i numeri. Il link a Open-Meteo è nel credito della mappa (`credito`),
 * l'attribuzione per intero, con i link e la licenza, nella scheda «Meteo adesso».
 */
export const NOTA_METEO = 'Fonti: ARPAV, stazione di Bassano del Grappa, dati non validati; Open-Meteo, modello meteo';
/** Il credito che Open-Meteo chiede accanto ai suoi dati, con il link al suo sito. */
export const TESTO_CREDITO_METEO = 'Dati meteo: Open-Meteo.com';

export interface OpzioniMeteoBreve {
  /** Apre la scheda «Meteo adesso». Senza, la riga non è un bottone. */
  apri?: () => void;
  /** Chiamata con ogni lettura nuova, o con null se la lettura non riesce. Non si ripete se lo stato è uguale. */
  alCambio?: (stato: StatoMeteo | null) => void;
}

export interface MeteoBreve {
  nodo: HTMLElement;
  /**
   * Il credito di Open-Meteo («Dati meteo: Open-Meteo.com», con il link), da mettere nella riga
   * del credito della mappa. Si vede solo mentre la lettura in corso usa i dati del modello, anche
   * quando la riga del meteo è nascosta: la mappa li disegna lo stesso.
   */
  credito: HTMLElement;
  /** Ferma la rilettura periodica; le letture ancora in viaggio non avvisano più nessuno. */
  distruggi(): void;
}

/** Crea la riga e legge subito il meteo. */
export function creaMeteoBreve(opzioni: OpzioniMeteoBreve = {}): MeteoBreve {
  const testo = el('span', { class: 'meteo-breve-testo' });
  const coda = opzioni.apri ? '. Apri la scheda con tutti i dati' : '';
  const perLettori = el('span', { class: 'solo-lettori' }, `. ${NOTA_METEO}${coda}`);
  const figli = [el('span', { class: 'meteo-breve-testa' }, 'Meteo'), ' ', testo, perLettori];
  const credito = el(
    'span',
    { class: 'credito-meteo', hidden: true },
    el('span', { class: 'credito-segno', 'aria-hidden': 'true' }, ' · '),
    linkEsterno(PAGINA_OPEN_METEO, TESTO_CREDITO_METEO),
  );

  let nodo: HTMLElement;
  if (opzioni.apri) {
    const apri = opzioni.apri;
    nodo = el('button', { type: 'button', class: 'meteo-breve', title: NOTA_METEO, hidden: true }, ...figli);
    nodo.addEventListener('click', () => apri());
  } else {
    nodo = el('div', { class: 'meteo-breve', title: NOTA_METEO, hidden: true }, ...figli);
  }

  let fermo = false;
  /** Numero della lettura più recente: una risposta più vecchia, arrivata dopo, non conta. */
  let giro = 0;
  /** L'ultimo stato mandato alla mappa, scritto come testo; undefined prima della prima lettura. */
  let ultimo: string | undefined;

  const avvisa = (stato: StatoMeteo | null): void => {
    const chiave = stato ? JSON.stringify(stato) : 'niente';
    if (chiave === ultimo) return;
    ultimo = chiave;
    opzioni.alCambio?.(stato);
  };

  const aggiorna = (): void => {
    const questo = ++giro;
    leggiMeteo().then(
      (lettura) => {
        if (fermo || questo !== giro) return;
        // Gradi e parola in due pezzi: su schermo largo stanno su una riga ("4 °C · nebbia"),
        // su telefono su due, senza il puntino (lo decide il CSS).
        const { gradi, parola } = partiMeteoBreve(lettura);
        const pezzi: HTMLElement[] = [];
        if (gradi) pezzi.push(el('span', { class: 'meteo-breve-gradi' }, gradi));
        if (gradi && parola) pezzi.push(el('span', { class: 'meteo-breve-punto' }, ' · '));
        if (parola) pezzi.push(el('span', { class: 'meteo-breve-parola' }, parola));
        testo.replaceChildren(...pezzi);
        nodo.hidden = pezzi.length === 0;
        // A ogni lettura, anche con lo stato di prima: le fonti possono essere cambiate.
        credito.hidden = !lettura.fonti.includes('open-meteo');
        avvisa(lettura.stato);
      },
      () => {
        if (fermo || questo !== giro) return;
        nodo.hidden = true;
        credito.hidden = true;
        avvisa(null);
      },
    );
  };

  // Si rilegge ogni 10 minuti, e subito quando la scheda del browser torna visibile (in secondo
  // piano i browser rallentano i timer). leggiMeteo tiene la lettura in memoria per 10 minuti.
  const timer = setInterval(aggiorna, PASSO_METEO_MS);
  const alRitorno = (): void => {
    if (document.visibilityState !== 'hidden') aggiorna();
  };
  const ascoltaPagina = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  if (ascoltaPagina) document.addEventListener('visibilitychange', alRitorno);

  aggiorna();

  return {
    nodo,
    credito,
    distruggi: () => {
      fermo = true;
      clearInterval(timer);
      if (ascoltaPagina) document.removeEventListener('visibilitychange', alRitorno);
    },
  };
}

/** Scheda «Meteo adesso»: si apre dalla riga sulla mappa e dall'elenco dei luoghi. */
export function creaSchedaMeteo(): Scheda {
  const idTitolo = idUnico('meteo');
  const titolo = el('h2', { class: 'scheda-nome', id: idTitolo, tabindex: '-1' }, NOME_METEO);
  const nodo = el(
    'article',
    { class: 'scheda scheda-meteo', 'aria-labelledby': idTitolo },
    el('p', { class: 'scheda-tipo' }, el('span', null, 'Dati e servizi · Bassano del Grappa')),
    titolo,
    riquadroMeteo(),
  );
  return { nodo, titolo };
}
