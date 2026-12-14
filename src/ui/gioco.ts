// Il gioco «Quanto sei bassanese?»: una scheda con il livello, i luoghi da timbrare e gli
// oggetti raccolti. Le regole stanno in src/gioco/regole.ts; qui c'è solo la pagina.

import {
  ASCOLTO_MASSIMO, ASCOLTO_MINIMO, CHIAVE_AVVISI, CHIAVE_TIMBRI, conta, decidi, leggiTimbri, livello, luogoVicino, oggettiRaccolti, prossimoLivello, scriviTimbri, timbra,
  type DatiGioco, type Lettura, type LuogoGioco, type Timbri,
} from '../gioco/regole';
import { el, icona, idUnico, linkEsterno, svg } from './dom';

export const NOME_GIOCO = 'Quanto sei bassanese?';
export const SOTTO_GIOCO = 'Timbra i luoghi quando ci sei davanti';

/** Dove restano i timbri: di solito localStorage. */
export interface MemoriaGioco {
  getItem(chiave: string): string | null;
  setItem(chiave: string, valore: string): void;
}

/** La parte di navigator.geolocation che serve qui. */
export interface PosizioneGioco {
  watchPosition(
    bene: (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void,
    male?: (errore: { code: number }) => void,
    opzioni?: { enableHighAccuracy?: boolean; maximumAge?: number; timeout?: number },
  ): number;
  clearWatch(id: number): void;
}

export interface OpzioniGioco {
  dati: DatiGioco;
  memoria?: MemoriaGioco | null;
  posizione?: PosizioneGioco | null;
  /** Apre il racconto di un luogo. */
  apriStoria: (id: string) => void;
  /** Che ora è. Serve ai test. */
  adesso?: () => Date;
  /** Il browser ha dato la posizione: da qui possono partire gli avvisi di vicinanza. */
  alPermesso?: () => void;
  /** Gli avvisi di vicinanza: `null` se non sono mai stati accesi. */
  avvisi?: { stato(): boolean | null; imposta(accesi: boolean): void };
}

export interface SchedaGioco {
  nodo: HTMLElement;
  titolo: HTMLElement;
  /** Ferma il GPS se sta ascoltando. */
  distruggi(): void;
}

export const TESTI_GIOCO = {
  invito: 'Sei qui davanti? Tocca «Timbra»: il telefono controlla la posizione.',
  come: 'Vai in un luogo, apri questa pagina e tocca «Timbra»: se sei abbastanza vicino prendi il timbro. Dei luoghi nascosti c’è solo un indizio: il nome lo scopri sul posto.',
  riservatezza:
    'I timbri restano su questo telefono: non c’è un account e non mandiamo niente a un server. La posizione si legge quando tocchi «Timbra» e, da quel momento, mentre tieni aperto il sito, per avvisarti quando sei vicino a un luogo. Non viene salvata. I timbri valgono per questo indirizzo del sito.',
  avvisiSpegni: 'Spegni gli avvisi «Sei vicino a…»',
  avvisiAccendi: 'Accendi gli avvisi «Sei vicino a…»',
  vicinoNascosto: 'Sei vicino a un luogo nascosto.',
  vicinoTimbra: 'Timbra il posto',
  cerco: 'Cerco la tua posizione…',
  preso: 'Timbro preso.',
  impreciso: 'Qui il GPS non è abbastanza preciso. Spostati all’aperto e riprova.',
  negato: 'Per timbrare serve il permesso di usare la posizione. Puoi darlo dalle impostazioni del browser.',
  assente: 'Questo browser non dà la posizione: da qui non si può timbrare.',
  memoria: 'Luogo della memoria: dà il timbro, senza oggetti.',
} as const;

/** I disegni degli oggetti: tratti semplici in un riquadro di 24. */
const DISEGNI_OGGETTI: Record<string, string> = {
  'mezzo-e-mezzo': 'M7 4h10l-1.2 15a1.5 1.5 0 0 1-1.5 1.4H9.7a1.5 1.5 0 0 1-1.5-1.4zM7.5 10h9M14 4l3-2.5M11 13.5h2',
  asparago: 'M12 21V9M12 9c-2-1.5-2-4.5 0-6.5c2 2 2 5 0 6.5zM12 13l-2-1.5M12 16l2-1.5M12 19l-2-1.5',
  broccolo: 'M12 21v-7M9 14h6M7 13a3 3 0 0 1 .5-5.9A3.5 3.5 0 0 1 12 4.5a3.5 3.5 0 0 1 4.5 2.6A3 3 0 0 1 17 13z',
  sgalmare: 'M3 16c0-3 2-5 5-5c2 0 3 1.5 6 1.5h4a3 3 0 0 1 3 3V17H3zM3 17v2.5h6V17M15 17v2.5h6V17',
  ceramica: 'M9 3h6M10 3v3c-3 1.5-4.5 4-4.5 7c0 3.5 2 6.5 4 8h5c2-1.5 4-4.5 4-8c0-3-1.5-5.5-4.5-7V3M7 12.5h10',
  'stampa-remondini': 'M5 4h14v16H5zM8 8h8v5H8zM8 16h8M8 18h5',
  alambicco: 'M6 21h6M9 21v-3M5 18h8c1-2 1-5-1-7V8H6v3c-2 2-2 5-1 7zM6 8c0-2 1.5-3.5 3-3.5S12 6 12 8M12 6.5h5c2 0 3 1.5 3 3.5v8',
  zattera: 'M3 16h18M3 19h18M5 16v3M10 16v3M15 16v3M19 16v3M12 16V5M12 6l6 4h-6',
  pennello: 'M4 20c0-2.5 1.5-4 3.5-4L18 5.5a1.5 1.5 0 0 1 2 2L9.5 18c0 1.5-2 2-5.5 2zM7.5 16l2 2',
  'cappello-alpino': 'M3 17c3 1.5 15 1.5 18 0c-1-1-2.5-1.5-4-1.5C16 11 14.5 8.5 12 8.5S8 11 7 15.5C5.5 15.5 4 16 3 17zM15 9.5L19 3',
  stemma: 'M5 4h14v8c0 4-3 7-7 9c-4-2-7-5-7-9zM10 17v-7h4v7M10 10V8h1v1h2V8h1v2',
};

function disegnoOggetto(id: string): SVGElement | null {
  const d = DISEGNI_OGGETTI[id];
  if (!d) return null;
  return svg(
    'svg',
    { class: 'gioco-oggetto-disegno', viewBox: '0 0 24 24', width: 36, height: 36, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    svg('path', { d }),
  );
}

export function testoLontano(metri: number): string {
  return `Sei a circa ${metri} metri dal punto. Avvicinati e riprova.`;
}

const dueCifre = (n: number): string => String(n).padStart(2, '0');
const giornoDi = (d: Date): string => `${d.getFullYear()}-${dueCifre(d.getMonth() + 1)}-${dueCifre(d.getDate())}`;
const giornoInParole = (giorno: string): string => {
  const [anno, mese, g] = giorno.split('-').map(Number);
  return `${g}/${mese}/${anno}`;
};
const plurale = (n: number, uno: string, tanti: string): string => `${n} ${n === 1 ? uno : tanti}`;

export function testoProssimo(dati: DatiGioco, timbri: Timbri): string {
  const dopo = prossimoLivello(dati, timbri);
  if (!dopo) return 'Hai timbrato tutti i luoghi.';
  const inizio = `Per diventare «${dopo.livello.nome}»`;
  if (dopo.timbri === 0) return `${inizio} ${dopo.nascosti === 1 ? 'manca' : 'mancano'} ${plurale(dopo.nascosti, 'luogo nascosto', 'luoghi nascosti')}.`;
  const quanti = `${dopo.timbri === 1 ? 'manca' : 'mancano'} ${plurale(dopo.timbri, 'timbro', 'timbri')}`;
  if (dopo.nascosti === 0) return `${inizio} ${quanti}.`;
  if (dopo.timbri === 1) return `${inizio} ${quanti}, in un luogo nascosto.`;
  return `${inizio} ${quanti}: almeno ${dopo.nascosti} in luoghi nascosti.`;
}

function leggiMemoria(memoria: MemoriaGioco | null | undefined): Timbri {
  try {
    return leggiTimbri(memoria?.getItem(CHIAVE_TIMBRI) ?? null);
  } catch {
    return {};
  }
}

function salvaTimbri(memoria: MemoriaGioco | null | undefined, timbri: Timbri): void {
  try {
    memoria?.setItem(CHIAVE_TIMBRI, scriviTimbri(timbri));
  } catch {
    // Memoria piena o vietata: i timbri valgono finché la pagina resta aperta.
  }
}

/** Cosa dire dopo un timbro. In un luogo della memoria si dice solo che il timbro è preso. */
function testoPreso(dati: DatiGioco, luogo: LuogoGioco, prima: { id: string }, timbri: Timbri): string {
  const dopo = livello(dati, timbri);
  return dopo.id !== prima.id && !luogo.memoria ? `${TESTI_GIOCO.preso} Ora sei «${dopo.nome}».` : TESTI_GIOCO.preso;
}

/**
 * Ascolta il GPS per un luogo e alla fine chiama `fine`: `preso` dice se il timbro vale, `testo`
 * spiega un no. Restituisce la funzione che ferma l'ascolto senza chiamare `fine`.
 */
function cercaPosizione(
  dati: DatiGioco,
  luogo: LuogoGioco,
  posizione: PosizioneGioco,
  adesso: () => Date,
  fine: (preso: boolean, testo: string | null, letta: boolean) => void,
): () => void {
  const inizio = adesso().getTime();
  const letture: Lettura[] = [];
  let finito = false;
  const spegni = (): boolean => {
    if (finito) return false;
    finito = true;
    posizione.clearWatch(guardia);
    clearTimeout(sveglia);
    clearTimeout(primaSveglia);
    return true;
  };
  const chiudi = (preso: boolean, testo: string | null): void => {
    if (spegni()) fine(preso, testo, letture.length > 0);
  };
  const valuta = (passati: number): void => {
    const esito = decidi(dati.luoghi, luogo.id, letture, passati);
    if (!esito) return;
    if (esito.esito === 'si') chiudi(true, null);
    else chiudi(false, esito.esito === 'lontano' ? testoLontano(esito.mancano) : TESTI_GIOCO.impreciso);
  };
  const guardia = posizione.watchPosition(
    (p) => {
      letture.push({ lat: p.coords.latitude, lon: p.coords.longitude, precisione: p.coords.accuracy });
      valuta(adesso().getTime() - inizio);
    },
    // 1 = permesso negato. Gli altri errori (posizione non disponibile, tempo scaduto) possono
    // passare: si aspetta la fine dell'ascolto.
    (errore) => {
      if (errore.code === 1) chiudi(false, TESTI_GIOCO.negato);
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
  );
  // Il GPS può mandare una lettura sola: si rivaluta anche a tempo, non solo a ogni lettura.
  const primaSveglia = setTimeout(() => valuta(ASCOLTO_MINIMO), ASCOLTO_MINIMO);
  const sveglia = setTimeout(() => valuta(ASCOLTO_MASSIMO), ASCOLTO_MASSIMO);
  return () => void spegni();
}

export interface OpzioniTimbro {
  dati: DatiGioco;
  luogo: LuogoGioco;
  memoria?: MemoriaGioco | null;
  posizione?: PosizioneGioco | null;
  /** Apre la scheda con tutti i timbri, il livello e gli oggetti. */
  apriGioco: () => void;
  /** Il browser ha dato la posizione: da qui possono partire gli avvisi di vicinanza. */
  alPermesso?: () => void;
  adesso?: () => Date;
}

/** Il riquadro «Timbra» di un luogo: sta dentro il suo racconto e dentro la sua tappa del giro. */
export function creaTimbro(opzioni: OpzioniTimbro): { nodo: HTMLElement; aggiorna(): void; distruggi(): void } {
  const { dati, luogo } = opzioni;
  const adesso = opzioni.adesso ?? (() => new Date());
  const nodo = el('div', { class: 'timbro', 'data-luogo': luogo.id });
  let ferma: (() => void) | null = null;
  let messaggio = '';

  function disegna(): void {
    const timbri = leggiMemoria(opzioni.memoria);
    const preso = timbri[luogo.id];
    const c = conta(dati, timbri);
    const riga = el('div', { class: 'timbro-riga' });
    if (preso) riga.append(el('span', { class: 'gioco-timbro' }, `Timbrato il ${giornoInParole(preso)}`));
    else {
      const bottone = el('button', { type: 'button', class: 'bottone timbro-bottone', disabled: ferma ? '' : null }, 'Timbra');
      bottone.addEventListener('click', ascolta);
      riga.append(bottone);
    }
    const tutti = el(
      'button',
      { type: 'button', class: 'bottone bottone-link timbro-tutti' },
      `${livello(dati, timbri).nome} · ${plurale(c.timbri, 'timbro', 'timbri')} su ${c.totale}`,
    );
    tutti.addEventListener('click', () => opzioni.apriGioco());
    riga.append(tutti);
    nodo.replaceChildren(
      el('p', { class: 'timbro-titolo' }, NOME_GIOCO),
      riga,
      el('p', { class: 'timbro-esito', role: 'status' }, messaggio || (preso ? '' : luogo.memoria ? TESTI_GIOCO.memoria : TESTI_GIOCO.invito)),
    );
  }

  function ascolta(): void {
    if (ferma) return;
    if (!opzioni.posizione) {
      messaggio = TESTI_GIOCO.assente;
      disegna();
      return;
    }
    messaggio = TESTI_GIOCO.cerco;
    ferma = cercaPosizione(dati, luogo, opzioni.posizione, adesso, (preso, testo, letta) => {
      ferma = null;
      if (letta) opzioni.alPermesso?.();
      if (preso) {
        const prima = leggiMemoria(opzioni.memoria);
        const dopo = timbra(prima, luogo.id, giornoDi(adesso()));
        salvaTimbri(opzioni.memoria, dopo);
        messaggio = testoPreso(dati, luogo, livello(dati, prima), dopo);
      } else messaggio = testo ?? '';
      disegna();
    });
    disegna();
  }

  disegna();
  return { nodo, aggiorna: disegna, distruggi: () => ferma?.() };
}

export function creaSchedaGioco(opzioni: OpzioniGioco): SchedaGioco {
  const { dati } = opzioni;
  const adesso = opzioni.adesso ?? (() => new Date());
  let timbri = leggiMemoria(opzioni.memoria);

  const idTitolo = idUnico('gioco');
  const titolo = el('h2', { class: 'scheda-nome', id: idTitolo, tabindex: '-1' }, NOME_GIOCO);
  const corpo = el('div', { class: 'gioco-corpo' });
  const nodo = el('article', { class: 'scheda gioco', 'aria-labelledby': idTitolo }, titolo, corpo);

  /** L'ascolto del GPS in corso, se c'è. */
  let ferma: (() => void) | null = null;
  /** L'ultimo messaggio, per luogo: resta scritto anche dopo che la lista si ridisegna. */
  const messaggi = new Map<string, string>();

  function ascolta(luogo: LuogoGioco): void {
    ferma?.();
    if (!opzioni.posizione) {
      messaggi.set(luogo.id, TESTI_GIOCO.assente);
      disegna(luogo.id);
      return;
    }
    messaggi.set(luogo.id, TESTI_GIOCO.cerco);
    disegna(luogo.id, true);
    const smetti = cercaPosizione(dati, luogo, opzioni.posizione, adesso, (preso, testo, letta) => {
      ferma = null;
      if (letta) opzioni.alPermesso?.();
      if (preso) {
        const prima = livello(dati, timbri);
        timbri = timbra(timbri, luogo.id, giornoDi(adesso()));
        salvaTimbri(opzioni.memoria, timbri);
        messaggi.set(luogo.id, testoPreso(dati, luogo, prima, timbri));
      } else if (testo) messaggi.set(luogo.id, testo);
      disegna(luogo.id);
    });
    // Se si tocca «Timbra» su un altro luogo, questo smette di cercare e il suo messaggio sparisce.
    ferma = () => {
      ferma = null;
      smetti();
      messaggi.delete(luogo.id);
      disegna(luogo.id);
    };
  }

  function voce(luogo: LuogoGioco, inAscolto: boolean): HTMLElement {
    const preso = timbri[luogo.id];
    const svelato = luogo.tipo === 'racconto' || Boolean(preso);
    const li = el('li', { class: 'gioco-voce', 'data-luogo': luogo.id, 'data-preso': preso ? 'si' : 'no' });
    li.append(el('h4', { class: 'gioco-voce-nome' }, svelato ? luogo.nome : 'Luogo nascosto'));
    if (luogo.tipo === 'nascosto') li.append(el('p', { class: 'gioco-voce-testo' }, preso ? (luogo.cosa ?? '') : (luogo.indizio ?? '')));
    if (luogo.avviso && !preso) li.append(el('p', { class: 'gioco-voce-avviso' }, luogo.avviso));
    if (luogo.memoria && svelato) li.append(el('p', { class: 'gioco-voce-sotto' }, TESTI_GIOCO.memoria));
    if (preso && luogo.fonti?.length) {
      const fonti = el('p', { class: 'gioco-voce-sotto' }, 'Fonti: ');
      luogo.fonti.forEach((url, i) => {
        if (i > 0) fonti.append(', ');
        fonti.append(linkEsterno(url, new URL(url).hostname.replace(/^www\./, '')));
      });
      li.append(fonti);
    }
    const azioni = el('p', { class: 'gioco-voce-azioni' });
    if (preso) azioni.append(el('span', { class: 'gioco-timbro' }, `Timbrato il ${giornoInParole(preso)}`));
    else {
      const bottone = el('button', { type: 'button', class: 'bottone gioco-timbra', disabled: inAscolto ? '' : null }, 'Timbra');
      bottone.addEventListener('click', () => ascolta(luogo));
      azioni.append(bottone);
    }
    if (luogo.tipo === 'racconto') {
      const racconto = el('button', { type: 'button', class: 'bottone bottone-link' }, 'Leggi il racconto');
      racconto.addEventListener('click', () => opzioni.apriStoria(luogo.id));
      azioni.append(racconto);
    }
    li.append(azioni);
    li.append(el('p', { class: 'gioco-voce-esito', role: 'status' }, messaggi.get(luogo.id) ?? ''));
    return li;
  }

  function lista(titoloLista: string, luoghi: LuogoGioco[], inAscolto: string | null): HTMLElement[] {
    const id = idUnico('gioco-lista');
    const ul = el('ul', { class: 'gioco-lista', role: 'list', 'aria-labelledby': id });
    for (const l of luoghi) ul.append(voce(l, inAscolto === l.id));
    return [el('h3', { class: 'gioco-sezione', id }, titoloLista), ul];
  }

  /** Accende e spegne gli avvisi di vicinanza. C'è solo dopo che la posizione è stata data una volta. */
  function interruttoreAvvisi(): HTMLElement | null {
    const avvisi = opzioni.avvisi;
    if (!avvisi || avvisi.stato() === null) return null;
    const accesi = avvisi.stato() === true;
    const bottone = el('button', { type: 'button', class: 'bottone gioco-avvisi', 'aria-pressed': String(accesi) }, accesi ? TESTI_GIOCO.avvisiSpegni : TESTI_GIOCO.avvisiAccendi);
    bottone.addEventListener('click', () => {
      avvisi.imposta(!accesi);
      disegna();
    });
    return el('p', { class: 'gioco-voce-azioni' }, bottone);
  }

  /** Ridisegna tutto. `fuoco`: il luogo su cui si stava lavorando, che deve restare in vista. */
  function disegna(fuoco?: string, inAscolto = false): void {
    const c = conta(dati, timbri);
    const oggetti = oggettiRaccolti(dati, timbri);
    const visibili = dati.luoghi.filter((l) => l.tipo === 'racconto');
    const nascosti = dati.luoghi.filter((l) => l.tipo === 'nascosto');
    const ascolto = inAscolto && fuoco ? fuoco : null;
    const listaOggetti = el('ul', { class: 'gioco-oggetti', role: 'list' });
    for (const { oggetto, quanti } of oggetti) {
      listaOggetti.append(
        el(
          'li',
          { class: 'gioco-oggetto', 'data-oggetto': oggetto.id },
          disegnoOggetto(oggetto.id),
          el(
            'div',
            { class: 'gioco-oggetto-testi' },
            el('span', { class: 'gioco-oggetto-nome' }, quanti > 1 ? `${oggetto.nome} × ${quanti}` : oggetto.nome),
            el('span', { class: 'gioco-oggetto-testo' }, oggetto.testo),
          ),
        ),
      );
    }
    corpo.replaceChildren(
      el(
        'div',
        { class: 'gioco-livello' },
        el('p', { class: 'gioco-livello-nome' }, el('span', { class: 'gioco-livello-etichetta' }, 'Il tuo livello'), livello(dati, timbri).nome),
        el('p', { class: 'gioco-conto' }, `${plurale(c.timbri, 'timbro', 'timbri')} su ${c.totale} · ${plurale(c.nascosti, 'nascosto', 'nascosti')} su ${c.totaleNascosti}`),
        el('p', { class: 'gioco-prossimo' }, testoProssimo(dati, timbri)),
      ),
      el('p', { class: 'scheda-nota' }, TESTI_GIOCO.come),
      ...lista('Luoghi sulla mappa', visibili, ascolto),
      ...lista('Luoghi nascosti', nascosti, ascolto),
      el('h3', { class: 'gioco-sezione' }, 'I tuoi oggetti'),
      oggetti.length > 0 ? listaOggetti : el('p', { class: 'scheda-sotto' }, 'Ancora nessuno: il primo arriva con il primo timbro.'),
      el('p', { class: 'scheda-sotto gioco-riservatezza' }, TESTI_GIOCO.riservatezza),
      interruttoreAvvisi() ?? '',
    );
    if (fuoco) corpo.querySelector<HTMLElement>(`[data-luogo="${fuoco}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }

  disegna();
  return { nodo, titolo, distruggi: () => ferma?.() };
}

export function testoVicino(luogo: LuogoGioco): string {
  return luogo.tipo === 'nascosto' ? TESTI_GIOCO.vicinoNascosto : `Sei vicino a ${luogo.nome}.`;
}

export interface OpzioniVicino {
  dati: DatiGioco;
  memoria?: MemoriaGioco | null;
  posizione?: PosizioneGioco | null;
  adesso?: () => Date;
  /** Chiamata dopo un timbro preso dall'avviso. */
  alTimbro?: () => void;
}

export interface Vicino {
  nodo: HTMLElement;
  /** `null`: mai accesi. */
  stato(): boolean | null;
  imposta(accesi: boolean): void;
  /** Accende gli avvisi se non sono mai stati né accesi né spenti. */
  permesso(): void;
  distruggi(): void;
}

/**
 * L'avviso «Sei vicino a…»: mentre il sito è aperto e in vista segue la posizione e, dentro il
 * cerchio di un luogo non ancora timbrato, propone il timbro. Parte solo dopo che la persona ha
 * dato la posizione toccando «Timbra» almeno una volta.
 */
export function creaVicino(opzioni: OpzioniVicino): Vicino {
  const { dati } = opzioni;
  const adesso = opzioni.adesso ?? (() => new Date());
  const nodo = el('div', { class: 'vicino', role: 'status', hidden: true });
  /** I luoghi per cui l'avviso è stato chiuso: in questa visita non si ripropongono. */
  const chiusi = new Set<string>();
  let guardia: number | null = null;
  let mostrato: string | null = null;
  let sveglia: ReturnType<typeof setTimeout> | undefined;

  const stato = (): boolean | null => {
    try {
      const v = opzioni.memoria?.getItem(CHIAVE_AVVISI);
      return v === 'si' ? true : v === 'no' ? false : null;
    } catch {
      return null;
    }
  };

  function nascondi(): void {
    clearTimeout(sveglia);
    mostrato = null;
    nodo.hidden = true;
    nodo.replaceChildren();
  }

  function mostra(luogo: LuogoGioco): void {
    if (mostrato === luogo.id) return;
    clearTimeout(sveglia);
    mostrato = luogo.id;
    const timbraOra = el('button', { type: 'button', class: 'bottone bottone-pieno vicino-timbra' }, TESTI_GIOCO.vicinoTimbra);
    timbraOra.addEventListener('click', () => {
      const prima = leggiMemoria(opzioni.memoria);
      const dopo = timbra(prima, luogo.id, giornoDi(adesso()));
      salvaTimbri(opzioni.memoria, dopo);
      const testo = testoPreso(dati, luogo, livello(dati, prima), dopo);
      nodo.replaceChildren(el('p', { class: 'vicino-testo' }, luogo.tipo === 'nascosto' ? `${luogo.nome}. ${testo}` : testo));
      opzioni.alTimbro?.();
      sveglia = setTimeout(nascondi, 6000);
    });
    const chiudi = el('button', { type: 'button', class: 'bottone vicino-chiudi', 'aria-label': 'Chiudi l’avviso' }, icona('chiudi', 16));
    chiudi.addEventListener('click', () => {
      chiusi.add(luogo.id);
      nascondi();
    });
    nodo.replaceChildren(el('p', { class: 'vicino-testo' }, testoVicino(luogo)), timbraOra, chiudi);
    nodo.hidden = false;
  }

  function ferma(): void {
    if (guardia !== null) opzioni.posizione?.clearWatch(guardia);
    guardia = null;
  }

  function avvia(): void {
    if (guardia !== null || !opzioni.posizione || stato() !== true) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    guardia = opzioni.posizione.watchPosition(
      (p) => {
        const lettura: Lettura = { lat: p.coords.latitude, lon: p.coords.longitude, precisione: p.coords.accuracy };
        const luogo = luogoVicino(dati.luoghi, leggiMemoria(opzioni.memoria), lettura);
        if (luogo && !chiusi.has(luogo.id)) mostra(luogo);
        // Ci si è allontanati prima di timbrare: l'avviso non serve più.
        else if (!luogo && mostrato && !sveglia) nascondi();
      },
      // Permesso tolto: si smette, senza disturbare.
      (errore) => {
        if (errore.code === 1) ferma();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    );
  }

  // A sito nascosto (altra scheda, telefono bloccato) la posizione non si segue.
  const visibilita = (): void => {
    if (document.visibilityState === 'hidden') ferma();
    else avvia();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibilita);

  function imposta(accesi: boolean): void {
    try {
      opzioni.memoria?.setItem(CHIAVE_AVVISI, accesi ? 'si' : 'no');
    } catch {
      // Senza memoria gli avvisi non si possono accendere.
    }
    if (accesi) avvia();
    else {
      ferma();
      nascondi();
    }
  }

  avvia();
  return {
    nodo,
    stato,
    imposta,
    permesso: () => {
      if (stato() === null) imposta(true);
    },
    distruggi: () => {
      ferma();
      clearTimeout(sveglia);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibilita);
    },
  };
}
