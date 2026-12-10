// Il gioco «Quanto sei bassanese?»: una scheda con il livello, i luoghi da timbrare e gli
// oggetti raccolti. Le regole stanno in src/gioco/regole.ts; qui c'è solo la pagina.

import {
  ASCOLTO_MASSIMO, ASCOLTO_MINIMO, CHIAVE_TIMBRI, conta, decidi, leggiTimbri, livello, oggettiRaccolti, prossimoLivello, scriviTimbri, timbra,
  type DatiGioco, type Esito, type Lettura, type LuogoGioco, type Timbri,
} from '../gioco/regole';
import { el, idUnico, linkEsterno } from './dom';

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
}

export interface SchedaGioco {
  nodo: HTMLElement;
  titolo: HTMLElement;
  /** Ferma il GPS se sta ascoltando. */
  distruggi(): void;
}

export const TESTI_GIOCO = {
  come: 'Vai in un luogo, apri questa pagina e tocca «Sono qui»: se sei abbastanza vicino prendi il timbro. I luoghi nascosti non sono sulla mappa: c’è solo un indizio.',
  riservatezza:
    'I timbri restano su questo telefono: non c’è un account e non mandiamo niente a un server. La posizione si legge solo quando tocchi «Sono qui» e non viene salvata. I timbri valgono per questo indirizzo del sito.',
  cerco: 'Cerco la tua posizione…',
  preso: 'Timbro preso.',
  impreciso: 'Qui il GPS non è abbastanza preciso. Spostati all’aperto e riprova.',
  negato: 'Per timbrare serve il permesso di usare la posizione. Puoi darlo dalle impostazioni del browser.',
  assente: 'Questo browser non dà la posizione: da qui non si può timbrare.',
  memoria: 'Luogo della memoria: dà il timbro, senza oggetti.',
} as const;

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

export function creaSchedaGioco(opzioni: OpzioniGioco): SchedaGioco {
  const { dati } = opzioni;
  const adesso = opzioni.adesso ?? (() => new Date());
  const leggi = (): Timbri => {
    try {
      return leggiTimbri(opzioni.memoria?.getItem(CHIAVE_TIMBRI) ?? null);
    } catch {
      return {};
    }
  };
  let timbri = leggi();
  const salva = (): void => {
    try {
      opzioni.memoria?.setItem(CHIAVE_TIMBRI, scriviTimbri(timbri));
    } catch {
      // Memoria piena o vietata: i timbri valgono finché la pagina resta aperta.
    }
  };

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
    const posizione = opzioni.posizione;
    if (!posizione) {
      messaggi.set(luogo.id, TESTI_GIOCO.assente);
      disegna(luogo.id);
      return;
    }
    messaggi.set(luogo.id, TESTI_GIOCO.cerco);
    disegna(luogo.id, true);
    const inizio = adesso().getTime();
    const letture: Lettura[] = [];
    let finito = false;
    const chiudi = (testo: string | null, esito?: Esito): void => {
      if (finito) return;
      finito = true;
      posizione.clearWatch(guardia);
      clearTimeout(sveglia);
      clearTimeout(primaSveglia);
      ferma = null;
      if (esito?.esito === 'si') {
        const prima = livello(dati, timbri);
        timbri = timbra(timbri, luogo.id, giornoDi(adesso()));
        salva();
        const dopo = livello(dati, timbri);
        messaggi.set(luogo.id, dopo.id !== prima.id ? `${TESTI_GIOCO.preso} Ora sei «${dopo.nome}».` : TESTI_GIOCO.preso);
      } else if (testo) messaggi.set(luogo.id, testo);
      disegna(luogo.id);
    };
    const valuta = (passati: number): void => {
      const esito = decidi(dati.luoghi, luogo.id, letture, passati);
      if (!esito) return;
      if (esito.esito === 'si') chiudi(null, esito);
      else chiudi(esito.esito === 'lontano' ? testoLontano(esito.mancano) : TESTI_GIOCO.impreciso);
    };
    const guardia = posizione.watchPosition(
      (p) => {
        letture.push({ lat: p.coords.latitude, lon: p.coords.longitude, precisione: p.coords.accuracy });
        valuta(adesso().getTime() - inizio);
      },
      // 1 = permesso negato. Gli altri errori (posizione non disponibile, tempo scaduto) possono
      // passare: si aspetta la fine dell'ascolto.
      (errore) => {
        if (errore.code === 1) chiudi(TESTI_GIOCO.negato);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
    // Il GPS può mandare una lettura sola: si rivaluta anche a tempo, non solo a ogni lettura.
    const primaSveglia = setTimeout(() => valuta(ASCOLTO_MINIMO), ASCOLTO_MINIMO);
    const sveglia = setTimeout(() => valuta(ASCOLTO_MASSIMO), ASCOLTO_MASSIMO);
    ferma = () => chiudi(null);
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
      const bottone = el('button', { type: 'button', class: 'bottone gioco-sono-qui', disabled: inAscolto ? '' : null }, 'Sono qui');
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
          el('span', { class: 'gioco-oggetto-nome' }, quanti > 1 ? `${oggetto.nome} × ${quanti}` : oggetto.nome),
          el('span', { class: 'gioco-oggetto-testo' }, oggetto.testo),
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
    );
    if (fuoco) corpo.querySelector<HTMLElement>(`[data-luogo="${fuoco}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }

  disegna();
  return { nodo, titolo, distruggi: () => ferma?.() };
}
