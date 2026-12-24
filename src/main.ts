// Avvio: carica dati e storie, crea mappa e interfaccia e le collega.

import './stile.css';
import { creaMappa } from './map/index';
import { segnalinoInVista } from './map/nuvole';
import { lonLatInMetri, riquadroInMetri } from './map/proiezione';
import type { DatiPercorsi } from './percorsi';
import type { DatiDettagli } from './quindici/dettagli';
import type { DatiQuartieri, DatiServizi } from './quindici/rete';
import { RIQUADRO } from './types';
import type { DatiBase, DatiLampioni, DatiStrati, Landmark, LonLat, Punto, Storia } from './types';
import { leggiAvvisi } from './live';
import { puntiAvvisi } from './ui/aiuti';
import { collegaIndirizzoGiro, TAPPE_GIRO, tappeDelGiro } from './ui/giro';
import datiGioco from '../content/gioco.json';
import type { DatiGioco } from './gioco/regole';
import { creaUI } from './ui/index';
import { inNatale } from './map/natale';

const BASE = import.meta.env.BASE_URL;

/** Le storie entrano nel pacchetto: un file per luogo in content/luoghi/. */
const moduliStorie = import.meta.glob<Storia>('../content/luoghi/*.json', { eager: true, import: 'default' });
const storie: Storia[] = Object.values(moduliStorie);

/** Le casette di Natale: dal 1° dicembre al 6 gennaio. In sviluppo ?natale=si o ?natale=no le forza. */
function conNatale(): boolean {
  if (import.meta.env?.DEV) {
    const voluto = new URLSearchParams(globalThis.location?.search ?? '').get('natale');
    if (voluto === 'si') return true;
    if (voluto === 'no') return false;
  }
  return inNatale(new Date());
}

async function scarica<T>(percorso: string, cosa: string): Promise<T> {
  let risposta: Response;
  try {
    risposta = await fetch(BASE + percorso);
  } catch {
    throw new Error(`Non riesco a scaricare ${cosa}. Controlla la connessione.`);
  }
  if (!risposta.ok) throw new Error(`Non trovo ${cosa} (${percorso}, errore ${risposta.status}).`);
  try {
    return (await risposta.json()) as T;
  } catch {
    throw new Error(`Il file con ${cosa} (${percorso}) è rovinato.`);
  }
}

/** Tiene un punto dentro il riquadro della mappa (il Monte Grappa, per esempio, è fuori). */
function dentroIlRiquadro(ll: LonLat): LonLat {
  const margine = 0.0008;
  return {
    lon: Math.min(RIQUADRO.est - margine, Math.max(RIQUADRO.ovest + margine, ll.lon)),
    lat: Math.min(RIQUADRO.nord - margine, Math.max(RIQUADRO.sud + margine, ll.lat)),
  };
}

/**
 * Segnaposto personali, solo in locale: stanno in personale.local.json nella cartella del
 * progetto, che git ignora e che la build non copia.
 */
async function puntiPersonali(): Promise<Punto[]> {
  if (!import.meta.env.DEV) return [];
  try {
    const risposta = await fetch('/personale.local.json');
    if (!risposta.ok) return [];
    const voci = (await risposta.json()) as { nome: string; lat: number; lon: number; nota?: string }[];
    return voci.map((v, i) => ({
      id: `personale-${i}`,
      strato: 'cultura',
      tipo: 'luogo-storico',
      nome: v.nome,
      nota: v.nota ?? 'Segnaposto personale, visibile solo su questo computer.',
      ...lonLatInMetri({ lon: v.lon, lat: v.lat }),
    }));
  } catch {
    return [];
  }
}

/**
 * I lampioni servono solo alla luce della notte: se il file manca o è rovinato la mappa parte
 * lo stesso, con la notte buia.
 */
async function lampioni(): Promise<DatiLampioni | undefined> {
  try {
    const risposta = await fetch(BASE + 'data/lampioni.json');
    if (!risposta.ok) return undefined;
    const dati = (await risposta.json()) as DatiLampioni;
    return Array.isArray(dati.p) && dati.p.length % 2 === 0 ? dati : undefined;
  } catch {
    return undefined;
  }
}

/** Per quanto il luogo resta evidenziato dopo la chiusura del suo racconto. */
const DURATA_EVIDENZA_MS = 8000;

function mostraErrore(avviso: HTMLElement | null, errore: unknown): void {
  console.error(errore);
  const testo = errore instanceof Error ? errore.message : 'Errore sconosciuto.';
  const contenitore = avviso ?? document.body.appendChild(document.createElement('div'));
  contenitore.className = 'avviso-pagina';
  contenitore.setAttribute('role', 'alert');
  contenitore.replaceChildren();
  const titolo = document.createElement('p');
  titolo.textContent = 'La mappa non si è caricata.';
  const dettaglio = document.createElement('p');
  dettaglio.style.fontSize = '1rem';
  dettaglio.textContent = testo;
  const riprova = document.createElement('button');
  riprova.type = 'button';
  riprova.className = 'bottone';
  riprova.style.justifySelf = 'center';
  riprova.textContent = 'Riprova';
  riprova.addEventListener('click', () => location.reload());
  contenitore.append(titolo, dettaglio, riprova);
}

async function avvia(): Promise<void> {
  const avviso = document.getElementById('avvio');
  try {
    const canvas = document.getElementById('mappa');
    const radice = document.getElementById('ui');
    if (!(canvas instanceof HTMLCanvasElement) || !radice) throw new Error('La pagina è incompleta.');

    const [base, strati, landmark, datiLampioni] = await Promise.all([
      scarica<DatiBase>('data/base.json', 'la mappa di base'),
      scarica<DatiStrati>('data/strati.json', 'gli strati della mappa'),
      scarica<Landmark[]>('landmarks/indice.json', "l'elenco dei luoghi simbolo"),
      lampioni(),
    ]);

    strati.punti.push(...(await puntiPersonali()));
    // Vicino al bordo le nuvole coprono le case: lì i segnalini non si disegnano e non
    // compaiono nell'elenco «Luoghi» (i racconti restano tutti nell'elenco).
    const area = riquadroInMetri();
    strati.punti = strati.punti.filter((p) => segnalinoInVista(area, p.x, p.y));

    const conosciute = new Set(storie.map((s) => s.id));

    let timerEvidenza = 0;
    let evidenzaInUscita = false;
    const spegniEvidenza = (): void => {
      window.clearTimeout(timerEvidenza);
      evidenzaInUscita = false;
      mappa.evidenzia(null);
    };

    const mappa = creaMappa({
      canvas,
      base,
      strati,
      landmark,
      lampioni: datiLampioni?.p,
      natale: conNatale(),
      alClic: (bersaglio, dove, daVicino) => {
        // Con «A 15 minuti a piedi» aperto, ogni tocco sceglie da dove partire.
        if (ui.toccoQuindici(dove, bersaglio?.servizi, daVicino)) return;
        if (!bersaglio) return;
        if (bersaglio.storia && conosciute.has(bersaglio.storia)) ui.apriStoria(bersaglio.storia);
        else if (bersaglio.punto) ui.apriPunto(bersaglio.punto);
      },
    });

    // Quanti lampioni sono rilevati e quanti illustrativi: lo dice «Fonti e licenze».
    if (datiLampioni && Number.isInteger(datiLampioni.veri)) {
      radice.dataset.lampioniVeri = String(datiLampioni.veri);
      radice.dataset.lampioniTutti = String(datiLampioni.p.length / 2);
    }

    // Quanti alberi vengono da OpenStreetMap e quanti sono in tutto. Se il numero manca
    // «Fonti e licenze» lo dice a parole.
    if (typeof base.alberiVeri === 'number' && Number.isInteger(base.alberiVeri)) {
      radice.dataset.alberiVeri = String(base.alberiVeri);
      radice.dataset.alberiTutti = String(base.alberi.length / 2);
    }

    // Il gioco «Quanto sei bassanese?»: i timbri restano in questo browser; la posizione si
    // chiede solo al tocco su «Sono qui».
    let memoriaGioco: Storage | null = null;
    try {
      memoriaGioco = window.localStorage;
    } catch {
      memoriaGioco = null;
    }
    const ui = creaUI({
      gioco: { dati: datiGioco as DatiGioco, memoria: memoriaGioco, posizione: navigator.geolocation ?? null },
      quindici: {
        carica: () => scarica<DatiServizi>('data/servizi.json', 'le strade e i servizi'),
        posizione: navigator.geolocation ?? null,
        inMetri: (lon, lat) => lonLatInMetri({ lon, lat }),
        alCambio: (area) => mappa.mostraQuindici(area),
        alPronta: (citta) => mappa.scaldaQuindici(citta),
        alInquadra: (punti, libera, zoomMassimo, alto) => mappa.inquadra(punti, libera, zoomMassimo, alto),
        alServizi: (indici) => mappa.segnaServizi(indici),
        alMostra: (m, libera) => mappa.tieniInVista(m, libera),
        caricaDettagli: () => scarica<DatiDettagli>('data/servizi-dettagli.json', 'i dettagli dei servizi'),
        caricaQuartieri: () => scarica<DatiQuartieri>('data/quartieri.json', 'i quartieri'),
      },
      percorsi: {
        carica: () => scarica<DatiPercorsi>('data/percorsi.json', 'i percorsi'),
        alMostra: (linee, come) => mappa.mostraPercorso(linee, come),
        alInquadra: (punti, libera) => mappa.inquadra(punti, libera, 1.4),
      },
      radice,
      storie,
      strati,
      // Al giro «Scopri Bassano» servono per portare la mappa sul disegno di ogni tappa.
      landmark,
      alCambioStrato: (id, visibile) => mappa.mostraStrato(id, visibile),
      // Verso un racconto il cui punto cade sotto le nuvole (Monte Grappa) la mappa non vola:
      // si apre solo il racconto.
      // `libera` è la parte di mappa che la finestra non copre: la passa il giro «Scopri
      // Bassano», così il luogo della tappa si vede sopra il foglio.
      alVaiA: (ll, libera) => {
        const dentro = dentroIlRiquadro(ll);
        const m = lonLatInMetri(dentro);
        if (segnalinoInVista(area, m.x, m.y)) mappa.vaiA(dentro, undefined, libera);
      },
      alloZoom: (fattore) => mappa.zooma(fattore),
      // La prima chiamata arriva subito, dentro creaUI: la mappa esiste già.
      alCambioLuce: (luce) => mappa.impostaLuce(luce),
      // Il meteo vero di Bassano, o null se non si legge (la mappa allora non ne disegna).
      // La rilettura ogni 10 minuti la tiene l'interfaccia: ui.distruggi() la ferma.
      alCambioMeteo: (stato) => mappa.impostaMeteo(stato),
      // Chiuso il racconto, il luogo resta acceso ancora un po': su telefono la finestra
      // copriva la mappa, e così si capisce quale luogo si è appena letto.
      allaChiusura: () => {
        window.clearTimeout(timerEvidenza);
        evidenzaInUscita = true;
        timerEvidenza = window.setTimeout(spegniEvidenza, DURATA_EVIDENZA_MS);
      },
    });

    // Su computer, quando la pagina non ha altro da fare, si prepara «Bassano in 15 minuti». Su
    // telefono e con il risparmio dati no: sono 130 kB che forse non servono.
    const risparmio = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (window.matchMedia?.('(hover: hover) and (min-width: 720px)').matches && !risparmio) {
      window.setTimeout(() => {
        if (window.requestIdleCallback) window.requestIdleCallback(() => ui.scaldaQuindici(), { timeout: 4000 });
        else ui.scaldaQuindici();
      }, 2500);
    }

    const accendiEvidenza = (id: unknown): void => {
      window.clearTimeout(timerEvidenza);
      evidenzaInUscita = false;
      mappa.evidenzia(typeof id === 'string' ? id : null);
    };
    // Ogni volta che si apre una storia (dalla mappa o dall'elenco) il luogo si accende.
    radice.addEventListener('ba:storia', (evento) => {
      accendiEvidenza((evento as CustomEvent<{ id?: string }>).detail?.id);
    });
    // Nel giro «Scopri Bassano» il luogo di ogni tappa si accende come per un racconto; sulla
    // schermata iniziale e su quella finale l'alone si spegne. Alla chiusura (`aperto: false`)
    // ci pensa `allaChiusura`, come per ogni finestra.
    // Finché il giro è aperto la mappa ne disegna le tappe, numerate e unite da un tratteggio:
    // sono le stesse che conta l'interfaccia, perché nascono dagli stessi racconti e disegni.
    const tappeGiro = tappeDelGiro(storie, TAPPE_GIRO, landmark).map((tappa) => tappa.dove);
    radice.addEventListener('ba:giro', (evento) => {
      const dettaglio = (evento as CustomEvent<{ aperto?: boolean; tappa?: number | null; id?: string | null }>).detail;
      if (!dettaglio?.aperto) {
        mappa.mostraGiro(null);
        return;
      }
      mappa.mostraGiro(tappeGiro, typeof dettaglio.tappa === 'number' ? dettaglio.tappa : null);
      if (typeof dettaglio.id === 'string') accendiEvidenza(dettaglio.id);
      else spegniEvidenza();
    });
    // La scheda di un punto senza racconto prende il posto del racconto: l'alone si spegne.
    radice.addEventListener('ba:punto', spegniEvidenza);
    // Dopo la chiusura, il primo gesto sulla mappa spegne l'alone.
    const alGesto = (): void => {
      if (evidenzaInUscita) spegniEvidenza();
    };
    canvas.addEventListener('pointerdown', alGesto);
    canvas.addEventListener('wheel', alGesto, { passive: true });
    canvas.addEventListener('keydown', alGesto);

    // Stesso stato iniziale degli interruttori dell'interfaccia.
    mappa.mostraStrato('cultura', true);
    mappa.mostraStrato('ambiente', false);
    mappa.mostraStrato('mobilita', false);

    avviso?.remove();

    // L'indirizzo «#giro» apre il giro «Scopri Bassano». Si collega per ultimo: gli ascolti qui
    // sopra ci sono già, e la mappa segue la prima schermata.
    const scollegaGiro = collegaIndirizzoGiro(window, () => ui.apriGiro());

    // I cartelli degli avvisi sulla viabilità: arrivano dopo, senza far aspettare la mappa.
    // Si vedono con lo strato Mobilità, solo dove la città si vede (non sulle nuvole). Si
    // ricalcolano ogni 10 minuti con le stesse regole della scheda, che li fa scadere.
    let timerAvvisi = 0;
    leggiAvvisi().then(
      (dati) => {
        const dove = (ll: LonLat): { x: number; y: number } | null => {
          const m = lonLatInMetri(ll);
          return segnalinoInVista(area, m.x, m.y) ? m : null;
        };
        const aggiorna = (): void => mappa.mostraAvvisi(puntiAvvisi(dati, new Date(), dove));
        aggiorna();
        timerAvvisi = window.setInterval(aggiorna, 10 * 60 * 1000);
      },
      () => {
        // Senza fotografia niente cartelli: la scheda degli avvisi dice già che manca.
      },
    );

    // In sviluppo, quando Vite ricarica questo modulo, mappa e interfaccia vecchie si fermano:
    // senza, resterebbero accesi i loro timer e i loro ascoltatori.
    import.meta.hot?.dispose(() => {
      scollegaGiro();
      window.clearInterval(timerAvvisi);
      ui.distruggi();
      mappa.distruggi();
    });
  } catch (errore) {
    mostraErrore(avviso, errore);
  }
}

void avvia();
