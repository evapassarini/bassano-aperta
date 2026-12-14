// Regole del gioco «Quanto sei bassanese?»: funzioni pure, senza pagina e senza GPS vero.
// I dati (luoghi, punti del timbro, oggetti, livelli) stanno in content/gioco.json.

export interface PuntoTimbro {
  lat: number;
  lon: number;
  /** Raggio del cerchio in metri: dentro il cerchio il timbro vale. */
  raggio: number;
}

export interface LuogoGioco {
  id: string;
  nome: string;
  /** 'racconto': ha un racconto e si vede sulla mappa. 'nascosto': c'è solo l'indizio. */
  tipo: 'racconto' | 'nascosto';
  /** Luogo della memoria: dà il timbro e nessun premio. */
  memoria: boolean;
  punti: PuntoTimbro[];
  /** Gli oggetti che il luogo regala con il timbro (id in `oggetti`). */
  oggetti: string[];
  difficolta?: number;
  indizio?: string;
  cosa?: string;
  avviso?: string;
  fonti?: string[];
}

export interface OggettoGioco {
  id: string;
  nome: string;
  testo: string;
  /** 0 il più comune, 5 il più raro. */
  rarita: number;
}

export interface LivelloGioco {
  id: string;
  nome: string;
  /** Timbri che servono in tutto. */
  timbri: number;
  /** Di questi, quanti almeno in luoghi nascosti. */
  nascosti: number;
  /** L'oggetto che si riceve arrivando al livello. */
  oggetto?: string;
}

export interface DatiGioco {
  livelli: LivelloGioco[];
  oggetti: OggettoGioco[];
  luoghi: LuogoGioco[];
}

/** Una lettura del GPS: posizione e precisione dichiarata, in metri. */
export interface Lettura {
  lat: number;
  lon: number;
  precisione: number;
}

/** Oltre questa precisione la lettura non si usa. */
export const PRECISIONE_MASSIMA = 35;
/** Una lettura «buona» basta da sola per decidere. */
export const PRECISIONE_BUONA = 20;
/** Il margine per l'errore del GPS non supera mai questi metri. */
export const MARGINE_MASSIMO = 20;
/** Per quanto si ascolta il GPS prima di decidere, in millisecondi. */
export const ASCOLTO_MASSIMO = 12000;
/** Prima di questo tempo non si risponde «sei lontano». */
export const ASCOLTO_MINIMO = 4000;
/** L'oggetto che vale ogni timbro (tranne nei luoghi della memoria). */
export const OGGETTO_DEL_TIMBRO = 'mezzo-e-mezzo';

const RAGGIO_TERRA = 6371008.8;
const rad = (g: number): number => (g * Math.PI) / 180;

/** Distanza in metri fra due punti, con la formula dell'emisenoverso. */
export function distanzaMetri(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAGGIO_TERRA * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Lo scarto di un luogo rispetto a una posizione: la distanza dal suo punto più vicino meno il
 * raggio di quel punto. Zero o meno: la posizione è dentro un cerchio del luogo.
 */
export function scarto(luogo: LuogoGioco, lat: number, lon: number): number {
  let minimo = Infinity;
  for (const p of luogo.punti) minimo = Math.min(minimo, distanzaMetri(lat, lon, p.lat, p.lon) - p.raggio);
  return minimo;
}

export type Esito =
  | { esito: 'si' }
  /** Lontano: `mancano` sono i metri che separano dal cerchio, arrotondati per eccesso. */
  | { esito: 'lontano'; mancano: number }
  /** La lettura è troppo imprecisa per decidere. */
  | { esito: 'impreciso' };

/**
 * Giudica una lettura per il luogo richiesto. Dentro il cerchio vale sempre. Fuori dal cerchio
 * vale solo entro il margine (la precisione della lettura, mai più di MARGINE_MASSIMO) e solo
 * se nessun altro luogo è più vicino: così due luoghi attaccati non si rubano il timbro.
 */
export function giudica(luoghi: readonly LuogoGioco[], id: string, lettura: Lettura): Esito {
  const luogo = luoghi.find((l) => l.id === id);
  if (!luogo) return { esito: 'impreciso' };
  if (!(lettura.precisione >= 0) || lettura.precisione > PRECISIONE_MASSIMA) return { esito: 'impreciso' };
  const mio = scarto(luogo, lettura.lat, lettura.lon);
  if (mio <= 0) return { esito: 'si' };
  const margine = Math.min(lettura.precisione, MARGINE_MASSIMO);
  if (mio <= margine) {
    const piuVicino = luoghi.every((l) => l.id === id || scarto(l, lettura.lat, lettura.lon) >= mio);
    if (piuVicino) return { esito: 'si' };
  }
  return { esito: 'lontano', mancano: Math.ceil(mio) };
}

/** Fra più letture la migliore è la più precisa; a parità, l'ultima arrivata. */
export function migliore(letture: readonly Lettura[]): Lettura | null {
  let scelta: Lettura | null = null;
  for (const l of letture) {
    if (!(l.precisione >= 0) || l.precisione > PRECISIONE_MASSIMA) continue;
    if (!scelta || l.precisione <= scelta.precisione) scelta = l;
  }
  return scelta;
}

/**
 * Cosa fare mentre si ascolta il GPS. `passati` sono i millisecondi dall'inizio dell'ascolto.
 * Risponde subito «sì» con una lettura buona; «lontano» solo dopo ASCOLTO_MINIMO; a tempo
 * scaduto decide sulla lettura migliore. null: continuare ad ascoltare.
 */
export function decidi(luoghi: readonly LuogoGioco[], id: string, letture: readonly Lettura[], passati: number): Esito | null {
  const ultima = letture[letture.length - 1];
  if (ultima && ultima.precisione <= PRECISIONE_BUONA) {
    const esito = giudica(luoghi, id, ultima);
    if (esito.esito === 'si') return esito;
    if (esito.esito === 'lontano' && passati >= ASCOLTO_MINIMO) return esito;
  }
  if (passati < ASCOLTO_MASSIMO) return null;
  const scelta = migliore(letture);
  return scelta ? giudica(luoghi, id, scelta) : { esito: 'impreciso' };
}

// ---------------------------------------------------------------------------
// Timbri, livelli, oggetti
// ---------------------------------------------------------------------------

/** I timbri presi: per ogni luogo, il giorno (AAAA-MM-GG). */
export type Timbri = Record<string, string>;

/** Solo i timbri di luoghi che esistono ancora nei dati. */
export function timbriValidi(dati: DatiGioco, timbri: Timbri): string[] {
  return dati.luoghi.filter((l) => typeof timbri[l.id] === 'string').map((l) => l.id);
}

export interface Conteggio {
  timbri: number;
  nascosti: number;
  totale: number;
  totaleNascosti: number;
}

export function conta(dati: DatiGioco, timbri: Timbri): Conteggio {
  const presi = new Set(timbriValidi(dati, timbri));
  const nascosti = dati.luoghi.filter((l) => l.tipo === 'nascosto');
  return {
    timbri: presi.size,
    nascosti: nascosti.filter((l) => presi.has(l.id)).length,
    totale: dati.luoghi.length,
    totaleNascosti: nascosti.length,
  };
}

const raggiunto = (livello: LivelloGioco, c: Conteggio): boolean => c.timbri >= livello.timbri && c.nascosti >= livello.nascosti;

/** Il livello più alto raggiunto. I livelli nei dati sono in ordine, dal primo all'ultimo. */
export function livello(dati: DatiGioco, timbri: Timbri): LivelloGioco {
  const c = conta(dati, timbri);
  let scelto = dati.livelli[0];
  for (const l of dati.livelli) {
    if (!raggiunto(l, c)) break;
    scelto = l;
  }
  return scelto;
}

/** Il livello che viene dopo e cosa manca per arrivarci. null: sei già all'ultimo. */
export function prossimoLivello(dati: DatiGioco, timbri: Timbri): { livello: LivelloGioco; timbri: number; nascosti: number } | null {
  const c = conta(dati, timbri);
  const attuale = livello(dati, timbri);
  const dopo = dati.livelli[dati.livelli.indexOf(attuale) + 1];
  if (!dopo) return null;
  return { livello: dopo, timbri: Math.max(0, dopo.timbri - c.timbri), nascosti: Math.max(0, dopo.nascosti - c.nascosti) };
}

/**
 * Gli oggetti raccolti, con quanti se ne hanno. Ogni timbro fuori dai luoghi della memoria
 * vale un «mezzo e mezzo» più gli oggetti del luogo; i livelli raggiunti danno il loro.
 * I luoghi della memoria non danno oggetti, qualunque cosa dicano i dati.
 */
export function oggettiRaccolti(dati: DatiGioco, timbri: Timbri): { oggetto: OggettoGioco; quanti: number }[] {
  const presi = new Set(timbriValidi(dati, timbri));
  const quanti = new Map<string, number>();
  const aggiungi = (id: string): void => void quanti.set(id, (quanti.get(id) ?? 0) + 1);
  for (const l of dati.luoghi) {
    if (!presi.has(l.id) || l.memoria) continue;
    aggiungi(OGGETTO_DEL_TIMBRO);
    l.oggetti.forEach(aggiungi);
  }
  const c = conta(dati, timbri);
  for (const l of dati.livelli) {
    if (!raggiunto(l, c)) break;
    if (l.oggetto) aggiungi(l.oggetto);
  }
  return dati.oggetti.filter((o) => quanti.has(o.id)).map((o) => ({ oggetto: o, quanti: quanti.get(o.id) ?? 0 }));
}

// ---------------------------------------------------------------------------
// Memoria sul telefono
// ---------------------------------------------------------------------------

/** La chiave in localStorage. I timbri restano sul telefono e valgono per questo indirizzo. */
export const CHIAVE_TIMBRI = 'ba:gioco:timbri:1';

export function leggiTimbri(testo: string | null): Timbri {
  if (!testo) return {};
  try {
    const dati: unknown = JSON.parse(testo);
    if (!dati || typeof dati !== 'object' || Array.isArray(dati)) return {};
    const timbri: Timbri = {};
    for (const [id, giorno] of Object.entries(dati)) {
      if (typeof giorno === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(giorno)) timbri[id] = giorno;
    }
    return timbri;
  } catch {
    return {};
  }
}

export function scriviTimbri(timbri: Timbri): string {
  return JSON.stringify(timbri);
}

/** Aggiunge un timbro senza toccare la data di uno già preso. */
export function timbra(timbri: Timbri, id: string, giorno: string): Timbri {
  return timbri[id] ? timbri : { ...timbri, [id]: giorno };
}

/** Dove si ricorda che gli avvisi di vicinanza sono accesi: 'si' oppure 'no'. */
export const CHIAVE_AVVISI = 'ba:gioco:avvisi:1';

/**
 * Il luogo non ancora timbrato in cui ci si trova, con la stessa regola del timbro. Vale solo
 * una lettura buona: l'avviso non deve comparire per sbaglio.
 */
export function luogoVicino(luoghi: readonly LuogoGioco[], timbri: Timbri, lettura: Lettura): LuogoGioco | null {
  if (!(lettura.precisione >= 0) || lettura.precisione > PRECISIONE_BUONA) return null;
  for (const l of luoghi) {
    if (timbri[l.id]) continue;
    if (giudica(luoghi, l.id, lettura).esito === 'si') return l;
  }
  return null;
}
