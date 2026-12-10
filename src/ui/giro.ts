// Il giro «Scopri Bassano»: l'elenco ordinato delle tappe, i testi che dipendono dal loro
// numero e l'indirizzo che lo avvia. Funzioni pure, senza DOM: le schermate stanno in
// giroSchede.ts, lo stato del giro in index.ts.

import { leggiHash } from '../map/indirizzo';
import type { LonLat, Storia } from '../types';

export const NOME_GIRO = 'Scopri Bassano';

/**
 * Le tappe, in ordine di cammino: ogni voce è l'id di un racconto in content/luoghi/.
 * Si parte dal Ponte Vecchio, si sale al castello, si attraversa il centro fino alle mura e al
 * Tempio Ossario e si torna a Palazzo Sturm, vicino al ponte. Tra gli ordini che partono dal
 * ponte e finiscono a Palazzo Sturm è il più corto in linea d'aria, e non torna sui suoi passi.
 */
export const TAPPE_GIRO: readonly string[] = [
  'ponte-vecchio',
  'nardini-basso',
  'museo-grappa-poli',
  'castello-ezzelini',
  'viale-dei-martiri',
  'torre-civica-piazze',
  'museo-civico',
  'mura-porte',
  'tempio-ossario',
  'palazzo-sturm',
];

/** Una tappa: il racconto e il punto della città dove la mappa deve andare. */
export interface TappaGiro {
  storia: Storia;
  dove: LonLat;
}

/** Un disegno sulla mappa legato a un racconto: del luogo simbolo qui servono solo queste voci. */
export interface DisegnoDelLuogo {
  storia?: string;
  lat: number;
  lon: number;
}

/**
 * Le tappe che si possono davvero mostrare, nell'ordine di `ids`. Una tappa senza racconto o
 * senza coordinate si salta, e così una ripetuta: i numeri («Tappa 3 di 9») seguono quelle che
 * restano.
 *
 * La mappa va sul disegno del luogo, quando il racconto ne ha uno tra `disegni`: è lì che si
 * accende l'alone, e le coordinate del racconto possono stare un po' più in là (il racconto
 * della Torre Civica ha il suo punto tra le due piazze). Senza disegno valgono le coordinate
 * del racconto.
 */
export function tappeDelGiro(
  storie: readonly Storia[],
  ids: readonly string[] = TAPPE_GIRO,
  disegni: readonly DisegnoDelLuogo[] = [],
): TappaGiro[] {
  const tappe: TappaGiro[] = [];
  const viste = new Set<string>();
  for (const id of ids) {
    if (viste.has(id)) continue;
    viste.add(id);
    const storia = storie.find((s) => s.id === id);
    if (!storia) continue;
    const { lat, lon } = storia;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const disegno = disegni.find((d) => d.storia === id && Number.isFinite(d.lat) && Number.isFinite(d.lon));
    tappe.push({ storia, dove: disegno ? { lon: disegno.lon, lat: disegno.lat } : { lon, lat } });
  }
  return tappe;
}

/** L'indice se è quello di una tappa che esiste, altrimenti null. */
export function tappaValida(indice: unknown, quante: number): number | null {
  return typeof indice === 'number' && Number.isInteger(indice) && indice >= 0 && indice < quante ? indice : null;
}

/** La tappa prima di questa, o null se è la prima. */
export function tappaPrima(indice: number): number | null {
  return indice > 0 ? indice - 1 : null;
}

/** La tappa dopo questa, o null se è l'ultima. */
export function tappaDopo(indice: number, quante: number): number | null {
  return indice + 1 < quante ? indice + 1 : null;
}

/** «Tappa 3 di 10»: l'indice parte da zero, chi legge conta da uno. */
export function etichettaTappa(indice: number, quante: number): string {
  return `Tappa ${indice + 1} di ${quante}`;
}

const IN_LETTERE = [
  'zero',
  'uno',
  'due',
  'tre',
  'quattro',
  'cinque',
  'sei',
  'sette',
  'otto',
  'nove',
  'dieci',
  'undici',
  'dodici',
  'tredici',
  'quattordici',
  'quindici',
  'sedici',
  'diciassette',
  'diciotto',
  'diciannove',
  'venti',
];

/** I numeri fino a venti in lettere, come si scrivono in un testo; gli altri in cifre. */
export function numeroInLettere(n: number): string {
  return Number.isInteger(n) && n >= 0 && n < IN_LETTERE.length ? IN_LETTERE[n] : String(n);
}

/** «una tappa», «dieci tappe». */
export function quanteTappe(quante: number): string {
  return quante === 1 ? 'una tappa' : `${numeroInLettere(quante)} tappe`;
}

/** La riga sotto il nome del giro, nell'elenco «Luoghi» e nella schermata iniziale. */
export function sottoGiro(quante: number): string {
  return `Un giro a piedi in ${quanteTappe(quante)}, per chi viene da fuori.`;
}

/** Le due frasi della schermata iniziale. */
export function testiInizioGiro(quante: number): string[] {
  return [sottoGiro(quante), "A ogni tappa la mappa si sposta sul luogo e trovi l'inizio del suo racconto."];
}

/** La frase della schermata finale. `altri`: se fuori dal giro restano racconti da leggere. */
export function testoFineGiro(quante: number, altri: boolean): string {
  const tappe = quante === 1 ? 'Il giro aveva una tappa sola' : `Queste erano le ${numeroInLettere(quante)} tappe`;
  return altri ? `${tappe}: gli altri racconti sono nell'elenco «Luoghi».` : `${tappe}.`;
}

// --- indirizzo ---------------------------------------------------------------------

/** La parola che nell'indirizzo avvia il giro: «#giro», oppure «#@x,y,zoom/giro» dopo la posizione. */
export const PAROLA_GIRO = 'giro';

/** Divide l'hash in posizione della mappa (se c'è, com'è scritta) e quello che la segue. */
function dividi(hash: string): { posizione: string; resto: string } {
  const pulito = hash.trim();
  const letto = leggiHash(pulito);
  if (letto) return { posizione: pulito.slice(0, pulito.length - letto.resto.length), resto: letto.resto };
  return { posizione: '', resto: pulito.replace(/^#/, '') };
}

/** true se l'hash chiede il giro: da solo («#giro») o dopo la posizione della mappa («#@x,y,zoom/giro»). */
export function chiedeIlGiro(hash: string): boolean {
  const { posizione, resto } = dividi(hash);
  // Dopo la posizione la parola vuole la barra davanti; da sola la barra è facoltativa.
  if (posizione !== '' && !resto.startsWith('/')) return false;
  return resto.replace(/^\//, '').replace(/\/$/, '').toLowerCase() === PAROLA_GIRO;
}

/**
 * L'hash senza la richiesta del giro: resta la posizione della mappa, se c'era («#@x,y,zoom»),
 * altrimenti niente. Un hash che non chiede il giro torna com'è.
 */
export function togliGiro(hash: string): string {
  return chiedeIlGiro(hash) ? dividi(hash).posizione : hash;
}

/** Quello che serve della finestra del browser: nei test basta un oggetto finto. */
export interface PaginaGiro {
  location: { hash: string; pathname: string; search: string };
  history: { state: unknown; replaceState(stato: unknown, titolo: string, indirizzo: string): void };
  addEventListener(tipo: 'hashchange', ascolto: () => void): void;
  removeEventListener(tipo: 'hashchange', ascolto: () => void): void;
}

/**
 * Collega l'indirizzo al giro. Se l'indirizzo lo chiede, subito o più tardi (un link, una
 * scritta nella barra), chiama `apri` e toglie la richiesta dall'indirizzo: così l'hash torna
 * alla mappa, che ci scrive la posizione. Restituisce la funzione che scollega.
 */
export function collegaIndirizzoGiro(pagina: PaginaGiro, apri: () => void): () => void {
  const guarda = (): void => {
    const hash = pagina.location.hash;
    if (!chiedeIlGiro(hash)) return;
    apri();
    try {
      pagina.history.replaceState(
        pagina.history.state,
        '',
        pagina.location.pathname + pagina.location.search + togliGiro(hash),
      );
    } catch {
      // In alcune cornici (per esempio un'anteprima isolata) non è permesso: l'indirizzo resta com'è.
    }
  };
  pagina.addEventListener('hashchange', guarda);
  guarda();
  return () => pagina.removeEventListener('hashchange', guarda);
}
