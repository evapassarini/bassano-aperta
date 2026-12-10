import { afterEach, describe, expect, it, vi } from 'vitest';
import campioneArpav from './fixtures/meteo-arpav-bassano.json';
import campioneOpenMeteo from './fixtures/meteo-open-meteo.json';
import {
  combinaMeteo,
  descrizioneMeteo,
  ETA_MASSIMA_ARPAV_MS,
  intensitaDaMm,
  interpretaArpavMeteo,
  interpretaOpenMeteo,
  METEO_DI_PROVA,
} from '../src/live/meteo';
import type { LetturaArpavMeteo, LetturaOpenMeteo } from '../src/live/meteo';

// I campioni sono pezzi veri delle due risposte del 10 dicembre 2026, scaricati alle 09:13 UTC
// (le 10:13 in Italia). ARPAV: le ultime tre ore della stazione di Bassano (dalle 07:00 alle
// 09:50, ora ARPAV senza fuso), senza pioggia. Open-Meteo: la risposta intera, modello ICON-D2.

const SCARICATO = new Date('2026-12-10T09:13:16Z');

describe('interpretaArpavMeteo, sul campione vero', () => {
  const lettura = interpretaArpavMeteo(campioneArpav, SCARICATO);

  it("prende l'ultima misura di ogni sensore e l'ora come la scrive ARPAV", () => {
    expect(lettura).toEqual({
      temperatura: 4.1,
      precipitazione15Min: 0,
      quandoPrecipitazione: '2026-12-10T09:50:00',
      umidita: 67,
      ventoMs: 4.8,
      ventoDa: 325,
      quando: '2026-12-10T09:50:00',
    });
  });

  it('lascia perdere la lettura se è più vecchia di 90 minuti', () => {
    // Ultima riga 09:50 ora ARPAV = 08:50 UTC (si assume UTC+1).
    expect(interpretaArpavMeteo(campioneArpav, new Date('2026-12-10T10:20:00Z'))).not.toBeNull();
    expect(interpretaArpavMeteo(campioneArpav, new Date('2026-12-10T10:20:01Z'))).toBeNull();
    expect(ETA_MASSIMA_ARPAV_MS).toBe(90 * 60 * 1000);
  });
});

describe('interpretaOpenMeteo, sul campione vero', () => {
  it('legge tutti i campi e mette il fuso nell\'ora', () => {
    expect(interpretaOpenMeteo(campioneOpenMeteo)).toEqual({
      temperatura: 4.7,
      umidita: 65,
      codice: 1,
      precipitazione15Min: 0,
      neve15Min: 0,
      nuvole: 31,
      ventoMs: 1.12,
      ventoDa: 350,
      quando: '2026-12-10T10:00:00+01:00',
    });
  });
});

describe('combinaMeteo, sui campioni veri', () => {
  it('dice poco nuvoloso con la temperatura misurata da ARPAV', () => {
    const l = combinaMeteo(interpretaArpavMeteo(campioneArpav, SCARICATO), interpretaOpenMeteo(campioneOpenMeteo));
    expect(l).toEqual({
      stato: {
        cielo: 'poco-nuvoloso',
        precipitazione: 'nessuna',
        intensita: 0,
        temporale: false,
        ventoMs: 4.8,
        ventoDa: 325,
      },
      temperatura: 4.1,
      precipitazione15Min: 0,
      quandoPrecipitazione: '2026-12-10T09:50:00',
      umidita: 67,
      descrizione: 'poco nuvoloso',
      fonti: ['arpav', 'open-meteo'],
      // La stazione dà tutti i suoi valori: l'elenco di quelli presi dal modello è vuoto.
      dalModello: [],
      // Open-Meteo 10:00+01:00 è più recente di ARPAV 09:50 (08:50 UTC).
      quando: '2026-12-10T10:00:00+01:00',
    });
  });
});

describe('interpretaArpavMeteo, casi limite', () => {
  const riga = (tipo: string, dataora: string, valore: unknown) => ({
    codice: 232,
    nome_stazione: 'Bassano del Grappa',
    dataora,
    valore,
    tipo,
  });
  const adesso = new Date('2026-12-10T09:00:00Z'); // le 10:00 in Italia

  it('somma solo i passi di pioggia degli ultimi 15 minuti, contati dall\'ultimo', () => {
    const l = interpretaArpavMeteo(
      {
        success: true,
        data: [
          riga('PREC', '2026-12-10T09:30:00', '5.0'),
          riga('PREC', '2026-12-10T09:35:00', '0.2'),
          riga('PREC', '2026-12-10T09:40:00', '0.2'),
          riga('PREC', '2026-12-10T09:45:00', '0.2'),
        ],
      },
      adesso,
    );
    expect(l?.precipitazione15Min).toBe(0.6);
    // I 15 minuti finiscono all'ultimo passo pubblicato, non adesso.
    expect(l?.quandoPrecipitazione).toBe('2026-12-10T09:45:00');
    // Senza temperatura la lettura vale lo stesso, con i valori mancanti a null.
    expect(l).toMatchObject({ temperatura: null, umidita: null, ventoMs: null, ventoDa: null, quando: '2026-12-10T09:45:00' });
  });

  it('se manca un passo la pioggia vecchia resta fuori dalla somma', () => {
    const l = interpretaArpavMeteo(
      {
        success: true,
        data: [riga('PREC', '2026-12-10T09:20:00', '3.0'), riga('PREC', '2026-12-10T09:45:00', '0.2')],
      },
      adesso,
    );
    expect(l?.precipitazione15Min).toBe(0.2);
  });

  it('una pioggia vecchia lascia null la pioggia, ma la temperatura fresca resta', () => {
    const l = interpretaArpavMeteo(
      {
        success: true,
        data: [riga('PREC', '2026-12-10T07:00:00', '1.0'), riga('TARIA2M', '2026-12-10T09:50:00', '2.5')],
      },
      adesso,
    );
    expect(l).toMatchObject({ temperatura: 2.5, precipitazione15Min: null, quandoPrecipitazione: null, quando: '2026-12-10T09:50:00' });
  });

  it('salta i valori vuoti o non numerici', () => {
    const l = interpretaArpavMeteo(
      {
        success: true,
        data: [
          riga('TARIA2M', '2026-12-10T09:40:00', '3.0'),
          riga('TARIA2M', '2026-12-10T09:50:00', ''),
          riga('UMID2M', '2026-12-10T09:50:00', 'n.d.'),
        ],
      },
      adesso,
    );
    expect(l).toMatchObject({ temperatura: 3, umidita: null, quando: '2026-12-10T09:40:00' });
  });

  it('restituisce null se non ci sono né temperatura né pioggia', () => {
    expect(interpretaArpavMeteo({ success: true, data: [] }, adesso)).toBeNull();
    expect(interpretaArpavMeteo({ success: true, data: [riga('UMID2M', '2026-12-10T09:50:00', '80')] }, adesso)).toBeNull();
  });

  it('rifiuta le risposte con una forma diversa', () => {
    expect(() => interpretaArpavMeteo(null, adesso)).toThrow();
    expect(() => interpretaArpavMeteo({ success: false, data: [] }, adesso)).toThrow();
    expect(() => interpretaArpavMeteo({ success: true }, adesso)).toThrow();
  });
});

describe('interpretaOpenMeteo, casi limite', () => {
  it('i campi nulli diventano null', () => {
    const l = interpretaOpenMeteo({
      utc_offset_seconds: 3600,
      current: { time: '2026-12-10T10:15', interval: 900, weather_code: null, cloud_cover: null },
    });
    expect(l).toMatchObject({ codice: null, nuvole: null, temperatura: null, quando: '2026-12-10T10:15:00+01:00' });
  });

  it("riporta le quantità a 15 minuti se l'intervallo è di un'ora", () => {
    const l = interpretaOpenMeteo({
      utc_offset_seconds: 7200,
      current: { time: '2026-07-10T10:00', interval: 3600, precipitation: 4, snowfall: 0 },
    });
    expect(l.precipitazione15Min).toBe(1);
    expect(l.quando).toBe('2026-07-10T10:00:00+02:00');
  });

  it('rifiuta le risposte senza dati di adesso, senza ora o senza fuso', () => {
    expect(() => interpretaOpenMeteo(null)).toThrow();
    expect(() => interpretaOpenMeteo({ utc_offset_seconds: 3600 })).toThrow();
    expect(() => interpretaOpenMeteo({ utc_offset_seconds: 3600, current: { temperature_2m: 4 } })).toThrow();
    expect(() => interpretaOpenMeteo({ current: { time: '2026-12-10T10:00' } })).toThrow();
    expect(() => interpretaOpenMeteo({ error: true, reason: 'Cannot initialize' })).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Le regole di combinaMeteo, con letture finte
// ---------------------------------------------------------------------------

const arpav = (parziale: Partial<LetturaArpavMeteo> = {}): LetturaArpavMeteo => ({
  temperatura: 6,
  precipitazione15Min: 0,
  quandoPrecipitazione: '2026-12-10T09:45:00',
  umidita: 70,
  ventoMs: 2,
  ventoDa: 90,
  quando: '2026-12-10T09:50:00',
  ...parziale,
});
const om = (parziale: Partial<LetturaOpenMeteo> = {}): LetturaOpenMeteo => ({
  temperatura: 7,
  umidita: 75,
  codice: 3,
  precipitazione15Min: 0,
  neve15Min: 0,
  nuvole: 90,
  ventoMs: 1,
  ventoDa: 180,
  quando: '2026-12-10T10:00:00+01:00',
  ...parziale,
});

describe('combinaMeteo, regole', () => {
  it('rifiuta se mancano tutte e due le fonti', () => {
    expect(() => combinaMeteo(null, null)).toThrow();
  });

  it('ARPAV decide se cade qualcosa: la pioggia del modello non conta se il pluviometro è a zero', () => {
    const l = combinaMeteo(arpav({ precipitazione15Min: 0 }), om({ codice: 63, precipitazione15Min: 1 }));
    expect(l.stato.precipitazione).toBe('nessuna');
    expect(l.descrizione).toBe('coperto');
  });

  it('se ARPAV misura pioggia, piove anche se il modello dice sereno', () => {
    const l = combinaMeteo(arpav({ precipitazione15Min: 0.2 }), om({ codice: 0, nuvole: 5 }));
    expect(l.stato).toMatchObject({ precipitazione: 'pioggia', intensita: 1, cielo: 'nuvoloso' });
    expect(l.descrizione).toBe('pioggia debole');
  });

  it('se ARPAV non ha la pioggia decide il modello', () => {
    const l = combinaMeteo(arpav({ precipitazione15Min: null }), om({ codice: 61, precipitazione15Min: 0.3 }));
    expect(l.stato.precipitazione).toBe('pioggia');
  });

  it('senza ARPAV basta il codice del modello, anche con 0 mm: pioggia debole', () => {
    const l = combinaMeteo(null, om({ codice: 80, precipitazione15Min: 0 }));
    expect(l.stato).toMatchObject({ precipitazione: 'pioggia', intensita: 1 });
    expect(l.fonti).toEqual(['open-meteo']);
    expect(l.temperatura).toBe(7);
    expect(l.stato.ventoMs).toBe(1);
    expect(l.stato.ventoDa).toBe(180);
  });

  it('intensità dai mm in 15 minuti: sotto 0,625 debole, sotto 1,9 moderata, poi forte', () => {
    expect(intensitaDaMm(0.2)).toBe(1);
    expect(intensitaDaMm(0.6)).toBe(1);
    expect(intensitaDaMm(0.625)).toBe(2);
    expect(intensitaDaMm(1.8)).toBe(2);
    expect(intensitaDaMm(1.9)).toBe(3);
    const desc = (mm: number) => combinaMeteo(arpav({ precipitazione15Min: mm }), om()).descrizione;
    expect(desc(0.4)).toBe('pioggia debole');
    expect(desc(1.0)).toBe('pioggia');
    expect(desc(2.4)).toBe('pioggia forte');
  });

  it('neve se lo dice il modello, ma non se ARPAV misura 3 °C o più', () => {
    const neve = om({ codice: 73, neve15Min: 0.2, precipitazione15Min: 0.3 });
    expect(combinaMeteo(arpav({ temperatura: 2.9, precipitazione15Min: 0.4 }), neve).stato.precipitazione).toBe('neve');
    expect(combinaMeteo(arpav({ temperatura: 3, precipitazione15Min: 0.4 }), neve).stato.precipitazione).toBe('pioggia');
    // Il codice da solo basta (rovesci di neve).
    expect(combinaMeteo(arpav({ temperatura: 1, precipitazione15Min: 1 }), om({ codice: 85, neve15Min: 0 })).descrizione).toBe('neve');
    // Senza temperatura misurata decide il modello.
    expect(combinaMeteo(null, neve).stato.precipitazione).toBe('neve');
  });

  it('senza il modello è neve solo a 0,5 °C o meno', () => {
    expect(combinaMeteo(arpav({ temperatura: 0.5, precipitazione15Min: 0.2 }), null).descrizione).toBe('neve debole');
    expect(combinaMeteo(arpav({ temperatura: 0.6, precipitazione15Min: 0.2 }), null).descrizione).toBe('pioggia debole');
  });

  it('temporale con i codici 95-99 se cade qualcosa: almeno pioggia moderata', () => {
    const l = combinaMeteo(arpav({ precipitazione15Min: 0.2 }), om({ codice: 95 }));
    expect(l.stato).toMatchObject({ temporale: true, intensita: 2, precipitazione: 'pioggia' });
    expect(l.descrizione).toBe('temporale');
    const forte = combinaMeteo(arpav({ precipitazione15Min: 3 }), om({ codice: 96 }));
    expect(forte.stato.intensita).toBe(3);
    // Il codice di temporale con il pluviometro a zero: niente temporale.
    const asciutto = combinaMeteo(arpav({ precipitazione15Min: 0 }), om({ codice: 95 }));
    expect(asciutto.stato).toMatchObject({ temporale: false, precipitazione: 'nessuna' });
  });

  it('nebbia dal modello solo se ARPAV misura almeno il 90% di umidità, o non la misura', () => {
    const nebbia = om({ codice: 45, nuvole: 100 });
    expect(combinaMeteo(arpav({ umidita: 95 }), nebbia).stato.cielo).toBe('nebbia');
    expect(combinaMeteo(arpav({ umidita: 90 }), nebbia).descrizione).toBe('nebbia');
    expect(combinaMeteo(arpav({ umidita: null }), om({ codice: 48, nuvole: 100 })).stato.cielo).toBe('nebbia');
    expect(combinaMeteo(null, nebbia).stato.cielo).toBe('nebbia');
    // Aria secca: la nebbia del modello non c'è, vale la copertura.
    const l = combinaMeteo(arpav({ umidita: 67 }), nebbia);
    expect(l.stato.cielo).toBe('coperto');
    expect(l.descrizione).toBe('coperto');
  });

  it('con la nebbia e la pioggia misurata il cielo resta nebbia, la parola è della pioggia', () => {
    const l = combinaMeteo(arpav({ umidita: 98, precipitazione15Min: 0.2 }), om({ codice: 45 }));
    expect(l.stato).toMatchObject({ cielo: 'nebbia', precipitazione: 'pioggia' });
    expect(l.descrizione).toBe('pioggia debole');
  });

  it('cielo dalla copertura: sotto 20 sereno, sotto 50 poco nuvoloso, sotto 85 nuvoloso, poi coperto', () => {
    const cielo = (nuvole: number) => combinaMeteo(arpav(), om({ codice: 2, nuvole })).stato.cielo;
    expect(cielo(19)).toBe('sereno');
    expect(cielo(20)).toBe('poco-nuvoloso');
    expect(cielo(49)).toBe('poco-nuvoloso');
    expect(cielo(50)).toBe('nuvoloso');
    expect(cielo(84)).toBe('nuvoloso');
    expect(cielo(85)).toBe('coperto');
  });

  it('senza copertura usa il codice 0-3 del modello', () => {
    expect(combinaMeteo(arpav(), om({ codice: 0, nuvole: null })).descrizione).toBe('sereno');
    expect(combinaMeteo(arpav(), om({ codice: 3, nuvole: null })).descrizione).toBe('coperto');
  });

  it('senza il modello: coperto se cade qualcosa, se no sereno con la parola vuota', () => {
    const asciutto = combinaMeteo(arpav(), null);
    expect(asciutto.stato.cielo).toBe('sereno');
    expect(asciutto.descrizione).toBe('');
    expect(asciutto.fonti).toEqual(['arpav']);
    expect(asciutto.quando).toBe('2026-12-10T09:50:00');
    const bagnato = combinaMeteo(arpav({ precipitazione15Min: 1 }), null);
    expect(bagnato.stato.cielo).toBe('coperto');
    expect(bagnato.descrizione).toBe('pioggia');
  });

  it('temperatura e vento: prima ARPAV, poi il modello; il vento viene da una fonte sola', () => {
    const l = combinaMeteo(arpav({ temperatura: null, ventoMs: null, ventoDa: 90 }), om());
    expect(l.temperatura).toBe(7);
    expect(l.stato.ventoMs).toBe(1);
    expect(l.stato.ventoDa).toBe(180);
    const nessuno = combinaMeteo(arpav({ ventoMs: null, ventoDa: null }), om({ ventoMs: null, ventoDa: null }));
    expect(nessuno.stato.ventoMs).toBe(0);
    expect(nessuno.stato.ventoDa).toBeNull();
  });

  it('la pioggia mostrata è solo quella misurata da ARPAV; l\'umidità prima ARPAV, poi il modello', () => {
    const misurata = combinaMeteo(arpav({ precipitazione15Min: 0.4, umidita: 88 }), om({ precipitazione15Min: 2 }));
    expect(misurata.precipitazione15Min).toBe(0.4);
    expect(misurata.umidita).toBe(88);
    const senzaPluviometro = combinaMeteo(arpav({ precipitazione15Min: null, umidita: null }), om({ codice: 61, precipitazione15Min: 0.3 }));
    expect(senzaPluviometro.stato.precipitazione).toBe('pioggia');
    expect(senzaPluviometro.precipitazione15Min).toBeNull();
    expect(senzaPluviometro.umidita).toBe(75);
    const soloModello = combinaMeteo(null, om({ codice: 61, precipitazione15Min: 0.3 }));
    expect(soloModello.precipitazione15Min).toBeNull();
    expect(soloModello.umidita).toBe(75);
  });

  it("i mm misurati portano con sé l'ora dell'ultimo passo, anche se il modello è più recente", () => {
    const l = combinaMeteo(arpav({ precipitazione15Min: 0.4, quandoPrecipitazione: '2026-12-10T08:30:00' }), om());
    expect(l.quandoPrecipitazione).toBe('2026-12-10T08:30:00');
    expect(l.quando).toBe('2026-12-10T10:00:00+01:00');
    // Senza mm misurati non c'è nemmeno l'ora.
    expect(combinaMeteo(arpav({ precipitazione15Min: null, quandoPrecipitazione: null }), om()).quandoPrecipitazione).toBeNull();
    expect(combinaMeteo(null, om({ precipitazione15Min: 2 })).quandoPrecipitazione).toBeNull();
  });

  it('dice quali valori, tra quelli della stazione, vengono questa volta dal modello', () => {
    // La stazione dà tutto: l'elenco è vuoto.
    expect(combinaMeteo(arpav(), om()).dalModello).toEqual([]);
    // Il termometro è fermo, il pluviometro no: la temperatura è del modello.
    const senzaTermometro = combinaMeteo(arpav({ temperatura: null }), om());
    expect(senzaTermometro.temperatura).toBe(7);
    expect(senzaTermometro.fonti).toEqual(['arpav', 'open-meteo']);
    expect(senzaTermometro.dalModello).toEqual(['temperatura']);
    // Ogni valore va per conto suo, nello stesso ordine della nota.
    const mancano = combinaMeteo(arpav({ precipitazione15Min: null, quandoPrecipitazione: null, ventoMs: null, umidita: null }), om());
    expect(mancano.dalModello).toEqual(['pioggia', 'vento', 'umidita']);
    // Senza la stazione vengono tutti dal modello.
    expect(combinaMeteo(null, om()).dalModello).toEqual(['temperatura', 'pioggia', 'vento', 'umidita']);
    // Senza il modello non c'è niente da prendere da lì, anche se alla stazione manca qualcosa.
    expect(combinaMeteo(arpav({ temperatura: null, ventoMs: null }), null).dalModello).toEqual([]);
    // Un valore che manca anche al modello non si mostra, e non è nell'elenco.
    const vuoto = combinaMeteo(arpav({ temperatura: null, umidita: null }), om({ temperatura: null, umidita: null }));
    expect(vuoto.temperatura).toBeNull();
    expect(vuoto.dalModello).toEqual([]);
  });

  it('quando è il dato più recente, confrontato con il fuso giusto', () => {
    // ARPAV 10:05 senza fuso = 09:05 UTC; Open-Meteo 10:00+01:00 = 09:00 UTC.
    expect(combinaMeteo(arpav({ quando: '2026-12-10T10:05:00' }), om()).quando).toBe('2026-12-10T10:05:00');
    expect(combinaMeteo(arpav({ quando: '2026-12-10T09:55:00' }), om()).quando).toBe('2026-12-10T10:00:00+01:00');
  });
});

describe('descrizioni e letture di prova', () => {
  it('le parole sono quelle previste, tutte minuscole', () => {
    const ammesse = new Set([
      'sereno',
      'poco nuvoloso',
      'nuvoloso',
      'coperto',
      'nebbia',
      'pioggia debole',
      'pioggia',
      'pioggia forte',
      'neve debole',
      'neve',
      'neve forte',
      'temporale',
    ]);
    for (const [nome, l] of Object.entries(METEO_DI_PROVA)) {
      expect(ammesse.has(l.descrizione), nome).toBe(true);
      expect(l.fonti.length).toBeGreaterThan(0);
      expect(l.stato.intensita === 0).toBe(l.stato.precipitazione === 'nessuna');
    }
    expect(
      descrizioneMeteo({ cielo: 'coperto', precipitazione: 'neve', intensita: 3, temporale: false, ventoMs: 0, ventoDa: null }),
    ).toBe('neve forte');
  });

  it('ci sono tutte le prove chieste, con la parola giusta', () => {
    const attese: Record<string, string> = {
      sereno: 'sereno',
      'poco-nuvoloso': 'poco nuvoloso',
      nuvoloso: 'nuvoloso',
      coperto: 'coperto',
      nebbia: 'nebbia',
      'pioggia-debole': 'pioggia debole',
      pioggia: 'pioggia',
      'pioggia-forte': 'pioggia forte',
      neve: 'neve',
      'neve-forte': 'neve forte',
      temporale: 'temporale',
    };
    for (const [nome, parola] of Object.entries(attese)) {
      expect(METEO_DI_PROVA[nome]?.descrizione, nome).toBe(parola);
    }
  });
});

// ---------------------------------------------------------------------------
// leggiMeteo: rete finta, memoria, prove in sviluppo
// ---------------------------------------------------------------------------

describe('leggiMeteo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.resetModules();
  });

  const ARPAV = 'https://api.arpa.veneto.it/REST/v1/meteo_meteogrammi_tabella?codseqst=300000152';
  const rispostaOk = (corpo: unknown) => ({ ok: true, status: 200, json: async () => corpo });
  const errore = () => ({ ok: false, status: 503, json: async () => ({}) });

  /** fetch finto che risponde secondo l'indirizzo: le due richieste partono insieme. */
  function fetchFinto(arpavRisponde: () => Promise<unknown>, omRisponde: () => Promise<unknown>) {
    const finto = vi.fn((url: string) => (String(url).startsWith(ARPAV) ? arpavRisponde() : omRisponde()));
    vi.stubGlobal('fetch', finto);
    return finto;
  }

  it('chiede le due fonti e tiene il risultato in memoria per 10 minuti', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(SCARICATO);
    const finto = fetchFinto(
      async () => rispostaOk(campioneArpav),
      async () => rispostaOk(campioneOpenMeteo),
    );
    const { leggiMeteo, URL_METEO_ARPAV, URL_METEO_OPEN_METEO } = await import('../src/live/index');
    expect(URL_METEO_ARPAV).toBe(ARPAV);
    expect(URL_METEO_OPEN_METEO).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=45.7667&longitude=11.7342' +
        '&current=temperature_2m,relative_humidity_2m,weather_code,precipitation,snowfall,cloud_cover,wind_speed_10m,wind_direction_10m' +
        '&models=icon_d2&timezone=Europe%2FRome&wind_speed_unit=ms',
    );

    const prima = await leggiMeteo();
    expect(prima).toMatchObject({ temperatura: 4.1, descrizione: 'poco nuvoloso', fonti: ['arpav', 'open-meteo'] });
    expect(finto.mock.calls.map((c) => String(c[0])).sort()).toEqual([URL_METEO_ARPAV, URL_METEO_OPEN_METEO].sort());

    vi.setSystemTime(new Date(SCARICATO.getTime() + 10 * 60 * 1000 - 1));
    await leggiMeteo();
    expect(finto).toHaveBeenCalledTimes(2);

    vi.setSystemTime(new Date(SCARICATO.getTime() + 10 * 60 * 1000 + 1));
    await leggiMeteo();
    expect(finto).toHaveBeenCalledTimes(4);
  });

  it('se ARPAV non risponde basta Open-Meteo', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(SCARICATO);
    fetchFinto(
      async () => {
        throw new TypeError('rete assente');
      },
      async () => rispostaOk(campioneOpenMeteo),
    );
    const { leggiMeteo } = await import('../src/live/index');
    await expect(leggiMeteo()).resolves.toMatchObject({ temperatura: 4.7, fonti: ['open-meteo'] });
  });

  it('se Open-Meteo risponde male basta ARPAV', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(SCARICATO);
    fetchFinto(
      async () => rispostaOk(campioneArpav),
      async () => rispostaOk({ error: true, reason: 'modello assente' }),
    );
    const { leggiMeteo } = await import('../src/live/index');
    await expect(leggiMeteo()).resolves.toMatchObject({ temperatura: 4.1, descrizione: '', fonti: ['arpav'] });
  });

  it('una lettura ARPAV vecchia conta come assente', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    fetchFinto(
      async () => rispostaOk(campioneArpav),
      async () => rispostaOk(campioneOpenMeteo),
    );
    const { leggiMeteo } = await import('../src/live/index');
    await expect(leggiMeteo()).resolves.toMatchObject({ temperatura: 4.7, fonti: ['open-meteo'] });
  });

  it('rifiuta se mancano tutte e due, non lo tiene in memoria e alla chiamata dopo riprova', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(SCARICATO);
    let giro = 0;
    const finto = vi.fn(async (url: string) => {
      if (giro === 0) return errore();
      return String(url).startsWith(ARPAV) ? rispostaOk(campioneArpav) : rispostaOk(campioneOpenMeteo);
    });
    vi.stubGlobal('fetch', finto);
    const { leggiMeteo } = await import('../src/live/index');

    await expect(leggiMeteo()).rejects.toThrow();
    giro = 1;
    await expect(leggiMeteo()).resolves.toMatchObject({ fonti: ['arpav', 'open-meteo'] });
    expect(finto).toHaveBeenCalledTimes(4);
  });

  it('rifiuta anche se ARPAV è vecchia e Open-Meteo non risponde', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    fetchFinto(
      async () => rispostaOk(campioneArpav),
      async () => errore(),
    );
    const { leggiMeteo } = await import('../src/live/index');
    await expect(leggiMeteo()).rejects.toThrow();
  });

  it('in sviluppo ?meteo=neve dà la lettura finta senza rete', async () => {
    const finto = fetchFinto(
      async () => rispostaOk(campioneArpav),
      async () => rispostaOk(campioneOpenMeteo),
    );
    vi.stubEnv('DEV', true);
    vi.stubGlobal('location', { search: '?meteo=neve' });
    const { leggiMeteo } = await import('../src/live/index');
    const l = await leggiMeteo();
    expect(l.stato).toEqual(METEO_DI_PROVA.neve.stato);
    expect(l.descrizione).toBe('neve');
    expect(finto).not.toHaveBeenCalled();
  });

  it('un nome sconosciuto, o il sito pubblicato, leggono il meteo vero', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(SCARICATO);
    const finto = fetchFinto(
      async () => rispostaOk(campioneArpav),
      async () => rispostaOk(campioneOpenMeteo),
    );
    vi.stubEnv('DEV', true);
    vi.stubGlobal('location', { search: '?meteo=uragano' });
    const primo = await import('../src/live/index');
    await primo.leggiMeteo();
    expect(finto).toHaveBeenCalledTimes(2);

    vi.resetModules();
    vi.stubEnv('DEV', false);
    vi.stubGlobal('location', { search: '?meteo=neve' });
    const secondo = await import('../src/live/index');
    await expect(secondo.leggiMeteo()).resolves.toMatchObject({ descrizione: 'poco nuvoloso' });
    expect(finto).toHaveBeenCalledTimes(4);
  });
});
