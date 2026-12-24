// Motore della mappa isometrica: camera, interazione, indirizzo, disegno.
// L'interfaccia pubblica è quella di docs/SPEC.md.

import { aPassi } from '../passi';
import { ABBONDANZA, fotoBasta, posaFoto, type Foto } from './foto';
import { creaTasselli } from './tasselli';
import { ORIGINE } from '../types';
import type { AreaLibera, DatiBase, DatiStrati, IdStrato, Landmark, LonLat, Luce, Metri, Punto, StatoMeteo } from '../types';
import { trovaBersaglio, ZOOM_NOMI } from './bersagli';
import type { Colpito } from './bersagli';
import { Disegnatore } from './disegno';
import type { AreaQuindici, PercorsoGiro, StatoDisegno, TasselliCitta } from './disegno';
import { Illustrazioni } from './immagini';
import { formattaHash, hashDellaMappa, leggiHash } from './indirizzo';
import { cadeQualcosa, codiceMeteo, creaFiocco, disegnaParticelle, particelle, QUOTA_FERMA, stessoMeteo } from './meteo';
import {
  cameraConPuntoSotto,
  centroLibero,
  impostaPianta,
  inPianta,
  isoInMetri,
  metriInSchermo,
  limitaCamera,
  lonLatInMetri,
  metriInIso,
  metriInPiano,
  pianoInMetri,
  SCALA_PIANTA,
  riquadroInMetri,
  schermoInMetri,
  spostamentoInMetri,
  zoomAttorno,
  zoomPerContenere,
} from './proiezione';
import type { Camera, Rettangolo, Vista } from './proiezione';
import { costruisciScena, preparaPunti } from './scena';
import type { StratiVisibili } from './scena';

export interface OpzioniMappa {
  canvas: HTMLCanvasElement;
  base: DatiBase;
  strati: DatiStrati;
  landmark: Landmark[];
  /** `dove`: il punto del terreno toccato, in metri locali. */
  alClic: (bersaglio: { storia?: string; punto?: Punto; servizi?: number[] } | null, dove: Metri, daVicino?: boolean) => void;
  /** Lampioni in metri locali [x0, y0, ...] (DatiLampioni.p). Senza, la notte è buia ma funziona. */
  lampioni?: number[];
  /** Le casette dei mercatini di Natale nelle piazze del centro. */
  natale?: boolean;
}

export interface Mappa {
  mostraStrato(id: IdStrato, visibile: boolean): void;
  /** Vola finché tutti i punti stanno nella parte libera; `alto`: metri di rilievo da lasciare. */
  inquadra(punti: Metri[], libera?: AreaLibera, zoomMassimo?: number, alto?: number): void;
  /**
   * Vola su un luogo. Senza zoom ci si avvicina quanto basta per riconoscerlo. Con `libera`,
   * la parte di schermo che i pannelli non coprono, il luogo finisce al centro di quella
   * invece che al centro della vista (dove un foglio aperto lo nasconderebbe).
   */
  vaiA(lonlat: LonLat, zoom?: number, libera?: AreaLibera): void;
  /** Avvicina (fattore > 1) o allontana (fattore < 1) attorno al centro della vista. */
  zooma(fattore: number): void;
  evidenzia(storia: string | null): void;
  /**
   * Disegna il giro «Scopri Bassano»: un tondo con il numero su ogni tappa e un tratteggio che
   * le unisce nell'ordine dato. `corrente` è l'indice (da zero) della tappa in corso, che si
   * disegna piena. Con null il giro sparisce.
   */
  mostraGiro(tappe: LonLat[] | null, corrente?: number | null): void;
  /** Un percorso a piedi o in bici: linee piatte in metri locali. Con null sparisce. */
  mostraPercorso(linee: number[][] | null, come?: 'piedi' | 'bici'): void;
  /** «A 15 minuti a piedi»: colora le strade raggiungibili. Con null sparisce. */
  mostraQuindici(area: AreaQuindici | null): void;
  /** Prepara in anticipo, un poco per volta, la vista dei quartieri: così si apre subito. */
  scaldaQuindici(citta: TasselliCitta): void;
  /** Cerchia le icone dei servizi aperti nella scheda; null per nessuno. */
  segnaServizi(indici: readonly number[] | null): void;
  /** Se un punto è coperto dai pannelli o fuori dallo schermo, sposta la mappa quanto basta. */
  tieniInVista(m: Metri, libera?: AreaLibera): void;
  /**
   * Cambia la luce della mappa. All'avvio vale 'giorno'; con la luce già attiva non fa nulla.
   * Sul canvas resta scritto l'attributo data-luce, per chi vuole intonare la pagina.
   */
  impostaLuce(luce: Luce): void;
  /**
   * Aggiunge ai segnaposto i segnali degli avvisi sulla viabilità (punti in metri locali,
   * di solito strato 'mobilita', tipo 'avviso'). Una nuova chiamata sostituisce quelli di prima.
   */
  mostraAvvisi(punti: Punto[]): void;
  /**
   * Disegna il meteo vero sulla mappa: cielo coperto, nebbia, ombre delle nuvole, pioggia e neve.
   * null lo toglie. Con lo stesso meteo di prima non fa nulla. Sul canvas resta scritto
   * l'attributo data-meteo con un codice breve ("pioggia-2", "nebbia"), assente con null.
   */
  impostaMeteo(stato: StatoMeteo | null): void;
  distruggi(): void;
}

/** Ponte Vecchio: serve solo per la vista iniziale, se manca tra i luoghi simbolo. */
const PONTE_VECCHIO: LonLat = { lon: 11.7313, lat: 45.7675 };
const ZOOM_MASSIMO = 8;
const DENSITA_MASSIMA = 2;
/** Sugli schermi molto grandi (4K, 5K) la mappa resta un filo meno fitta, ma si muove fluida. */
const PIXEL_MASSIMI = 8.5e6;
/** Quanto si può muovere il puntatore perché sia ancora un clic, in pixel. */
const SOGLIA_CLIC = { mouse: 4, tocco: 10 };
const DURATA_VOLO = 750;
const DURATA_ZOOM = 260;
/** Due clic o due tocchi nello stesso punto entro questo tempo avvicinano la mappa. */
const DOPPIO_CLIC = { millisecondi: 350, pixel: 30, fattore: 1.8 };
/** Passo dei tasti + e - e dei bottoni «Avvicina» e «Allontana». */
export const PASSO_ZOOM = 1.5;
/** Zoom a cui si arriva scegliendo un luogo dall'elenco: i nomi dei segnaposto si leggono. */
const ZOOM_ARRIVO = Math.max(2.4, ZOOM_NOMI + 0.2);
const ATTESA_HASH = 300;
/** Durata della dissolvenza tra una luce e l'altra, in millisecondi. */
const DURATA_DISSOLVENZA = 420;
/** Le animazioni vanno al più a 60 fotogrammi al secondo, anche sugli schermi più veloci. */
const INTERVALLO_ANIMAZIONE_MS = 1000 / 60;
/** Quanto si può spendere a preparare le forme delle case ogni volta che si rifanno le tele ferme. */
const BILANCIO_TELE_MS = 60;
/** Quanto si lavora per fotogramma ai dettagli che mancano, a mappa ferma. */
const PREPARA_DETTAGLI_MS = 9;
/** Se disegnare ciò che si muove costa in media più di così, si passa a un ritmo dimezzato ma regolare. */
const COSTO_FLUIDO_MS = 9;
const LUCI: Luce[] = ['giorno', 'pomeriggio', 'notte'];
/** Pioggia e neve hanno una tela loro e vanno a circa 60 fotogrammi al secondo. */
const INTERVALLO_PARTICELLE_MS = 1000 / 60;

/**
 * Solo in sviluppo: ?luce=notte (o pomeriggio, giorno) nell'indirizzo blocca la mappa su
 * quella luce, qualunque cosa chieda l'interfaccia. Serve per le prove e le schermate.
 */
function luceDiProva(): Luce | null {
  if (!import.meta.env?.DEV) return null;
  try {
    const voluta = new URLSearchParams(window.location.search).get('luce');
    return LUCI.find((l) => l === voluta) ?? null;
  } catch {
    return null;
  }
}

export function creaMappa(opzioni: OpzioniMappa): Mappa {
  const { canvas, alClic } = opzioni;
  const contesto = canvas.getContext('2d');
  if (!contesto) throw new Error('Il browser non permette di disegnare la mappa (canvas 2D assente).');
  const ctx: CanvasRenderingContext2D = contesto;

  const scena = costruisciScena(opzioni.base, opzioni.strati, opzioni.landmark, opzioni.lampioni, opzioni.natale);
  const area = riquadroInMetri();
  const cartella = (import.meta.env?.BASE_URL ?? '/') + 'landmarks/';
  let vivo = true;
  let daDisegnare = false;
  let fotogramma = 0;
  let sveglia = 0;
  /** Quando la mappa è stata mossa a mano l'ultima volta: trascinata, zoomata, pizzicata. */
  let ultimaMossa = -Infinity;
  const FERMA_DOPO_MS = 140;
  /** true quando la foto di «15 minuti» non dice più il vero: luce, meteo, misura o dati nuovi. */
  let fotoVecchia = false;
  /** Cresce quando cambia l'aspetto della città (disegni, luce, meteo, avvisi, caratteri). */
  let versione = 0;
  /** true quando le tele della città ferma, o solo quella di segnaposto e nomi, vanno rifatte. */
  let fermiVecchi = true;
  let cimaVecchia = true;
  // Animazioni decorative solo se chi guarda non ha chiesto meno movimento e la pagina si vede.
  const animazioniPermesse = (): boolean =>
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && document.visibilityState !== 'hidden';

  /** Un fotogramma nuovo con le stesse tele: si è spostata la mappa, o qualcosa si muove. */
  const richiediMossa = (): void => {
    daDisegnare = true;
    if (!fotogramma && vivo) fotogramma = requestAnimationFrame(passo);
  };

  /** Come sopra, ma la città ferma va ridipinta: luce, dati, strati, misura. */
  const richiedi = (): void => {
    fermiVecchi = true;
    richiediMossa();
  };

  const illustrazioni = new Illustrazioni(opzioni.landmark, cartella, () => {
    versione++;
    fotoVecchia = true;
    richiedi();
  });
  const disegnatore = new Disegnatore(scena, illustrazioni);
  // Spenti se non li si accende apposta: senza, nessuna richiesta a tasselli/indice.json.
  const tasselli = creaTasselli((import.meta.env?.BASE_URL ?? '/') + 'tasselli/', richiedi);
  disegnatore.tasselli = tasselli;

  const vista: Vista = { larghezza: 1, altezza: 1 };
  let densita = 1;
  let zoomMinimo = 0.1;
  let camera: Camera = { x: 0, y: 0, zoom: 1 };
  const visibili: StratiVisibili = { cultura: true, ambiente: false, mobilita: false };
  let evidenziata: string | null = null;
  let giro: PercorsoGiro | null = null;
  let percorso: StatoDisegno['percorso'] = null;
  let quindici: AreaQuindici | null = null;
  let puntoSopra = -1;
  // Il quartiere sotto il cursore nella vista «Tutta la città» di «15 minuti», oppure -1.
  let quartiereSopra = -1;
  /** Il punto dello schermo attorno a cui si sta zoomando; null per il centro. */
  let fuoco: { x: number; y: number } | null = null;
  /** Dove stava la mappa prima di aprire «15 minuti». */
  let cameraPrima: Camera | null = null;
  /** L'ultima inquadratura chiesta: passando da 3D a 2D si rifà, se la mappa è ancora lì. */
  let ultimaInquadratura: { rifai: () => void; camera: Camera } | null = null;
  let landmarkSopra = -1;

  // --- accessibilità di base del canvas ---------------------------------------
  if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
  if (!canvas.hasAttribute('role')) canvas.setAttribute('role', 'application');
  if (!canvas.hasAttribute('aria-label')) {
    canvas.setAttribute(
      'aria-label',
      'Mappa isometrica di Bassano del Grappa. Trascina per spostarti; con la tastiera usa le frecce per muoverti, più e meno per lo zoom. I luoghi e i punti della mappa si aprono anche dal bottone Luoghi.',
    );
  }
  const azionePrecedente = canvas.style.touchAction;
  canvas.style.touchAction = 'none';

  // --- vista e camera ---------------------------------------------------------

  const zoomIniziale = (): number =>
    Math.min(2.4, Math.max(0.9, Math.min(vista.larghezza, vista.altezza * 1.6) / 750));

  const cameraIniziale = (): Camera => {
    const ponte = opzioni.landmark.find((l) => l.id === 'ponte-vecchio');
    const a = lonLatInMetri(ponte ? { lon: ponte.lon, lat: ponte.lat } : PONTE_VECCHIO);
    const b = lonLatInMetri(ORIGINE);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zoom: zoomIniziale() };
  };

  // Con i quartieri di «15 minuti» tutta la città deve stare nella parte libera dello schermo:
  // ci si può allontanare e spostare un poco di più.
  const zMin = (): number => (quindici?.citta ? zoomMinimo * 0.3 : percorso ? zoomMinimo * 0.55 : zoomMinimo);
  // Con i quartieri o un percorso aperti ci si allarga: devono stare interi accanto alla scheda.
  const areaCamera = (): Rettangolo => {
    const m = quindici?.citta ? 9000 : percorso ? 4000 : 0;
    return m ? { minX: area.minX - m, minY: area.minY - m, maxX: area.maxX + m, maxY: area.maxY + m } : area;
  };

  const imposta = (nuova: Camera, scriviHash = true): void => {
    const c = limitaCamera(nuova, areaCamera(), zMin(), ZOOM_MASSIMO, vista);
    if (c.x === camera.x && c.y === camera.y && c.zoom === camera.zoom) return;
    camera = c;
    ultimaMossa = performance.now();
    // La vecchia immagine non combacia più con la mappa spostata: la dissolvenza finisce qui.
    chiudiDissolvenza();
    richiediMossa();
    if (scriviHash) pianificaHash();
  };

  const misura = (): boolean => {
    const r = canvas.getBoundingClientRect();
    const larghezza = Math.max(1, Math.round(r.width));
    const altezza = Math.max(1, Math.round(r.height));
    const d = Math.min(DENSITA_MASSIMA, Math.max(1, Math.min(window.devicePixelRatio || 1, Math.sqrt(PIXEL_MASSIMI / (larghezza * altezza)))));
    const cambiato =
      larghezza !== vista.larghezza || altezza !== vista.altezza || d !== densita;
    vista.larghezza = larghezza;
    vista.altezza = altezza;
    densita = d;
    const l = Math.round(larghezza * d);
    const a = Math.round(altezza * d);
    if (canvas.width !== l) canvas.width = l;
    if (canvas.height !== a) canvas.height = a;
    // Da più lontano di così la città diventerebbe un'isola piccola in mezzo alle nuvole.
    zoomMinimo = Math.min(1, Math.max(0.04, zoomPerContenere(area, vista) * 1.12));
    allineaParticelle();
    return cambiato;
  };

  // --- pioggia e neve ---------------------------------------------------------
  // Una tela sopra la mappa, solo per le particelle, con un ciclo suo: la pioggia non obbliga
  // a ridisegnare tutta la mappa. Si crea la prima volta che cade qualcosa.

  let statoMeteo: StatoMeteo | null = null;
  let telaMeteo: HTMLCanvasElement | null = null;
  let ctxMeteo: CanvasRenderingContext2D | null = null;
  /** true mentre la tela delle particelle è in uso (si vede e ha la misura della mappa). */
  let particelleAccese = false;
  let fotogrammaMeteo = 0;
  let ultimoMeteo = -Infinity;
  let fiocco: HTMLCanvasElement | null = null;
  let chiaveFiocco = '';

  /** La tela delle particelle, subito dopo la mappa: sopra la mappa, sotto l'interfaccia. */
  function telaParticelle(): CanvasRenderingContext2D | null {
    if (ctxMeteo) return ctxMeteo;
    const genitore = canvas.parentNode;
    if (!genitore) return null;
    const t = document.createElement('canvas');
    const c = t.getContext('2d');
    if (!c) return null;
    t.setAttribute('aria-hidden', 'true');
    t.style.pointerEvents = 'none';
    t.style.margin = '0';
    t.style.padding = '0';
    t.style.border = '0';
    genitore.insertBefore(t, canvas.nextSibling);
    telaMeteo = t;
    ctxMeteo = c;
    return c;
  }

  /**
   * La tela delle particelle copre esattamente il canvas della mappa (stesso riquadro, stessa
   * densità di pixel). La mappa è fissa sullo schermo; se un giorno non lo fosse, la tela si
   * mette nello stesso punto dentro lo stesso contenitore.
   */
  function allineaParticelle(): void {
    const t = telaMeteo;
    if (!t || !particelleAccese) return;
    const fisso = getComputedStyle(canvas).position === 'fixed';
    const r = canvas.getBoundingClientRect();
    t.style.display = 'block';
    t.style.position = fisso ? 'fixed' : 'absolute';
    t.style.left = `${fisso ? r.left : canvas.offsetLeft}px`;
    t.style.top = `${fisso ? r.top : canvas.offsetTop}px`;
    t.style.width = `${r.width}px`;
    t.style.height = `${r.height}px`;
    if (t.width !== canvas.width) t.width = canvas.width;
    if (t.height !== canvas.height) t.height = canvas.height;
  }

  /** Disegna gocce o fiocchi all'istante `tempo`; `quota` li sfoltisce per l'immagine ferma. */
  function disegnaParticelleOra(tempo: number, quota: number): void {
    const c = telaParticelle();
    if (!c) return;
    if (!particelleAccese) {
      particelleAccese = true;
      allineaParticelle();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.setTransform(densita, 0, 0, densita, 0, 0);
    // I colori seguono la luce in corso.
    const colori = disegnatore.coloriMeteo;
    const chiave = colori.neve.colore + colori.velo.colore;
    if (chiave !== chiaveFiocco) {
      chiaveFiocco = chiave;
      fiocco = creaFiocco(colori.neve.colore, colori.velo.colore);
    }
    disegnaParticelle(c, particelle(statoMeteo, vista.larghezza, vista.altezza, tempo, quota), colori, fiocco);
  }

  /** Ferma il ciclo delle particelle e libera la tela (resta nella pagina, vuota e nascosta). */
  function spegniParticelle(): void {
    if (fotogrammaMeteo) cancelAnimationFrame(fotogrammaMeteo);
    fotogrammaMeteo = 0;
    if (!particelleAccese || !telaMeteo) return;
    particelleAccese = false;
    telaMeteo.width = telaMeteo.height = 0;
    telaMeteo.style.display = 'none';
  }

  function passoParticelle(ora: number): void {
    fotogrammaMeteo = 0;
    if (!vivo) return;
    if (!cadeQualcosa(statoMeteo) || !animazioniPermesse()) {
      aggiornaParticelle();
      return;
    }
    fotogrammaMeteo = requestAnimationFrame(passoParticelle);
    // Sugli schermi a 120 fotogrammi ne basta uno su due.
    if (ora - ultimoMeteo < INTERVALLO_PARTICELLE_MS - 4) return;
    ultimoMeteo = ora;
    disegnaParticelleOra(ora, 1);
  }

  /**
   * Decide se pioggia e neve si muovono, stanno ferme o spariscono. Si muovono solo se la
   * pagina si vede e chi guarda non ha chiesto meno movimento; con meno movimento resta
   * un'immagine ferma e più rada; con la pagina nascosta la tela si svuota.
   */
  function aggiornaParticelle(): void {
    if (!vivo) return;
    if (!cadeQualcosa(statoMeteo) || document.visibilityState === 'hidden') {
      spegniParticelle();
      return;
    }
    if (animazioniPermesse()) {
      if (!fotogrammaMeteo) {
        ultimoMeteo = -Infinity;
        fotogrammaMeteo = requestAnimationFrame(passoParticelle);
      }
      return;
    }
    if (fotogrammaMeteo) cancelAnimationFrame(fotogrammaMeteo);
    fotogrammaMeteo = 0;
    disegnaParticelleOra(0, QUOTA_FERMA);
  }

  // --- ciclo di disegno -------------------------------------------------------

  interface Volo {
    da: Camera;
    a: Camera;
    inizio: number;
    durata: number;
  }
  let volo: Volo | null = null;

  // Passaggio tra due luci: la vecchia immagine resta sopra la nuova e svanisce.
  let telaDissolvenza: HTMLCanvasElement | null = null;
  let dissolvenza: { inizio: number } | null = null;
  let disegnata = false;

  function chiudiDissolvenza(): void {
    if (!dissolvenza) return;
    dissolvenza = null;
    // Si libera la memoria dell'immagine, la tela si riusa al prossimo cambio.
    if (telaDissolvenza) telaDissolvenza.width = telaDissolvenza.height = 0;
  }

  function avviaDissolvenza(): void {
    chiudiDissolvenza();
    if (!disegnata || volo || menoMovimento?.matches || canvas.width <= 1) return;
    try {
      const tela = telaDissolvenza ?? document.createElement('canvas');
      tela.width = canvas.width;
      tela.height = canvas.height;
      const c = tela.getContext('2d');
      if (!c) return;
      c.drawImage(canvas, 0, 0);
      telaDissolvenza = tela;
      dissolvenza = { inizio: performance.now() };
    } catch {
      dissolvenza = null;
    }
  }

  // «15 minuti»: la mappa si disegna una volta e poi si sposta come una fotografia (vedi foto.ts).
  /** La foto in uso, quella di prima (che sfuma) e la più larga fatta finora, che riempie i bordi. */
  let foto: Foto | null = null;
  let fotoPrima: Foto | null = null;
  let fotoLarga: Foto | null = null;
  /** Il passaggio da una foto all'altra: `inizio` è null finché la nuova non copre lo schermo. */
  let cambio: { inizio: number | null; durata: number; onda: boolean } | null = null;
  /** La foto dei quartieri che si sta ancora disegnando, mentre i blocchi salgono. */
  let lavoro: Generator<void, void> | null = null;
  /**
   * Chiusi i quartieri si vola tra immagini già pronte: la loro foto, la mappa vista da lontano e
   * quella di prima, nitida, dove si arriva.
   */
  let ritorno: { prima: Foto; dopo: Foto; lontano: Foto | null } | null = null;
  let cameraDisegnata: Camera = camera;
  let quindiciInFoto: AreaQuindici | null = null;
  let attesaFoto = 0;
  let ultimaCamera: Camera | null = null;

  function liberaFoto(): void {
    if (!foto && !quindiciInFoto) return;
    window.clearTimeout(attesaFoto);
    // Le tele grandi si svuotano: su telefono la memoria conta.
    for (const f of [foto, fotoPrima, fotoLarga]) if (f) f.tela.width = f.tela.height = 0;
    foto = fotoPrima = fotoLarga = null;
    lavoro = null;
    cambio = null;
    quindiciInFoto = null;
    ultimaCamera = null;
    disegnatore.quindici.spegni();
  }

  /** Lo schermo com'è adesso, come fotografia. */
  function schermata(): Foto {
    const tela = document.createElement('canvas');
    tela.width = canvas.width;
    tela.height = canvas.height;
    tela.getContext('2d')?.drawImage(canvas, 0, 0);
    return { tela, camera: cameraDisegnata, vista: { ...vista }, densita };
  }

  /** Porta avanti la foto in lavorazione per qualche millisecondo. */
  function avanza(ms: number): void {
    const fine = performance.now() + ms;
    while (lavoro && performance.now() < fine) {
      if (lavoro.next().done) {
        lavoro = null;
        disegnatore.quindici.inLavoro(false);
      }
    }
  }

  function scatta(stato: StatoDisegno, da: Camera, riusa: HTMLCanvasElement | null, giriMassimi = 12, aPezzi = false): Foto {
    lavoro = null;
    disegnatore.quindici.inLavoro(aPezzi);
    const v: Vista = { larghezza: Math.ceil(vista.larghezza * ABBONDANZA), altezza: Math.ceil(vista.altezza * ABBONDANZA), schermo: vista };
    const tela = riusa ?? document.createElement('canvas');
    tela.width = Math.round(v.larghezza * densita);
    tela.height = Math.round(v.altezza * densita);
    const c = tela.getContext('2d');
    // I dettagli delle case si preparano un poco per volta: qui servono tutti subito.
    if (c && aPezzi) lavoro = disegnatore.disegnaAPassi(c, { ...stato, camera: da, vista: v, quartiereSopra: -1, tempo: undefined });
    else if (c) {
      for (let giri = 0; giri < giriMassimi; giri++) {
        const quadro: StatoDisegno = { ...stato, camera: da, vista: v, quartiereSopra: -1, tempo: undefined };
        if (inPianta()) {
          disegnatore.disegnaPianta(c, quadro);
          break;
        }
        disegnatore.disegna(c, quadro);
        if (!disegnatore.incompleto) break;
      }
    }
    return { tela, camera: da, vista: v, densita };
  }

  // Sulla mappa di sempre la città ferma sta su tre tele (vedi «a strati» in disegno.ts), un poco
  // più grandi dello schermo. A ogni fotogramma si posano e in mezzo si disegna ciò che si muove:
  // così tutto resta vivo e fluido, anche mentre si trascina.
  interface Fermi {
    terra: Foto;
    sopra: Foto;
    cima: Foto;
    /** Senza acqua che scorre in vista, la città è già posata sulla terra: una tela in meno. */
    unite: boolean;
    /** Mancano ancora i dettagli di qualche edificio. */
    incompleti: boolean;
  }
  let fermi: Fermi | null = null;
  /** Che cosa mostrano le tele ferme: se è ancora uguale, chiusi i quartieri si riusano. */
  let firmaFermi = '';
  const firma = (): string =>
    JSON.stringify([versione, vista.larghezza, vista.altezza, densita, visibili, evidenziata, giro, percorso, puntoSopra, landmarkSopra]);
  /** La tela di chi si muove, grande come lo schermo. */
  let telaMobili: HTMLCanvasElement | null = null;
  let attesaVera = 0;
  /** Quanto costa in media un fotogramma di sole cose che si muovono, in millisecondi. */
  let costoMedio = 0;
  let ultimoAnimato = -Infinity;
  /** true se il prossimo fotogramma serve solo a far muovere le figure. */
  let soloAnimazione = false;

  function liberaFermi(): void {
    if (!fermi) return;
    for (const f of [fermi.terra, fermi.sopra, fermi.cima]) f.tela.width = f.tela.height = 0;
    firmaFermi = '';
    if (telaMobili) telaMobili.width = telaMobili.height = 0;
    fermi = null;
  }

  /**
   * Trascinando, le tele nuove si fanno un poco più avanti, dalla parte verso cui si va: così
   * bastano per quasi il doppio di strada. Da ferma, e zoomando, stanno centrate.
   */
  function centroTele(inMano: boolean): Camera {
    if (!inMano || camera.zoom !== cameraDisegnata.zoom) return camera;
    const a = metriInSchermo(cameraDisegnata.x, cameraDisegnata.y, 0, camera, vista);
    const dx = vista.larghezza / 2 - a.px;
    const dy = vista.altezza / 2 - a.py;
    const l = Math.hypot(dx, dy);
    if (l < 0.5) return camera;
    const quota = ((ABBONDANZA - 1) / 2) * 0.85;
    const d = spostamentoInMetri((dx / l) * vista.larghezza * quota, (dy / l) * vista.altezza * quota, camera.zoom);
    return { x: camera.x + d.x, y: camera.y + d.y, zoom: camera.zoom };
  }

  function telaPer(riusa: Foto | undefined, v: Vista, dove: Camera): Foto {
    const tela = riusa?.tela ?? document.createElement('canvas');
    const l = Math.round(v.larghezza * densita);
    const a = Math.round(v.altezza * densita);
    if (tela.width !== l) tela.width = l;
    if (tela.height !== a) tela.height = a;
    return { tela, camera: dove, vista: v, densita };
  }

  /** Prepara le tele che mancano o che non dicono più il vero. */
  function preparaFermi(stato: StatoDisegno, inMano: boolean): void {
    const v: Vista = { larghezza: Math.ceil(vista.larghezza * ABBONDANZA), altezza: Math.ceil(vista.altezza * ABBONDANZA), schermo: { ...vista } };
    const largo: StatoDisegno = { ...stato, vista: v, tempo: undefined };
    const misuraDiversa = !fermi || fermi.terra.densita !== densita || fermi.terra.vista.larghezza !== v.larghezza || fermi.terra.vista.altezza !== v.altezza;
    // In movimento basta che le tele coprano lo schermo; da ferme devono anche essere nitide.
    const scala = fermi ? camera.zoom / fermi.terra.camera.zoom : 0;
    const bastano = !!fermi && (inMano ? fotoBasta(fermi.terra, camera, vista, 1.7, 0.6) : Math.abs(scala - 1) < 1e-4 && fotoBasta(fermi.terra, camera, vista));
    if (!fermi || misuraDiversa || !bastano || (!inMano && fermiVecchi)) {
      const dove = centroTele(inMano);
      const quadro: StatoDisegno = { ...largo, camera: dove };
      const terra = telaPer(fermi?.terra, v, dove);
      const sopra = telaPer(fermi?.sopra, v, dove);
      const cima = telaPer(fermi?.cima, v, dove);
      const cT = terra.tela.getContext('2d');
      const cS = sopra.tela.getContext('2d');
      const cC = cima.tela.getContext('2d');
      if (!cT || !cS || !cC) return;
      // Le tele si rifanno di rado: conviene preparare subito molte case, invece di poche per volta.
      const bilancio = disegnatore.bilancio.millisecondi;
      disegnatore.bilancio.millisecondi = BILANCIO_TELE_MS;
      disegnatore.disegnaFermi(cT, cS, quadro);
      disegnatore.bilancio.millisecondi = bilancio;
      disegnatore.disegnaCima(cC, quadro);
      const unite = !disegnatore.scorre(quadro);
      if (unite) {
        cT.setTransform(1, 0, 0, 1, 0, 0);
        cT.globalAlpha = 1;
        cT.drawImage(sopra.tela, 0, 0);
      }
      fermi = { terra, sopra, cima, unite, incompleti: disegnatore.incompleto };
      // Se si è rifatto in movimento, da ferma si ricontrolla tutto.
      if (!inMano) fermiVecchi = false;
      cimaVecchia = false;
      return;
    }
    // Segnaposto e nomi si tengono dentro lo schermo: fermandosi si rifà la loro tela, che costa poco.
    if (!inMano && (cimaVecchia || fermi.cima.camera !== camera)) {
      const cima = telaPer(fermi.cima, v, camera);
      const c = cima.tela.getContext('2d');
      if (!c) return;
      disegnatore.disegnaCima(c, largo);
      fermi.cima = cima;
      cimaVecchia = false;
    }
  }

  /** Un fotogramma della mappa: le tele ferme e, tra una e l'altra, ciò che si muove. */
  function componi(stato: StatoDisegno, inMano: boolean): void {
    preparaFermi(stato, inMano);
    if (!fermi) return;
    firmaFermi = fermiVecchi || cimaVecchia ? '' : firma();
    disegnatore.azzeraMovimento();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = disegnatore.sfondo;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    posaFoto(ctx, fermi.terra, camera, vista, densita, 1);
    disegnatore.disegnaCorrente(ctx, stato);
    if (!fermi.unite) posaFoto(ctx, fermi.sopra, camera, vista, densita, 1);
    telaMobili ??= document.createElement('canvas');
    if (telaMobili.width !== canvas.width) telaMobili.width = canvas.width;
    if (telaMobili.height !== canvas.height) telaMobili.height = canvas.height;
    const m = telaMobili.getContext('2d');
    disegnatore.disegnaLucine(ctx, stato);
    const pezzo = m && disegnatore.disegnaMobili(m, stato);
    if (pezzo) {
      const l = pezzo.maxX - pezzo.minX;
      const a = pezzo.maxY - pezzo.minY;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(telaMobili, pezzo.minX, pezzo.minY, l, a, pezzo.minX, pezzo.minY, l, a);
    }
    disegnatore.disegnaOmbre(ctx, stato);
    posaFoto(ctx, fermi.cima, camera, vista, densita, 1);
  }

  /**
   * Chiudendo i quartieri si torna dove si era: se le tele di allora valgono ancora, il volo le
   * riusa invece di ridisegnare la città a ogni fotogramma.
   */
  function preparaRitorno(): void {
    ritorno = null;
    if (!volo || !fermi || !foto || canvas.width <= 1 || firmaFermi !== firma()) return;
    if (Math.abs(volo.a.zoom / fermi.terra.camera.zoom - 1) > 1e-4 || !fotoBasta(fermi.terra, volo.a, vista)) return;
    const prima = schermata();
    const { terra, sopra, cima, unite } = fermi;
    const tela = document.createElement('canvas');
    tela.width = terra.tela.width;
    tela.height = terra.tela.height;
    const c = tela.getContext('2d');
    if (!c) return;
    c.drawImage(terra.tela, 0, 0);
    if (!unite) c.drawImage(sopra.tela, 0, 0);
    c.drawImage(cima.tela, 0, 0);
    // I bordi sfumano, ma solo nella parte che alla fine resta fuori dallo schermo.
    c.globalCompositeOperation = 'destination-in';
    const orlo = (ABBONDANZA - 1) / 2 / ABBONDANZA;
    for (const [x, y] of [[tela.width, 0], [0, tela.height]]) {
      const g = c.createLinearGradient(0, 0, x, y);
      g.addColorStop(0, 'rgba(0, 0, 0, 0)');
      g.addColorStop(orlo, '#000');
      g.addColorStop(1 - orlo, '#000');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      c.fillStyle = g;
      c.fillRect(0, 0, tela.width, tela.height);
    }
    ritorno = { prima, dopo: { ...terra, tela }, lontano: null };
  }

  function liberaRitorno(): void {
    if (!ritorno) return;
    for (const f of [ritorno.prima, ritorno.dopo, ritorno.lontano]) if (f) f.tela.width = f.tela.height = 0;
    ritorno = null;
  }

  /** Il volo di ritorno: la foto dei quartieri si ingrandisce e svanisce nella mappa di sempre. */
  function mostraRitorno(stato: StatoDisegno, r: NonNullable<typeof ritorno>, v: Volo): void {
    // Quasi arrivati la mappa vera copre lo schermo: da lì in poi tutto torna a muoversi.
    if (fermi && firmaFermi === firma() && fotoBasta(fermi.terra, camera, vista, 1.7, 0.6)) {
      fermiVecchi = cimaVecchia = false;
      componi(stato, true);
      return;
    }
    if (!r.lontano) {
      const larga: Vista = { larghezza: vista.larghezza, altezza: vista.altezza, schermo: { ...vista } };
      const lontano = telaPer(undefined, larga, v.da);
      const c = lontano.tela.getContext('2d');
      if (c) disegnatore.disegnaSenzaNomi(c, { ...stato, camera: v.da, vista: larga, tempo: undefined });
      r.lontano = lontano;
    }
    const strada = Math.log(v.a.zoom / v.da.zoom);
    const t = strada ? Math.log(camera.zoom / v.da.zoom) / strada : 1;
    const p = Math.min(1, Math.max(0, t / 0.55));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = disegnatore.sfondo;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Sotto la mappa, che si fa nitida dal centro; sopra i quartieri, che svaniscono.
    posaFoto(ctx, r.lontano, camera, vista, densita, 1);
    posaFoto(ctx, r.dopo, camera, vista, densita, 1);
    posaFoto(ctx, r.prima, camera, vista, densita, 1 - p * p * (3 - 2 * p));
  }

  function mostraConFoto(stato: StatoDisegno): void {
    const q = disegnatore.quindici;
    const nuova = quindici !== quindiciInFoto;
    if (nuova || fotoVecchia || !foto) {
      window.clearTimeout(attesaFoto);
      const citta = !!quindici?.citta;
      const onda = citta && !inPianta() && !quindiciInFoto?.citta && stato.tempo !== undefined;
      if (nuova) {
        // Da che cosa si parte: la foto in uso, oppure la mappa com'era sullo schermo.
        // Tra 3D e 2D la foto di prima non si può spostare: vale lo schermo com'era.
        let prima = !lavoro && !!quindiciInFoto?.piatta === inPianta() ? foto : null;
        if (!prima && canvas.width > 1) prima = schermata();
        fotoPrima = prima;
        fotoLarga = null;
      } else {
        fotoPrima = fotoLarga = null;
      }
      // All'ingresso la foto si fa a pezzi, sotto i blocchi che salgono: si parte senza attese.
      foto = scatta(stato, volo ? volo.a : camera, null, 12, nuova && onda);
      const adesso = performance.now();
      // Il tempo speso per la foto non si toglie al volo.
      if (volo) volo.inizio = adesso;
      if (nuova && stato.tempo !== undefined) {
        q.via(onda, !citta && quindici?.partenza !== quindiciInFoto?.partenza);
        cambio = { inizio: onda ? adesso : null, durata: 300, onda };
        if (volo) camera = volo.da;
      } else cambio = null;
      quindiciInFoto = quindici;
      fotoVecchia = false;
      stato.camera = camera;
    }
    const f = foto;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = disegnatore.sfondo;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const raggio = q.raggioStrade(stato);
    let p = 1;
    if (cambio?.onda && (q.entra || lavoro)) {
      // I blocchi salgono uno dopo l'altro; case, alberi e Brenta arrivano con la foto, alla fine.
      p = 0;
      const via = Math.min(1, (performance.now() - (cambio.inizio ?? 0)) / 600);
      if (fotoPrima) posaFoto(ctx, fotoPrima, camera, vista, densita, 1);
      // Lo sfondo prende piano il colore che avrà nella foto, senza salti.
      ctx.setTransform(densita, 0, 0, densita, 0, 0);
      ctx.globalAlpha = via;
      ctx.fillStyle = disegnatore.sfondoQuartieri;
      ctx.fillRect(0, 0, vista.larghezza, vista.altezza);
      ctx.globalAlpha = 1;
      disegnatore.onda(ctx, stato);
      avanza(q.entra ? 5 : 12);
      richiedi();
    } else {
      if (cambio?.onda) cambio = { inizio: performance.now(), durata: 260, onda: false };
      if (cambio) {
        // Avvicinandosi la foto nuova all'inizio è più piccola dello schermo: si aspetta che lo copra,
        // se no se ne vedrebbe il bordo.
        if (cambio.inizio === null && (!volo || fotoBasta(f, camera, vista, Infinity, 0))) cambio.inizio = performance.now();
        const t = cambio.inizio === null ? 0 : Math.min(1, (performance.now() - cambio.inizio) / cambio.durata);
        p = t * t * (3 - 2 * t);
      }
      if (fotoLarga && fotoLarga !== f && !cambio) posaFoto(ctx, fotoLarga, camera, vista, densita, 1);
      if (raggio !== null && quindici?.partenza) {
        // Le strade si scoprono a cerchio, dalla partenza in fuori.
        if (fotoPrima) posaFoto(ctx, fotoPrima, camera, vista, densita, 1);
        const c = metriInSchermo(quindici.partenza.x, quindici.partenza.y, 0, camera, vista);
        ctx.save();
        ctx.setTransform(densita, 0, 0, densita, 0, 0);
        ctx.beginPath();
        const largo = raggio * camera.zoom * (inPianta() ? SCALA_PIANTA : 1);
        ctx.ellipse(c.px, c.py, largo, inPianta() ? largo : largo / 2, 0, 0, Math.PI * 2);
        ctx.clip();
        posaFoto(ctx, f, camera, vista, densita, 1);
        ctx.restore();
        posaFoto(ctx, f, camera, vista, densita, p * (raggio / 1500));
        richiedi();
      } else if (cambio && q.conBlocchi) {
        ctx.setTransform(densita, 0, 0, densita, 0, 0);
        ctx.fillStyle = disegnatore.sfondoQuartieri;
        ctx.fillRect(0, 0, vista.larghezza, vista.altezza);
        disegnatore.onda(ctx, stato);
        posaFoto(ctx, f, camera, vista, densita, p);
      } else {
        // La vecchia sta sopra e svanisce: dove non arriva si vede già la nuova.
        posaFoto(ctx, f, camera, vista, densita, 1);
        if (cambio && fotoPrima) posaFoto(ctx, fotoPrima, camera, vista, densita, 1 - p);
      }
      if (cambio) {
        if (p >= 1 && raggio === null) {
          cambio = null;
          q.conBlocchi = false;
          if (fotoPrima) fotoPrima.tela.width = fotoPrima.tela.height = 0;
          fotoPrima = null;
        } else richiedi();
      }
    }
    ctx.setTransform(densita, 0, 0, densita, 0, 0);
    q.comparsa = p;
    q.sopra(ctx, stato);
    if (q.inMoto) richiedi();
    cameraDisegnata = camera;
    // Ferma da un attimo e fuori dalla foto, o troppo ingrandita: se ne fa una nuova.
    const insieme = !!quindici?.citta && (quindici.citta.scelto ?? null) === null;
    const altroModo = insieme && q.veroA(camera.zoom) !== q.vero;
    if (!volo && !cambio && (altroModo || !fotoBasta(f, camera, vista))) {
      if (camera !== ultimaCamera) {
        window.clearTimeout(attesaFoto);
        attesaFoto = window.setTimeout(() => {
          if (!vivo || !foto || !quindici || volo || cambio) return;
          if (altroModo) {
            // Dal plastico alla città vera, o al contrario: il posto che si guarda resta fermo
            // mentre il terreno scende o sale, e una foto sfuma nell'altra.
            const salto = q.saltoIso(fuoco?.x ?? vista.larghezza / 2, fuoco?.y ?? vista.altezza / 2, camera, vista);
            const sposta = (c: Camera): Camera => {
              const i = metriInIso(c.x, c.y);
              return { ...isoInMetri(i.sx, i.sy + salto), zoom: c.zoom };
            };
            fotoPrima = { ...foto, camera: sposta(foto.camera) };
            fotoLarga = null;
            camera = sposta(camera);
            foto = scatta({ ...stato, quindici }, camera, null);
            cambio = { inizio: performance.now(), durata: stato.tempo === undefined ? 1 : 320, onda: false };
            quartiereSopra = -1;
            pianificaHash();
            richiedi();
            return;
          }
          if (!fotoLarga || foto.camera.zoom < fotoLarga.camera.zoom) fotoLarga = foto;
          const riusa = foto !== fotoLarga ? foto.tela : null;
          foto = scatta({ ...stato, quindici }, camera, riusa);
          richiedi();
        }, 140);
      }
    }
    ultimaCamera = camera;
  }

  function passo(ora: number): void {
    fotogramma = 0;
    if (!vivo) return;
    if (volo) {
      const t = Math.min(1, (ora - volo.inizio) / volo.durata);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      // Lo zoom si interpola in scala logaritmica: il movimento sembra uniforme.
      const zoom = Math.exp(
        Math.log(volo.da.zoom) + (Math.log(volo.a.zoom) - Math.log(volo.da.zoom)) * e,
      );
      const lungo = { x: volo.da.x + (volo.a.x - volo.da.x) * e, y: volo.da.y + (volo.a.y - volo.da.y) * e, zoom };
      // Tornando dai quartieri si parte da più lontano del solito: i limiti valgono all'arrivo.
      camera = ritorno && t < 1 ? lungo : limitaCamera(lungo, areaCamera(), zMin(), ZOOM_MASSIMO, vista);
      daDisegnare = true;
      // Il solo zoom, dei bottoni e dei tasti, si fa con la foto come quello a mano.
      const soloZoom = Math.abs(volo.da.x - volo.a.x) + Math.abs(volo.da.y - volo.a.y) < 1e-6;
      if (soloZoom) ultimaMossa = performance.now();
      if (t >= 1) {
        volo = null;
        pianificaHash();
      } else {
        fotogramma = requestAnimationFrame(passo);
      }
    }
    if (dissolvenza && volo) chiudiDissolvenza();
    if (dissolvenza) daDisegnare = true;
    const anima = animazioniPermesse();
    // Se si muovono solo le figure, il ritmo è regolare: 60 al secondo, o la metà se costa troppo.
    if (soloAnimazione && daDisegnare && !volo && !dissolvenza && !fermiVecchi && !cimaVecchia && camera === cameraDisegnata) {
      const ritmo = costoMedio > COSTO_FLUIDO_MS ? INTERVALLO_ANIMAZIONE_MS * 2 : INTERVALLO_ANIMAZIONE_MS;
      if (ora - ultimoAnimato < ritmo - 4) {
        fotogramma = requestAnimationFrame(passo);
        return;
      }
    }
    if (!daDisegnare) return;
    soloAnimazione = false;
    ultimoAnimato = ora;
    daDisegnare = false;
    disegnata = true;
    window.clearTimeout(sveglia);
    const stato: StatoDisegno = {
      camera,
      vista,
      densita,
      visibili,
      evidenziata,
      giro,
      percorso,
      quindici,
      quartiereSopra,
      puntoSopra,
      landmarkSopra,
      area,
      // Il tempo dell'orologio, non quello della pagina: chi apre il sito alla stessa ora vede
      // il treno nello stesso punto. Con meno movimento o la pagina nascosta, tutto sta fermo.
      tempo: anima ? Date.now() : undefined,
    };
    const conFoto = !!quindici && (!!quindici.citta || quindici.fasce.length > 0 || !!quindici.piatta);
    if (conFoto) {
      // Su schermo grande la mappa di prima si tiene da parte per quando si chiude; sui telefoni la
      // memoria è poca e ridisegnarla costa meno.
      if (vista.larghezza < 720) liberaFermi();
      fermiVecchi = true;
      mostraConFoto(stato);
    } else if (ritorno && volo) {
      mostraRitorno(stato, ritorno, volo);
      cameraDisegnata = camera;
    } else {
      liberaFoto();
      if (ritorno) {
        liberaRitorno();
        // Arrivati, le tele di prima vanno bene così come sono.
        if (fermi && firmaFermi === firma() && Math.abs(camera.zoom / fermi.cima.camera.zoom - 1) < 1e-4) {
          fermiVecchi = cimaVecchia = false;
          fermi.cima = { ...fermi.cima, camera };
        }
      }
      const inMano = !dissolvenza && performance.now() - ultimaMossa < FERMA_DOPO_MS;
      if (volo && !inMano) {
        // In volo la vista cambia tutta a ogni fotogramma: le tele non servirebbero.
        disegnatore.disegna(ctx, stato);
      } else {
        const via = performance.now();
        const prima = fermi?.terra;
        componi(stato, inMano);
        // Si misura solo un fotogramma senza tele da rifare.
        if (prima && prima === fermi?.terra) costoMedio += (Math.min(40, performance.now() - via) - costoMedio) * 0.1;
        window.clearTimeout(attesaVera);
        if (inMano) attesaVera = window.setTimeout(richiediMossa, FERMA_DOPO_MS + 20);
        // I dettagli degli edifici si preparano un poco per fotogramma: finché ne mancano, si ridisegna.
        else if (fermi?.incompleti) {
          // Prima si preparano tutti, poi le tele si rifanno una volta sola: rifarle a ogni passo
          // tiene ferma la pagina per secondi, soprattutto in Safari.
          const { vista: v, camera: c } = fermi.terra;
          if (disegnatore.preparaDettagli({ ...stato, camera: c, vista: v }, PREPARA_DETTAGLI_MS)) fermiVecchi = true;
          richiediMossa();
        }
        if (anima && disegnatore.animato && disegnatore.intervalloAnimazione <= 100) {
          soloAnimazione = !daDisegnare;
          richiediMossa();
        } else if (anima) {
          // Solo ombre di nuvole, oppure un treno in sosta o fuori vista: ci si risveglia quando serve.
          const tra = disegnatore.animato ? disegnatore.intervalloAnimazione : disegnatore.prossimoMovimento;
          if (Number.isFinite(tra)) sveglia = window.setTimeout(richiediMossa, Math.max(INTERVALLO_ANIMAZIONE_MS, tra));
        }
      }
      cameraDisegnata = camera;
    }
    if (dissolvenza && telaDissolvenza) {
      const t = (ora - dissolvenza.inizio) / DURATA_DISSOLVENZA;
      if (t >= 1 || telaDissolvenza.width !== canvas.width || telaDissolvenza.height !== canvas.height) {
        chiudiDissolvenza();
      } else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1 - Math.max(0, t);
        ctx.drawImage(telaDissolvenza, 0, 0);
        ctx.globalAlpha = 1;
        if (!fotogramma) fotogramma = requestAnimationFrame(passo);
      }
    }
  }

  // --- indirizzo --------------------------------------------------------------

  let timerHash = 0;

  function pianificaHash(): void {
    window.clearTimeout(timerHash);
    timerHash = window.setTimeout(scriviHash, ATTESA_HASH);
  }

  function scriviHash(): void {
    if (!vivo || volo || puntatori.size > 0) {
      if (vivo && (volo || puntatori.size > 0)) pianificaHash();
      return;
    }
    const attuale = window.location.hash;
    // Se l'hash è usato da un'altra parte del sito, non lo si tocca.
    if (!hashDellaMappa(attuale)) return;
    const resto = leggiHash(attuale)?.resto ?? '';
    const nuovo = formattaHash(camera, resto);
    if (nuovo === attuale) return;
    try {
      history.replaceState(history.state, '', nuovo);
    } catch {
      // In alcune cornici (per esempio un'anteprima isolata) non è permesso: pazienza.
    }
  }

  const alCambioHash = (): void => {
    // Si confronta con la camera, non con l'ultimo hash scritto: tornando indietro nella
    // cronologia l'indirizzo può essere quello di prima mentre la mappa è altrove.
    const attuale = window.location.hash;
    const letto = leggiHash(attuale);
    if (!letto || formattaHash(camera, letto.resto) === attuale) return;
    volo = null;
    imposta(letto.camera, false);
  };

  // --- che cosa c'è sotto il puntatore ----------------------------------------

  const sotto = (x: number, y: number, tolleranza: number): Colpito | null => {
    // Con il dito si concede una casella di tolleranza, con il mouse vale il punto esatto.
    const intorno = tolleranza > 5 ? 1 : 0;
    return trovaBersaglio(
      x,
      y,
      disegnatore.marcatori(visibili, camera, vista),
      disegnatore.spriteInVista(camera, vista),
      tolleranza,
      (indice, u, v) => illustrazioni.opaco(indice, u, v, intorno),
      (indice) => disegnatore.copertaDaEdifici(indice, x, y, camera, vista),
    );
  };

  const posizione = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const aggiornaSopra = (colpito: Colpito | null): void => {
    const p = colpito?.genere === 'punto' ? colpito.indice : -1;
    const l = colpito?.genere === 'landmark' ? colpito.indice : -1;
    if (p !== puntoSopra || l !== landmarkSopra) {
      puntoSopra = p;
      landmarkSopra = l;
      cimaVecchia = true;
      richiediMossa();
    }
    canvas.style.cursor = colpito ? 'pointer' : trascinando ? 'grabbing' : 'grab';
  };

  // --- puntatori: trascinare, pizzicare, cliccare -----------------------------

  const puntatori = new Map<number, { x: number; y: number }>();
  let trascinando = false;
  /** Gesto in corso: da dove è partito e se è ancora un possibile clic. */
  let gesto: { x: number; y: number; clic: boolean; tocco: boolean } | null = null;
  let pizzico: { distanza: number; cx: number; cy: number } | null = null;
  /** Ultimo clic caduto nel vuoto: serve a riconoscere il doppio clic e il doppio tocco. */
  let clicNelVuoto: { x: number; y: number; quando: number } | null = null;

  const misuraPizzico = (): { distanza: number; cx: number; cy: number } => {
    const [a, b] = [...puntatori.values()];
    return {
      distanza: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
    };
  };

  const giu = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = posizione(e);
    puntatori.set(e.pointerId, p);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Non tutti i puntatori si possono catturare.
    }
    volo = null;
    if (puntatori.size === 1) {
      gesto = { x: p.x, y: p.y, clic: true, tocco: e.pointerType !== 'mouse' };
      pizzico = null;
    } else {
      if (gesto) gesto.clic = false;
      pizzico = puntatori.size === 2 ? misuraPizzico() : null;
    }
  };

  const muovi = (e: PointerEvent): void => {
    const p = posizione(e);
    const prima = puntatori.get(e.pointerId);
    if (!prima) {
      // Nessun tasto premuto: si guarda solo che cosa c'è sotto il cursore.
      if (e.pointerType === 'mouse') {
        const citta = quindici?.citta;
        if (citta) {
          // Sui quartieri di «15 minuti»: quello sotto il cursore si alza e accende il cartellino.
          const servizio = disegnatore.quindici.serviziIn(p.x, p.y, 2) !== null;
          const g = servizio ? -1 : (disegnatore.quindici.esagonoIn(p.x, p.y, camera, vista)?.gruppo ?? -1);
          if (g !== quartiereSopra) {
            quartiereSopra = g;
            richiedi();
          }
          canvas.style.cursor = g >= 0 || servizio ? 'pointer' : 'grab';
        } else if (quindici) {
          canvas.style.cursor = disegnatore.quindici.serviziIn(p.x, p.y, 2) ? 'pointer' : 'grab';
        } else {
          if (quartiereSopra !== -1) quartiereSopra = -1;
          aggiornaSopra(sotto(p.x, p.y, 2));
        }
      }
      return;
    }
    puntatori.set(e.pointerId, p);
    if (puntatori.size === 1 && gesto) {
      if (gesto.clic) {
        const soglia = gesto.tocco ? SOGLIA_CLIC.tocco : SOGLIA_CLIC.mouse;
        if (Math.hypot(p.x - gesto.x, p.y - gesto.y) <= soglia) return;
        gesto.clic = false;
        trascinando = true;
        canvas.style.cursor = 'grabbing';
        if (puntoSopra !== -1 || landmarkSopra !== -1) {
          puntoSopra = -1;
          landmarkSopra = -1;
        }
      }
      const d = spostamentoInMetri(p.x - prima.x, p.y - prima.y, camera.zoom);
      imposta({ x: camera.x - d.x, y: camera.y - d.y, zoom: camera.zoom });
    } else if (puntatori.size === 2 && pizzico) {
      const ora = misuraPizzico();
      // Prima si sposta seguendo il centro delle dita, poi si scala attorno a esso.
      const d = spostamentoInMetri(ora.cx - pizzico.cx, ora.cy - pizzico.cy, camera.zoom);
      const spostata = { x: camera.x - d.x, y: camera.y - d.y, zoom: camera.zoom };
      const zoom = Math.min(
        ZOOM_MASSIMO,
        Math.max(zMin(), camera.zoom * (ora.distanza / pizzico.distanza)),
      );
      fuoco = { x: ora.cx, y: ora.cy };
      imposta(zoomAttorno(spostata, vista, ora.cx, ora.cy, zoom));
      pizzico = ora;
    }
  };

  const su = (e: PointerEvent): void => {
    if (!puntatori.has(e.pointerId)) return;
    const p = posizione(e);
    puntatori.delete(e.pointerId);
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Già rilasciato.
    }
    if (puntatori.size === 1) {
      // Finito il pizzico: il dito rimasto riprende a trascinare, senza diventare un clic.
      pizzico = null;
      return;
    }
    if (puntatori.size > 1) {
      pizzico = puntatori.size === 2 ? misuraPizzico() : null;
      return;
    }
    const eraClic = gesto?.clic === true && e.type === 'pointerup';
    const tocco = gesto?.tocco === true;
    gesto = null;
    pizzico = null;
    trascinando = false;
    if (eraClic) {
      // Sull'icona di un servizio si apre quel servizio; il resto della mappa sceglie un punto.
      const servizi = quindici ? disegnatore.quindici.serviziIn(p.x, p.y, tocco ? 12 : 3) : null;
      if (servizi) {
        clicNelVuoto = null;
        alClic({ servizi }, schermoInMetri(p.x, p.y, camera, vista));
        canvas.style.cursor = tocco ? 'grab' : 'pointer';
        return;
      }
      // Sui blocchi alti vale il quartiere che si vede, non il terreno che c'è dietro.
      const blocco = quindici?.citta && (quindici.citta.scelto ?? null) === null ? disegnatore.quindici.esagonoIn(p.x, p.y, camera, vista) : null;
      // Da vicino c'è la città vera: vale il punto toccato, non tutto il quartiere.
      const daVicino = !!blocco && disegnatore.quindici.daVicino(camera.zoom);
      const dove = blocco && !daVicino ? { x: blocco.x, y: blocco.y } : schermoInMetri(p.x, p.y, camera, vista);
      // Con «15 minuti» aperto i segnaposto dei luoghi non si vedono: non si possono premere.
      const colpito = quindici ? null : sotto(p.x, p.y, tocco ? 10 : 3);
      if (!colpito) {
        const adesso = performance.now();
        const prima = clicNelVuoto;
        if (
          prima &&
          adesso - prima.quando <= DOPPIO_CLIC.millisecondi &&
          Math.hypot(p.x - prima.x, p.y - prima.y) <= DOPPIO_CLIC.pixel
        ) {
          // Doppio clic o doppio tocco: ci si avvicina a quel punto, con un dito solo.
          clicNelVuoto = null;
          const zoom = Math.min(ZOOM_MASSIMO, camera.zoom * DOPPIO_CLIC.fattore);
          vola(zoomAttorno(camera, vista, p.x, p.y, zoom), DURATA_ZOOM);
        } else {
          clicNelVuoto = { x: p.x, y: p.y, quando: adesso };
          alClic(null, dove, daVicino);
        }
      } else if (colpito.genere === 'landmark') {
        alClic({ storia: scena.landmark[colpito.indice].dati.storia }, dove);
      } else {
        const punto = scena.punti[colpito.indice].dati;
        alClic(punto.storia !== undefined ? { storia: punto.storia } : { punto }, dove);
      }
    }
    if (e.pointerType === 'mouse' && !quindici) aggiornaSopra(sotto(p.x, p.y, 2));
    else canvas.style.cursor = 'grab';
    pianificaHash();
  };

  const esce = (): void => {
    if (puntatori.size > 0) return;
    // Fuori dalla mappa nessun quartiere resta alzato.
    if (quartiereSopra !== -1) {
      quartiereSopra = -1;
      richiedi();
    }
    aggiornaSopra(null);
  };

  // --- rotella ----------------------------------------------------------------

  const rotella = (e: WheelEvent): void => {
    e.preventDefault();
    volo = null;
    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 32;
    else if (e.deltaMode === 2) delta *= vista.altezza;
    // Con ctrl premuto è il pizzico del trackpad: passi piccoli, più sensibili.
    const forza = e.ctrlKey ? 0.012 : 0.0016;
    const fattore = Math.exp(-Math.max(-240, Math.min(240, delta)) * forza);
    const p = posizione(e);
    const zoom = Math.min(ZOOM_MASSIMO, Math.max(zMin(), camera.zoom * fattore));
    fuoco = p;
    imposta(zoomAttorno(camera, vista, p.x, p.y, zoom));
  };

  // --- tastiera ---------------------------------------------------------------

  const menoMovimento = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  // Tornando sulla pagina, o cambiando la preferenza sul movimento, le animazioni ripartono o
  // si fermano: quelle della mappa e quelle di pioggia e neve.
  const alCambioMovimento = (): void => {
    richiedi();
    aggiornaParticelle();
  };
  document.addEventListener('visibilitychange', alCambioMovimento);
  menoMovimento?.addEventListener?.('change', alCambioMovimento);

  function vola(a: Camera, durata = DURATA_VOLO): void {
    // Un volo nuovo durante il ritorno dai quartieri va altrove: quelle immagini non valgono più.
    liberaRitorno();
    const meta = limitaCamera(a, areaCamera(), zMin(), ZOOM_MASSIMO, vista);
    if (menoMovimento?.matches) {
      volo = null;
      imposta(meta);
      return;
    }
    volo = { da: camera, a: meta, inizio: performance.now(), durata };
    richiedi();
  }

  /** Zoom attorno al centro della vista; se è già in corso un volo, parte dalla sua meta. */
  const zooma = (fattore: number): void => {
    if (!(fattore > 0) || !Number.isFinite(fattore)) return;
    const da = volo ? volo.a : camera;
    const zoom = Math.min(ZOOM_MASSIMO, Math.max(zMin(), da.zoom * fattore));
    fuoco = null;
    vola(zoomAttorno(da, vista, vista.larghezza / 2, vista.altezza / 2, zoom), DURATA_ZOOM);
  };

  const inquadra: Mappa['inquadra'] = (punti, libera, zoomMassimo = ZOOM_MASSIMO, alto = 0) => {
    if (punti.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of punti) {
      for (const z of alto ? [0, alto] : [0]) {
        const q = metriInPiano(m.x, m.y, z);
        minX = Math.min(minX, q.sx);
        maxX = Math.max(maxX, q.sx);
        minY = Math.min(minY, q.sy);
        maxY = Math.max(maxY, q.sy);
      }
    }
    const a = libera ?? { sinistra: 0, alto: 0, destra: vista.larghezza, basso: vista.altezza };
    const margine = Math.min(56, (a.destra - a.sinistra) * 0.05, (a.basso - a.alto) * 0.09);
    const zoom = Math.min(
      zoomMassimo,
      Math.max(1, a.destra - a.sinistra - margine * 2) / Math.max(1, maxX - minX),
      Math.max(1, a.basso - a.alto - margine * 2) / Math.max(1, maxY - minY),
    );
    const dove = centroLibero(vista, libera);
    vola(cameraConPuntoSotto(pianoInMetri((minX + maxX) / 2, (minY + maxY) / 2), Math.max(zMin(), zoom), vista, dove.px, dove.py));
    ultimaInquadratura = { rifai: () => inquadra(punti, libera, zoomMassimo, alto), camera: volo ? volo.a : camera };
  };

  const tasto = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const passoPx = e.shiftKey ? 240 : 80;
    let dx = 0;
    let dy = 0;
    switch (e.key) {
      case 'ArrowLeft':
        dx = -passoPx;
        break;
      case 'ArrowRight':
        dx = passoPx;
        break;
      case 'ArrowUp':
        dy = -passoPx;
        break;
      case 'ArrowDown':
        dy = passoPx;
        break;
      case '+':
      case '=':
        e.preventDefault();
        zooma(PASSO_ZOOM);
        return;
      case '-':
      case '_':
        e.preventDefault();
        zooma(1 / PASSO_ZOOM);
        return;
      case 'Home':
        e.preventDefault();
        vola(cameraIniziale());
        return;
      default:
        return;
    }
    e.preventDefault();
    volo = null;
    const d = spostamentoInMetri(dx, dy, camera.zoom);
    imposta({ x: camera.x + d.x, y: camera.y + d.y, zoom: camera.zoom });
  };

  // --- avvio ------------------------------------------------------------------

  const bloccata = luceDiProva();
  if (bloccata) disegnatore.impostaLuce(bloccata);
  canvas.dataset.luce = disegnatore.luce;

  misura();
  const daHash = leggiHash(window.location.hash);
  camera = limitaCamera(daHash ? daHash.camera : cameraIniziale(), areaCamera(), zMin(), ZOOM_MASSIMO, vista);
  /** Finché il canvas non ha una misura vera, la vista iniziale va ricalcolata. */
  let inAttesaDiMisura = !daHash && (vista.larghezza <= 1 || vista.altezza <= 1);

  const alRidimensionamento = (): void => {
    if (!vivo) return;
    const cambiato = misura();
    if (inAttesaDiMisura && vista.larghezza > 1 && vista.altezza > 1) {
      inAttesaDiMisura = false;
      camera = limitaCamera(cameraIniziale(), areaCamera(), zMin(), ZOOM_MASSIMO, vista);
    } else {
      camera = limitaCamera(camera, areaCamera(), zMin(), ZOOM_MASSIMO, vista);
    }
    if (cambiato) {
      fotoVecchia = true;
      richiedi();
      // Cambiando misura la tela delle particelle si è svuotata: l'immagine ferma va rifatta.
      aggiornaParticelle();
    }
  };
  const osservatore =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(alRidimensionamento) : null;
  osservatore?.observe(canvas);
  window.addEventListener('resize', alRidimensionamento);

  // Quando i caratteri sono pronti le etichette vanno ridisegnate con quelli giusti.
  void document.fonts?.ready.then(() => {
    versione++;
    richiedi();
  });

  canvas.addEventListener('pointerdown', giu);
  canvas.addEventListener('pointermove', muovi);
  canvas.addEventListener('pointerup', su);
  canvas.addEventListener('pointercancel', su);
  canvas.addEventListener('pointerleave', esce);
  canvas.addEventListener('wheel', rotella, { passive: false });
  canvas.addEventListener('keydown', tasto);
  window.addEventListener('hashchange', alCambioHash);
  canvas.style.cursor = 'grab';
  richiedi();

  return {
    mostraStrato(id, visibile) {
      if (!(id in visibili) || visibili[id] === visibile) return;
      visibili[id] = visibile;
      puntoSopra = -1;
      richiedi();
    },
    vaiA(lonlat, zoom, libera) {
      const m = lonLatInMetri(lonlat);
      // Senza zoom indicato ci si avvicina almeno quanto basta per riconoscere il luogo.
      // (e per leggere i nomi dei segnaposto, che compaiono da ZOOM_NOMI in su).
      const arrivo = Math.min(ZOOM_MASSIMO, Math.max(zMin(), zoom ?? Math.max(camera.zoom, ZOOM_ARRIVO)));
      // Il luogo va al centro della parte libera della mappa: senza `libera`, il centro della vista.
      const dove = centroLibero(vista, libera);
      vola(cameraConPuntoSotto(m, arrivo, vista, dove.px, dove.py));
    },
    inquadra,
    zooma,
    evidenzia(storia) {
      if (storia === evidenziata) return;
      evidenziata = storia;
      richiedi();
    },
    mostraGiro(tappe, corrente = null) {
      if (!vivo) return;
      if (!tappe || tappe.length === 0) {
        if (giro === null) return;
        giro = null;
      } else {
        giro = { punti: tappe.map((t) => lonLatInMetri(t)), corrente };
      }
      richiedi();
    },
    mostraPercorso(linee, come = 'piedi') {
      if (!vivo || (!linee && !percorso)) return;
      percorso = linee ? { linee, come } : null;
      // Tolto il percorso si torna dentro i limiti di sempre, senza salti.
      if (!linee) vola(camera);
      richiedi();
    },
    mostraQuindici(area) {
      if (!vivo) return;
      const primaCitta = !!quindici?.citta;
      if (!quindici && area) cameraPrima = volo ? volo.a : camera;
      const cambiaPianta = !!area && !!quindici && !!area.piatta !== inPianta();
      const eraLi = (volo ? volo.a : camera);
      quindici = area;
      impostaPianta(!!area?.piatta);
      fotoVecchia = true;
      if (!area?.citta) quartiereSopra = -1;
      // Chiusa la vista dei quartieri, che sta molto lontana, si torna dove si era prima.
      const vuota = !area || (!area.citta && area.fasce.length === 0);
      if (primaCitta && vuota) {
        vola(cameraPrima ?? camera);
        preparaRitorno();
        if (ritorno) liberaFoto();
      }
      else if (cambiaPianta) {
        // Chi si è spostato o avvicinato resta dov'è; chi guardava il tutto lo rivede tutto.
        const u = ultimaInquadratura;
        const fermo = u && Math.abs(u.camera.zoom / eraLi.zoom - 1) < 0.05 && Math.hypot(u.camera.x - eraLi.x, u.camera.y - eraLi.y) * eraLi.zoom < 60;
        if (fermo) u.rifai();
        else if (volo) volo = null;
      }
      if (!area) ultimaInquadratura = null;
      richiedi();
    },
    scaldaQuindici(citta) {
      if (!vivo || quindici) return;
      void aPassi(disegnatore.scaldaQuindici(ctx, citta), 5).catch(() => undefined);
    },
    segnaServizi(indici) {
      if (!vivo) return;
      disegnatore.quindici.aperti = new Set(indici ?? []);
      richiedi();
    },
    tieniInVista(m, libera) {
      if (!vivo) return;
      const da = volo ? volo.a : camera;
      const a = libera ?? { sinistra: 0, alto: 0, destra: vista.larghezza, basso: vista.altezza };
      const q = metriInSchermo(m.x, m.y, 0, da, vista);
      const bordo = Math.min(48, (a.destra - a.sinistra) / 4, (a.basso - a.alto) / 4);
      const px = Math.min(a.destra - bordo, Math.max(a.sinistra + bordo, q.px));
      const py = Math.min(a.basso - bordo, Math.max(a.alto + bordo, q.py));
      if (Math.abs(px - q.px) < 1 && Math.abs(py - q.py) < 1) return;
      vola(cameraConPuntoSotto(m, da.zoom, vista, px, py), 420);
    },
    mostraAvvisi(punti) {
      if (!vivo) return;
      // I punti fissi come li ha preparati la scena (con il segnaposto della fontana spostato).
      const fissi = scena.punti.filter((p) => p.dati.tipo !== 'avviso').map((p) => p.dati);
      scena.punti = preparaPunti([...fissi, ...punti], scena.landmark);
      puntoSopra = -1;
      versione++;
      richiedi();
    },
    impostaLuce(luce) {
      if (!vivo || bloccata || luce === disegnatore.luce || !LUCI.includes(luce)) return;
      avviaDissolvenza();
      if (!disegnatore.impostaLuce(luce)) {
        chiudiDissolvenza();
        return;
      }
      versione++;
      fotoVecchia = true;
      canvas.dataset.luce = luce;
      // Pioggia e neve prendono i colori della nuova luce (l'immagine ferma va rifatta).
      aggiornaParticelle();
      richiedi();
    },
    impostaMeteo(stato) {
      // Con lo stesso meteo non si fa nulla: niente copia della mappa, niente dissolvenza interrotta.
      if (!vivo || stessoMeteo(stato, disegnatore.meteo)) return;
      avviaDissolvenza();
      if (!disegnatore.impostaMeteo(stato)) {
        chiudiDissolvenza();
        return;
      }
      versione++;
      fotoVecchia = true;
      statoMeteo = disegnatore.meteo;
      const codice = codiceMeteo(statoMeteo);
      if (codice) canvas.dataset.meteo = codice;
      else delete canvas.dataset.meteo;
      aggiornaParticelle();
      richiedi();
    },
    distruggi() {
      if (!vivo) return;
      vivo = false;
      chiudiDissolvenza();
      telaDissolvenza = null;
      window.clearTimeout(attesaFoto);
      window.clearTimeout(attesaVera);
      liberaFoto();
      liberaRitorno();
      liberaFermi();
      delete canvas.dataset.luce;
      delete canvas.dataset.meteo;
      if (fotogramma) cancelAnimationFrame(fotogramma);
      fotogramma = 0;
      if (fotogrammaMeteo) cancelAnimationFrame(fotogrammaMeteo);
      fotogrammaMeteo = 0;
      telaMeteo?.remove();
      telaMeteo = null;
      ctxMeteo = null;
      fiocco = null;
      statoMeteo = null;
      window.clearTimeout(timerHash);
      window.clearTimeout(sveglia);
      document.removeEventListener('visibilitychange', alCambioMovimento);
      menoMovimento?.removeEventListener?.('change', alCambioMovimento);
      osservatore?.disconnect();
      window.removeEventListener('resize', alRidimensionamento);
      window.removeEventListener('hashchange', alCambioHash);
      canvas.removeEventListener('pointerdown', giu);
      canvas.removeEventListener('pointermove', muovi);
      canvas.removeEventListener('pointerup', su);
      canvas.removeEventListener('pointercancel', su);
      canvas.removeEventListener('pointerleave', esce);
      canvas.removeEventListener('wheel', rotella);
      canvas.removeEventListener('keydown', tasto);
      canvas.style.touchAction = azionePrecedente;
      canvas.style.cursor = '';
      puntatori.clear();
      illustrazioni.distruggi();
      tasselli?.distruggi();
    },
  };
}
