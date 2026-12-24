// Interfaccia sopra la mappa: testata, strati, elenco dei luoghi, luce della mappa, aria,
// meteo, finestra-racconto, scheda dei punti, giro «Scopri Bassano», fonti e licenze. DOM a
// mano, nessun framework.

import type { AreaLibera, DatiStrati, IdStrato, Landmark, LonLat, Luce, Media, Metri, Punto, StatoMeteo, Storia } from '../types';
import { metriInLonLat } from '../map/proiezione';
import {
  NOME_AVVISI,
  NOME_METEO,
  NOME_STRATO,
  SOTTO_AVVISI,
  SOTTO_METEO,
  sottoPunto,
  contaRisultati,
  descriviStrato,
  dividiStorie,
  filtraPunti,
  filtraStorie,
  trovaVoceAvvisi,
  trovaVoceMeteo,
  urlSicuro,
} from './aiuti';
import { creaAriaBreve } from './ariaBreve';
import { creaSchedaAvvisi } from './avvisi';
import { el, icona, idUnico, linkEsterno, segnoStrato, soli } from './dom';
import { creaFonti } from './fonti';
import { NOME_GIRO, TAPPE_GIRO, sottoGiro, tappaDopo, tappaPrima, tappaValida, tappeDelGiro } from './giro';
import { creaFineGiro, creaInizioGiro, creaTappaGiro } from './giroSchede';
import { NOME_GIOCO, creaSchedaGioco, creaTimbro, creaVicino } from './gioco';
import type { MemoriaGioco, PosizioneGioco } from './gioco';
import { NOME_QUINDICI, SOTTO_QUINDICI, creaSchedaQuindici, scaldaQuindici as scalda } from './quindici';
import type { OpzioniQuindici, SchedaQuindici } from './quindici';
import { NOME_PERCORSI, SOTTO_PERCORSI, creaSchedaPercorsi } from './percorsi';
import type { OpzioniPercorsi, SchedaPercorsi } from './percorsi';
import type { Citta } from '../quindici/rete';
import type { DatiGioco } from '../gioco/regole';
import { creaSelettoreLuce } from './luce';
import { creaMeteoBreve, creaSchedaMeteo } from './meteoBreve';
import { creaRacconto, creditiMedia } from './racconto';
import type { Racconto } from './racconto';
import { creaScheda } from './scheda';

export interface OpzioniUI {
  radice: HTMLElement;
  storie: Storia[];
  strati: DatiStrati;
  /**
   * I luoghi simbolo disegnati sulla mappa. Servono al giro «Scopri Bassano»: a ogni tappa la
   * mappa va sul disegno del luogo, che è quello che si accende. Senza, va sulle coordinate del
   * racconto.
   */
  landmark?: Landmark[];
  alCambioStrato: (id: IdStrato, visibile: boolean) => void;
  /**
   * Porta la mappa su un luogo. `libera`, quando c'è, è la parte di mappa che la finestra aperta
   * lascia scoperta: il luogo va messo lì. La passa il giro «Scopri Bassano».
   */
  alVaiA: (lonlat: LonLat, libera?: AreaLibera) => void;
  /** Avvicina (fattore > 1) o allontana (fattore < 1) la mappa. Senza, i bottoni non ci sono. */
  alloZoom?: (fattore: number) => void;
  allaChiusura: () => void;
  /**
   * La luce che la mappa deve mostrare. Chiamata una volta all'avvio e poi solo quando la luce
   * effettiva cambia: per una scelta di chi guarda, oppure da sola se la scelta è «Adesso».
   */
  alCambioLuce?: (luce: Luce) => void;
  /**
   * Il meteo che la mappa deve disegnare. Chiamata con la prima lettura, poi solo quando una
   * rilettura (ogni 10 minuti) cambia lo stato; con null se la lettura non riesce.
   */
  alCambioMeteo?: (stato: StatoMeteo | null) => void;
  /** Che ora è. Serve ai test; predefinito: () => new Date(). */
  adesso?: () => Date;
  /**
   * Il gioco «Quanto sei bassanese?»: i dati, dove restano i timbri e chi dà la posizione.
   * Senza `dati` la voce del gioco non c'è.
   */
  gioco?: { dati: DatiGioco; memoria?: MemoriaGioco | null; posizione?: PosizioneGioco | null };
  /** «A 15 minuti a piedi». Senza, la voce non c'è. `alVaiA` lo aggiunge l'interfaccia. */
  quindici?: Omit<OpzioniQuindici, 'alInquadra' | 'alMostra' | 'strada'> & { alMostra?: (m: Metri, libera?: AreaLibera) => void; alPronta?: (citta: Citta) => void; alInquadra: (punti: Metri[], libera?: AreaLibera, zoomMassimo?: number, alto?: number) => void };
  /** «Percorsi a piedi e in bici». Senza, la voce non c'è. */
  percorsi?: Pick<OpzioniPercorsi, 'carica' | 'alMostra'> & { alInquadra: (punti: Metri[], libera?: AreaLibera) => void };
}

export interface UI {
  apriStoria(id: string): void;
  apriPunto(punto: Punto): void;
  /**
   * Apre il giro «Scopri Bassano»: la schermata iniziale, oppure la tappa indicata (l'indice
   * parte da zero). Se nessuna tappa si può mostrare non fa nulla.
   */
  apriGiro(tappa?: number): void;
  /** Apre il gioco «Quanto sei bassanese?». Senza i dati del gioco non fa nulla. */
  apriGioco(): void;
  /** Apre «A 15 minuti a piedi». */
  apriQuindici(citta?: boolean): void;
  /** Prepara in anticipo «Bassano in 15 minuti», così si apre senza attese. */
  scaldaQuindici(): void;
  /** Apre «Percorsi a piedi e in bici». */
  apriPercorsi(): void;
  /** Con la scheda «A 15 minuti a piedi» aperta, un tocco sulla mappa sceglie la partenza: true se l'ha preso. */
  toccoQuindici(m: Metri, servizi?: readonly number[], daVicino?: boolean): boolean;
  chiudi(): void;
  /**
   * Ferma ciò che l'interfaccia tiene acceso fuori da `radice`: il controllo dell'ora di
   * «Adesso», la rilettura del meteo e l'ascolto dei tasti sulla pagina. Dopo, `alCambioLuce`
   * e `alCambioMeteo` non vengono più chiamate.
   */
  distruggi(): void;
}

const STRATI: IdStrato[] = ['cultura', 'ambiente', 'mobilita'];
/** Le schermate del giro «Scopri Bassano»: è anche il valore di `data-giro` sulla finestra. */
type SchermataGiro = 'inizio' | 'tappa' | 'fine';
const ACCESI_ALL_AVVIO: Record<IdStrato, boolean> = { cultura: true, ambiente: false, mobilita: false };

/** Il credito che resta sempre scritto sulla mappa, con il link alla pagina del copyright. */
export const TESTO_CREDITO_OSM = '© OpenStreetMap contributors';
export const URL_CREDITO_OSM = 'https://www.openstreetmap.org/copyright';

export function creaUI(opzioni: OpzioniUI): UI {
  const { radice, storie, strati } = opzioni;
  radice.classList.add('ba');

  // =========================================================================
  // Testata
  // =========================================================================
  const testata = el(
    'header',
    { class: 'testata' },
    el('h1', { class: 'testata-nome' }, 'Bassano Aperta'),
    el('p', { class: 'testata-riga' }, 'Bassano del Grappa, candidata a Capitale italiana della Cultura 2029'),
  );

  // =========================================================================
  // Strati
  // =========================================================================
  const elementiStrati = [...strati.punti, ...strati.linee];
  const gruppoStrati = el('div', { class: 'strati', role: 'group', 'aria-label': 'Strati della mappa' });
  const interruttori = new Map<IdStrato, HTMLElement>();
  /** Accende uno strato, se è spento: serve quando si apre un suo punto dall'elenco. */
  const accendiStrato = (id: IdStrato): void => {
    const interruttore = interruttori.get(id);
    if (interruttore && interruttore.getAttribute('aria-checked') !== 'true') interruttore.click();
  };
  for (const id of STRATI) {
    const idDescrizione = idUnico('strato');
    const interruttore = el(
      'button',
      {
        type: 'button',
        class: `strato strato-${id}`,
        role: 'switch',
        'aria-checked': String(ACCESI_ALL_AVVIO[id]),
        'aria-describedby': idDescrizione,
      },
      segnoStrato(id),
      el(
        'span',
        { class: 'strato-testi' },
        el('span', { class: 'strato-nome' }, NOME_STRATO[id]),
        el('span', { class: 'strato-cosa', id: idDescrizione }, descriviStrato(id, elementiStrati)),
      ),
      el('span', { class: 'strato-leva', 'aria-hidden': 'true' }),
    );
    interruttore.addEventListener('click', () => {
      const acceso = interruttore.getAttribute('aria-checked') !== 'true';
      interruttore.setAttribute('aria-checked', String(acceso));
      opzioni.alCambioStrato(id, acceso);
      // La qualità dell'aria in breve si vede solo con lo strato «Ambiente» acceso.
      if (id === 'ambiente') ariaBreve.hidden = !acceso;
    });
    interruttori.set(id, interruttore);
    gruppoStrati.append(interruttore);
  }

  // =========================================================================
  // Zoom: due bottoni, per chi non ha rotella né due dita
  // =========================================================================
  let gruppoZoom: HTMLElement | null = null;
  if (opzioni.alloZoom) {
    const alloZoom = opzioni.alloZoom;
    const avvicina = el('button', { type: 'button', class: 'bottone bottone-zoom', 'aria-label': 'Avvicina la mappa', title: 'Avvicina' }, icona('piu', 20));
    const allontana = el('button', { type: 'button', class: 'bottone bottone-zoom', 'aria-label': 'Allontana la mappa', title: 'Allontana' }, icona('meno', 20));
    avvicina.addEventListener('click', () => alloZoom(1.5));
    allontana.addEventListener('click', () => alloZoom(1 / 1.5));
    gruppoZoom = el('div', { class: 'zoom', role: 'group', 'aria-label': 'Zoom della mappa' }, avvicina, allontana);
  }
  // 3D o 2D: solo con «Bassano in 15 minuti» aperto (lo decide il CSS). La scelta resta finché la pagina è aperta.
  let inPianta = false;
  const bottone3D = el('button', { type: 'button', class: 'dimensione', 'aria-pressed': 'true', 'aria-label': 'Mappa in 3D' }, '3D');
  const bottone2D = el('button', { type: 'button', class: 'dimensione', 'aria-pressed': 'false', 'aria-label': 'Mappa in 2D, vista dall’alto' }, '2D');
  const gruppoDimensioni = el('div', { class: 'dimensioni', role: 'group', 'aria-label': 'Come vedere la mappa' }, bottone3D, bottone2D);
  const scegliDimensione = (piatta: boolean): void => {
    inPianta = piatta;
    bottone3D.setAttribute('aria-pressed', String(!piatta));
    bottone2D.setAttribute('aria-pressed', String(piatta));
    quindiciAperto?.inPianta(piatta);
  };
  bottone3D.addEventListener('click', () => scegliDimensione(false));
  bottone2D.addEventListener('click', () => scegliDimensione(true));
  // Compare solo quando la mappa ha il fuoco da tastiera (lo decide il CSS).
  const aiutoTasti = el(
    'p',
    { class: 'aiuto-tasti', 'aria-hidden': 'true' },
    'La mappa ascolta la tastiera: frecce per muoverti, + e - per lo zoom.',
  );

  // =========================================================================
  // In basso a sinistra: la qualità dell'aria in breve, il meteo e la luce della mappa
  // =========================================================================
  const puntoAria = strati.punti.find((p) => p.tipo === 'aria');
  const ariaBreve = creaAriaBreve({
    // Apre la stessa scheda che si apre dal segnaposto della stazione.
    apri: puntoAria ? () => apriPunto(puntoAria) : undefined,
    adesso: opzioni.adesso,
  });
  ariaBreve.hidden = !ACCESI_ALL_AVVIO.ambiente;
  const selettoreLuce = creaSelettoreLuce({
    adesso: opzioni.adesso,
    alCambio: (luce) => {
      // Sulla radice per il CSS e per chi avvia; i pannelli restano chiari in ogni luce.
      radice.dataset.luce = luce;
      opzioni.alCambioLuce?.(luce);
    },
  });
  // Il meteo: una riga nascosta finché non arriva la prima lettura.
  const meteoBreve = creaMeteoBreve({
    apri: () => apriMeteo(),
    alCambio: (stato) => opzioni.alCambioMeteo?.(stato),
  });
  const inBasso = el('div', { class: 'in-basso' }, ariaBreve, meteoBreve.nodo, selettoreLuce.nodo);

  // Su telefono le quattro scelte della luce stanno chiuse: le apre questo bottone, in basso
  // accanto a «Luoghi» e «Fonti». Su schermo largo il bottone non c'è e le scelte restano in
  // vista (lo decide il CSS). Il disegno segue la luce in corso: sole, sole basso, luna.
  const idLuce = idUnico('luce');
  selettoreLuce.nodo.setAttribute('id', idLuce);
  const bottoneLuce = el(
    'button',
    {
      type: 'button',
      class: 'bottone bottone-luce',
      'aria-expanded': 'false',
      'aria-controls': idLuce,
      'aria-label': 'Luce della mappa',
      title: 'Luce della mappa',
    },
    icona('sole', 20),
    icona('tramonto', 20),
    icona('luna', 20),
  );
  let luceAperta = false;
  const mostraLuce = (aperta: boolean, conFuoco: boolean): void => {
    if (aperta === luceAperta) return;
    luceAperta = aperta;
    bottoneLuce.setAttribute('aria-expanded', String(aperta));
    if (aperta) radice.classList.add('ba-luce-aperta');
    else radice.classList.remove('ba-luce-aperta');
    if (!conFuoco) return;
    if (aperta) selettoreLuce.fuoco();
    else bottoneLuce.focus({ preventScroll: true });
  };
  bottoneLuce.addEventListener('click', () => mostraLuce(!luceAperta, true));
  // Una scelta fatta con il dito o con Invio richiude; con le frecce si resta tra le scelte.
  selettoreLuce.nodo.addEventListener('click', () => mostraLuce(false, true));
  // Un tocco altrove richiude, senza spostare il fuoco.
  const fuoriDallaLuce = (e: Event): void => {
    if (!luceAperta) return;
    const dove = e.target as Node | null;
    if (dove && (bottoneLuce.contains(dove) || selettoreLuce.nodo.contains(dove))) return;
    mostraLuce(false, false);
  };
  document.addEventListener('pointerdown', fuoriDallaLuce);

  // =========================================================================
  // Elenco dei luoghi
  // =========================================================================
  const idElenco = idUnico('elenco');
  const bottoneLuoghi = el(
    'button',
    { type: 'button', class: 'bottone bottone-luoghi', 'aria-expanded': 'false', 'aria-controls': idElenco },
    icona('elenco', 18),
    'Luoghi',
  );
  // Su telefono si legge solo «Fonti»: il resto del nome resta per chi ascolta. Il nome sta in
  // un solo pezzo, così tra le due parti c'è uno spazio normale e non lo stacco del bottone.
  // «Fonti e licenze» sta in fondo all'elenco dei luoghi: in prima pagina il suo posto è del giro.
  const bottoneFonti = el('button', { type: 'button', class: 'bottone elenco-fonti' }, 'Fonti e licenze');

  const idCerca = idUnico('cerca');
  const campo = el('input', {
    type: 'search',
    id: idCerca,
    class: 'cerca-campo',
    placeholder: 'Per esempio: ponte',
    autocomplete: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
  });
  const conteggio = el('p', { class: 'solo-lettori', role: 'status' });
  const risultati = el('div', { class: 'elenco-risultati' });
  const chiudiElencoBottone = el(
    'button',
    { type: 'button', class: 'bottone-tondo', 'aria-label': "Chiudi l'elenco dei luoghi" },
    icona('chiudi', 20),
  );
  // Il giro «Scopri Bassano»: le tappe che si possono mostrare. Senza tappe la voce non c'è.
  const tappe = tappeDelGiro(storie, TAPPE_GIRO, opzioni.landmark);
  const voceGiro =
    tappe.length > 0
      ? el(
          'button',
          { type: 'button', class: 'elenco-giro' },
          el(
            'span',
            { class: 'elenco-giro-testi' },
            el('span', { class: 'elenco-giro-nome' }, NOME_GIRO),
            el('span', { class: 'elenco-giro-sotto' }, sottoGiro(tappe.length)),
          ),
          icona('avanti', 18),
        )
      : null;
  voceGiro?.addEventListener('click', () => apriGiro());
  // «A 15 minuti a piedi»: una voce sotto il giro.
  const voceQuindici = opzioni.quindici
    ? el(
        'button',
        { type: 'button', class: 'elenco-giro elenco-quindici' },
        el(
          'span',
          { class: 'elenco-giro-testi' },
          el('span', { class: 'elenco-giro-nome' }, NOME_QUINDICI),
          el('span', { class: 'elenco-giro-sotto' }, SOTTO_QUINDICI),
        ),
        icona('avanti', 18),
      )
    : null;
  voceQuindici?.addEventListener('click', () => apriQuindici());
  const vocePercorsi = opzioni.percorsi
    ? el(
        'button',
        { type: 'button', class: 'elenco-giro elenco-quindici' },
        el(
          'span',
          { class: 'elenco-giro-testi' },
          el('span', { class: 'elenco-giro-nome' }, NOME_PERCORSI),
          el('span', { class: 'elenco-giro-sotto' }, SOTTO_PERCORSI),
        ),
        icona('avanti', 18),
      )
    : null;
  vocePercorsi?.addEventListener('click', () => apriPercorsi());
  const bottonePercorsi = opzioni.percorsi ? el('button', { type: 'button', class: 'bottone bottone-percorsi' }, 'Percorsi') : null;
  bottonePercorsi?.addEventListener('click', () => apriPercorsi());
  // Lo stesso giro si avvia anche dalla prima pagina, accanto a «Luoghi».
  const bottoneGiro = tappe.length > 0 ? el('button', { type: 'button', class: 'bottone bottone-pieno bottone-giro' }, NOME_GIRO) : null;
  bottoneGiro?.addEventListener('click', () => apriGiro());
  // «Bassano in 15 minuti» si apre anche dalla prima pagina: la città intera, a quartieri.
  const bottoneQuindici = opzioni.quindici
    ? el(
        'button',
        { type: 'button', class: 'bottone bottone-quindici' },
        'Bassano in 15 minuti',
      )
    : null;
  bottoneQuindici?.addEventListener('click', () => apriQuindici(true));
  // Il cursore arriva sul bottone qualche decimo di secondo prima del clic: si comincia da lì.
  const scaldaQuindici = (): void => {
    if (opzioni.quindici) void scalda(opzioni.quindici);
  };
  for (const quando of ['pointerenter', 'focus']) bottoneQuindici?.addEventListener(quando, scaldaQuindici, { once: true });
  const elenco = el(
    'nav',
    { class: 'elenco', id: idElenco, 'aria-label': 'Luoghi e temi', hidden: true },
    el('div', { class: 'elenco-testata' }, el('h2', null, 'Luoghi'), chiudiElencoBottone),
    // In cima, prima della ricerca: resta in vista anche mentre si cerca.
    voceGiro || voceQuindici || vocePercorsi ? el('div', { class: 'elenco-in-cima' }, ...soli(voceGiro, voceQuindici, vocePercorsi)) : null,
    el(
      'div',
      { class: 'cerca' },
      el('label', { for: idCerca, class: 'cerca-etichetta' }, 'Cerca un luogo o un punto della mappa'),
      el('div', { class: 'cerca-riga' }, icona('cerca', 18), campo),
    ),
    conteggio,
    risultati,
    el('div', { class: 'elenco-piede' }, bottoneFonti),
  );

  const voceElenco = (s: Storia): HTMLElement => {
    const bottone = el(
      'button',
      { type: 'button', class: 'elenco-voce' },
      el('span', { class: 'elenco-voce-nome' }, s.nome),
      s.sottotitolo ? el('span', { class: 'elenco-voce-sotto' }, s.sottotitolo) : null,
    );
    bottone.addEventListener('click', () => {
      chiudiElenco(false);
      if (typeof s.lat === 'number' && typeof s.lon === 'number') {
        opzioni.alVaiA({ lon: s.lon, lat: s.lat });
      }
      apriStoria(s.id);
    });
    return el('li', null, bottone);
  };

  /** Un punto senza racconto: la mappa ci va, lo strato si accende, si apre la scheda. */
  const vocePunto = (p: Punto): HTMLElement => {
    const bottone = el(
      'button',
      { type: 'button', class: 'elenco-voce' },
      el('span', { class: 'elenco-voce-nome' }, p.nome),
      el('span', { class: 'elenco-voce-sotto' }, sottoPunto(p)),
    );
    bottone.addEventListener('click', () => {
      chiudiElenco(false);
      accendiStrato(p.strato);
      opzioni.alVaiA(metriInLonLat({ x: p.x, y: p.y }));
      apriPunto(p);
    });
    return el('li', null, bottone);
  };

  /**
   * La voce degli avvisi apre la scheda con tutti gli avvisi. Sulla mappa ci sono solo i cartelli
   * degli eventi con un incrocio in vista (quelli della stessa strada vicini fanno un cartello solo).
   */
  const voceAvvisi = (): HTMLElement => {
    const bottone = el(
      'button',
      { type: 'button', class: 'elenco-voce' },
      el('span', { class: 'elenco-voce-nome' }, NOME_AVVISI),
      el('span', { class: 'elenco-voce-sotto' }, SOTTO_AVVISI),
    );
    bottone.addEventListener('click', () => {
      chiudiElenco(false);
      apriAvvisi();
    });
    return el('li', null, bottone);
  };

  /** La voce del meteo apre la scheda «Meteo adesso», come la riga in basso sulla mappa. */
  const voceMeteo = (): HTMLElement => {
    const bottone = el(
      'button',
      { type: 'button', class: 'elenco-voce' },
      el('span', { class: 'elenco-voce-nome' }, NOME_METEO),
      el('span', { class: 'elenco-voce-sotto' }, SOTTO_METEO),
    );
    bottone.addEventListener('click', () => {
      chiudiElenco(false);
      apriMeteo();
    });
    return el('li', null, bottone);
  };

  const gruppo = (titolo: string, voci: HTMLElement[], nota?: string): HTMLElement | null => {
    if (voci.length === 0) return null;
    const idTitolo = idUnico('gruppo');
    const lista = el('ul', { class: 'elenco-lista', 'aria-labelledby': idTitolo });
    lista.append(...voci);
    return el(
      'section',
      { class: 'elenco-gruppo' },
      el('h3', { id: idTitolo }, titolo),
      lista,
      nota ? el('p', { class: 'elenco-nota' }, nota) : null,
    );
  };

  const aggiornaElenco = (annuncia: boolean): void => {
    const trovate = filtraStorie(storie, campo.value);
    const { luoghi, temi } = dividiStorie(trovate);
    const punti = filtraPunti(strati.punti, campo.value);
    const avvisi = trovaVoceAvvisi(campo.value);
    const meteo = trovaVoceMeteo(campo.value);
    const quanti = trovate.length + punti.servizi.length + punti.altri.length + (avvisi ? 1 : 0) + (meteo ? 1 : 0);
    if (quanti === 0) {
      risultati.replaceChildren(
        el(
          'p',
          { class: 'elenco-vuoto' },
          storie.length === 0
            ? 'I racconti non sono ancora stati caricati.'
            : 'Nessun luogo con queste parole. Prova con una parola sola, per esempio «ponte», «museo» o «fermata».',
        ),
      );
    } else {
      const blocchi = [
        gruppo('Luoghi', luoghi.map(voceElenco)),
        gruppo('Temi', temi.map(voceElenco)),
        gruppo('Dati e servizi', [
          ...punti.servizi.map(vocePunto),
          ...(avvisi ? [voceAvvisi()] : []),
          ...(meteo ? [voceMeteo()] : []),
        ]),
        gruppo(
          'Altri punti sulla mappa',
          punti.altri.map(vocePunto),
          punti.altriInTutto > punti.altri.length
            ? `Ne mostriamo ${punti.altri.length} su ${punti.altriInTutto}: aggiungi una parola per restringere.`
            : undefined,
        ),
      ].filter((b): b is HTMLElement => b !== null);
      risultati.replaceChildren(...blocchi);
    }
    if (annuncia) conteggio.textContent = contaRisultati(quanti);
  };
  campo.addEventListener('input', () => aggiornaElenco(true));
  aggiornaElenco(false);

  const elencoAperto = (): boolean => !elenco.hidden;
  const apriElenco = (): void => {
    elenco.hidden = false;
    bottoneLuoghi.setAttribute('aria-expanded', 'true');
    radice.classList.add('ba-elenco-aperto');
    campo.focus({ preventScroll: true });
  };
  function chiudiElenco(riportaFuoco: boolean): void {
    if (!elencoAperto()) return;
    elenco.hidden = true;
    bottoneLuoghi.setAttribute('aria-expanded', 'false');
    radice.classList.remove('ba-elenco-aperto');
    if (riportaFuoco) bottoneLuoghi.focus({ preventScroll: true });
  }
  bottoneLuoghi.addEventListener('click', () => (elencoAperto() ? chiudiElenco(true) : apriElenco()));
  chiudiElencoBottone.addEventListener('click', () => chiudiElenco(true));

  // =========================================================================
  // Fonti e licenze
  // =========================================================================
  const fonti = creaFonti({
    strati,
    lampioniVeri: radice.dataset.lampioniVeri,
    lampioniTutti: radice.dataset.lampioniTutti,
    alberiVeri: radice.dataset.alberiVeri,
    alberiTutti: radice.dataset.alberiTutti,
    segnalazioni: radice.dataset.segnalazioni,
    codice: radice.dataset.codice,
  });
  bottoneFonti.addEventListener('click', () => {
    chiudiElenco(false);
    fonti.apri();
  });
  fonti.nodo.addEventListener('close', () => bottoneLuoghi.focus({ preventScroll: true }));

  // =========================================================================
  // Lente: un'immagine in grande
  // =========================================================================
  const lenteImmagine = el('img', { alt: '' });
  const lenteDidascalia = el('figcaption', null);
  const lenteChiudi = el('button', { type: 'button', class: 'bottone-tondo lente-chiudi', 'aria-label': "Chiudi l'immagine" }, icona('chiudi', 20));
  const lente = el(
    'dialog',
    { class: 'lente', 'aria-label': 'Immagine ingrandita' },
    lenteChiudi,
    el('figure', null, lenteImmagine, lenteDidascalia),
  );
  let origineLente: HTMLElement | null = null;
  lenteChiudi.addEventListener('click', () => lente.close());
  lente.addEventListener('click', (e) => {
    if (e.target === lente) lente.close();
  });
  lente.addEventListener('close', () => {
    lenteImmagine.removeAttribute('src');
    if (origineLente?.isConnected) origineLente.focus({ preventScroll: true });
    origineLente = null;
  });
  lenteImmagine.addEventListener('error', () => {
    if (!lente.open || !lenteImmagine.getAttribute('src')) return;
    lenteDidascalia.prepend(el('span', { class: 'media-errore' }, "L'immagine non si carica. "));
  });
  const apriLente = (m: Media, origine: HTMLElement): void => {
    const url = urlSicuro(m.url);
    if (!url) return;
    origineLente = origine;
    lenteImmagine.src = url;
    lenteImmagine.alt = m.alt ?? m.titolo;
    lenteDidascalia.replaceChildren(
      el('span', { class: 'didascalia-titolo' }, m.titolo),
      creditiMedia(m, urlSicuro(m.pagina), 'Pagina del file'),
    );
    if (!lente.open) lente.showModal();
    lenteChiudi.focus();
  };

  // =========================================================================
  // Finestra: racconto di un luogo oppure scheda di un punto
  // =========================================================================
  const finestraChiudi = el('button', { type: 'button', class: 'bottone-tondo finestra-chiudi', 'aria-label': 'Chiudi' }, icona('chiudi', 20));
  const finestraCorpo = el('div', { class: 'finestra-corpo' });
  // In testa alla barra c'è il posto del giro: «Tappa 3 di 10» su una tappa, «Torna al giro»
  // sulle altre finestre aperte mentre il giro è in corso. Fuori dal giro resta vuoto.
  const finestraGiro = el('div', { class: 'finestra-giro' });
  // Solo per «15 minuti» su telefono: la scheda parte bassa e questa freccia la alza.
  const finestraAlza = el('button', { type: 'button', class: 'bottone-tondo finestra-alza', 'aria-expanded': 'false', 'aria-label': 'Mostra tutti i dati' }, icona('avanti', 20));
  const finestra = el(
    'section',
    { class: 'finestra', role: 'dialog', 'aria-modal': 'false', hidden: true },
    el(
      'div',
      { class: 'finestra-barra' },
      finestraGiro,
      el('span', { class: 'finestra-maniglia', 'aria-hidden': 'true' }),
      finestraAlza,
      finestraChiudi,
    ),
    finestraCorpo,
  );

  const alzaFoglio = (alto: boolean): void => {
    if (!finestra.dataset.quindici) return;
    finestra.dataset.quindici = alto ? 'alto' : 'basso';
    finestraAlza.setAttribute('aria-expanded', String(alto));
    finestraAlza.setAttribute('aria-label', alto ? 'Torna alla mappa' : 'Mostra tutti i dati');
    if (!alto) finestraCorpo.scrollTop = 0;
  };
  finestraAlza.addEventListener('click', () => alzaFoglio(finestra.dataset.quindici !== 'alto'));
  // La scheda si tira anche con il dito: da bassa in qualunque punto, da alta dalla barra.
  let tiro: { id: number; y: number; altezza: number; mosso: boolean } | null = null;
  finestra.addEventListener('pointerdown', (e) => {
    const stato = finestra.dataset.quindici;
    if (!stato || finestra.offsetWidth < radice.clientWidth - 1) return;
    if (stato === 'alto' && finestraCorpo.contains(e.target as Node)) return;
    tiro = { id: e.pointerId, y: e.clientY, altezza: finestra.offsetHeight, mosso: false };
  });
  finestra.addEventListener('pointermove', (e) => {
    if (!tiro || e.pointerId !== tiro.id) return;
    const dy = e.clientY - tiro.y;
    if (!tiro.mosso) {
      if (Math.abs(dy) < 8) return;
      tiro.mosso = true;
      finestra.setPointerCapture(e.pointerId);
    }
    finestra.style.setProperty('height', `${Math.max(90, Math.min(radice.clientHeight * 0.8, tiro.altezza - dy))}px`);
  });
  const fineTiro = (e: PointerEvent): void => {
    if (!tiro || e.pointerId !== tiro.id) return;
    const dy = e.clientY - tiro.y;
    const mosso = tiro.mosso;
    tiro = null;
    if (!mosso) return;
    finestra.style.removeProperty('height');
    if (e.type === 'pointerup' && Math.abs(dy) > 24) alzaFoglio(dy < 0);
    // Il tocco che chiude il gesto non deve premere un bottone.
    const ferma = (c: Event): void => {
      c.stopPropagation();
      c.preventDefault();
    };
    finestra.addEventListener('click', ferma, { capture: true, once: true });
    setTimeout(() => finestra.removeEventListener('click', ferma, { capture: true }), 60);
  };
  finestra.addEventListener('pointerup', fineTiro);
  finestra.addEventListener('pointercancel', fineTiro);
  // Con la tastiera: se si arriva su qualcosa che la scheda bassa nasconde, la scheda si alza.
  finestraCorpo.addEventListener('focusin', (e) => {
    if (finestra.dataset.quindici !== 'basso' || finestra.offsetWidth < radice.clientWidth - 1) return;
    if ((e.target as HTMLElement).getBoundingClientRect().top > radice.getBoundingClientRect().bottom - 24) alzaFoglio(true);
  });

  let raccontoAperto: Racconto | null = null;
  let giocoAperto: { distruggi(): void } | null = null;
  let quindiciAperto: SchedaQuindici | null = null;
  let percorsiAperto: SchedaPercorsi | null = null;
  let timbroAperto: { aggiorna(): void; distruggi(): void } | null = null;
  // L'avviso «Sei vicino a…» del gioco: segue la posizione solo dopo il primo «Timbra».
  const vicino = opzioni.gioco
    ? creaVicino({ ...opzioni.gioco, adesso: opzioni.adesso, alTimbro: () => timbroAperto?.aggiorna() })
    : null;
  let ritorno: HTMLElement | null = null;

  const finestraAperta = (): boolean => !finestra.hidden;

  const svuotaFinestra = (): void => {
    raccontoAperto?.distruggi();
    raccontoAperto = null;
    giocoAperto?.distruggi();
    giocoAperto = null;
    quindiciAperto?.distruggi();
    quindiciAperto = null;
    delete finestra.dataset.quindici;
    percorsiAperto?.distruggi();
    percorsiAperto = null;
    delete finestra.dataset.percorsi;
    timbroAperto?.distruggi();
    timbroAperto = null;
    for (const a of finestraCorpo.querySelectorAll('audio')) a.pause();
    finestraCorpo.replaceChildren();
  };

  /**
   * Il giro «Scopri Bassano» in corso: la schermata aperta per ultima e la tappa a cui si è
   * arrivati. null: nessun giro. Comincia con la schermata iniziale e finisce quando la finestra
   * si chiude; aprire un racconto o una scheda non lo interrompe.
   */
  let giro: { schermata: SchermataGiro; tappa: number | null } | null = null;

  /** `delGiro`: la finestra mostra una schermata del giro; `barra` è ciò che va in testa alla barra. */
  const mostraFinestra = (
    tipo: 'storia' | 'punto',
    contenuto: HTMLElement,
    titolo: HTMLElement,
    etichettaChiudi: string,
    delGiro?: { schermata: SchermataGiro; barra?: HTMLElement },
  ): void => {
    if (!finestraAperta()) {
      const attivo = document.activeElement;
      ritorno = attivo instanceof HTMLElement && attivo !== document.body ? attivo : null;
    }
    svuotaFinestra();
    finestra.dataset.tipo = tipo;
    // Le schermate del giro sono schede con qualche regola in più nel CSS: lo dice data-giro.
    if (delGiro) finestra.dataset.giro = delGiro.schermata;
    else delete finestra.dataset.giro;
    // Da un racconto o da una scheda aperti durante il giro si torna al giro con un bottone.
    finestraGiro.replaceChildren(...soli(delGiro ? delGiro.barra : giro ? bottoneTornaAlGiro() : null));
    finestra.setAttribute('aria-labelledby', titolo.id);
    finestraChiudi.setAttribute('aria-label', etichettaChiudi);
    finestraCorpo.append(contenuto);
    finestra.hidden = false;
    radice.classList.add('ba-finestra-aperta');
    radice.dataset.finestra = tipo;
    finestraCorpo.scrollTop = 0;
    titolo.focus({ preventScroll: true });
  };

  function apriStoria(id: string): void {
    const storia = storie.find((s) => s.id === id);
    if (!storia) {
      console.warn(`Bassano Aperta: nessuna storia con id "${id}"`);
      return;
    }
    chiudiElenco(false);
    const racconto = creaRacconto(storia, { apriLente });
    mostraFinestra('storia', racconto.nodo, racconto.titolo, `Chiudi il racconto: ${storia.nome}`);
    raccontoAperto = racconto;
    const timbro = timbroDi(storia.id);
    if (timbro) racconto.nodo.querySelector?.('.racconto-apertura')?.after(timbro);
    racconto.collega(finestraCorpo);
    // Chi avvia può ascoltare questo evento per evidenziare il luogo sulla mappa.
    radice.dispatchEvent(new CustomEvent('ba:storia', { detail: { id: storia.id } }));
  }

  function apriPunto(punto: Punto): void {
    const haStoria = punto.storia !== undefined && storie.some((s) => s.id === punto.storia);
    const scheda = creaScheda(punto, haStoria ? () => apriStoria(punto.storia!) : undefined, apriAvvisi);
    mostraFinestra('punto', scheda.nodo, scheda.titolo, `Chiudi la scheda: ${punto.nome}`);
    // Chi avvia spegne l'evidenza del racconto che c'era prima: ora si guarda un altro punto.
    radice.dispatchEvent(new CustomEvent('ba:punto', { detail: { id: punto.id } }));
  }

  /** Il riquadro «Timbra» di un luogo del gioco: sta dentro il racconto e dentro la tappa del giro. */
  function timbroDi(id: string): HTMLElement | null {
    const luogo = opzioni.gioco?.dati.luoghi.find((l) => l.id === id);
    if (!opzioni.gioco || !luogo) return null;
    const timbro = creaTimbro({ ...opzioni.gioco, luogo, apriGioco, adesso: opzioni.adesso, alPermesso: () => vicino?.permesso() });
    timbroAperto?.distruggi();
    timbroAperto = timbro;
    return timbro.nodo;
  }

  /** «A 15 minuti a piedi»: una scheda; i tocchi sulla mappa scelgono da dove partire. */
  function apriQuindici(citta = false): void {
    const q = opzioni.quindici;
    if (!q) return;
    chiudiElenco(false);
    const scheda = creaSchedaQuindici({
      ...q,
      pianta: inPianta,
      alInquadra: (punti, zoom, alto) => {
        // La mappa sta per muoversi: la scheda si abbassa, così si vede dove va.
        alzaFoglio(false);
        q.alInquadra(punti, areaLibera(), zoom, alto);
      },
      alMostra: (m) => {
        alzaFoglio(false);
        q.alMostra?.(m, areaLibera());
      },
      // Solo la destinazione: da dove si parte lo chiede Google Maps, se si vuole.
      strada: (m) => {
        const { lat, lon } = metriInLonLat(m);
        return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}&travelmode=walking`;
      },
    });
    mostraFinestra('punto', scheda.nodo, scheda.titolo, `Chiudi: ${NOME_QUINDICI}`);
    quindiciAperto = scheda;
    // Su telefono il foglio resta basso: sopra si vede la mappa da toccare.
    finestra.dataset.quindici = 'basso';
    alzaFoglio(false);
    radice.dispatchEvent(new CustomEvent('ba:punto', { detail: { id: 'quindici' } }));
    if (citta) scheda.vediCitta();
  }

  /** «Percorsi a piedi e in bici»: l'elenco, poi un percorso per volta disegnato sulla mappa. */
  function apriPercorsi(): void {
    const p = opzioni.percorsi;
    if (!p) return;
    chiudiElenco(false);
    const scheda = creaSchedaPercorsi({
      ...p,
      alInquadra: (punti) => p.alInquadra(punti, areaLibera()),
      alCambioVista: (vista) => {
        finestra.dataset.percorsi = vista;
        finestraCorpo.scrollTop = 0;
      },
    });
    mostraFinestra('punto', scheda.nodo, scheda.titolo, `Chiudi: ${NOME_PERCORSI}`);
    percorsiAperto = scheda;
    finestra.dataset.percorsi = 'elenco';
    radice.dispatchEvent(new CustomEvent('ba:punto', { detail: { id: 'percorsi' } }));
  }

  /** Il gioco «Quanto sei bassanese?»: timbri, livello, luoghi nascosti e oggetti. Si apre dal riquadro «Timbra». */
  function apriGioco(): void {
    if (!opzioni.gioco) return;
    chiudiElenco(false);
    const scheda = creaSchedaGioco({
      ...opzioni.gioco,
      apriStoria,
      adesso: opzioni.adesso,
      alPermesso: () => vicino?.permesso(),
      avvisi: vicino ?? undefined,
    });
    mostraFinestra('punto', scheda.nodo, scheda.titolo, `Chiudi il gioco: ${NOME_GIOCO}`);
    giocoAperto = scheda;
    radice.dispatchEvent(new CustomEvent('ba:punto', { detail: { id: 'gioco' } }));
  }

  /** Scheda degli avvisi sulla viabilità: si apre dall'elenco, come la scheda di un punto. */
  function apriAvvisi(): void {
    const scheda = creaSchedaAvvisi();
    mostraFinestra('punto', scheda.nodo, scheda.titolo, `Chiudi la scheda: ${NOME_AVVISI}`);
    radice.dispatchEvent(new CustomEvent('ba:punto', { detail: { id: 'avvisi-viabilita' } }));
  }

  /** Scheda «Meteo adesso»: si apre dalla riga in basso e dall'elenco, come la scheda di un punto. */
  function apriMeteo(): void {
    const scheda = creaSchedaMeteo();
    mostraFinestra('punto', scheda.nodo, scheda.titolo, `Chiudi la scheda: ${NOME_METEO}`);
    radice.dispatchEvent(new CustomEvent('ba:punto', { detail: { id: 'meteo-adesso' } }));
  }

  // =========================================================================
  // Giro «Scopri Bassano»: inizio, tappe, fine. Le schermate stanno nella finestra.
  // =========================================================================
  const CHIUDI_GIRO = `Chiudi il giro: ${NOME_GIRO}`;

  /**
   * Chi avvia può ascoltare questo evento: su una tappa accende il luogo sulla mappa, sulle
   * altre schermate lo spegne, e alla chiusura (`aperto: false`) sa che il giro è finito.
   */
  const avvisaGiro = (tappa: number | null): void => {
    const id = tappa === null ? null : tappe[tappa].storia.id;
    radice.dispatchEvent(new CustomEvent('ba:giro', { detail: { aperto: giro !== null, tappa, id } }));
  };

  /** Sotto questa altezza la fascia tra i comandi in alto e il foglio non si usa: si conta dall'alto della pagina. */
  const STRISCIA_MINIMA = 120;

  /**
   * La parte di mappa che la finestra aperta lascia libera. Le misure sono quelle
   * dell'impaginazione (offset...), che non risentono dell'animazione con cui la finestra
   * entra. Senza misure (nei test) non c'è area.
   *
   * Su telefono il foglio sale dal basso: resta la fascia sopra, sotto il nome e gli strati.
   * Su schermo largo la finestra sta a destra e i posti possibili sono due: la fascia tra la
   * colonna dei comandi e la finestra, alta quanto la pagina, e il riquadro tra i comandi in
   * alto e quelli in basso, largo fino alla finestra. Vale quello con il lato corto più lungo:
   * la fascia su uno schermo largo, il riquadro su uno stretto e alto.
   */
  const areaLibera = (): AreaLibera | undefined => {
    const larga = radice.clientWidth;
    const alta = radice.clientHeight;
    const larghezza = finestra.offsetWidth;
    const altezza = finestra.offsetHeight;
    if (!(larga > 0 && alta > 0 && larghezza > 0 && altezza > 0)) return undefined;
    const sotto = controlli.offsetTop + controlli.offsetHeight;
    if (larghezza >= larga - 1) {
      const basso = Math.max(0, alta - altezza);
      return { sinistra: 0, alto: basso - sotto >= STRISCIA_MINIMA ? sotto : 0, destra: larga, basso };
    }
    const destra = Math.max(0, finestra.offsetLeft);
    // Con «15 minuti» aperto a sinistra resta solo il nome: la città prende tutto lo spazio.
    if (finestra.dataset.quindici) return { sinistra: 0, alto: 0, destra, basso: alta };
    const fascia: AreaLibera = { sinistra: controlli.offsetLeft + controlli.offsetWidth, alto: 0, destra, basso: alta };
    const riquadro: AreaLibera = { sinistra: 0, alto: sotto, destra, basso: inBasso.offsetTop };
    const latoCorto = (a: AreaLibera): number => Math.min(a.destra - a.sinistra, a.basso - a.alto);
    return latoCorto(riquadro) > latoCorto(fascia) ? riquadro : fascia;
  };

  function mostraInizioGiro(): void {
    if (tappe.length === 0) return;
    chiudiElenco(false);
    giro = { schermata: 'inizio', tappa: giro?.tappa ?? null };
    const schermata = creaInizioGiro(tappe, giro.tappa, {
      inizia: () => mostraTappaGiro(0),
      allaTappa: (indice) => mostraTappaGiro(indice),
    });
    mostraFinestra('punto', schermata.nodo, schermata.titolo, CHIUDI_GIRO, { schermata: 'inizio' });
    avvisaGiro(null);
  }

  function mostraTappaGiro(indice: number): void {
    const tappa = tappe[indice];
    if (!tappa) return;
    chiudiElenco(false);
    giro = { schermata: 'tappa', tappa: indice };
    const prima = tappaPrima(indice);
    const dopo = tappaDopo(indice, tappe.length);
    const schermata = creaTappaGiro(tappa, indice, tappe.length, {
      indietro: () => (prima === null ? mostraInizioGiro() : mostraTappaGiro(prima)),
      avanti: () => (dopo === null ? mostraFineGiro() : mostraTappaGiro(dopo)),
      racconto: () => apriStoria(tappa.storia.id),
      tappe: () => mostraInizioGiro(),
    });
    mostraFinestra('punto', schermata.nodo, schermata.titolo, CHIUDI_GIRO, { schermata: 'tappa', barra: schermata.passo });
    const timbro = timbroDi(tappa.storia.id);
    if (timbro) {
      schermata.postoTimbro.append(timbro);
      schermata.postoTimbro.hidden = false;
    }
    // Dopo aver aperto la finestra: la sua misura dice dove la mappa resta libera.
    opzioni.alVaiA(tappa.dove, areaLibera());
    avvisaGiro(indice);
  }

  function mostraFineGiro(): void {
    if (tappe.length === 0) return;
    chiudiElenco(false);
    giro = { schermata: 'fine', tappa: giro?.tappa ?? null };
    const schermata = creaFineGiro(tappe.length, storie.length > tappe.length, {
      ricomincia: () => mostraTappaGiro(0),
      chiudi: () => chiudi(),
    });
    mostraFinestra('punto', schermata.nodo, schermata.titolo, CHIUDI_GIRO, { schermata: 'fine' });
    avvisaGiro(null);
  }

  /** «Torna al giro»: riapre la schermata del giro da cui si era usciti. */
  function riprendiGiro(): void {
    if (!giro) return;
    if (giro.schermata === 'tappa' && giro.tappa !== null) mostraTappaGiro(giro.tappa);
    else if (giro.schermata === 'fine') mostraFineGiro();
    else mostraInizioGiro();
  }

  function bottoneTornaAlGiro(): HTMLElement {
    const bottone = el('button', { type: 'button', class: 'giro-torna' }, icona('indietro', 16), 'Torna al giro');
    bottone.addEventListener('click', riprendiGiro);
    return bottone;
  }

  function apriGiro(tappa?: number): void {
    const indice = tappaValida(tappa, tappe.length);
    if (indice === null) mostraInizioGiro();
    else mostraTappaGiro(indice);
  }

  function chiudi(): void {
    if (!finestraAperta()) return;
    if (lente.open) lente.close();
    svuotaFinestra();
    finestra.hidden = true;
    radice.classList.remove('ba-finestra-aperta');
    delete radice.dataset.finestra;
    // Con la finestra si chiude anche il giro.
    const eraInGiro = giro !== null;
    giro = null;
    delete finestra.dataset.giro;
    finestraGiro.replaceChildren();
    const meta = ritorno;
    ritorno = null;
    if (meta && meta.isConnected && meta.getClientRects().length > 0) meta.focus({ preventScroll: true });
    else bottoneLuoghi.focus({ preventScroll: true });
    if (eraInGiro) avvisaGiro(null);
    opzioni.allaChiusura();
  }
  finestraChiudi.addEventListener('click', chiudi);

  // Esc chiude ciò che sta sopra: prima le finestre di dialogo (ci pensa il browser),
  // poi l'elenco, poi il racconto.
  const alTasto = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (lente.open || fonti.nodo.open) return;
    if (luceAperta) {
      e.preventDefault();
      mostraLuce(false, true);
    } else if (elencoAperto()) {
      e.preventDefault();
      chiudiElenco(true);
    } else if (finestraAperta()) {
      e.preventDefault();
      chiudi();
    }
  };
  document.addEventListener('keydown', alTasto);

  // =========================================================================
  // Montaggio
  // =========================================================================
  // Il credito della mappa, sempre in vista: lo chiede la licenza dei dati (ODbL). Accanto, finché
  // la mappa mostra i dati del modello meteo, il link a Open-Meteo, che lo chiede accanto ai dati.
  const creditoMappa = el(
    'p',
    { class: 'credito-mappa' },
    linkEsterno(URL_CREDITO_OSM, TESTO_CREDITO_OSM),
    meteoBreve.credito,
  );

  const controlli = el(
    'div',
    { class: 'controlli' },
    testata,
    gruppoStrati,
    el('div', { class: 'controlli-azioni' }, ...soli(bottoneLuoghi, bottoneGiro, bottoneQuindici, bottonePercorsi, bottoneLuce)),
    creditoMappa,
  );
  radice.append(...soli(controlli, inBasso, gruppoZoom, aiutoTasti, elenco, finestra, gruppoDimensioni, fonti.nodo, lente, vicino?.nodo));

  const distruggi = (): void => {
    selettoreLuce.distruggi();
    meteoBreve.distruggi();
    document.removeEventListener('keydown', alTasto);
    document.removeEventListener('pointerdown', fuoriDallaLuce);
  };

  const toccoQuindici = (m: Metri, servizi?: readonly number[], daVicino = false): boolean => {
    if (!quindiciAperto || !finestraAperta()) return false;
    if (servizi) quindiciAperto.apriServizi(servizi);
    else quindiciAperto.parti(m, daVicino);
    return true;
  };

  return { scaldaQuindici, apriStoria, apriPunto, apriGiro, apriGioco, apriQuindici, apriPercorsi, toccoQuindici, chiudi, distruggi };
}
