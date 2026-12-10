// Meteo vivo: interpreta le due fonti e le mette insieme. Funzioni pure, con test.
//
// 1. ARPAV, stazione "Bassano del Grappa" (codseqst 300000152, circa 2 km dal centro).
//    Forma reale della risposta (verificata il 10 dicembre 2026), la stessa della Brenta:
//      { success: true,
//        data: [ { codice: 232, nome_stazione: "Bassano del Grappa",
//                  nome_sensore: "Temperatura aria a 2m", dataora: "2026-12-10T09:50:00",
//                  valore: "4.1", unitnm: "°C", tipo: "TARIA2M",
//                  aggiornamento: "2026-12-10T10:04:38", precisionefalda: null }, ... ],
//        meta: { total: 2429, filters: [["codseqst"]] } }
//    Sensori (tipo, unità, passo): TARIA2M °C ogni 10 minuti; PREC mm ogni 5 minuti (la pioggia
//    caduta in quei 5 minuti, non un totale che cresce); UMID2M %; VVENTO10M m/s; DVENTO10M
//    gradi, da dove viene il vento; RADSOL MJ/m2. Circa 2,4 giorni di righe. Il 10/12/2026 le
//    righe PREC erano tutte 0.0: che siano passi e non un totale va ricontrollato con la pioggia.
//    Le date non hanno fuso orario. Come in brenta.ts (etaInOre) si assume l'ora solare italiana,
//    UTC+1: il 10/12/2026 alle 09:13 UTC l'ultima riga era delle "09:50" e l'aggiornamento delle
//    "10:04", cioè circa 15-25 minuti di ritardo; la radiazione solare restava a zero fino alle
//    "07:40", poco dopo l'alba in ora solare.
//    Con l'ora legale l'età calcolata può sbagliare di un'ora.
//
// 2. Open-Meteo, modello ICON-D2 (griglia di 2 km, dati ogni 15 minuti). Forma reale
//    (verificata il 10 dicembre 2026, tutti i campi presenti e non nulli con icon_d2):
//      { latitude: 45.766724, longitude: 11.727959, utc_offset_seconds: 3600,
//        timezone: "Europe/Rome", current_units: { precipitation: "mm", snowfall: "cm", ... },
//        current: { time: "2026-12-10T10:00", interval: 900, temperature_2m: 4.7,
//                   relative_humidity_2m: 65, weather_code: 1, precipitation: 0.00,
//                   snowfall: 0.00, cloud_cover: 31, wind_speed_10m: 1.12,
//                   wind_direction_10m: 350 } }
//    `time` è l'ora locale senza fuso: il fuso si ricava da `utc_offset_seconds`.
//    `precipitation` (mm) e `snowfall` (cm) sono la somma sull'intervallo `interval` (secondi).
//    La visibilità non si usa: con icon_d2 arriva da un altro modello e il 10/12/2026 era sbagliata.
//    Licenza CC BY 4.0; l'API gratuita vale solo per uso non commerciale.

import type { Cielo, Intensita, LetturaMeteo, Precipitazione, StatoMeteo } from '../types';
import { millisDi } from './brenta';

// ---------------------------------------------------------------------------
// ARPAV
// ---------------------------------------------------------------------------

export interface LetturaArpavMeteo {
  /** °C, o null se manca. */
  temperatura: number | null;
  /** mm caduti nei 15 minuti fino all'ultimo passo pubblicato (tre passi da 5 minuti), o null se manca. */
  precipitazione15Min: number | null;
  /** Ora dell'ultimo passo di pioggia pubblicato, come la scrive ARPAV; null se manca. */
  quandoPrecipitazione: string | null;
  /** Umidità relativa in %, o null se manca. */
  umidita: number | null;
  ventoMs: number | null;
  /** Gradi, da dove viene il vento. */
  ventoDa: number | null;
  /** Data e ora della riga più recente di temperatura o pioggia, come le scrive ARPAV. */
  quando: string;
}

const TIPO_TEMPERATURA = 'TARIA2M';
const TIPO_PIOGGIA = 'PREC';
const TIPO_UMIDITA = 'UMID2M';
const TIPO_VENTO = 'VVENTO10M';
const TIPO_DIREZIONE = 'DVENTO10M';

/** ARPAV scrive l'ora senza fuso: si assume UTC+1, come etaInOre in brenta.ts. */
const SCARTO_ORA_ARPAV_MS = 3600_000;
/** Oltre questo ritardo una misura ARPAV non descrive più il tempo di adesso. */
export const ETA_MASSIMA_ARPAV_MS = 90 * 60 * 1000;
/** La pioggia si somma su questa finestra, contata dall'ultimo passo pubblicato. */
const FINESTRA_PIOGGIA_MS = 15 * 60 * 1000;

function comeNumero(valore: unknown): number | null {
  if (typeof valore === 'number') return Number.isFinite(valore) ? valore : null;
  if (typeof valore !== 'string' || valore.trim() === '') return null;
  const n = Number(valore.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

interface Riga {
  quando: string;
  ms: number;
  valore: number;
}

/** Righe valide di un sensore, dalla più vecchia alla più recente. */
function righeDi(dati: unknown[], tipo: string): Riga[] {
  const righe: Riga[] = [];
  for (const grezza of dati) {
    if (typeof grezza !== 'object' || grezza === null) continue;
    const r = grezza as Record<string, unknown>;
    if (r.tipo !== tipo || typeof r.dataora !== 'string') continue;
    const valore = comeNumero(r.valore);
    const ms = millisDi(r.dataora);
    if (valore === null || Number.isNaN(ms)) continue;
    righe.push({ quando: r.dataora, ms, valore });
  }
  righe.sort((a, b) => a.ms - b.ms);
  return righe;
}

/** Arrotonda a un decimale: 0,2 + 0,2 + 0,2 deve fare 0,6. */
function unDecimale(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Trasforma la risposta ARPAV della stazione di Bassano in una lettura. Ogni valore che manca
 * (o che è più vecchio di 90 minuti) diventa null. Restituisce null se la riga più recente di
 * temperatura e di pioggia è più vecchia di 90 minuti rispetto ad `adesso`, o se non c'è.
 * Lancia un errore se la risposta non ha la forma attesa.
 */
export function interpretaArpavMeteo(risposta: unknown, adesso: Date): LetturaArpavMeteo | null {
  if (typeof risposta !== 'object' || risposta === null) {
    throw new Error('Risposta ARPAV non valida');
  }
  const r = risposta as { success?: unknown; data?: unknown };
  if (r.success === false || !Array.isArray(r.data)) {
    throw new Error('Risposta ARPAV senza dati');
  }
  const dati = r.data;
  const msAdesso = adesso.getTime();
  /** L'ultima riga del sensore, se non è troppo vecchia. */
  const ultimaFresca = (righe: Riga[]): Riga | null => {
    const ultima = righe.at(-1);
    if (!ultima) return null;
    return msAdesso - (ultima.ms - SCARTO_ORA_ARPAV_MS) <= ETA_MASSIMA_ARPAV_MS ? ultima : null;
  };

  const temperatura = ultimaFresca(righeDi(dati, TIPO_TEMPERATURA));
  const piogge = righeDi(dati, TIPO_PIOGGIA);
  const ultimaPioggia = ultimaFresca(piogge);
  if (!temperatura && !ultimaPioggia) return null;

  let precipitazione15Min: number | null = null;
  if (ultimaPioggia) {
    const inizio = ultimaPioggia.ms - FINESTRA_PIOGGIA_MS;
    const somma = piogge.filter((p) => p.ms > inizio).reduce((s, p) => s + p.valore, 0);
    precipitazione15Min = unDecimale(somma);
  }

  const vento = ultimaFresca(righeDi(dati, TIPO_VENTO));
  const direzione = ultimaFresca(righeDi(dati, TIPO_DIREZIONE));
  const umidita = ultimaFresca(righeDi(dati, TIPO_UMIDITA));

  const candidati = [temperatura, ultimaPioggia].filter((x): x is Riga => x !== null);
  const piuRecente = candidati.reduce((a, b) => (b.ms > a.ms ? b : a));

  return {
    temperatura: temperatura?.valore ?? null,
    precipitazione15Min,
    quandoPrecipitazione: ultimaPioggia?.quando ?? null,
    umidita: umidita?.valore ?? null,
    ventoMs: vento?.valore ?? null,
    ventoDa: direzione?.valore ?? null,
    quando: piuRecente.quando,
  };
}

// ---------------------------------------------------------------------------
// Open-Meteo
// ---------------------------------------------------------------------------

export interface LetturaOpenMeteo {
  temperatura: number | null;
  umidita: number | null;
  /** Codice meteo WMO (0 sereno ... 99 temporale con grandine), o null. */
  codice: number | null;
  /** mm previsti in 15 minuti. */
  precipitazione15Min: number | null;
  /** cm di neve previsti in 15 minuti. */
  neve15Min: number | null;
  /** Copertura nuvolosa in %. */
  nuvole: number | null;
  ventoMs: number | null;
  /** Gradi, da dove viene il vento. */
  ventoDa: number | null;
  /** Ora del dato, ISO 8601 con fuso ("2026-12-10T10:00:00+01:00"). */
  quando: string;
}

/** Le quantità si riportano a 15 minuti, qualunque sia l'intervallo del dato. */
const QUINDICI_MINUTI_S = 15 * 60;

function fusoDi(secondi: number): string {
  const segno = secondi < 0 ? '-' : '+';
  const minuti = Math.round(Math.abs(secondi) / 60);
  const hh = String(Math.floor(minuti / 60)).padStart(2, '0');
  const mm = String(minuti % 60).padStart(2, '0');
  return `${segno}${hh}:${mm}`;
}

/**
 * Trasforma la risposta di Open-Meteo (blocco `current`) in una lettura. I campi che mancano
 * diventano null. Lancia un errore se manca il blocco `current`, la sua ora o il fuso.
 */
export function interpretaOpenMeteo(risposta: unknown): LetturaOpenMeteo {
  if (typeof risposta !== 'object' || risposta === null) {
    throw new Error('Risposta Open-Meteo non valida');
  }
  const r = risposta as { current?: unknown; utc_offset_seconds?: unknown };
  if (typeof r.current !== 'object' || r.current === null) {
    throw new Error('Risposta Open-Meteo senza dati di adesso');
  }
  const c = r.current as Record<string, unknown>;
  const scarto = comeNumero(r.utc_offset_seconds);
  if (typeof c.time !== 'string' || scarto === null) {
    throw new Error('Risposta Open-Meteo senza ora');
  }
  const conSecondi = /T\d{2}:\d{2}$/.test(c.time) ? `${c.time}:00` : c.time;
  const quando = `${conSecondi}${fusoDi(scarto)}`;
  if (Number.isNaN(Date.parse(quando))) {
    throw new Error('Risposta Open-Meteo con un\'ora che non si legge');
  }
  const intervallo = comeNumero(c.interval);
  const fattore = intervallo !== null && intervallo > 0 ? QUINDICI_MINUTI_S / intervallo : 1;
  const in15 = (valore: unknown): number | null => {
    const n = comeNumero(valore);
    return n === null ? null : Math.round(n * fattore * 1000) / 1000;
  };

  return {
    temperatura: comeNumero(c.temperature_2m),
    umidita: comeNumero(c.relative_humidity_2m),
    codice: comeNumero(c.weather_code),
    precipitazione15Min: in15(c.precipitation),
    neve15Min: in15(c.snowfall),
    nuvole: comeNumero(c.cloud_cover),
    ventoMs: comeNumero(c.wind_speed_10m),
    ventoDa: comeNumero(c.wind_direction_10m),
    quando,
  };
}

// ---------------------------------------------------------------------------
// Le due fonti insieme
// ---------------------------------------------------------------------------

/** Codici WMO in cui cade qualcosa: pioviggine, pioggia, neve, rovesci, temporali. */
const CODICI_CADE: [number, number][] = [
  [51, 67],
  [71, 77],
  [80, 86],
  [95, 99],
];
/** Codici WMO di neve: nevicate (71-77) e rovesci di neve (85-86). */
const CODICI_NEVE: [number, number][] = [
  [71, 77],
  [85, 86],
];
/** Codici WMO dei temporali. */
const CODICI_TEMPORALE: [number, number][] = [[95, 99]];
/** Codici WMO della nebbia (45 nebbia, 48 nebbia che gela). */
const CODICI_NEBBIA: [number, number][] = [[45, 48]];

/**
 * Soglie dell'intensità sui mm caduti in 15 minuti. Sono le soglie usuali sull'ora (debole sotto
 * 2,5 mm/h, forte da 7,6 mm/h) divise per quattro. Il pluviometro ARPAV conta a passi di 0,2 mm:
 * un passo solo è pioggia debole.
 */
const SOGLIA_DEBOLE_MM_15 = 0.625;
const SOGLIA_MODERATA_MM_15 = 1.9;
/** Un temporale è almeno pioggia moderata, anche se i mm misurati sono pochi. */
const INTENSITA_MINIMA_TEMPORALE: Intensita = 2;

/** Sopra questa temperatura misurata da ARPAV la neve del modello diventa pioggia. */
const TEMPERATURA_NEVE_IMPOSSIBILE = 3;
/** Senza il modello, con questa temperatura misurata o meno quel che cade si considera neve. */
export const TEMPERATURA_NEVE_SENZA_MODELLO = 0.5;
/** La nebbia del modello vale solo se l'umidità misurata è almeno questa (o non si sa). */
const UMIDITA_MINIMA_NEBBIA = 90;

/** Soglie della copertura nuvolosa in %: sotto la prima sereno, poi poco nuvoloso, nuvoloso. */
const NUVOLE_SERENO = 20;
const NUVOLE_POCO_NUVOLOSO = 50;
const NUVOLE_NUVOLOSO = 85;

/** Cielo dai codici WMO 0-3 se manca la copertura (0 sereno, 1 quasi sereno, 2 nuvoloso, 3 coperto). */
const CIELO_DA_CODICE: Record<number, Cielo> = {
  0: 'sereno',
  1: 'poco-nuvoloso',
  2: 'nuvoloso',
  3: 'coperto',
};

/** Ordine dei cieli, per dire "almeno nuvoloso" quando cade qualcosa. La nebbia resta a parte. */
const ORDINE_CIELO: Cielo[] = ['sereno', 'poco-nuvoloso', 'nuvoloso', 'coperto'];

const PAROLA_CIELO: Record<Cielo, string> = {
  sereno: 'sereno',
  'poco-nuvoloso': 'poco nuvoloso',
  nuvoloso: 'nuvoloso',
  coperto: 'coperto',
  nebbia: 'nebbia',
};

const AGGETTIVO_INTENSITA: Record<Intensita, string> = { 0: '', 1: ' debole', 2: '', 3: ' forte' };

function inIntervalli(codice: number | null, intervalli: [number, number][]): boolean {
  return codice !== null && intervalli.some(([da, a]) => codice >= da && codice <= a);
}

/** Intensità dai mm caduti in 15 minuti (almeno 1, visto che qualcosa cade). */
export function intensitaDaMm(mm: number | null): Intensita {
  if (mm === null || mm < SOGLIA_DEBOLE_MM_15) return 1;
  if (mm < SOGLIA_MODERATA_MM_15) return 2;
  return 3;
}

/** Il cielo dalla copertura in %. */
export function cieloDaNuvole(percento: number): Cielo {
  if (percento < NUVOLE_SERENO) return 'sereno';
  if (percento < NUVOLE_POCO_NUVOLOSO) return 'poco-nuvoloso';
  if (percento < NUVOLE_NUVOLOSO) return 'nuvoloso';
  return 'coperto';
}

/**
 * La parola semplice per lo stato, tutta minuscola: vince la precipitazione sul cielo.
 * Stringa vuota se il cielo non si conosce e non cade niente.
 */
export function descrizioneMeteo(stato: StatoMeteo, cieloNoto = true): string {
  if (stato.temporale) return 'temporale';
  if (stato.precipitazione !== 'nessuna') return stato.precipitazione + AGGETTIVO_INTENSITA[stato.intensita];
  return cieloNoto ? PAROLA_CIELO[stato.cielo] : '';
}

/** Millisecondi veri di un `quando` (ARPAV senza fuso: si assume UTC+1). */
function millisVeri(quando: string, daArpav: boolean): number {
  return daArpav ? millisDi(quando) - SCARTO_ORA_ARPAV_MS : Date.parse(quando);
}

/**
 * Mette insieme le due letture. ARPAV misura (vince su quanto cade, temperatura, vento e
 * umidità), Open-Meteo dice il cielo, la neve e i temporali. Un valore che ARPAV non dà si
 * prende dal modello, e `dalModello` lo dice. Lancia un errore se mancano tutte e due.
 */
export function combinaMeteo(arpav: LetturaArpavMeteo | null, om: LetturaOpenMeteo | null): LetturaMeteo {
  if (!arpav && !om) throw new Error('Il meteo non si può leggere: mancano tutte e due le fonti');
  const codice = om?.codice ?? null;

  // Cade qualcosa? Se ARPAV ha la pioggia misurata decide lei; se no il modello.
  const misurata = arpav?.precipitazione15Min ?? null;
  let cade: boolean;
  let mm: number | null;
  if (misurata !== null) {
    cade = misurata > 0;
    mm = misurata;
  } else {
    const prevista = om?.precipitazione15Min ?? null;
    cade = (prevista !== null && prevista > 0) || inIntervalli(codice, CODICI_CADE);
    mm = prevista;
  }

  const temporale = cade && inIntervalli(codice, CODICI_TEMPORALE);
  let intensita: Intensita = cade ? intensitaDaMm(mm) : 0;
  if (temporale && intensita < INTENSITA_MINIMA_TEMPORALE) intensita = INTENSITA_MINIMA_TEMPORALE;

  // Neve o pioggia.
  const temperaturaMisurata = arpav?.temperatura ?? null;
  let neve: boolean;
  if (om) {
    const neveDelModello = (om.neve15Min !== null && om.neve15Min > 0) || inIntervalli(codice, CODICI_NEVE);
    neve = neveDelModello && !(temperaturaMisurata !== null && temperaturaMisurata >= TEMPERATURA_NEVE_IMPOSSIBILE);
  } else {
    neve = temperaturaMisurata !== null && temperaturaMisurata <= TEMPERATURA_NEVE_SENZA_MODELLO;
  }
  const precipitazione: Precipitazione = !cade ? 'nessuna' : neve ? 'neve' : 'pioggia';

  // Cielo.
  let cielo: Cielo | null = null;
  const umiditaMisurata = arpav?.umidita ?? null;
  if (inIntervalli(codice, CODICI_NEBBIA) && (umiditaMisurata === null || umiditaMisurata >= UMIDITA_MINIMA_NEBBIA)) {
    cielo = 'nebbia';
  } else if (om?.nuvole !== null && om?.nuvole !== undefined) {
    cielo = cieloDaNuvole(om.nuvole);
  } else if (codice !== null && CIELO_DA_CODICE[codice]) {
    cielo = CIELO_DA_CODICE[codice];
  }
  const cieloNoto = cielo !== null;
  if (cielo === null) cielo = cade ? 'coperto' : 'sereno';
  // Se cade qualcosa il cielo è almeno nuvoloso; la nebbia resta nebbia.
  if (cade && cielo !== 'nebbia' && ORDINE_CIELO.indexOf(cielo) < ORDINE_CIELO.indexOf('nuvoloso')) {
    cielo = 'nuvoloso';
  }

  // Vento: velocità e direzione dalla stessa fonte, prima ARPAV.
  const ventoMisurato = arpav !== null && arpav.ventoMs !== null;
  const vento =
    arpav && arpav.ventoMs !== null
      ? { ms: arpav.ventoMs, da: arpav.ventoDa }
      : om && om.ventoMs !== null
        ? { ms: om.ventoMs, da: om.ventoDa }
        : { ms: 0, da: null };

  const stato: StatoMeteo = { cielo, precipitazione, intensita, temporale, ventoMs: vento.ms, ventoDa: vento.da };

  const fonti: LetturaMeteo['fonti'] = [];
  if (arpav) fonti.push('arpav');
  if (om) fonti.push('open-meteo');

  // Che cosa, tra quello che di solito misura la stazione, viene questa volta dal modello.
  const dalModello: LetturaMeteo['dalModello'] = [];
  if (om) {
    if (temperaturaMisurata === null && om.temperatura !== null) dalModello.push('temperatura');
    if (misurata === null && (om.precipitazione15Min !== null || codice !== null)) dalModello.push('pioggia');
    if (!ventoMisurato && om.ventoMs !== null) dalModello.push('vento');
    if (umiditaMisurata === null && om.umidita !== null) dalModello.push('umidita');
  }

  let quando: string;
  if (arpav && om) {
    quando = millisVeri(om.quando, false) > millisVeri(arpav.quando, true) ? om.quando : arpav.quando;
  } else {
    quando = arpav ? arpav.quando : om!.quando;
  }

  return {
    stato,
    temperatura: temperaturaMisurata ?? om?.temperatura ?? null,
    // La pioggia solo misurata: i mm del modello sono una stima e non si mostrano.
    precipitazione15Min: misurata,
    quandoPrecipitazione: misurata !== null ? (arpav?.quandoPrecipitazione ?? null) : null,
    umidita: umiditaMisurata ?? om?.umidita ?? null,
    descrizione: descrizioneMeteo(stato, cieloNoto),
    fonti,
    dalModello,
    quando,
  };
}

// ---------------------------------------------------------------------------
// Prove in sviluppo: ?meteo=<nome> nell'indirizzo
// ---------------------------------------------------------------------------

function prova(
  cielo: Cielo,
  precipitazione: Precipitazione,
  intensita: Intensita,
  temperatura: number,
  ventoMs: number,
  ventoDa: number | null,
  temporale = false,
): LetturaMeteo {
  const stato: StatoMeteo = { cielo, precipitazione, intensita, temporale, ventoMs, ventoDa };
  return {
    stato,
    temperatura,
    precipitazione15Min: null,
    quandoPrecipitazione: null,
    umidita: null,
    descrizione: descrizioneMeteo(stato),
    fonti: ['arpav', 'open-meteo'],
    dalModello: [],
    quando: '2026-12-10T10:00:00+01:00',
  };
}

/**
 * Letture finte per le prove (solo in sviluppo, con ?meteo=<nome>). Il `quando` è fisso:
 * leggiMeteo lo sostituisce con l'ora del momento.
 */
export const METEO_DI_PROVA: Record<string, LetturaMeteo> = {
  sereno: prova('sereno', 'nessuna', 0, 8, 1.2, 20),
  'poco-nuvoloso': prova('poco-nuvoloso', 'nessuna', 0, 9, 2, 300),
  nuvoloso: prova('nuvoloso', 'nessuna', 0, 7, 3, 250),
  coperto: prova('coperto', 'nessuna', 0, 5, 2.5, 200),
  nebbia: prova('nebbia', 'nessuna', 0, 4, 0.5, null),
  'pioggia-debole': prova('nuvoloso', 'pioggia', 1, 9, 2, 180),
  pioggia: prova('coperto', 'pioggia', 2, 8, 4, 200),
  'pioggia-forte': prova('coperto', 'pioggia', 3, 12, 7, 220),
  'neve-debole': prova('coperto', 'neve', 1, 1, 1, 30),
  neve: prova('coperto', 'neve', 2, 0, 2, 30),
  'neve-forte': prova('coperto', 'neve', 3, -1, 5, 40),
  temporale: prova('coperto', 'pioggia', 3, 22, 9, 270, true),
};
