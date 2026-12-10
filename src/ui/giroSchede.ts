// Le tre schermate del giro «Scopri Bassano»: inizio, tappa, fine. Stanno nella finestra, al
// posto della scheda di un punto. Qui c'è solo il DOM: l'ordine delle tappe e i testi che
// dipendono dal loro numero sono in giro.ts, lo stato del giro in index.ts.

import { el, icona, idUnico } from './dom';
import { NOME_GIRO, etichettaTappa, testiInizioGiro, testoFineGiro } from './giro';
import type { TappaGiro } from './giro';

export interface SchermataGiro {
  nodo: HTMLElement;
  /** Il titolo che riceve il fuoco quando la schermata si apre. */
  titolo: HTMLElement;
}

export interface AzioniInizio {
  /** «Inizia»: si va alla prima tappa. */
  inizia: () => void;
  /** Una voce dell'elenco: si salta a quella tappa. */
  allaTappa: (indice: number) => void;
}

/**
 * La schermata iniziale: due frasi, l'elenco numerato delle tappe e «Inizia». `corrente` è la
 * tappa a cui si era arrivati, se il giro è già cominciato: nell'elenco è segnata.
 */
export function creaInizioGiro(tappe: readonly TappaGiro[], corrente: number | null, azioni: AzioniInizio): SchermataGiro {
  const idTitolo = idUnico('giro');
  const idTappe = idUnico('giro-tappe');
  const titolo = el('h2', { class: 'giro-nome', id: idTitolo, tabindex: '-1' }, NOME_GIRO);
  // role="list": con i numeri disegnati da noi alcuni lettori di schermo non la direbbero più un elenco.
  const lista = el('ol', { class: 'giro-lista', role: 'list', 'aria-labelledby': idTappe });
  tappe.forEach((tappa, indice) => {
    const voce = el(
      'button',
      { type: 'button', class: 'giro-voce', 'aria-current': indice === corrente ? 'step' : null },
      // Il numero lo dice già l'elenco ordinato: qui è solo da vedere.
      el('span', { class: 'giro-numero', 'aria-hidden': 'true' }, String(indice + 1)),
      el('span', { class: 'giro-voce-nome' }, tappa.storia.nome),
    );
    voce.addEventListener('click', () => azioni.allaTappa(indice));
    lista.append(el('li', null, voce));
  });
  const inizia = el('button', { type: 'button', class: 'bottone bottone-pieno giro-inizia' }, 'Inizia');
  inizia.addEventListener('click', () => azioni.inizia());
  const nodo = el(
    'article',
    { class: 'giro giro-inizio', 'aria-labelledby': idTitolo },
    titolo,
    ...testiInizioGiro(tappe.length).map((testo) => el('p', { class: 'giro-testo' }, testo)),
    el('h3', { class: 'giro-sezione', id: idTappe }, 'Le tappe'),
    lista,
    el('div', { class: 'giro-piede' }, inizia),
  );
  return { nodo, titolo };
}

export interface AzioniTappa {
  /** «Indietro»: la tappa prima, o la schermata iniziale dalla prima tappa. */
  indietro: () => void;
  /** «Avanti», oppure «Fine del giro» sull'ultima tappa. */
  avanti: () => void;
  /** «Leggi tutto il racconto»: si apre il racconto del luogo. */
  racconto: () => void;
  /** Il bottone «Tappa 3 di 10»: si torna all'elenco delle tappe. */
  tappe: () => void;
}

export interface SchermataTappa extends SchermataGiro {
  /** «Tappa 3 di 10», da mettere nella barra della finestra: al clic apre l'elenco delle tappe. */
  passo: HTMLElement;
  /** Il posto dove andrà il bottone «Timbra» del gioco. Per ora è vuoto e nascosto. */
  postoTimbro: HTMLElement;
}

/**
 * La schermata di una tappa: nome, sottotitolo e apertura del racconto (il testo è quello del
 * racconto, parola per parola), il disegno del luogo se c'è, e i bottoni per muoversi.
 */
export function creaTappaGiro(tappa: TappaGiro, indice: number, quante: number, azioni: AzioniTappa): SchermataTappa {
  const { storia } = tappa;
  const idTitolo = idUnico('giro');
  const idPasso = idUnico('giro-passo');
  const ultima = indice === quante - 1;

  // Il fuoco va sul nome del luogo: chi ascolta sente il nome e poi «Tappa 3 di 10».
  const titolo = el('h2', { class: 'giro-nome', id: idTitolo, tabindex: '-1', 'aria-describedby': idPasso }, storia.nome);

  const passo = el(
    'button',
    { type: 'button', class: 'giro-passo' },
    icona('elenco', 16),
    el('span', { id: idPasso }, etichettaTappa(indice, quante)),
    el('span', { class: 'solo-lettori' }, ': vedi tutte le tappe'),
  );
  passo.addEventListener('click', () => azioni.tappe());

  const testa = el(
    'header',
    { class: 'giro-testa' },
    el(
      'div',
      { class: 'giro-testa-testi' },
      titolo,
      storia.sottotitolo ? el('p', { class: 'giro-sottotitolo' }, storia.sottotitolo) : null,
    ),
  );
  if (storia.landmark) {
    // Lo stesso disegno della mappa e del racconto, qui più piccolo. Se non arriva, si toglie.
    const disegno = el('img', {
      class: 'giro-disegno',
      src: `${import.meta.env.BASE_URL}landmarks/${encodeURIComponent(storia.landmark)}.svg`,
      alt: '',
      decoding: 'async',
    });
    disegno.addEventListener('error', () => disegno.remove());
    testa.append(disegno);
  }

  const racconto = el('button', { type: 'button', class: 'bottone giro-racconto' }, 'Leggi tutto il racconto');
  racconto.addEventListener('click', () => azioni.racconto());

  // POSTO DEL TIMBRO. Qui andrà il bottone «Timbra» del gioco «Quanto sei bassanese?».
  // Oggi il contenitore è vuoto e nascosto: chi aggiunge il gioco ci mette il bottone e toglie `hidden`.
  const postoTimbro = el('div', { class: 'giro-posto-timbro', hidden: true });

  const indietro = el('button', { type: 'button', class: 'bottone giro-indietro' }, icona('indietro', 16), 'Indietro');
  indietro.addEventListener('click', () => azioni.indietro());
  const avanti = el(
    'button',
    { type: 'button', class: 'bottone bottone-pieno giro-avanti' },
    ultima ? 'Fine del giro' : 'Avanti',
    ultima ? null : icona('avanti', 16),
  );
  avanti.addEventListener('click', () => azioni.avanti());

  const nodo = el(
    'article',
    { class: 'giro giro-tappa', 'aria-labelledby': idTitolo },
    testa,
    ...storia.intro
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => el('p', { class: 'giro-intro' }, p)),
    el('div', { class: 'giro-azioni' }, racconto, postoTimbro),
    el('div', { class: 'giro-piede' }, indietro, avanti),
  );
  return { nodo, titolo, passo, postoTimbro };
}

export interface AzioniFine {
  /** «Ricomincia»: si torna alla prima tappa. */
  ricomincia: () => void;
  /** «Chiudi»: si chiude la finestra, e con lei il giro. */
  chiudi: () => void;
}

/** La schermata finale: una frase e due bottoni. `altri`: se fuori dal giro restano racconti. */
export function creaFineGiro(quante: number, altri: boolean, azioni: AzioniFine): SchermataGiro {
  const idTitolo = idUnico('giro');
  const titolo = el('h2', { class: 'giro-nome', id: idTitolo, tabindex: '-1' }, 'Fine del giro');
  const ricomincia = el('button', { type: 'button', class: 'bottone giro-ricomincia' }, 'Ricomincia');
  ricomincia.addEventListener('click', () => azioni.ricomincia());
  const chiudi = el('button', { type: 'button', class: 'bottone bottone-pieno giro-chiudi' }, 'Chiudi');
  chiudi.addEventListener('click', () => azioni.chiudi());
  const nodo = el(
    'article',
    { class: 'giro giro-fine', 'aria-labelledby': idTitolo },
    titolo,
    el('p', { class: 'giro-testo' }, testoFineGiro(quante, altri)),
    el('div', { class: 'giro-piede' }, ricomincia, chiudi),
  );
  return { nodo, titolo };
}
