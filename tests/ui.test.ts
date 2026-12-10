import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { luceAdesso } from '../src/luce';
import type { Avviso, DatiAria, DatiAvvisi, DatiStrati, Landmark, LetturaMeteo, LetturaTreni, Luce, Media, Punto, StatoMeteo, Storia, Treno } from '../src/types';
import {
  avvisoDalModello,
  puntiAvvisi,
  chiaveOrdine,
  contaRisultati,
  decidiTappe,
  descriviDurata,
  descriviStrato,
  direzioneVento,
  dividiStorie,
  etichettaTipo,
  filtraPunti,
  filtraStorie,
  fontiUniche,
  formattaData,
  formattaDataBreve,
  formattaDataOra,
  formattaDataOraLunga,
  formattaDifferenza,
  formattaLivello,
  formattaMisura,
  formattaNumero,
  formattaOra,
  formattaPortata,
  formattaTemperatura,
  idYouTube,
  immagineDellaTappa,
  contoMedia,
  mediaResidui,
  normalizza,
  parolaTendenza,
  quadroAvvisi,
  riassuntoAria,
  tempoGiudizio,
  scegliAvvisi,
  LINK_TRAFFICO,
  TRAFFICO_ADESSO,
  sottoPunto,
  statoTreno,
  tabelloneTreni,
  partiMeteoBreve,
  testoMeteoBreve,
  testoPortata,
  testoVento,
  tracciaSerie,
  trovaVoceAvvisi,
  trovaVoceMeteo,
  urlIncorporamento,
  urlLicenza,
  urlMiniatura,
  urlPaginaYouTube,
  urlSicuro,
} from '../src/ui/aiuti';
import { METEO_NEVE_DEDOTTA, METEO_SOLO_STAZIONE } from '../src/ui/adesso';
import { creaAriaBreve } from '../src/ui/ariaBreve';
import { creaSchedaAvvisi } from '../src/ui/avvisi';
import { tieniFuoco } from '../src/ui/dom';
import { creaFonti } from '../src/ui/fonti';
import { collegaIndirizzoGiro } from '../src/ui/giro';
import { TESTO_CREDITO_OSM, URL_CREDITO_OSM, creaUI } from '../src/ui/index';
import { creaRacconto, creditiMedia } from '../src/ui/racconto';
import { CHIAVE_LUCE, PASSO_LUCE_MS, creaSelettoreLuce } from '../src/ui/luce';
import { NOTA_METEO, PASSO_METEO_MS, TESTO_CREDITO_METEO, creaMeteoBreve } from '../src/ui/meteoBreve';
import { NOTA_CARTELLO, creaScheda } from '../src/ui/scheda';

// Le schede leggono i dati dal modulo live: qui è finto, così nessun test tocca la rete.
const live = vi.hoisted(() => ({
  leggiTreni: vi.fn(),
  leggiAvvisi: vi.fn(),
  leggiAria: vi.fn(),
  leggiBrenta: vi.fn(),
  leggiMeteo: vi.fn(),
}));
vi.mock('../src/live/index', () => live);

function storia(parziale: Partial<Storia> & { id: string; nome: string }): Storia {
  return {
    sottotitolo: '',
    genere: 'luogo',
    intro: '',
    tappe: [],
    media: [],
    live: [],
    curiosita: [],
    incertezze: [],
    ...parziale,
  };
}

const STORIE: Storia[] = [
  storia({ id: 'ponte-vecchio', nome: 'Ponte Vecchio', sottotitolo: 'Il ponte degli Alpini, di legno, sulla Brenta' }),
  storia({ id: 'brenta', nome: 'La Brenta', sottotitolo: 'Il fiume delle zattere' }),
  storia({ id: 'grappa', nome: 'La grappa', sottotitolo: 'Dalle vinacce al bicchierino', genere: 'tema' }),
  storia({ id: 'museo-civico', nome: 'Museo Civico', sottotitolo: 'Canova, Jacopo Bassano e la città' }),
  storia({ id: 'mura-porte', nome: 'Mura e porte', sottotitolo: 'La città murata' }),
];

describe('ricerca nei luoghi', () => {
  it('toglie accenti, maiuscole e punteggiatura', () => {
    expect(normalizza('  Calà del Sasso! ')).toBe('cala del sasso');
    expect(normalizza("Ca' Erizzo-Luca")).toBe('ca erizzo luca');
    expect(normalizza('Mobilità')).toBe('mobilita');
  });

  it('ordina senza contare gli articoli', () => {
    expect(chiaveOrdine('La Brenta')).toBe('brenta');
    expect(chiaveOrdine('Il Ponte Vecchio')).toBe('ponte vecchio');
    expect(chiaveOrdine("L'Ossario")).toBe('ossario');
    expect(chiaveOrdine('La grappa')).toBe('grappa');
    expect(chiaveOrdine('Largo Parolini')).toBe('largo parolini');
    const nomi = ['Palazzo Sturm', 'Il rinoceronte di Palazzo Sturm', 'Palazzo Bonaguro'].map((nome, i) =>
      storia({ id: String(i), nome }),
    );
    expect(filtraStorie(nomi, 'palazzo').map((s) => s.nome)).toEqual([
      'Palazzo Bonaguro',
      'Palazzo Sturm',
      'Il rinoceronte di Palazzo Sturm',
    ]);
  });

  it('senza testo restituisce tutto in ordine alfabetico', () => {
    expect(filtraStorie(STORIE, '   ').map((s) => s.id)).toEqual([
      'brenta',
      'grappa',
      'mura-porte',
      'museo-civico',
      'ponte-vecchio',
    ]);
  });

  it('cerca nel nome e nel sottotitolo, prima chi ha la parola nel nome', () => {
    expect(filtraStorie(STORIE, 'brenta').map((s) => s.id)).toEqual(['brenta', 'ponte-vecchio']);
    expect(filtraStorie(STORIE, 'CITTÀ').map((s) => s.id)).toEqual(['mura-porte', 'museo-civico']);
  });

  it('chiede tutte le parole e accetta pezzi di parola', () => {
    expect(filtraStorie(STORIE, 'ponte alpini').map((s) => s.id)).toEqual(['ponte-vecchio']);
    expect(filtraStorie(STORIE, 'mus').map((s) => s.id)).toEqual(['museo-civico']);
    expect(filtraStorie(STORIE, 'ponte museo')).toEqual([]);
    expect(filtraStorie(STORIE, 'xyz')).toEqual([]);
  });

  it('non modifica la lista di partenza', () => {
    const copia = STORIE.map((s) => s.id);
    filtraStorie(STORIE, '');
    expect(STORIE.map((s) => s.id)).toEqual(copia);
  });

  it('separa i luoghi dai temi', () => {
    const { luoghi, temi } = dividiStorie(STORIE);
    expect(temi.map((s) => s.id)).toEqual(['grappa']);
    expect(luoghi).toHaveLength(4);
  });

  it('conta i risultati a parole', () => {
    expect(contaRisultati(0)).toBe('Nessun risultato');
    expect(contaRisultati(1)).toBe('1 risultato');
    expect(contaRisultati(7)).toBe('7 risultati');
  });
});

describe('numeri in italiano', () => {
  it('usa la virgola per i decimali', () => {
    expect(formattaNumero(0.96, 2)).toBe('0,96');
    expect(formattaNumero(1.5, 2)).toBe('1,50');
    expect(formattaNumero(51.79, 1)).toBe('51,8');
    expect(formattaNumero(12)).toBe('12');
  });

  it('scrive livello e portata con le unità', () => {
    expect(formattaLivello(0.96)).toBe('0,96 m');
    expect(formattaLivello(1)).toBe('1,00 m');
    expect(formattaPortata(51.79)).toBe('51,8 m³/s');
    expect(formattaPortata(312.4)).toBe('312 m³/s');
  });

  it('scrive le differenze in centimetri con il segno', () => {
    expect(formattaDifferenza(0.13)).toBe('+13 cm');
    expect(formattaDifferenza(-0.04)).toBe('−4 cm');
    expect(formattaDifferenza(0.004)).toBe('0 cm');
  });

  it("scrive le misure dell'aria senza zeri inutili", () => {
    expect(formattaMisura(23)).toBe('23');
    expect(formattaMisura(7.46)).toBe('7,5');
  });
});

describe('date in italiano', () => {
  it("mostra tale e quale l'ora senza fuso di ARPAV", () => {
    expect(formattaDataOra('2026-11-14T23:40:00')).toBe('sabato 14 novembre, ore 23:40');
    expect(formattaOra('2026-11-14T00:10:00')).toBe('00:10');
    expect(formattaData('2026-11-14T23:40:00')).toBe('14 novembre 2026');
  });

  it("porta all'ora italiana le date con il fuso", () => {
    expect(formattaDataOra('2026-11-14T22:40:00Z')).toBe('sabato 14 novembre, ore 23:40');
    expect(formattaDataOraLunga('2026-07-01T10:00:00Z')).toBe('1 luglio 2026, ore 12:00');
    expect(formattaDataOraLunga('2026-11-14T23:30:00.000Z')).toBe('15 novembre 2026, ore 00:30');
    expect(formattaOra('2026-11-14T06:00:00+01:00')).toBe('06:00');
  });

  it('accetta le date senza ora', () => {
    expect(formattaData('2026-11-13')).toBe('13 novembre 2026');
    expect(formattaDataOra('2026-11-13')).toBe('venerdì 13 novembre');
    expect(formattaOra('2026-11-13')).toBe('');
    expect(formattaDataOraLunga('2026-11-13')).toBe('13 novembre 2026');
  });

  it('restituisce il testo com’è se non è una data', () => {
    expect(formattaData('ieri')).toBe('ieri');
    expect(formattaDataOra('media delle 24 ore')).toBe('media delle 24 ore');
    expect(formattaDataOra('')).toBe('');
  });

  it('descrive quanto tempo copre una serie', () => {
    expect(descriviDurata(71.5)).toBe('Ultimi 3 giorni');
    expect(descriviDurata(24)).toBe('Ultime 24 ore');
    expect(descriviDurata(40)).toBe('Ultimi 2 giorni');
    expect(descriviDurata(8)).toBe('Ultime 8 ore');
    expect(descriviDurata(0.4)).toBe('Ultima ora');
  });
});

describe('parole per la tendenza del fiume', () => {
  it('dice se sale, scende o è stabile', () => {
    expect(parolaTendenza({ verso: 'sale', differenza: 0.13, ore: 3 })).toBe('In salita: +13 cm rispetto a 3 ore prima');
    expect(parolaTendenza({ verso: 'scende', differenza: -0.04, ore: 3 })).toBe('In calo: −4 cm rispetto a 3 ore prima');
    expect(parolaTendenza({ verso: 'stabile', differenza: 0.01, ore: 3 })).toBe('Stabile rispetto a 3 ore prima');
    expect(parolaTendenza({ verso: 'stabile', differenza: 0, ore: 1 })).toBe("Stabile rispetto a un'ora prima");
  });

  it('tace se non c’è un confronto', () => {
    expect(parolaTendenza(null)).toBe('');
  });
});

describe('grafico piccolo', () => {
  it('disegna la serie dentro il rettangolo, con minimo e massimo veri', () => {
    const t = tracciaSerie([0.7, 0.8, 0.9, 1.0], 280, 56, 5)!;
    expect(t.minimo).toBe(0.7);
    expect(t.massimo).toBe(1);
    expect(t.linea.startsWith('M5 51')).toBe(true);
    expect(t.ultimo).toEqual({ x: 275, y: 5 });
    expect(t.area.endsWith('Z')).toBe(true);
  });

  it('non esagera le piccole oscillazioni e non divide per zero', () => {
    const t = tracciaSerie([0.9, 0.9, 0.9], 280, 56, 5)!;
    expect(t.linea).not.toContain('NaN');
    expect(t.ultimo.y).toBe(28);
  });

  it('riduce le serie lunghe ma tiene sempre l’ultimo punto', () => {
    const valori = Array.from({ length: 430 }, (_, i) => 0.7 + i / 1000);
    const t = tracciaSerie(valori, 280, 56, 5)!;
    expect(t.linea.split('L').length).toBeLessThanOrEqual(162);
    expect(t.ultimo.x).toBe(275);
    expect(t.massimo).toBeCloseTo(1.129, 6);
  });

  it('con meno di due punti non disegna', () => {
    expect(tracciaSerie([1], 280, 56)).toBeNull();
    expect(tracciaSerie([], 280, 56)).toBeNull();
  });
});

describe('indirizzi dei video', () => {
  it('riconosce gli indirizzi di YouTube nelle forme più comuni', () => {
    expect(idYouTube('https://www.youtube-nocookie.com/embed/61rteLifD18')).toBe('61rteLifD18');
    expect(idYouTube('https://www.youtube.com/watch?v=-RP6F2RqYCo&t=10s')).toBe('-RP6F2RqYCo');
    expect(idYouTube('https://youtu.be/bmJv2sGn704?si=abc')).toBe('bmJv2sGn704');
    expect(idYouTube('https://m.youtube.com/shorts/n1AMWOF650s')).toBe('n1AMWOF650s');
    expect(idYouTube('https://www.youtube.com/embed/1jFbsPYYgBo')).toBe('1jFbsPYYgBo');
  });

  it('rifiuta tutto il resto', () => {
    expect(idYouTube('https://vimeo.com/123456789')).toBeNull();
    expect(idYouTube('https://www.youtube.com/watch?v=corto')).toBeNull();
    expect(idYouTube('https://youtube.com.esempio.it/embed/61rteLifD18')).toBeNull();
    expect(idYouTube('javascript:alert(1)')).toBeNull();
    expect(idYouTube('non è un indirizzo')).toBeNull();
    expect(idYouTube('https://www.youtube.com/embed/')).toBeNull();
  });

  it('incorpora sempre e solo da youtube-nocookie', () => {
    expect(urlIncorporamento('https://www.youtube.com/watch?v=61rteLifD18')).toBe(
      'https://www.youtube-nocookie.com/embed/61rteLifD18?rel=0',
    );
    expect(urlIncorporamento('https://www.youtube-nocookie.com/embed/61rteLifD18', true)).toBe(
      'https://www.youtube-nocookie.com/embed/61rteLifD18?autoplay=1&rel=0',
    );
    expect(urlIncorporamento('https://www.youtube-nocookie.com/embed/61rteLifD18?start=42')).toBe(
      'https://www.youtube-nocookie.com/embed/61rteLifD18?start=42&rel=0',
    );
    expect(urlIncorporamento('https://vimeo.com/123456789')).toBeNull();
    expect(urlIncorporamento('https://www.youtube-nocookie.com/embed/"><script>')).toBeNull();
  });

  it('sa indicare la pagina del video', () => {
    expect(urlPaginaYouTube('https://www.youtube-nocookie.com/embed/61rteLifD18')).toBe(
      'https://www.youtube.com/watch?v=61rteLifD18',
    );
    expect(urlPaginaYouTube('https://esempio.it/')).toBeNull();
  });
});

describe('altri indirizzi', () => {
  it('lascia passare solo http e https', () => {
    expect(urlSicuro('https://www.arpa.veneto.it/')).toBe('https://www.arpa.veneto.it/');
    expect(urlSicuro('javascript:alert(1)')).toBeNull();
    expect(urlSicuro('data:text/html,ciao')).toBeNull();
    expect(urlSicuro('')).toBeNull();
    expect(urlSicuro(undefined)).toBeNull();
    expect(urlSicuro('pagina.html')).toBeNull();
  });

  it('chiede a Commons una versione piccola delle immagini', () => {
    expect(urlMiniatura('https://commons.wikimedia.org/wiki/Special:FilePath/Pallarch3-2.jpg?width=960')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Pallarch3-2.jpg?width=500',
    );
    expect(urlMiniatura('https://commons.wikimedia.org/wiki/Special:FilePath/Pallarch3-2.jpg')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Pallarch3-2.jpg?width=500',
    );
    expect(urlMiniatura('https://esempio.it/foto.jpg?width=960')).toBe('https://esempio.it/foto.jpg?width=960');
  });
});

describe('licenze dei media', () => {
  it('le licenze Creative Commons portano alla pagina ufficiale, nella versione giusta', () => {
    expect(urlLicenza('CC BY 2.5')).toBe('https://creativecommons.org/licenses/by/2.5/');
    expect(urlLicenza('CC BY 3.0')).toBe('https://creativecommons.org/licenses/by/3.0/');
    expect(urlLicenza('CC BY 4.0')).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(urlLicenza('CC BY-SA 2.0')).toBe('https://creativecommons.org/licenses/by-sa/2.0/');
    expect(urlLicenza('CC BY-SA 3.0')).toBe('https://creativecommons.org/licenses/by-sa/3.0/');
    expect(urlLicenza('CC BY-SA 4.0')).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
    expect(urlLicenza('CC0')).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
    expect(urlLicenza('CC0 1.0')).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
  });

  it('non bada a spazi e maiuscole', () => {
    expect(urlLicenza('  cc  by-sa 4.0 ')).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('per tutto il resto non inventa un link', () => {
    expect(urlLicenza('Pubblico dominio')).toBeNull();
    expect(urlLicenza('Licenza non indicata: video solo incorporato da YouTube')).toBeNull();
    expect(urlLicenza('CC BY-SA 3.0 IT')).toBeNull();
    expect(urlLicenza('CC BY-SA 5.0')).toBeNull();
    expect(urlLicenza('CC BY-NC 4.0')).toBeNull();
    expect(urlLicenza('CC BY-SA')).toBeNull();
    expect(urlLicenza('')).toBeNull();
    expect(urlLicenza(undefined)).toBeNull();
  });

  it('tutte le licenze Creative Commons scritte nei racconti hanno il loro link', () => {
    const cartella = new URL('../content/luoghi/', import.meta.url);
    const licenze = new Set<string>();
    for (const nome of readdirSync(cartella)) {
      if (!nome.endsWith('.json')) continue;
      const racconto = JSON.parse(readFileSync(new URL(nome, cartella), 'utf8')) as Storia;
      for (const m of racconto.media) if (m.licenza) licenze.add(m.licenza);
    }
    const cc = [...licenze].filter((l) => /^CC/i.test(l));
    expect(cc.length).toBeGreaterThan(0);
    for (const l of cc) expect(urlLicenza(l), l).toMatch(/^https:\/\/creativecommons\.org\//);
  });
});

describe('contenuto di una storia', () => {
  const s = storia({
    id: 'prova',
    nome: 'Prova',
    tappe: [
      { anno: '1209', titolo: 'A', testo: '', fonte: { titolo: 'Fonte uno', url: 'https://uno.it/' }, media: 0 },
      { anno: '1569', titolo: 'B', testo: '', fonte: { titolo: 'Fonte due', url: 'https://due.it/' } },
      { anno: '1748', titolo: 'C', testo: '', fonte: { titolo: 'Fonte uno, di nuovo', url: 'https://uno.it/' }, media: 3 },
      { anno: '1948', titolo: 'D', testo: '', fonte: { titolo: 'Fonte due', url: 'https://due.it/' }, media: 9 },
    ],
    media: [
      { tipo: 'immagine', titolo: 'i0', url: 'u', pagina: 'p', autore: 'a', licenza: 'l', alt: 'x' },
      { tipo: 'immagine', titolo: 'i1', url: 'u', pagina: 'p', autore: 'a', licenza: 'l', alt: 'x' },
      { tipo: 'audio', titolo: 'a2', url: 'u', pagina: 'p', autore: 'a', licenza: 'l' },
      { tipo: 'video', titolo: 'v3', url: 'u', pagina: 'p', autore: 'a', licenza: 'l' },
      { tipo: 'immagine', titolo: 'i4', url: 'u', pagina: 'p', autore: 'a', licenza: 'l', alt: 'x' },
    ],
  });

  it('elenca ogni fonte una volta sola', () => {
    expect(fontiUniche(s)).toEqual([
      { titolo: 'Fonte uno', url: 'https://uno.it/' },
      { titolo: 'Fonte due', url: 'https://due.it/' },
    ]);
  });

  it('aggiunge in fondo le fonti delle curiosità, senza ripetere quelle delle tappe', () => {
    const conCuriosita = storia({
      ...s,
      fontiCuriosita: [
        { titolo: 'Fonte uno, ancora', url: 'https://uno.it/' },
        { titolo: 'Fonte tre', url: 'https://tre.it/' },
      ],
    });
    expect(fontiUniche(conCuriosita)).toEqual([
      { titolo: 'Fonte uno', url: 'https://uno.it/' },
      { titolo: 'Fonte due', url: 'https://due.it/' },
      { titolo: 'Fonte tre', url: 'https://tre.it/' },
    ]);
  });

  it('lega a una tappa solo immagini che esistono davvero', () => {
    expect(immagineDellaTappa(s, 0)).toBe(0);
    expect(immagineDellaTappa(s, 1)).toBeNull();
    expect(immagineDellaTappa(s, 2)).toBeNull(); // punta a un video
    expect(immagineDellaTappa(s, 3)).toBeNull(); // punta fuori dalla lista
  });

  it('lascia alla galleria le immagini non usate dalle tappe, e tutti gli audio e i video', () => {
    expect(mediaResidui(s, 'immagine')).toEqual([1, 4]);
    expect(mediaResidui(s, 'audio')).toEqual([2]);
    expect(mediaResidui(s, 'video')).toEqual([3]);
  });

  it('dice a parole quante immagini e quanti video ci sono', () => {
    expect(contoMedia(0)).toBe('');
    expect(contoMedia(1)).toBe('1 immagine');
    expect(contoMedia(13)).toBe('13 immagini');
    expect(contoMedia(13, 3)).toBe('13 immagini e 3 video');
    expect(contoMedia(0, 2)).toBe('2 video');
    expect(contoMedia(4, 2, 1)).toBe('4 immagini, 1 registrazione e 2 video');
  });
});

describe('etichette', () => {
  it('dà un nome leggibile ai tipi di punto', () => {
    expect(etichettaTipo('fermata-bus')).toBe("Fermata dell'autobus");
    expect(etichettaTipo('luogo-storico')).toBe('Luogo storico');
  });

  it('descrive uno strato dai tipi presenti, senza ripetizioni', () => {
    const elementi = [
      { strato: 'cultura' as const, tipo: 'museo' },
      { strato: 'cultura' as const, tipo: 'museo' },
      { strato: 'cultura' as const, tipo: 'chiesa' },
      { strato: 'mobilita' as const, tipo: 'ciclabile' },
    ];
    expect(descriviStrato('cultura', elementi)).toBe('musei, chiese');
    expect(descriviStrato('mobilita', elementi)).toBe('piste ciclabili');
    expect(descriviStrato('ambiente', elementi)).toBe("qualità dell'aria, livello della Brenta");
  });
});

describe('testoPortata', () => {
  it("non aggiunge l'ora se portata e livello sono della stessa lettura", () => {
    expect(testoPortata(51.79, '2026-11-15T00:00:00', '2026-11-15T00:00:00')).toBe('portata 51,8 m³/s');
    expect(testoPortata(51.79, null, '2026-11-15T00:00:00')).toBe('portata 51,8 m³/s');
  });

  it("dice l'ora della portata quando è di una lettura precedente", () => {
    expect(testoPortata(51.79, '2026-11-14T23:50:00', '2026-11-15T00:00:00')).toBe(
      'portata 51,8 m³/s (alle 23:50)',
    );
  });
});

describe('decidiTappe', () => {
  const a = { nome: 'a' };
  const b = { nome: 'b' };

  it('nasconde solo le tappe ancora sotto il bordo', () => {
    const rivelate = new WeakSet<object>();
    expect(
      decidiTappe(
        [
          { bersaglio: a, visibile: true, sottoIlBordo: false },
          { bersaglio: b, visibile: false, sottoIlBordo: true },
        ],
        rivelate,
      ),
    ).toEqual([
      { bersaglio: a, azione: 'mostra' },
      { bersaglio: b, azione: 'nascondi' },
    ]);
    expect(rivelate.has(a)).toBe(true);
    expect(rivelate.has(b)).toBe(false);
  });

  it('non rinasconde una tappa già mostrata, nemmeno nello stesso lotto', () => {
    const rivelate = new WeakSet<object>();
    // Il caso vero: visibile, poi spinta sotto il bordo dal disegno che si carica sopra.
    const azioni = decidiTappe(
      [
        { bersaglio: a, visibile: true, sottoIlBordo: false },
        { bersaglio: a, visibile: false, sottoIlBordo: true },
      ],
      rivelate,
    );
    expect(azioni).toEqual([{ bersaglio: a, azione: 'mostra' }]);
    expect(decidiTappe([{ bersaglio: a, visibile: false, sottoIlBordo: true }], rivelate)).toEqual([]);
  });

  it('mostra una tappa già passata sopra il bordo alto', () => {
    expect(decidiTappe([{ bersaglio: a, visibile: false, sottoIlBordo: false }], new WeakSet())).toEqual([
      { bersaglio: a, azione: 'mostra' },
    ]);
  });
});

describe('filtraPunti', () => {
  const punto = (id: string, tipo: Punto['tipo'], nome: string, altro: Partial<Punto> = {}): Punto => ({
    id,
    strato: tipo === 'fermata-bus' || tipo === 'stazione' ? 'mobilita' : tipo === 'chiesa' ? 'cultura' : 'ambiente',
    tipo,
    nome,
    x: 0,
    y: 0,
    ...altro,
  });
  const punti: Punto[] = [
    punto('aria', 'aria', 'Stazione ARPAV «Bassano»'),
    punto('idro', 'idrometro', 'Idrometro ARPAV', { storia: 'brenta' }),
    punto('cam', 'webcam', 'Webcam di Piazza Libertà'),
    punto('treno', 'stazione', 'Bassano del Grappa'),
    punto('bus1', 'fermata-bus', 'Viale delle Fosse'),
    punto('bus2', 'fermata-bus', 'Via Roma'),
    punto('chiesa', 'chiesa', 'San Donato'),
    punto('duomo', 'chiesa', 'Duomo', { storia: 'castello-ezzelini' }),
  ];

  it('senza ricerca elenca solo dati e servizi: aria, idrometro, webcam, stazione', () => {
    const r = filtraPunti(punti, '');
    expect(r.servizi.map((p) => p.id).sort()).toEqual(['aria', 'cam', 'idro', 'treno']);
    expect(r.altri).toEqual([]);
  });

  it('cercando trova anche gli altri punti senza racconto, per nome o per tipo', () => {
    expect(filtraPunti(punti, 'fermata').altri.map((p) => p.id)).toEqual(['bus2', 'bus1']);
    expect(filtraPunti(punti, 'donato').altri.map((p) => p.id)).toEqual(['chiesa']);
    // Il Duomo ha un racconto: si apre da lì, non compare due volte.
    expect(filtraPunti(punti, 'duomo').altri).toEqual([]);
    expect(filtraPunti(punti, 'aria').servizi.map((p) => p.id)).toEqual(['aria']);
  });

  it('fa trovare la stazione anche cercando i treni, e lo scrive nella voce', () => {
    for (const parola of ['treni', 'treno', 'ritardi', 'partenze', 'arrivi', 'ferrovia', 'stazione', 'Bassano treni']) {
      expect(filtraPunti(punti, parola).servizi.map((p) => p.id), parola).toContain('treno');
    }
    // Le parole dei treni non fanno comparire gli altri punti.
    expect(filtraPunti(punti, 'treni').servizi.map((p) => p.id)).toEqual(['treno']);
    expect(filtraPunti(punti, 'treni').altri).toEqual([]);
    expect(sottoPunto(punti[3])).toBe('Stazione, prossimi treni · strato Mobilità');
    expect(sottoPunto(punti[4])).toBe(`${etichettaTipo('fermata-bus')} · strato Mobilità`);
  });

  it('limita gli altri punti e dice quanti sono in tutto', () => {
    const tanti = Array.from({ length: 60 }, (_, i) => punto(`f${i}`, 'fermata-bus', `Fermata ${i}`));
    const r = filtraPunti(tanti, 'fermata');
    expect(r.altri.length).toBeLessThan(60);
    expect(r.altriInTutto).toBe(60);
  });
});

// ---------------------------------------------------------------------------
// Treni e avvisi: le parti pure
// ---------------------------------------------------------------------------

const ORA = new Date('2026-11-15T08:00:00Z'); // le 09:00 in Italia

function treno(parziale: Partial<Treno> & { numero: string; quando: string }): Treno {
  return { verso: 'partenza', da: 'Bassano del Grappa', a: 'Padova', ritardoMinuti: 0, soppresso: false, ...parziale };
}

describe('tabellone dei treni', () => {
  it('dice lo stato a parole, anche per chi ascolta', () => {
    expect(statoTreno({ ritardoMinuti: 0, soppresso: false })).toEqual({ stato: 'in orario', statoPerEsteso: 'in orario', tono: 'orario' });
    expect(statoTreno({ ritardoMinuti: 7, soppresso: false })).toEqual({ stato: '+7 min', statoPerEsteso: '7 minuti di ritardo', tono: 'ritardo' });
    expect(statoTreno({ ritardoMinuti: 1, soppresso: false }).statoPerEsteso).toBe('1 minuto di ritardo');
    expect(statoTreno({ ritardoMinuti: -2, soppresso: false })).toEqual({ stato: '2 min in anticipo', statoPerEsteso: '2 minuti di anticipo', tono: 'anticipo' });
    // Un treno soppresso è soppresso, qualunque ritardo dichiari.
    expect(statoTreno({ ritardoMinuti: 12, soppresso: true }).stato).toBe('soppresso');
  });

  it("scrive l'ora italiana e divide partenze e arrivi", () => {
    const lettura: LetturaTreni = {
      quando: '2026-11-15T07:59:00Z',
      treni: [
        treno({ numero: '16313', quando: '2026-11-15T08:20:00Z', a: 'Venezia S. Lucia' }),
        treno({ numero: '16320', quando: '2026-11-15T08:27:00Z', verso: 'arrivo', da: 'Venezia S. Lucia', a: 'Bassano del Grappa', ritardoMinuti: 7 }),
        treno({ numero: '5712', quando: '2026-11-15T08:45:00Z', verso: 'transito', da: 'Padova', a: 'Trento', soppresso: true }),
      ],
    };
    const t = tabelloneTreni(lettura, ORA);
    expect(t.vecchio).toBe(false);
    expect(t.partenze).toEqual([
      { ora: '09:20', previsto: '', direzione: 'per Venezia S. Lucia', treno: 'treno 16313', stato: 'in orario', statoPerEsteso: 'in orario', tono: 'orario' },
      { ora: '09:45', previsto: '', direzione: 'per Trento', treno: 'treno 5712', stato: 'soppresso', statoPerEsteso: 'soppresso', tono: 'soppresso' },
    ]);
    // `quando` (09:27) ha già dentro i 7 minuti: l'ora grande è quella dell'orario, 09:20,
    // e l'ora prevista è scritta a parte. Così "09:20 +7 min" non si può leggere come 09:34.
    expect(t.arrivi).toEqual([
      {
        ora: '09:20',
        previsto: 'previsto alle 09:27',
        direzione: 'da Venezia S. Lucia',
        treno: 'treno 16320',
        stato: '+7 min',
        statoPerEsteso: '7 minuti di ritardo, previsto alle 09:27',
        tono: 'ritardo',
      },
    ]);
  });

  it("mostra l'ora dell'orario ufficiale e, a parte, quella prevista", () => {
    const riga = (parziale: Partial<Treno> & { quando: string }) =>
      tabelloneTreni({ quando: ORA.toISOString(), treni: [treno({ numero: '1', ...parziale })] }, ORA).partenze[0];
    // Caso vero: arrivo in orario alle 10:12, previsto alle 10:09 (3 minuti di anticipo).
    expect(riga({ quando: '2026-11-15T09:09:00Z', ritardoMinuti: -3 })).toMatchObject({
      ora: '10:12',
      previsto: 'previsto alle 10:09',
      stato: '3 min in anticipo',
      statoPerEsteso: '3 minuti di anticipo, previsto alle 10:09',
    });
    // Il ritardo nel feed è in secondi: 200 secondi diventano 3 minuti, l'orario resta 09:20.
    expect(riga({ quando: '2026-11-15T08:23:20Z', ritardoMinuti: 3 }).ora).toBe('09:20');
    // In orario e soppresso: nessuna ora prevista. Il soppresso mostra comunque l'orario ufficiale.
    expect(riga({ quando: '2026-11-15T08:20:00Z' }).previsto).toBe('');
    expect(riga({ quando: '2026-11-15T08:32:00Z', ritardoMinuti: 12, soppresso: true })).toMatchObject({ ora: '09:20', previsto: '', statoPerEsteso: 'soppresso' });
    // Un treno di cui non si è letto il numero resta in elenco, e lo si dice.
    expect(riga({ numero: '', quando: '2026-11-15T08:20:00Z' }).treno).toBe('numero non indicato');
  });

  it('mostra al massimo otto treni, i più vicini, e non quelli già passati', () => {
    const treni = Array.from({ length: 12 }, (_, i) =>
      treno({ numero: String(100 + i), quando: new Date(ORA.getTime() + (i - 2) * 20 * 60_000).toISOString(), verso: i % 3 === 0 ? 'arrivo' : 'partenza' }),
    );
    const t = tabelloneTreni({ quando: ORA.toISOString(), treni }, ORA);
    const numeri = [...t.partenze, ...t.arrivi].map((r) => r.treno).sort();
    expect(numeri).toHaveLength(8);
    // I primi due sono di 40 e 20 minuti fa: fuori. Dal terzo (adesso) in poi, otto treni.
    expect(numeri).toEqual(['treno 102', 'treno 103', 'treno 104', 'treno 105', 'treno 106', 'treno 107', 'treno 108', 'treno 109']);
    // Un treno di due minuti fa resta ancora un momento in elenco.
    const appena = tabelloneTreni({ quando: ORA.toISOString(), treni: [treno({ numero: '1', quando: '2026-11-15T07:58:00Z' })] }, ORA);
    expect(appena.partenze).toHaveLength(1);
  });

  it('non scrive mai un nome che non ha e avvisa se i dati sono vecchi', () => {
    const t = tabelloneTreni(
      {
        quando: '2026-11-15T07:30:00Z',
        treni: [
          treno({ numero: '1', quando: '2026-11-15T08:10:00Z', a: null }),
          treno({ numero: '2', quando: '2026-11-15T08:20:00Z', verso: 'arrivo', da: null }),
        ],
      },
      ORA,
    );
    expect(t.partenze[0].direzione).toBe('destinazione non indicata');
    expect(t.arrivi[0].direzione).toBe('provenienza non indicata');
    expect(t.vecchio).toBe(true);
  });
});

const avviso = (tipo: Avviso['tipo'], strada: string, quando: string): Avviso => ({
  tipo,
  strada,
  testo: `Testo finto per ${strada}`,
  quando,
  fonte: tipo === 'evento' ? 'CCISS Viaggiare Informati' : 'Vi.abilità (Provincia di Vicenza)',
  url: tipo === 'evento' ? 'https://www.cciss.it/' : 'https://vi-abilita.it/finta/',
});

describe('scelta degli avvisi', () => {
  const avvisi: Avviso[] = [
    avviso('ordinanza', 'S.P. 52 Bassanese', '2026-10-01T09:00:00Z'),
    avviso('evento', 'SS47 della Valsugana', '2026-11-15T06:00:00Z'),
    avviso('evento', 'SS248 Schiavonesca', '2026-11-14T07:59:59Z'),
    avviso('evento', 'SS47 della Valsugana, ieri', '2026-11-14T08:00:00Z'),
    avviso('ordinanza', 'S.P. 248 Marosticana', '2026-11-10T09:00:00Z'),
  ];

  it('tiene solo gli eventi delle ultime 24 ore, i più recenti prima', () => {
    const { eventi } = scegliAvvisi(avvisi, ORA);
    expect(eventi.map((a) => a.strada)).toEqual(['SS47 della Valsugana', 'SS47 della Valsugana, ieri']);
  });

  it('tiene tutte le ordinanze, anche vecchie, le più recenti prima', () => {
    const { ordinanze } = scegliAvvisi(avvisi, ORA);
    expect(ordinanze.map((a) => a.strada)).toEqual(['S.P. 248 Marosticana', 'S.P. 52 Bassanese']);
  });

  it('scarta gli eventi senza una data leggibile e le voci rotte', () => {
    const rotti = [avviso('evento', 'Senza data', 'ieri'), null, { tipo: 'evento' }] as unknown as Avviso[];
    expect(scegliAvvisi(rotti, ORA)).toEqual({ eventi: [], ordinanze: [] });
    expect(scegliAvvisi([], ORA)).toEqual({ eventi: [], ordinanze: [] });
  });

  it('tiene gli eventi dati in corso dalla fonte, anche vecchi, solo se la fotografia è recente', () => {
    const lungo: Avviso = { ...avviso('evento', 'SP73 (VI) Campesana Valvecchia', '2026-10-12T08:41:00Z'), attivo: true };
    const ieri: Avviso = { ...avviso('evento', 'SS245 Castellana', '2026-11-13T00:00:00Z'), attivo: true };
    const fresca = new Date(ORA.getTime() - 60 * 60 * 1000).toISOString();
    const vecchia = new Date(ORA.getTime() - 25 * 60 * 60 * 1000).toISOString();
    expect(scegliAvvisi([lungo, ieri], ORA, fresca).eventi.map((a) => a.strada)).toEqual(['SS245 Castellana', 'SP73 (VI) Campesana Valvecchia']);
    expect(scegliAvvisi([lungo, ieri], ORA, vecchia).eventi).toEqual([]);
    expect(scegliAvvisi([lungo, ieri], ORA).eventi).toEqual([]);
    expect(scegliAvvisi([lungo], ORA, 'ieri').eventi).toEqual([]);
    // `attivo` vale solo se è proprio true.
    const finto = { ...lungo, attivo: 'sì' } as unknown as Avviso;
    expect(scegliAvvisi([finto], ORA, fresca).eventi).toEqual([]);
  });

  it('con una fotografia vecchia non dice che non ci sono avvisi se ne nasconde', () => {
    const lungo: Avviso = { ...avviso('evento', 'SP73 (VI) Campesana Valvecchia', '2026-10-12T08:41:00Z'), attivo: true };
    const vecchia = new Date(ORA.getTime() - 25 * 60 * 60 * 1000).toISOString();
    const q = quadroAvvisi({ generato: vecchia, fonti: [], avvisi: [lungo] }, ORA);
    expect(q.eventi).toEqual([]);
    expect(q.eventiNascosti).toBe(1);
    expect(q.nascosti).toBe("C'è 1 evento sulle strade che non mostriamo: la fotografia ha più di 24 ore e non sappiamo se vale ancora.");
    expect(q.vuoto).toContain('non ci sono avvisi che possiamo ancora mostrare');
    expect(q.vuoto).not.toContain('non ci sono avvisi per la zona di Bassano');
    expect(q.riassunto).toContain(q.nascosti);
    const due = quadroAvvisi({ generato: vecchia, fonti: [], avvisi: [lungo, { ...lungo, strada: 'SS47 della Valsugana', testo: 'Altro' }] }, ORA);
    expect(due.nascosti).toBe('Ci sono 2 eventi sulle strade che non mostriamo: la fotografia ha più di 24 ore e non sappiamo se valgono ancora.');
    // Con la fotografia fresca lo stesso evento si mostra e non c'è nulla di nascosto.
    const fresca = quadroAvvisi({ generato: new Date(ORA.getTime() - 3600_000).toISOString(), fonti: [], avvisi: [lungo] }, ORA);
    expect(fresca.eventi).toHaveLength(1);
    expect(fresca.eventiNascosti).toBe(0);
    expect(fresca.nascosti).toBe('');
  });

  it("fa trovare la voce dell'elenco con le parole giuste", () => {
    expect(trovaVoceAvvisi('traffico adesso')).toBe(true);
    expect(trovaVoceAvvisi('tempo reale')).toBe(true);
    expect(trovaVoceAvvisi('')).toBe(true);
    expect(trovaVoceAvvisi('avvisi')).toBe(true);
    expect(trovaVoceAvvisi('Viabilità')).toBe(true);
    expect(trovaVoceAvvisi('strade lavori')).toBe(true);
    expect(trovaVoceAvvisi('traffico')).toBe(true);
    for (const parola of ['ordinanza', 'ordinanze', 'code', 'incidenti', 'chiusure', 'cantieri']) {
      expect(trovaVoceAvvisi(parola), parola).toBe(true);
    }
    expect(trovaVoceAvvisi('ponte')).toBe(false);
    expect(trovaVoceAvvisi('treni')).toBe(false);
  });
});

describe('quadro degli avvisi', () => {
  const FONTI = [
    { nome: 'CCISS Viaggiare Informati', url: 'https://www.cciss.it/', licenza: 'x' },
    { nome: 'Vi.abilità (Provincia di Vicenza)', url: 'https://vi-abilita.it/', licenza: 'x' },
  ];
  const avvisi: Avviso[] = [
    avviso('evento', 'SS47 della Valsugana', '2026-11-15T06:00:00Z'),
    avviso('ordinanza', 'S.P. 248 Marosticana', '2026-11-10T09:00:00Z'),
    avviso('ordinanza', 'S.P. 52 Bassanese', '2026-08-01T09:00:00Z'),
  ];

  it('con una fotografia di oggi e tutte e due le fonti non segnala nulla', () => {
    const q = quadroAvvisi({ generato: '2026-11-15T07:30:00Z', fonti: FONTI, avvisi }, ORA);
    expect(q.vecchia).toBe(false);
    expect(q.mancanti).toEqual([]);
    expect(q.eventi).toHaveLength(1);
    expect(q.ordinanze).toHaveLength(2);
    expect(q.riassunto).toBe('3 avvisi nella fotografia del 15 novembre 2026, ore 08:30.');
  });

  it('dice che la fotografia è vecchia, e non mostra ordinanze pubblicate da più di 120 giorni', () => {
    // Due mesi dopo: l'evento è scaduto, l'ordinanza di agosto ha più di 120 giorni.
    const q = quadroAvvisi({ generato: '2026-11-15T07:30:00Z', fonti: FONTI, avvisi }, new Date('2027-01-15T08:00:00Z'));
    expect(q.vecchia).toBe(true);
    expect(q.eventi).toEqual([]);
    expect(q.ordinanze.map((a) => a.strada)).toEqual(['S.P. 248 Marosticana']);
    expect(q.riassunto).toBe('1 avviso nella fotografia del 15 novembre 2026, ore 08:30.');
    // 24 ore esatte non sono ancora "vecchia"; una data illeggibile sì.
    expect(quadroAvvisi({ generato: '2026-11-14T08:00:00Z', fonti: FONTI, avvisi: [] }, ORA).vecchia).toBe(false);
    expect(quadroAvvisi({ generato: 'boh', fonti: FONTI, avvisi: [] }, ORA).vecchia).toBe(true);
  });

  it('senza avvisi parla della fotografia, non di "questo momento"', () => {
    const q = quadroAvvisi({ generato: '2026-11-12T07:30:00Z', fonti: FONTI, avvisi: [avvisi[0]] }, new Date('2026-11-17T08:00:00Z'));
    expect(q.vuoto).toBe('Nella fotografia del 12 novembre 2026, ore 08:30 non ci sono avvisi per la zona di Bassano.');
    expect(q.riassunto).toBe(q.vuoto);
    expect(q.vuoto).not.toMatch(/in questo momento/);
  });

  it('dice quale fonte manca nella fotografia', () => {
    const soloViabilita = quadroAvvisi({ generato: '2026-11-15T07:30:00Z', fonti: [FONTI[1]], avvisi }, ORA);
    expect(soloViabilita.mancanti.map((f) => f.breve)).toEqual(['CCISS']);
    const soloCciss = quadroAvvisi({ generato: '2026-11-15T07:30:00Z', fonti: [FONTI[0]], avvisi }, ORA);
    expect(soloCciss.mancanti.map((f) => f.cosa)).toEqual(['le ordinanze sulle strade provinciali']);
  });
});

// ---------------------------------------------------------------------------
// Schede: stazione e avvisi. Il progetto non ha un DOM per i test: qui ce n'è uno
// finto, piccolo, con il poco che serve a `el`, `svg` e alle schede.
// ---------------------------------------------------------------------------

class Finto {
  figli: (Finto | string)[] = [];
  attributi = new Map<string, string>();
  ascolti = new Map<string, ((evento?: unknown) => void)[]>();
  /** Quanto basta di classList, dataset e proprietà per montare tutta l'interfaccia. */
  dataset: Record<string, string> = {};
  value = '';
  scrollTop = 0;
  open = false;
  classList = {
    add: (...classi: string[]): void => {
      const tutte = new Set([...(this.getAttribute('class') ?? '').split(' ').filter(Boolean), ...classi]);
      this.setAttribute('class', [...tutte].join(' '));
    },
    remove: (...classi: string[]): void => {
      this.setAttribute('class', (this.getAttribute('class') ?? '').split(' ').filter((c) => c && !classi.includes(c)).join(' '));
    },
  };
  constructor(readonly tag: string) {}
  get hidden(): boolean {
    return this.attributi.has('hidden');
  }
  set hidden(nascosto: boolean) {
    if (nascosto) this.attributi.set('hidden', '');
    else this.attributi.delete('hidden');
  }
  /** Gli eventi lanciati sul nodo, in ordine: qui non risalgono e non scendono. */
  lanciati: { type: string; detail?: unknown }[] = [];
  dispatchEvent(evento: { type: string; detail?: unknown }): boolean {
    this.lanciati.push(evento);
    this.emetti(evento.type, evento);
    return true;
  }
  querySelectorAll(tag: string): Finto[] {
    return this.conTag(tag);
  }
  setAttribute(nome: string, valore: string): void {
    this.attributi.set(nome, String(valore));
  }
  getAttribute(nome: string): string | null {
    return this.attributi.get(nome) ?? null;
  }
  removeAttribute(nome: string): void {
    this.attributi.delete(nome);
  }
  get id(): string {
    return this.attributi.get('id') ?? '';
  }
  append(...nodi: (Finto | string)[]): void {
    this.figli.push(...nodi);
  }
  replaceChildren(...nodi: (Finto | string)[]): void {
    this.figli = [...nodi];
  }
  get childElementCount(): number {
    return this.figli.filter((f) => typeof f !== 'string').length;
  }
  addEventListener(tipo: string, ascolto: (evento?: unknown) => void): void {
    this.ascolti.set(tipo, [...(this.ascolti.get(tipo) ?? []), ascolto]);
  }
  emetti(tipo: string, evento?: unknown): void {
    for (const a of this.ascolti.get(tipo) ?? []) a(evento);
  }
  click(): void {
    this.emetti('click');
  }
  /** Un tasto premuto sul nodo. Restituisce l'evento, per vedere se è stato fermato. */
  premi(key: string): { key: string; fermato: boolean } {
    const evento = { key, fermato: false, preventDefault: () => void (evento.fermato = true) };
    this.emetti('keydown', evento);
    return evento;
  }
  /** Come nel browser: il fuoco va al nodo e `document.activeElement` lo segue. */
  focus(): void {
    fuoco.attivo = this;
  }
  contains(altro: Finto | null): boolean {
    return altro === this || (altro !== null && this.trova((n) => n === altro).length > 0);
  }
  get textContent(): string {
    return this.figli.map((f) => (typeof f === 'string' ? f : f.textContent)).join('');
  }
  set textContent(testo: string) {
    this.figli = testo === '' ? [] : [testo];
  }
  /** Tutti i discendenti che passano la prova, in ordine di documento. */
  trova(prova: (n: Finto) => boolean): Finto[] {
    const trovati: Finto[] = [];
    for (const f of this.figli) {
      if (typeof f === 'string') continue;
      if (prova(f)) trovati.push(f);
      trovati.push(...f.trova(prova));
    }
    return trovati;
  }
  conClasse(classe: string): Finto[] {
    return this.trova((n) => (n.getAttribute('class') ?? '').split(' ').includes(classe));
  }
  conTag(tag: string): Finto[] {
    return this.trova((n) => n.tag === tag);
  }
}

/** Il nodo che ha il fuoco nel DOM finto. Togliere dal DOM il nodo attivo lo riporta al "body" (null). */
const fuoco: { attivo: Finto | null } = { attivo: null };

const comeFinto = (nodo: unknown): Finto => nodo as Finto;
/** Lascia finire le promesse in sospeso. */
const respira = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('schede con dati in diretta', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(ORA);
    fuoco.attivo = null;
    vi.stubGlobal('document', {
      createElement: (tag: string) => new Finto(tag),
      createElementNS: (_spazio: string, tag: string) => new Finto(tag),
      get activeElement() {
        return fuoco.attivo;
      },
    });
    for (const finta of Object.values(live)) finta.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const STAZIONE: Punto = {
    id: 'treno',
    strato: 'mobilita',
    tipo: 'stazione',
    nome: 'Bassano del Grappa',
    x: 0,
    y: 0,
    nota: 'Stazione ferroviaria',
  };
  const LETTURA: LetturaTreni = {
    quando: '2026-11-15T07:59:00Z',
    treni: [
      treno({ numero: '16313', quando: '2026-11-15T08:20:00Z', a: 'Venezia S. Lucia' }),
      treno({ numero: '16320', quando: '2026-11-15T08:27:00Z', verso: 'arrivo', da: 'Padova', a: 'Bassano del Grappa', ritardoMinuti: 7 }),
      treno({ numero: '5712', quando: '2026-11-15T08:45:00Z', verso: 'transito', a: 'Trento', soppresso: true }),
    ],
  };

  it('la scheda del cartello spiega dove sta e porta a tutti gli avvisi', () => {
    const p: Punto = {
      id: 'avviso-1',
      strato: 'mobilita',
      tipo: 'avviso',
      nome: 'SP73 (VI) Campesana Valvecchia',
      x: 0,
      y: 0,
      nota: 'Tratto chiuso causa lavori',
      url: 'https://www.cciss.it/web/cciss/situazione-della-viabilita',
    };
    const apriAvvisi = vi.fn();
    const nodo = comeFinto(creaScheda(p, undefined, apriAvvisi).nodo);
    expect(nodo.textContent).toContain('Avviso sulla strada');
    expect(nodo.textContent).toContain(NOTA_CARTELLO);
    const bottone = nodo.trova((n) => n.tag === 'button' && n.textContent === 'Tutti gli avvisi')[0];
    bottone.click();
    expect(apriAvvisi).toHaveBeenCalledOnce();
    expect(nodo.trova((n) => n.tag === 'a')[0].textContent).toContain('Apri la mappa del CCISS');
  });
  describe('scheda della stazione', () => {
    it('mentre legge lo dice, e sotto spiega sempre da dove vengono i ritardi', () => {
      live.leggiTreni.mockReturnValue(new Promise(() => {}));
      const scheda = comeFinto(creaScheda(STAZIONE).nodo);
      const [stato] = scheda.conClasse('adesso-stato');
      // L'elenco non è una zona viva: a chi ascolta arriva solo la riga breve dell'annuncio.
      expect(stato.getAttribute('aria-live')).toBeNull();
      expect(stato.getAttribute('aria-busy')).toBe('true');
      expect(stato.textContent).toContain('Leggo i prossimi treni');
      const [annuncio] = comeFinto(scheda.conClasse('adesso-treni')[0]).trova((n) => n.getAttribute('role') === 'status');
      expect(annuncio.textContent).toBe('Leggo i prossimi treni…');
      expect(scheda.conClasse('treno')).toHaveLength(0);
      expect(scheda.textContent).toContain(
        "Ritardi dichiarati dall'operatore, rielaborati da BusOne. Non è un servizio ufficiale: per partire controlla i canali di Trenitalia.",
      );
      // Che ora è quella scritta, e che l'elenco può non essere completo.
      expect(scheda.textContent).toContain("L'ora a sinistra è quella dell'orario ufficiale.");
      expect(scheda.textContent).toContain("L'elenco può non essere completo: un treno soppresso, o senza dati in diretta, può non comparire.");
      const link = scheda.conTag('a').map((a) => a.getAttribute('href'));
      expect(link).toContain('https://busone.app/');
    });

    it('mostra partenze e arrivi con ora, direzione, numero e stato', async () => {
      live.leggiTreni.mockResolvedValue(LETTURA);
      const scheda = comeFinto(creaScheda(STAZIONE).nodo);
      await respira();
      const [stato] = scheda.conClasse('adesso-stato');
      expect(stato.getAttribute('aria-busy')).toBeNull();
      expect(scheda.conClasse('treni-titolo').map((t) => t.textContent)).toEqual(['Partenze', 'Arrivi']);
      const righe = scheda.conClasse('treno').map((r) =>
        ['treno-ora', 'treno-direzione', 'treno-numero', 'treno-stato'].map((classe) => r.conClasse(classe)[0].textContent),
      );
      expect(righe[0]).toEqual(['09:20', 'per Venezia S. Lucia', 'treno 16313', 'in orario']);
      expect(righe[1]).toEqual(['09:45', 'per Trento', 'treno 5712', 'soppresso']);
      // Letta di fila, una riga resta comprensibile.
      expect(scheda.conClasse('treno')[0].textContent).toContain('per Venezia S. Lucia treno 16313');
      // Il ritardo è scritto, e detto per intero a chi ascolta: non è affidato al colore.
      const ritardo = scheda.conClasse('treno-ritardo')[0];
      expect(ritardo.textContent).toContain('+7 min');
      // L'ora grande è quella dell'orario (09:20), quella prevista è scritta a parte.
      expect(scheda.conClasse('treno')[2].conClasse('treno-ora')[0].textContent).toBe('09:20');
      expect(ritardo.conClasse('treno-previsto')[0].textContent).toBe('previsto alle 09:27');
      expect(ritardo.conClasse('solo-lettori')[0].textContent).toBe('7 minuti di ritardo, previsto alle 09:27');
      // A chi ascolta si annuncia una frase, non tutte le righe.
      const [annuncio] = scheda.trova((n) => n.getAttribute('role') === 'status');
      expect(annuncio.textContent).toBe('3 treni nelle prossime ore.');
      expect(scheda.textContent).toContain('da Padova');
      expect(scheda.textContent).toContain('Dati emessi da BusOne alle 08:59.');
      expect(scheda.textContent).not.toContain('non sono recenti');
    });

    it('se non ci sono treni lo dice, senza righe vuote', async () => {
      live.leggiTreni.mockResolvedValue({ quando: '2026-11-15T07:59:00Z', treni: [] });
      const scheda = comeFinto(creaScheda(STAZIONE).nodo);
      await respira();
      expect(scheda.conClasse('treno')).toHaveLength(0);
      expect(scheda.textContent).toContain('non ci sono treni a Bassano nelle prossime ore');
    });

    it('se la rete fallisce lo dice, non mostra numeri e offre «Riprova»', async () => {
      live.leggiTreni.mockRejectedValueOnce(new Error('rete assente')).mockResolvedValueOnce(LETTURA);
      const scheda = comeFinto(creaScheda(STAZIONE).nodo);
      await respira();
      const [stato] = scheda.conClasse('adesso-stato');
      expect(stato.textContent).toContain('non riusciamo a leggere i treni');
      expect(stato.textContent).not.toMatch(/\d/);
      expect(scheda.conClasse('treno')).toHaveLength(0);
      const [riprova] = stato.conTag('button');
      expect(riprova.textContent).toBe('Riprova');

      expect(scheda.trova((n) => n.getAttribute('role') === 'status')[0].textContent).toBe('In questo momento non riusciamo a leggere i treni.');

      // Chi preme «Riprova» da tastiera ha il fuoco sul bottone, che sta per sparire: il
      // fuoco resta nel riquadro invece di cadere sul body.
      riprova.focus();
      riprova.click();
      expect(fuoco.attivo).toBe(stato);
      expect(stato.getAttribute('tabindex')).toBe('-1');
      expect(stato.textContent).toContain('Leggo i prossimi treni');
      await respira();
      expect(live.leggiTreni).toHaveBeenCalledTimes(2);
      expect(scheda.conClasse('treno')).toHaveLength(3);
    });

    it('il fuoco non si sposta se non era dentro il riquadro', () => {
      const dentro = new Finto('div');
      const bottone = new Finto('button');
      const fuori = new Finto('button');
      dentro.append(bottone);
      fuoco.attivo = fuori;
      tieniFuoco(dentro as unknown as HTMLElement);
      expect(fuoco.attivo).toBe(fuori);
      fuoco.attivo = bottone;
      tieniFuoco(dentro as unknown as HTMLElement);
      expect(fuoco.attivo).toBe(dentro);
    });

    it('gli altri punti non hanno il riquadro dei treni', () => {
      const scheda = comeFinto(creaScheda({ ...STAZIONE, id: 'bus', tipo: 'fermata-bus', nome: 'Viale delle Fosse' }).nodo);
      expect(scheda.conClasse('adesso-treni')).toHaveLength(0);
      expect(live.leggiTreni).not.toHaveBeenCalled();
    });
  });

  describe('scheda degli avvisi', () => {
    const DATI: DatiAvvisi = {
      generato: '2026-11-15T07:30:00Z',
      fonti: [
        { nome: 'CCISS Viaggiare Informati', url: 'https://www.cciss.it/', licenza: 'Non dichiarata: citazione breve con link alla fonte' },
        { nome: 'Vi.abilità (Provincia di Vicenza)', url: 'https://vi-abilita.it/', licenza: 'Non dichiarata: citazione breve con link alla fonte' },
      ],
      avvisi: [
        avviso('ordinanza', 'S.P. 52 Bassanese', '2026-10-20T09:00:00Z'),
        avviso('evento', 'SS47 della Valsugana', '2026-11-15T06:00:00Z'),
        avviso('evento', 'SS248 Schiavonesca', '2026-11-13T06:00:00Z'),
      ],
    };

    it('mostra prima gli eventi, poi le ordinanze, con il link alla fonte', async () => {
      live.leggiAvvisi.mockResolvedValue(DATI);
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      expect(scheda.textContent).toContain('Sono avvisi pubblicati dagli enti, non il traffico in tempo reale.');
      await respira();
      expect(scheda.textContent).toContain('Fotografia del 15 novembre 2026, ore 08:30.');
      expect(scheda.conClasse('avviso-strada').map((s) => s.textContent)).toEqual(['SS47 della Valsugana', 'S.P. 52 Bassanese']);
      // L'evento di due giorni fa non si mostra (la SS248 compare solo nel riquadro dei link).
      expect(scheda.conClasse('avvisi-stato')[0].textContent).not.toContain('SS248');
      const [primo] = scheda.conClasse('avviso');
      expect(primo.textContent).toContain('Testo finto per SS47 della Valsugana');
      expect(primo.textContent).toContain('CCISS Viaggiare Informati');
      expect(primo.textContent).toContain('ore 07:00');
      // Fotografia di mezz'ora fa, con tutte e due le fonti: nessun avvertimento.
      expect(scheda.conClasse('lettura-avviso')).toHaveLength(0);
      // La lista non è una zona viva; a chi ascolta arriva una frase breve.
      const [stato] = scheda.conClasse('avvisi-stato');
      expect(stato.getAttribute('aria-live')).toBeNull();
      expect(scheda.trova((n) => n.getAttribute('role') === 'status')[0].textContent).toBe(
        '2 avvisi nella fotografia del 15 novembre 2026, ore 08:30.',
      );
      // I link hanno lo stesso testo a vista, ma a chi ascolta dicono la strada.
      expect(scheda.conClasse('avviso').map((v) => v.conTag('a')[0].textContent)).toEqual([
        'Leggi alla fonte: SS47 della Valsugana (si apre in una nuova scheda)',
        'Leggi alla fonte: S.P. 52 Bassanese (si apre in una nuova scheda)',
      ]);
      for (const voce of scheda.conClasse('avviso')) {
        const [link] = voce.conTag('a');
        expect(link.textContent).toContain('Leggi alla fonte');
        expect(link.conClasse('solo-lettori')[0].textContent).toMatch(/^: /);
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toContain('noopener');
      }
      expect(scheda.conClasse('avviso')[1].conTag('a')[0].getAttribute('href')).toBe('https://vi-abilita.it/finta/');
    });

    it('in cima c\'è «Traffico adesso»: dice cosa non mostriamo e porta ai servizi esterni', async () => {
      live.leggiAvvisi.mockRejectedValue(new Error('rete'));
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      await respira();
      // Il riquadro resta anche se la fotografia non arriva.
      const [riquadro] = scheda.conClasse('traffico-adesso');
      expect(riquadro.textContent).toContain('Traffico adesso');
      expect(riquadro.textContent).toContain(TRAFFICO_ADESSO);
      expect(riquadro.textContent).toContain('siti esterni');
      const link = riquadro.conTag('a');
      expect(link.map((a) => a.getAttribute('href'))).toEqual(LINK_TRAFFICO.map((l) => l.url));
      for (const a of link) {
        expect(a.getAttribute('target')).toBe('_blank');
        expect(a.getAttribute('rel')).toContain('noreferrer');
      }
    });

    it('gli eventi dati in corso dal CCISS si mostrano anche se pubblicati da settimane', async () => {
      live.leggiAvvisi.mockResolvedValue({
        ...DATI,
        avvisi: [{ ...avviso('evento', 'SP73 (VI) Campesana Valvecchia', '2026-10-12T08:41:00Z'), attivo: true }],
      });
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      await respira();
      expect(scheda.conClasse('avviso-strada').map((s) => s.textContent)).toEqual(['SP73 (VI) Campesana Valvecchia']);
      expect(scheda.textContent).toContain('quando è stata fatta la fotografia');
      expect(scheda.textContent).not.toContain('nelle ultime 24 ore');
    });

    it('senza avvisi validi lo dice, e la data della fotografia resta', async () => {
      live.leggiAvvisi.mockResolvedValue({ ...DATI, avvisi: [avviso('evento', 'SS248 Schiavonesca', '2026-11-13T06:00:00Z')] });
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      await respira();
      expect(scheda.conClasse('avviso')).toHaveLength(0);
      expect(scheda.conClasse('avvisi-vuoto')[0].textContent).toBe(
        'Nella fotografia del 15 novembre 2026, ore 08:30 non ci sono avvisi per la zona di Bassano.',
      );
      expect(scheda.textContent).not.toContain('in questo momento');
      expect(scheda.textContent).toContain('Fotografia del 15 novembre 2026, ore 08:30.');
    });

    it('se la fotografia ha più di un giorno lo dice e rimanda ai siti delle fonti', async () => {
      // Tre giorni dopo la fotografia.
      vi.setSystemTime(new Date('2026-11-18T08:00:00Z'));
      live.leggiAvvisi.mockResolvedValue(DATI);
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      await respira();
      const [avvertimento] = scheda.conClasse('lettura-avviso');
      expect(avvertimento.textContent).toContain('Attenzione: questa fotografia non è recente. Per la situazione di adesso guarda i siti delle fonti.');
      expect(avvertimento.conTag('a').map((a) => a.getAttribute('href'))).toEqual(['https://www.cciss.it/', 'https://vi-abilita.it/']);
      // Gli eventi sono tutti scaduti: resta l'ordinanza, e nessuna frase sul presente.
      expect(scheda.conClasse('avviso-strada').map((s) => s.textContent)).toEqual(['S.P. 52 Bassanese']);
      expect(scheda.textContent).toContain('negli ultimi 120 giorni, fino al giorno della fotografia');
      expect(scheda.trova((n) => n.getAttribute('role') === 'status')[0].textContent).toContain('questa fotografia non è recente');
    });

    it('se nella fotografia manca una fonte lo dice, con il link al suo sito', async () => {
      live.leggiAvvisi.mockResolvedValue({ ...DATI, fonti: [DATI.fonti[1]], avvisi: [DATI.avvisi[0]] });
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      await respira();
      const [avvertimento] = scheda.conClasse('lettura-avviso');
      expect(avvertimento.textContent).toContain('In questa fotografia mancano gli eventi di traffico: non siamo riusciti a leggere CCISS.');
      expect(avvertimento.conTag('a')[0].getAttribute('href')).toBe('https://www.cciss.it/');
      expect(scheda.conClasse('avviso')).toHaveLength(1);
    });

    it('se il file manca lo dice e offre «Riprova»', async () => {
      live.leggiAvvisi.mockRejectedValueOnce(new Error('404')).mockResolvedValueOnce(DATI);
      const scheda = comeFinto(creaSchedaAvvisi().nodo);
      await respira();
      expect(scheda.textContent).toContain('La fotografia degli avvisi non è disponibile');
      expect(scheda.conClasse('avviso')).toHaveLength(0);
      const [stato] = scheda.conClasse('avvisi-stato');
      const [riprova] = scheda.conTag('button');
      riprova.focus();
      riprova.click();
      // Il fuoco non cade sul body quando il bottone sparisce.
      expect(fuoco.attivo).toBe(stato);
      await respira();
      expect(scheda.conClasse('avviso')).toHaveLength(2);
    });
  });
});

// ---------------------------------------------------------------------------
// Luce della mappa e aria in breve: il gruppo in basso a sinistra
// ---------------------------------------------------------------------------

describe('luce della mappa e aria in breve', () => {
  // A Bassano, il 15 novembre: mattina piena, sole basso che scende, notte.
  const MATTINA = new Date('2026-11-15T09:30:00Z');
  const POMERIGGIO = new Date('2026-11-15T14:00:00Z');
  const SERA = new Date('2026-11-15T22:00:00Z');

  const ARIA: DatiAria = {
    generato: '2026-11-14T22:54:54.138Z',
    stazione: 'Bassano (ARPAV, codice 500000106)',
    fonte: { nome: 'ARPAV', url: 'https://www2.arpa.veneto.it/aria-json/exported/aria/data.json', licenza: 'CC BY 4.0' },
    misure: [
      { inquinante: 'Ozono (media oraria)', valore: 36.4, unita: 'µg/m³', quando: '2026-11-14T22:00:00' },
      { inquinante: 'PM10 (media giornaliera)', valore: 13.7, unita: 'µg/m³', quando: '2026-11-13' },
    ],
  };
  const CENTRALINA: Punto = {
    id: 'arpav-aria-bassano',
    strato: 'ambiente',
    tipo: 'aria',
    nome: 'Stazione ARPAV «Bassano»',
    x: 106.4,
    y: -781.6,
    nota: "Centralina ARPAV per la qualità dell'aria.",
  };
  const STRATI: DatiStrati = { fonti: [], punti: [CENTRALINA], linee: [] };

  let memoria: Map<string, string>;
  let ora: Date;
  const adesso = (): Date => ora;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(MATTINA);
    ora = MATTINA;
    fuoco.attivo = null;
    memoria = new Map();
    vi.stubGlobal('document', {
      createElement: (tag: string) => new Finto(tag),
      createElementNS: (_spazio: string, tag: string) => new Finto(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
      visibilityState: 'visible',
      get activeElement() {
        return fuoco.attivo;
      },
    });
    vi.stubGlobal('HTMLElement', Finto);
    vi.stubGlobal('localStorage', {
      getItem: (chiave: string) => memoria.get(chiave) ?? null,
      setItem: (chiave: string, valore: string) => void memoria.set(chiave, valore),
    });
    for (const finta of Object.values(live)) finta.mockReset();
    live.leggiAria.mockResolvedValue(ARIA);
    live.leggiMeteo.mockRejectedValue(new Error('nessuna rete nei test'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** Monta tutta l'interfaccia su una radice finta. */
  const monta = (strati: DatiStrati = STRATI) => {
    const radice = new Finto('div');
    const alCambioLuce = vi.fn<(luce: Luce) => void>();
    const ui = creaUI({
      radice: radice as unknown as HTMLElement,
      storie: [],
      strati,
      alCambioStrato: () => {},
      alVaiA: () => {},
      allaChiusura: () => {},
      alCambioLuce,
      adesso,
    });
    const [gruppo] = radice.trova((n) => n.getAttribute('role') === 'radiogroup');
    const scelta = (nome: string): Finto => gruppo.trova((n) => n.getAttribute('data-luce') === nome)[0];
    const scelte = (): string[] =>
      gruppo.trova((n) => n.getAttribute('role') === 'radio' && n.getAttribute('aria-checked') === 'true').map((n) => n.getAttribute('data-luce') ?? '');
    return { radice, ui, alCambioLuce, gruppo, scelta, scelte };
  };

  it('le ore di prova danno le tre luci', () => {
    expect([MATTINA, POMERIGGIO, SERA].map(luceAdesso)).toEqual(['giorno', 'pomeriggio', 'notte']);
  });

  describe('selettore della luce', () => {
    it("all'avvio vale «Adesso» e la mappa riceve una volta la luce di quell'ora", () => {
      ora = SERA;
      const { radice, alCambioLuce, gruppo, scelta, scelte } = monta();
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
      expect(alCambioLuce).toHaveBeenCalledWith(luceAdesso(SERA));
      expect(alCambioLuce).toHaveBeenCalledWith('notte');
      expect(radice.dataset.luce).toBe('notte');
      // Quattro scelte esclusive, con il nome per chi ascolta.
      expect(gruppo.getAttribute('aria-label')).toBe('Luce della mappa');
      expect(gruppo.trova((n) => n.getAttribute('role') === 'radio').map((n) => n.conClasse('luce-nome')[0].textContent)).toEqual([
        'Adesso',
        'Giorno',
        'Pomeriggio',
        'Notte',
      ]);
      expect(scelte()).toEqual(['adesso']);
      // Accanto ad «Adesso» c'è la luce in corso.
      expect(scelta('adesso').textContent).toBe('Adesso · notte');
      expect(scelta('notte').textContent).toBe('Notte');
      // Un solo bottone nel giro di Tab.
      expect(gruppo.trova((n) => n.getAttribute('tabindex') === '0').map((n) => n.getAttribute('data-luce'))).toEqual(['adesso']);
    });

    it('scegliendo «Notte» la mappa diventa notturna e la scelta si ricorda', () => {
      const { radice, alCambioLuce, scelta, scelte } = monta();
      expect(alCambioLuce).toHaveBeenLastCalledWith('giorno');
      scelta('notte').click();
      expect(alCambioLuce).toHaveBeenCalledTimes(2);
      expect(alCambioLuce).toHaveBeenLastCalledWith('notte');
      expect(scelte()).toEqual(['notte']);
      expect(radice.dataset.luce).toBe('notte');
      expect(memoria.get(CHIAVE_LUCE)).toBe('notte');
      // Con una luce fissa «Adesso» non dice più nulla accanto.
      expect(scelta('adesso').textContent).toBe('Adesso');
      // Il tempo passa, ma la luce scelta a mano non si muove.
      ora = POMERIGGIO;
      vi.advanceTimersByTime(PASSO_LUCE_MS * 3);
      expect(alCambioLuce).toHaveBeenCalledTimes(2);
    });

    it("tornando ad «Adesso» la mappa riprende la luce dell'ora vera", () => {
      const { alCambioLuce, scelta, scelte } = monta();
      scelta('notte').click();
      ora = POMERIGGIO;
      scelta('adesso').click();
      expect(alCambioLuce).toHaveBeenLastCalledWith('pomeriggio');
      expect(alCambioLuce).toHaveBeenCalledTimes(3);
      expect(scelte()).toEqual(['adesso']);
      expect(scelta('adesso').textContent).toBe('Adesso · pomeriggio');
      expect(memoria.get(CHIAVE_LUCE)).toBe('adesso');
    });

    it('con «Adesso» ricontrolla ogni minuto e avvisa solo quando la luce cambia', () => {
      ora = POMERIGGIO;
      const { alCambioLuce, scelta } = monta();
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(PASSO_LUCE_MS * 5);
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
      ora = SERA;
      vi.advanceTimersByTime(PASSO_LUCE_MS - 1000);
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1000);
      expect(alCambioLuce).toHaveBeenCalledTimes(2);
      expect(alCambioLuce).toHaveBeenLastCalledWith('notte');
      expect(scelta('adesso').textContent).toBe('Adesso · notte');
    });

    it('non avvisa se la scelta nuova dà la stessa luce di prima', () => {
      ora = SERA;
      const { alCambioLuce, scelta, scelte } = monta();
      scelta('notte').click();
      expect(scelte()).toEqual(['notte']);
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
    });

    it('riparte dalla scelta ricordata, e ignora un valore che non conosce', () => {
      memoria.set(CHIAVE_LUCE, 'pomeriggio');
      const prima = monta();
      expect(prima.scelte()).toEqual(['pomeriggio']);
      expect(prima.alCambioLuce).toHaveBeenCalledWith('pomeriggio');
      memoria.set(CHIAVE_LUCE, 'alba');
      const dopo = monta();
      expect(dopo.scelte()).toEqual(['adesso']);
      expect(dopo.alCambioLuce).toHaveBeenCalledWith('giorno');
    });

    it('funziona anche se il browser non lascia usare la memoria', () => {
      vi.stubGlobal('localStorage', {
        getItem: () => {
          throw new Error('vietato');
        },
        setItem: () => {
          throw new Error('vietato');
        },
      });
      const alCambio = vi.fn();
      const selettore = creaSelettoreLuce({ alCambio, adesso });
      expect(selettore.scelta()).toBe('adesso');
      comeFinto(selettore.nodo).trova((n) => n.getAttribute('data-luce') === 'notte')[0].click();
      expect(selettore.scelta()).toBe('notte');
      expect(selettore.luce()).toBe('notte');
      expect(alCambio).toHaveBeenLastCalledWith('notte');
    });

    it('da tastiera le frecce cambiano scelta e portano con sé il fuoco', () => {
      const { alCambioLuce, gruppo, scelta, scelte } = monta();
      const destra = gruppo.premi('ArrowRight');
      expect(destra.fermato).toBe(true);
      expect(scelte()).toEqual(['giorno']);
      expect(fuoco.attivo).toBe(scelta('giorno'));
      gruppo.premi('ArrowLeft');
      gruppo.premi('ArrowLeft');
      expect(scelte()).toEqual(['notte']);
      expect(fuoco.attivo).toBe(scelta('notte'));
      expect(alCambioLuce).toHaveBeenLastCalledWith('notte');
      gruppo.premi('Home');
      expect(scelte()).toEqual(['adesso']);
      // Gli altri tasti restano alla pagina.
      expect(gruppo.premi('a').fermato).toBe(false);
      expect(scelte()).toEqual(['adesso']);
    });

    it('dopo distruggi() l’interfaccia non chiama più la mappa e toglie l’ascolto dei tasti', () => {
      ora = POMERIGGIO;
      const tolti: string[] = [];
      const messi: string[] = [];
      const doc = document as unknown as Record<string, unknown>;
      doc.addEventListener = (tipo: string) => void messi.push(tipo);
      doc.removeEventListener = (tipo: string) => void tolti.push(tipo);
      const { ui, alCambioLuce } = monta();
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
      ui.distruggi();
      ora = SERA;
      vi.advanceTimersByTime(PASSO_LUCE_MS * 3);
      expect(alCambioLuce).toHaveBeenCalledTimes(1);
      // Due ascolti di visibilitychange: la luce di «Adesso» e il meteo. pointerdown: il tocco
      // fuori dalle scelte della luce, su telefono.
      expect(messi.sort()).toEqual(['keydown', 'pointerdown', 'visibilitychange', 'visibilitychange']);
      expect(tolti.sort()).toEqual(['keydown', 'pointerdown', 'visibilitychange', 'visibilitychange']);
    });

    it('su telefono un bottone apre e richiude le quattro scelte', () => {
      const pagina = new Map<string, (evento: unknown) => void>();
      (document as unknown as Record<string, unknown>).addEventListener = (tipo: string, ascolto: (evento: unknown) => void) =>
        void pagina.set(tipo, ascolto);
      const { radice, gruppo, scelta } = monta();
      const [azioni] = radice.conClasse('controlli-azioni');
      const [bottone] = radice.conClasse('bottone-luce');
      const aperta = (): boolean => (radice.getAttribute('class') ?? '').split(' ').includes('ba-luce-aperta');
      // Sta in fondo alle azioni, dopo «Luoghi» (qui senza racconti il bottone del giro non c'è).
      expect(azioni.figli.map((f) => (typeof f === 'string' ? f : f.getAttribute('class')))).toEqual([
        'bottone bottone-luoghi',
        'bottone bottone-luce',
      ]);
      expect(gruppo.id).not.toBe('');
      expect(bottone.getAttribute('aria-controls')).toBe(gruppo.id);
      expect(bottone.getAttribute('aria-label')).toBe('Luce della mappa');
      expect(bottone.getAttribute('aria-expanded')).toBe('false');
      expect(aperta()).toBe(false);
      // Tre disegni, uno per luce: il CSS mostra quello della luce in corso.
      expect(bottone.conTag('svg').map((d) => d.getAttribute('class'))).toEqual([
        'icona icona-sole',
        'icona icona-tramonto',
        'icona icona-luna',
      ]);

      // Apre: lo dice alla radice (per il CSS) e porta il fuoco sulla scelta in corso.
      bottone.click();
      expect(bottone.getAttribute('aria-expanded')).toBe('true');
      expect(aperta()).toBe(true);
      expect(fuoco.attivo).toBe(scelta('adesso'));

      // Una scelta fatta con il dito richiude e riporta il fuoco sul bottone. Nel browser il
      // clic risale dalla scelta al gruppo; qui gli eventi non risalgono.
      scelta('notte').click();
      gruppo.click();
      expect(bottone.getAttribute('aria-expanded')).toBe('false');
      expect(aperta()).toBe(false);
      expect(fuoco.attivo).toBe(bottone);

      // Esc richiude e ferma il tasto: non arriva all'elenco né alla finestra.
      bottone.click();
      expect(fuoco.attivo).toBe(scelta('notte'));
      const esc = { key: 'Escape', defaultPrevented: false, fermato: false, preventDefault: () => void (esc.fermato = true) };
      pagina.get('keydown')?.(esc);
      expect(esc.fermato).toBe(true);
      expect(aperta()).toBe(false);
      expect(fuoco.attivo).toBe(bottone);

      // Un tocco sulle scelte le lascia aperte; un tocco altrove richiude senza spostare il fuoco.
      bottone.click();
      pagina.get('pointerdown')?.({ target: scelta('giorno') });
      expect(aperta()).toBe(true);
      fuoco.attivo = null;
      pagina.get('pointerdown')?.({ target: radice });
      expect(aperta()).toBe(false);
      expect(bottone.getAttribute('aria-expanded')).toBe('false');
      expect(fuoco.attivo).toBeNull();
    });

    it('con le scelte già in vista, sceglierne una non tocca il bottone né il fuoco', () => {
      const { radice, gruppo, scelta, scelte } = monta();
      const [bottone] = radice.conClasse('bottone-luce');
      scelta('notte').click();
      gruppo.click();
      expect(scelte()).toEqual(['notte']);
      expect(bottone.getAttribute('aria-expanded')).toBe('false');
      expect(fuoco.attivo).toBeNull();
    });

    it('«Fonti e licenze» sta in fondo all’elenco dei luoghi, non in prima pagina', () => {
      const { radice } = monta();
      const [fonti] = radice.conClasse('elenco-fonti');
      expect(fonti.textContent).toBe('Fonti e licenze');
      expect(radice.conClasse('elenco-piede')[0].conClasse('elenco-fonti')).toHaveLength(1);
      expect(radice.conClasse('controlli-azioni')[0].conClasse('elenco-fonti')).toHaveLength(0);
    });

    it('senza tappe da mostrare il bottone del giro non c’è', () => {
      const { radice } = monta();
      expect(radice.conClasse('bottone-giro')).toHaveLength(0);
    });

    it('fermato, non ricontrolla più', () => {
      ora = POMERIGGIO;
      const alCambio = vi.fn();
      const selettore = creaSelettoreLuce({ alCambio, adesso });
      selettore.distruggi();
      ora = SERA;
      vi.advanceTimersByTime(PASSO_LUCE_MS * 2);
      expect(alCambio).toHaveBeenCalledTimes(1);
    });
  });

  describe('riquadro «Aria»', () => {
    it('sceglie il PM10, altrimenti la prima misura, e non dà giudizi', () => {
      expect(formattaDataBreve('2026-11-13')).toBe('13 nov');
      expect(riassuntoAria(ARIA, MATTINA)).toEqual({ nome: 'PM10', valore: '13,7', unita: 'µg/m³', quando: '13 nov', fotoVecchia: null });
      expect(riassuntoAria({ ...ARIA, misure: [ARIA.misure[0]] }, MATTINA)).toEqual({
        nome: 'Ozono',
        valore: '36,4',
        unita: 'µg/m³',
        quando: '14 nov, ore 22:00',
        fotoVecchia: null,
      });
      expect(riassuntoAria({ ...ARIA, misure: [] }, MATTINA)).toBeNull();
      // Una misura senza numero non diventa un numero.
      const rotta = { inquinante: 'PM10', valore: Number.NaN, unita: 'µg/m³', quando: '2026-11-13' };
      expect(riassuntoAria({ ...ARIA, misure: [rotta] }, MATTINA)).toBeNull();
      // Tre giorni esatti non bastano; poco dopo sì.
      expect(riassuntoAria(ARIA, new Date('2026-11-17T22:00:00Z'))?.fotoVecchia).toBeNull();
      expect(riassuntoAria(ARIA, new Date('2026-11-18T08:00:00Z'))?.fotoVecchia).toBe('foto del 14 nov');
    });

    it('una fotografia di un altro anno porta l’anno, per la misura e per la foto', () => {
      expect(formattaDataBreve('2026-11-13', MATTINA)).toBe('13 nov');
      expect(formattaDataBreve('2025-11-13', MATTINA)).toBe('13 nov 2025');
      const r = riassuntoAria(ARIA, new Date('2027-11-20T08:00:00Z'));
      expect(r?.quando).toBe('13 nov 2026');
      expect(r?.fotoVecchia).toBe('foto del 14 nov 2026');
    });

    it('una misura senza data prende la data della fotografia, anche se è fresca', () => {
      const senzaData = { inquinante: 'PM10', valore: 13.7, unita: 'µg/m³', quando: '' };
      const r = riassuntoAria({ ...ARIA, misure: [senzaData] }, MATTINA);
      expect(r?.quando).toBe('');
      expect(r?.fotoVecchia).toBe('foto del 14 nov');
    });

    it('dichiara «dati non validati» a chi ascolta e al passaggio del mouse', async () => {
      const { radice } = monta();
      await respira();
      const [riquadro] = radice.conClasse('aria-breve');
      expect(riquadro.conClasse('solo-lettori')[0].textContent).toContain('Fonte: ARPAV, dati non validati');
      expect(riquadro.getAttribute('title')).toBe('Fonte: ARPAV, dati non validati');
    });

    it('mostra numero, unità, data della misura e ARPAV', async () => {
      const { radice } = monta();
      const [riquadro] = radice.conClasse('aria-breve');
      expect(riquadro.tag).toBe('button');
      expect(riquadro.getAttribute('aria-busy')).toBe('true');
      expect(riquadro.textContent).toContain('Aria: leggo il dato…');
      await respira();
      expect(riquadro.getAttribute('aria-busy')).toBeNull();
      expect(riquadro.conClasse('aria-breve-testa')[0].textContent).toBe('Aria · ARPAV');
      expect(riquadro.conClasse('aria-breve-riga')[0].textContent).toBe('PM10 13,7 µg/m³ · 13 nov');
      expect(riquadro.conClasse('aria-breve-valore')[0].textContent).toBe('13,7');
      expect(riquadro.textContent).not.toMatch(/buona|scarsa|discreta|pessima/i);
      expect(riquadro.textContent).not.toContain('foto del');
    });

    it('al clic apre la scheda della stazione dell’aria', async () => {
      const { radice } = monta();
      await respira();
      const [finestra] = radice.conClasse('finestra');
      expect(finestra.hidden).toBe(true);
      radice.conClasse('aria-breve')[0].click();
      expect(finestra.hidden).toBe(false);
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.conClasse('scheda-nome')[0].textContent).toBe(CENTRALINA.nome);
      expect(finestra.conClasse('adesso-aria')).toHaveLength(1);
      expect(radice.lanciati.at(-1)).toMatchObject({ type: 'ba:punto', detail: { id: CENTRALINA.id } });
      // Il fuoco va al titolo della scheda.
      expect(fuoco.attivo).toBe(finestra.conClasse('scheda-nome')[0]);
    });

    it('se la fotografia ha più di tre giorni lo dice, con la data', async () => {
      ora = new Date('2026-11-18T08:00:00Z');
      const { radice } = monta();
      await respira();
      expect(radice.conClasse('aria-breve-testa')[0].textContent).toBe('Aria · ARPAV · foto del 14 nov');
    });

    describe('giudizio a parole', () => {
      const due = (n: number): string => String(n).padStart(2, '0');
      const ore = (giorno: string, valore: number) =>
        [...Array(24).keys()].map((h) => ({ quando: `${giorno}T${due(h)}:00:00`, valore }));
      /** Fotografia del 15 novembre: PM10 di ieri (14) e ozono per il 13 e il 14. */
      const conSerie = (pm10: number, ozono: number): DatiAria => ({
        ...ARIA,
        generato: '2026-11-15T08:00:00.000Z',
        misure: [
          { inquinante: 'Ozono (media oraria)', valore: 31.8, unita: 'µg/m³', quando: '2026-11-15T08:00:00' },
          { inquinante: 'PM10 (media giornaliera)', valore: pm10, unita: 'µg/m³', quando: '2026-11-14' },
        ],
        serie: {
          pm10Giornaliero: [{ quando: '2026-11-13', valore: 13.4 }, { quando: '2026-11-14', valore: pm10 }],
          ozonoOrario: [...ore('2026-11-13', ozono), ...ore('2026-11-14', ozono)],
        },
      });

      it('tempoGiudizio dice ieri, il giorno per esteso e quando è vecchio', () => {
        expect(tempoGiudizio('2026-11-14', MATTINA)).toEqual({
          giorniFa: 1, vecchio: false, giorno: 'sabato 14 novembre', ilGiorno: 'il 14 novembre', breve: '14 nov',
        });
        expect(tempoGiudizio('2026-11-12', MATTINA)).toMatchObject({ giorniFa: 3, vecchio: false });
        expect(tempoGiudizio('2026-11-11', MATTINA)).toMatchObject({ giorniFa: 4, vecchio: true, ilGiorno: "l'11 novembre" });
        // Il giorno è quello italiano: alle 23:30 UTC del 14 in Italia è già il 15.
        expect(tempoGiudizio('2026-11-14', new Date('2026-11-14T23:30:00Z'))?.giorniFa).toBe(1);
        expect(tempoGiudizio('2025-12-30', MATTINA)).toMatchObject({ vecchio: true, ilGiorno: 'il 30 dicembre 2025', breve: '30 dic 2025' });
        expect(tempoGiudizio('boh', MATTINA)).toBeNull();
        expect(tempoGiudizio('2026-11-14T10:00:00', MATTINA)).toBeNull();
      });

      it('nel riquadro la parola viene per prima, poi numero e data; il segno è solo un aiuto', async () => {
        live.leggiAria.mockResolvedValue(conSerie(14.7, 54));
        const { radice } = monta();
        await respira();
        const [riquadro] = radice.conClasse('aria-breve');
        const [corpo] = riquadro.conClasse('aria-breve-corpo');
        const primo = corpo.figli[0] as Finto;
        expect(primo.getAttribute('class')).toBe('aria-breve-giudizio');
        expect(primo.textContent).toBe('Aria buona · ieri');
        expect(primo.getAttribute('data-classe')).toBe('buona');
        const [segno] = riquadro.conClasse('aria-segno');
        expect(segno.getAttribute('aria-hidden')).toBe('true');
        expect(segno.getAttribute('class')).toBe('aria-segno aria-segno-buona');
        expect(segno.textContent).toBe('');
        expect(riquadro.conClasse('aria-breve-riga')[0].textContent).toBe('PM10 14,7 µg/m³ · 14 nov');
        expect(riquadro.conClasse('aria-breve-testa')[0].textContent).toBe('Dati ARPAV · giudizio del sito');
        // Su telefono si vede solo «Dati ARPAV»: il resto sta in un pezzo a parte.
        expect(riquadro.conClasse('aria-breve-di-chi')[0].textContent).toBe(' · giudizio del sito');
        // Di chi è il giudizio lo sente anche chi ascolta e lo legge chi passa col mouse.
        expect(riquadro.getAttribute('title')).toContain('Fonte: ARPAV, dati non validati');
        expect(riquadro.getAttribute('title')).toContain('Giudizio calcolato da questo sito');
        expect(riquadro.conClasse('solo-lettori')[0].textContent).toContain('Non è il bollettino ufficiale');
        expect(riquadro.conClasse('solo-lettori')[0].textContent).toContain('Apri la scheda della stazione');
      });

      it('scrive la parola giusta per ogni classe', async () => {
        const casi: [number, number, string][] = [
          [40, 54, 'accettabile'], [60, 54, 'mediocre'], [14.7, 200, 'scadente'], [120, 54, 'pessima'],
        ];
        for (const [pm10, ozono, parola] of casi) {
          live.leggiAria.mockResolvedValue(conSerie(pm10, ozono));
          const { radice } = monta();
          await respira();
          expect(radice.conClasse('aria-breve-parola')[0].textContent).toBe(parola);
          expect(radice.conClasse('aria-segno')[0].getAttribute('class')).toBe(`aria-segno aria-segno-${parola}`);
        }
      });

      it('se il giorno ha più di tre giorni la data viene prima della parola', async () => {
        ora = new Date('2026-11-19T08:00:00Z');
        live.leggiAria.mockResolvedValue(conSerie(14.7, 54));
        const { radice } = monta();
        await respira();
        expect(radice.conClasse('aria-breve-giudizio')[0].textContent).toBe('Aria il 14 novembre: buona');
        expect(radice.conClasse('aria-breve-testa')[0].textContent).toBe('Dati ARPAV · foto del 15 nov');
        // Di chi è il giudizio resta detto a chi ascolta e a chi passa col mouse.
        expect(radice.conClasse('aria-breve')[0].getAttribute('title')).toContain('Giudizio calcolato da questo sito');
        expect(radice.conClasse('aria-breve')[0].conClasse('solo-lettori')[0].textContent).toContain('Giudizio calcolato da questo sito');
      });

      it('dopo due o tre giorni non dice «ieri» ma la data', async () => {
        ora = new Date('2026-11-17T08:00:00Z');
        live.leggiAria.mockResolvedValue(conSerie(14.7, 54));
        const { radice } = monta();
        await respira();
        expect(radice.conClasse('aria-breve-giudizio')[0].textContent).toBe('Aria buona · 14 nov');
      });

      it('mai oggi: se il giorno del giudizio non è finito non dà la parola, restano i numeri', async () => {
        // Il dispositivo dice 14 novembre (o la fotografia ha un PM10 con la data di oggi): giorniFa 0.
        vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
        ora = new Date('2026-11-14T20:00:00Z');
        expect(tempoGiudizio('2026-11-14', ora)?.giorniFa).toBe(0);
        live.leggiAria.mockResolvedValue(conSerie(14.7, 54));
        const { radice } = monta();
        await respira();
        expect(radice.conClasse('aria-breve-giudizio')).toHaveLength(0);
        expect(radice.conClasse('aria-breve')[0].textContent).not.toMatch(/buona|accettabile|mediocre|scadente|pessima/i);
        expect(radice.conClasse('aria-breve-riga')[0].textContent).toContain('PM10 14,7 µg/m³');
        radice.conClasse('aria-breve')[0].click();
        await respira();
        const [finestra] = radice.conClasse('finestra');
        expect(finestra.conClasse('giudizio')).toHaveLength(0);
        expect(finestra.conClasse('giudizio-manca')[0].textContent).toContain('Giudizio a parole non disponibile');
        expect(finestra.conClasse('misura')).toHaveLength(2);
      });

      it('se manca un inquinante non dà la parola: restano i numeri', async () => {
        const senzaOzono = conSerie(14.7, 54);
        senzaOzono.serie = { pm10Giornaliero: senzaOzono.serie!.pm10Giornaliero };
        live.leggiAria.mockResolvedValue(senzaOzono);
        const { radice } = monta();
        await respira();
        expect(radice.conClasse('aria-breve-giudizio')).toHaveLength(0);
        expect(radice.conClasse('aria-breve-testa')[0].textContent).toBe('Aria · ARPAV');
        expect(radice.conClasse('aria-breve')[0].textContent).not.toMatch(/buona|accettabile|mediocre|scadente|pessima/i);
        radice.conClasse('aria-breve')[0].click();
        await respira();
        const [finestra] = radice.conClasse('finestra');
        expect(finestra.conClasse('giudizio')).toHaveLength(0);
        expect(finestra.conClasse('giudizio-manca')[0].textContent).toContain('Giudizio a parole non disponibile');
        expect(finestra.conClasse('misura')).toHaveLength(2);
      });

      it('nella scheda: frase, chi decide, numeri usati, scala intera e avvertenze', async () => {
        live.leggiAria.mockResolvedValue(conSerie(14.7, 54));
        const { radice } = monta();
        await respira();
        radice.conClasse('aria-breve')[0].click();
        await respira();
        const [finestra] = radice.conClasse('finestra');
        expect(finestra.conClasse('giudizio-frase')[0].textContent).toBe(
          "Ieri, sabato 14 novembre, l'aria alla centralina era buona per polveri PM10 e ozono.",
        );
        expect(finestra.conClasse('giudizio-senso')[0].textContent).toContain("Il giudizio lo decide il peggiore dei due: l'ozono.");
        const numeri = finestra.conClasse('giudizio-numero').map((n) => n.textContent);
        expect(numeri).toEqual([
          'Polveri PM10: 15 µg/m³ (14,7 arrotondato), media del giorno (valore di riferimento 50)',
          'Ozono: 54 µg/m³, media più alta su 8 ore (valore di riferimento 120)',
        ]);
        expect(finestra.conClasse('giudizio-decide')[0].textContent).toContain('Ozono');
        // La scala intera, dalla migliore alla peggiore, con quella del giorno segnata anche a parole.
        const voci = finestra.conClasse('scala-voce');
        expect(voci.map((v) => v.textContent.split(':')[0])).toEqual(['Buona', 'Accettabile', 'Mediocre', 'Scadente', 'Pessima']);
        const attuali = voci.filter((v) => v.getAttribute('aria-current') === 'true');
        expect(attuali).toHaveLength(1);
        expect(attuali[0].textContent).toBe('Buona: fino a metà del valore di riferimento · ieri');
        expect(finestra.conClasse('scala-attuale')).toHaveLength(1);
        const [avvertenza] = finestra.conClasse('giudizio-avvertenza');
        expect(avvertenza.textContent).toContain('Giudizio calcolato da questo sito');
        expect(avvertenza.textContent).toContain('su dati ARPAV non validati');
        expect(avvertenza.textContent).toContain('Manca il biossido di azoto');
        expect(avvertenza.textContent).toContain('il giudizio ufficiale può essere peggiore del nostro');
        expect(avvertenza.textContent).toContain("Per il giudizio i valori si arrotondano all'intero.");
        // Nessuna promessa che non possiamo mantenere, nessuna parola di legge.
        expect(finestra.conClasse('giudizio')[0].textContent).not.toMatch(/mai migliore|soglia|limite|di legge|superat/i);
        expect(avvertenza.textContent).toContain('Non sostituisce il bollettino ufficiale');
        const indirizzi = avvertenza.querySelectorAll('a').map((a) => a.getAttribute('href'));
        expect(indirizzi).toContain('https://www.arpa.veneto.it/dati-ambientali/dati-storici/aria/qualita-aria-dati-validati');
        expect(indirizzi).toContain('https://www.arpa.veneto.it/temi-ambientali/aria/iqa/indice');
        // Nessun consiglio sanitario.
        expect(finestra.conClasse('giudizio')[0].textContent).not.toMatch(/salute|evita|consigli|sport|finestre/i);
        // Le ultime misure restano, senza etichetta di giudizio.
        expect(finestra.conClasse('misura')).toHaveLength(2);
      });

      it('nella scheda un giudizio vecchio porta la sua data e lo dice', async () => {
        vi.setSystemTime(new Date('2026-11-19T08:00:00Z'));
        ora = new Date('2026-11-19T08:00:00Z');
        live.leggiAria.mockResolvedValue(conSerie(60, 54));
        const { radice } = monta();
        await respira();
        radice.conClasse('aria-breve')[0].click();
        await respira();
        const [finestra] = radice.conClasse('finestra');
        expect(finestra.conClasse('giudizio-frase')[0].textContent).toBe(
          "Il 14 novembre l'aria alla centralina era mediocre per polveri PM10 e ozono.",
        );
        expect(finestra.conClasse('lettura-avviso')[0].textContent).toContain('Sono passati 5 giorni');
        expect(finestra.conClasse('scala-attuale')[0].textContent).toContain('Mediocre');
        expect(finestra.conClasse('scala-attuale')[0].textContent).toContain('· 14 nov');
        expect(finestra.conClasse('giudizio-senso')[0].textContent).toContain('Le polveri PM10 erano sopra il valore di riferimento, entro una volta e mezzo.');
      });
    });

    it('se il file non si carica lo dice, senza numeri', async () => {
      live.leggiAria.mockRejectedValue(new Error('404'));
      const { radice } = monta();
      await respira();
      const [riquadro] = radice.conClasse('aria-breve');
      expect(riquadro.getAttribute('aria-busy')).toBeNull();
      expect(riquadro.conClasse('aria-breve-corpo')[0].textContent).toBe('Aria: dato non disponibile');
      expect(riquadro.textContent).not.toMatch(/\d/);
      // La scheda si apre lo stesso: lì c'è «Riprova».
      riquadro.click();
      expect(radice.conClasse('finestra')[0].hidden).toBe(false);
    });

    it('se la fotografia non ha misure lo dice', async () => {
      live.leggiAria.mockResolvedValue({ ...ARIA, misure: [] });
      const { radice } = monta();
      await respira();
      expect(radice.conClasse('aria-breve-corpo')[0].textContent).toBe('Aria: nessuna misura nella fotografia');
    });

    it('senza una stazione dell’aria sulla mappa il riquadro non è un bottone', async () => {
      const riquadro = comeFinto(creaAriaBreve({ adesso }));
      await respira();
      expect(riquadro.tag).toBe('div');
      expect(riquadro.textContent).toContain('PM10 13,7 µg/m³');
      expect(monta({ ...STRATI, punti: [] }).radice.conClasse('aria-breve')[0].tag).toBe('div');
    });
  });
});

// ---------------------------------------------------------------------------
// Meteo vivo: la riga «Meteo» in basso a sinistra e la scheda «Meteo adesso»
// ---------------------------------------------------------------------------

describe('meteo in breve', () => {
  const NEBBIA: StatoMeteo = { cielo: 'nebbia', precipitazione: 'nessuna', intensita: 0, temporale: false, ventoMs: 0.5, ventoDa: null };
  const PIOGGIA: StatoMeteo = { cielo: 'coperto', precipitazione: 'pioggia', intensita: 1, temporale: false, ventoMs: 3.3, ventoDa: 315 };
  const lettura = (parziale: Partial<LetturaMeteo> = {}): LetturaMeteo => ({
    stato: NEBBIA,
    temperatura: 4.2,
    precipitazione15Min: null,
    quandoPrecipitazione: null,
    umidita: null,
    descrizione: 'nebbia',
    fonti: ['arpav', 'open-meteo'],
    dalModello: [],
    quando: '2026-12-10T10:00:00+01:00',
    ...parziale,
  });
  /** Una promessa da risolvere a mano: per le letture che arrivano in ritardo. */
  const sospesa = <T,>() => {
    let risolvi!: (valore: T) => void;
    const promessa = new Promise<T>((r) => (risolvi = r));
    return { promessa, risolvi };
  };

  let ascolti: Map<string, (() => void)[]>;
  let tolti: string[];
  const visibilita = { stato: 'visible' };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
    fuoco.attivo = null;
    ascolti = new Map();
    tolti = [];
    visibilita.stato = 'visible';
    vi.stubGlobal('document', {
      createElement: (tag: string) => new Finto(tag),
      createElementNS: (_spazio: string, tag: string) => new Finto(tag),
      addEventListener: (tipo: string, ascolto: () => void) => void ascolti.set(tipo, [...(ascolti.get(tipo) ?? []), ascolto]),
      removeEventListener: (tipo: string) => void tolti.push(tipo),
      get visibilityState() {
        return visibilita.stato;
      },
      get activeElement() {
        return fuoco.attivo;
      },
    });
    vi.stubGlobal('HTMLElement', Finto);
    for (const finta of Object.values(live)) finta.mockReset();
    live.leggiAria.mockRejectedValue(new Error('nessuna rete nei test'));
    live.leggiMeteo.mockResolvedValue(lettura());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('parole e numeri', () => {
    it('la temperatura è intera, con lo spazio prima di °C, e lo zero non ha segno', () => {
      expect(formattaTemperatura(4.4)).toBe('4 °C');
      expect(formattaTemperatura(-0.4)).toBe('0 °C');
      expect(formattaTemperatura(0)).toBe('0 °C');
      expect(formattaTemperatura(-3.6)).toBe('-4 °C');
      expect(formattaTemperatura(12.5)).toBe('13 °C');
    });

    it('la riga breve: temperatura e parola, o una sola delle due', () => {
      expect(testoMeteoBreve({ temperatura: 4.2, descrizione: 'nebbia' })).toBe('4 °C · nebbia');
      expect(testoMeteoBreve({ temperatura: null, descrizione: 'pioggia debole' })).toBe('pioggia debole');
      expect(testoMeteoBreve({ temperatura: 7, descrizione: '' })).toBe('7 °C');
      expect(testoMeteoBreve({ temperatura: Number.NaN, descrizione: 'sereno' })).toBe('sereno');
      expect(testoMeteoBreve({ temperatura: null, descrizione: '' })).toBe('');
      // Le stesse due parti, separate: su telefono stanno su due righe.
      expect(partiMeteoBreve({ temperatura: 4.2, descrizione: ' nebbia ' })).toEqual({ gradi: '4 °C', parola: 'nebbia' });
      expect(partiMeteoBreve({ temperatura: null, descrizione: 'pioggia debole' })).toEqual({ gradi: '', parola: 'pioggia debole' });
      expect(partiMeteoBreve({ temperatura: 7, descrizione: '' })).toEqual({ gradi: '7 °C', parola: '' });
    });

    it('il vento: km/h e da dove viene, in parole', () => {
      expect(direzioneVento(315)).toBe('nord-ovest');
      expect(direzioneVento(0)).toBe('nord');
      expect(direzioneVento(359)).toBe('nord');
      expect(direzioneVento(180)).toBe('sud');
      expect(direzioneVento(-45)).toBe('nord-ovest');
      expect(direzioneVento(null)).toBeNull();
      expect(testoVento(3.3, 315)).toBe('12 km/h da nord-ovest');
      expect(testoVento(2, null)).toBe('7 km/h');
      expect(testoVento(0.2, 90)).toBe('quasi fermo');
      // 0 m/s senza direzione: il vento non si conosce, la riga non c'è.
      expect(testoVento(0, null)).toBeNull();
    });

    it('l’avviso per i valori presi dal modello nomina ciascuno, in buon italiano', () => {
      expect(avvisoDalModello([])).toBe('');
      expect(avvisoDalModello(['temperatura'])).toBe(
        'In questo momento per la temperatura si usa la stima del modello meteo: la stazione ARPAV non ha una misura recente.',
      );
      expect(avvisoDalModello(['pioggia', 'vento', 'umidita'])).toBe(
        "In questo momento per la pioggia, il vento e l'umidità si usa la stima del modello meteo: la stazione ARPAV non ha una misura recente.",
      );
      expect(avvisoDalModello(['vento', 'vento'])).toContain('per il vento si usa');
    });

    it('la voce «Meteo adesso» si trova con le parole del tempo', () => {
      expect(trovaVoceMeteo('')).toBe(true);
      expect(trovaVoceMeteo('meteo')).toBe(true);
      expect(trovaVoceMeteo('Nebbia')).toBe(true);
      expect(trovaVoceMeteo('temperatura')).toBe(true);
      expect(trovaVoceMeteo('ponte')).toBe(false);
    });
  });

  describe('riga sulla mappa', () => {
    it('resta nascosta finché non arriva la prima lettura', async () => {
      const attesa = sospesa<LetturaMeteo>();
      live.leggiMeteo.mockReturnValue(attesa.promessa);
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ apri: () => {}, alCambio });
      const nodo = comeFinto(meteo.nodo);
      expect(nodo.tag).toBe('button');
      expect(nodo.hidden).toBe(true);
      await respira();
      expect(nodo.hidden).toBe(true);
      expect(alCambio).not.toHaveBeenCalled();
      attesa.risolvi(lettura());
      await respira();
      expect(nodo.hidden).toBe(false);
      meteo.distruggi();
    });

    it('scrive «4 °C · nebbia» e dichiara le fonti al passaggio e a chi ascolta', async () => {
      const meteo = creaMeteoBreve({ apri: () => {} });
      await respira();
      const nodo = comeFinto(meteo.nodo);
      expect(nodo.conClasse('meteo-breve-testa')[0].textContent).toBe('Meteo');
      expect(nodo.conClasse('meteo-breve-testo')[0].textContent).toBe('4 °C · nebbia');
      // Tre pezzi: su telefono i gradi e la parola stanno su due righe, senza il puntino.
      expect(nodo.conClasse('meteo-breve-testo')[0].figli.map((f) => (typeof f === 'string' ? f : `${f.getAttribute('class')}=${f.textContent}`))).toEqual([
        'meteo-breve-gradi=4 °C',
        'meteo-breve-punto= · ',
        'meteo-breve-parola=nebbia',
      ]);
      expect(nodo.getAttribute('title')).toBe(NOTA_METEO);
      expect(NOTA_METEO).toBe('Fonti: ARPAV, stazione di Bassano del Grappa, dati non validati; Open-Meteo, modello meteo');
      expect(nodo.conClasse('solo-lettori')[0].textContent).toContain(NOTA_METEO);
      meteo.distruggi();
    });

    it('il credito di Open-Meteo, con il link, si vede finché si mostrano i dati del modello', async () => {
      const attesa = sospesa<LetturaMeteo>();
      live.leggiMeteo.mockReturnValue(attesa.promessa);
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ apri: () => {}, alCambio });
      const credito = comeFinto(meteo.credito);
      expect(credito.hidden).toBe(true);
      const [a] = credito.conTag('a');
      expect(a.getAttribute('href')).toBe('https://open-meteo.com/');
      expect(a.textContent).toContain(TESTO_CREDITO_METEO);
      expect(TESTO_CREDITO_METEO).toBe('Dati meteo: Open-Meteo.com');
      attesa.risolvi(lettura());
      await respira();
      expect(credito.hidden).toBe(false);
      // Lo stesso stato, ma risponde la sola stazione: i dati del modello non ci sono, il credito sparisce.
      live.leggiMeteo.mockResolvedValue(lettura({ fonti: ['arpav'] }));
      vi.advanceTimersByTime(PASSO_METEO_MS);
      await respira();
      expect(credito.hidden).toBe(true);
      expect(alCambio).toHaveBeenCalledOnce();
      // Con la riga vuota (e quindi nascosta) la mappa disegna lo stesso il meteo del modello.
      live.leggiMeteo.mockResolvedValue(lettura({ temperatura: null, descrizione: '' }));
      vi.advanceTimersByTime(PASSO_METEO_MS);
      await respira();
      expect(comeFinto(meteo.nodo).hidden).toBe(true);
      expect(credito.hidden).toBe(false);
      // La lettura non riesce: niente meteo sulla mappa, niente credito.
      live.leggiMeteo.mockRejectedValue(new Error('rete'));
      vi.advanceTimersByTime(PASSO_METEO_MS);
      await respira();
      expect(credito.hidden).toBe(true);
      meteo.distruggi();
    });

    it('senza la funzione per aprire la scheda non è un bottone', async () => {
      const meteo = creaMeteoBreve();
      await respira();
      expect(comeFinto(meteo.nodo).tag).toBe('div');
      meteo.distruggi();
    });

    it('la mappa riceve lo stato della lettura', async () => {
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ alCambio });
      await respira();
      expect(alCambio).toHaveBeenCalledOnce();
      expect(alCambio).toHaveBeenCalledWith(NEBBIA);
      meteo.distruggi();
    });

    it('se la lettura non riesce resta nascosta e la mappa riceve null', async () => {
      live.leggiMeteo.mockRejectedValue(new Error('rete'));
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ alCambio });
      await respira();
      expect(comeFinto(meteo.nodo).hidden).toBe(true);
      expect(alCambio).toHaveBeenCalledWith(null);
      meteo.distruggi();
    });

    it('rilegge ogni 10 minuti e avvisa la mappa solo se lo stato cambia', async () => {
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ alCambio });
      await respira();
      expect(live.leggiMeteo).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(PASSO_METEO_MS - 1000);
      expect(live.leggiMeteo).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1000);
      expect(live.leggiMeteo).toHaveBeenCalledTimes(2);
      await respira();
      // Stesso stato: la mappa non riceve niente di nuovo.
      expect(alCambio).toHaveBeenCalledTimes(1);
      live.leggiMeteo.mockResolvedValue(lettura({ stato: PIOGGIA, temperatura: 9, descrizione: 'pioggia debole' }));
      vi.advanceTimersByTime(PASSO_METEO_MS);
      await respira();
      expect(alCambio).toHaveBeenCalledTimes(2);
      expect(alCambio).toHaveBeenLastCalledWith(PIOGGIA);
      expect(comeFinto(meteo.nodo).conClasse('meteo-breve-testo')[0].textContent).toBe('9 °C · pioggia debole');
      // Poi la lettura non riesce: la riga sparisce e la mappa torna senza meteo.
      live.leggiMeteo.mockRejectedValue(new Error('rete'));
      vi.advanceTimersByTime(PASSO_METEO_MS);
      await respira();
      expect(comeFinto(meteo.nodo).hidden).toBe(true);
      expect(alCambio).toHaveBeenLastCalledWith(null);
      meteo.distruggi();
    });

    it('rilegge quando la scheda del browser torna visibile', async () => {
      const meteo = creaMeteoBreve();
      await respira();
      const [alRitorno] = ascolti.get('visibilitychange') ?? [];
      visibilita.stato = 'hidden';
      alRitorno();
      expect(live.leggiMeteo).toHaveBeenCalledTimes(1);
      visibilita.stato = 'visible';
      alRitorno();
      expect(live.leggiMeteo).toHaveBeenCalledTimes(2);
      meteo.distruggi();
    });

    it('una lettura vecchia che arriva tardi non copre quella nuova', async () => {
      const lenta = sospesa<LetturaMeteo>();
      live.leggiMeteo.mockReturnValueOnce(lenta.promessa);
      live.leggiMeteo.mockResolvedValueOnce(lettura({ stato: PIOGGIA, descrizione: 'pioggia debole' }));
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ alCambio });
      vi.advanceTimersByTime(PASSO_METEO_MS);
      await respira();
      lenta.risolvi(lettura());
      await respira();
      expect(alCambio).toHaveBeenCalledOnce();
      expect(alCambio).toHaveBeenCalledWith(PIOGGIA);
      meteo.distruggi();
    });

    it('distruggi() ferma le riletture, toglie l’ascolto e zittisce le letture in viaggio', async () => {
      const lenta = sospesa<LetturaMeteo>();
      live.leggiMeteo.mockReturnValue(lenta.promessa);
      const alCambio = vi.fn();
      const meteo = creaMeteoBreve({ alCambio });
      meteo.distruggi();
      expect(tolti).toEqual(['visibilitychange']);
      lenta.risolvi(lettura());
      await respira();
      vi.advanceTimersByTime(PASSO_METEO_MS * 3);
      await respira();
      expect(live.leggiMeteo).toHaveBeenCalledTimes(1);
      expect(alCambio).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('scheda «Meteo adesso» e interfaccia', () => {
    const STRATI: DatiStrati = { fonti: [], punti: [], linee: [] };
    const monta = () => {
      const radice = new Finto('div');
      const alCambioMeteo = vi.fn<(stato: StatoMeteo | null) => void>();
      const ui = creaUI({
        radice: radice as unknown as HTMLElement,
        storie: [],
        strati: STRATI,
        alCambioStrato: () => {},
        alVaiA: () => {},
        allaChiusura: () => {},
        alCambioMeteo,
      });
      return { radice, ui, alCambioMeteo };
    };
    const apriDallaRiga = async (radice: Finto): Promise<Finto> => {
      await respira();
      radice.conClasse('meteo-breve')[0].click();
      await respira();
      return radice.conClasse('finestra')[0];
    };

    it('la riga sta tra il riquadro Aria e la luce, e passa lo stato alla mappa', async () => {
      const { radice, ui, alCambioMeteo } = monta();
      const [inBasso] = radice.conClasse('in-basso');
      const classi = inBasso.figli.map((f) => (typeof f === 'string' ? f : f.getAttribute('class')));
      expect(classi).toEqual(['aria-breve', 'meteo-breve', 'luce']);
      await respira();
      expect(alCambioMeteo).toHaveBeenCalledWith(NEBBIA);
      ui.distruggi();
      vi.advanceTimersByTime(PASSO_METEO_MS * 2);
      expect(live.leggiMeteo).toHaveBeenCalledTimes(1);
    });

    it('il link a Open-Meteo sta nel credito della mappa, accanto a OpenStreetMap, sempre in vista', async () => {
      const { radice, ui } = monta();
      const [credito] = radice.conClasse('credito-mappa');
      const [meteo] = credito.conClasse('credito-meteo');
      // Prima della lettura non c'è meteo sulla mappa, e nemmeno il suo credito.
      expect(meteo.hidden).toBe(true);
      await respira();
      expect(credito.hidden).toBe(false);
      expect(meteo.hidden).toBe(false);
      expect(credito.conTag('a').map((a) => a.getAttribute('href'))).toEqual([
        'https://www.openstreetmap.org/copyright',
        'https://open-meteo.com/',
      ]);
      expect(meteo.textContent).toContain('Dati meteo: Open-Meteo.com');
      ui.distruggi();
    });

    it('al clic apre la scheda con cielo, temperatura, pioggia, vento, umidità, ora e fonti', async () => {
      live.leggiMeteo.mockResolvedValue({
        ...lettura({ stato: PIOGGIA, temperatura: 8.6, descrizione: 'pioggia debole' }),
        precipitazione15Min: 0.4,
        quandoPrecipitazione: '2026-12-10T09:50:00',
        umidita: 87,
      });
      const { radice, ui } = monta();
      const finestra = await apriDallaRiga(radice);
      expect(finestra.hidden).toBe(false);
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.conClasse('scheda-nome')[0].textContent).toBe('Meteo adesso');
      expect(radice.lanciati.at(-1)).toMatchObject({ type: 'ba:punto', detail: { id: 'meteo-adesso' } });
      const [riquadro] = finestra.conClasse('adesso-meteo');
      expect(riquadro.conClasse('meteo-cielo')[0].textContent).toBe('Pioggia debole');
      expect(riquadro.conClasse('lettura-valore')[0].textContent).toBe('9 °C');
      // Quanto è caduto, pioggia o neve, nei 15 minuti fino all'ultimo passo della stazione.
      expect(riquadro.conClasse('meteo-riga').map((r) => r.textContent)).toEqual([
        'Pioggia o neve in 15 minuti, fino alle 09:50: 0,4 mm',
        'Vento: 12 km/h da nord-ovest',
        'Umidità: 87%',
      ]);
      expect(riquadro.conClasse('lettura-quando')[0].textContent).toBe('Dati di giovedì 10 dicembre, ore 10:00');
      expect(riquadro.textContent).toContain('misurati dalla stazione ARPAV di Bassano');
      expect(riquadro.textContent).toContain('sono una stima');
      expect(riquadro.conClasse('lettura-avviso')).toHaveLength(0);
      const link = riquadro.conTag('a');
      expect(link.map((a) => a.getAttribute('href'))).toEqual([
        'https://www.arpa.veneto.it/dati-ambientali/dati-in-diretta/meteo-idro-nivo/variabili_meteo',
        'https://open-meteo.com/',
        'https://creativecommons.org/licenses/by/4.0/',
      ]);
      expect(link[0].textContent).toContain('Fonte: ARPAV, dati non validati');
      expect(link[1].textContent).toContain('Open-Meteo');
      // Il nome della licenza porta al suo testo, come chiede la CC BY 4.0.
      expect(link[2].textContent).toContain('CC BY 4.0');
      ui.distruggi();
    });

    it('senza misure in più non mostra righe vuote; con il solo modello lo dice', async () => {
      live.leggiMeteo.mockResolvedValue(lettura({ fonti: ['open-meteo'], stato: { ...NEBBIA, ventoMs: 0, ventoDa: null } }));
      const { radice, ui } = monta();
      const [riquadro] = (await apriDallaRiga(radice)).conClasse('adesso-meteo');
      expect(riquadro.conClasse('meteo-riga')).toHaveLength(0);
      expect(riquadro.conClasse('lettura-avviso')[0].textContent).toContain('la stazione ARPAV non risponde');
      ui.distruggi();
    });

    it('con la stazione che risponde, dice quali valori sono questa volta una stima del modello', async () => {
      live.leggiMeteo.mockResolvedValue(lettura({ dalModello: ['temperatura', 'umidita'], umidita: 75 }));
      const { radice, ui } = monta();
      const [riquadro] = (await apriDallaRiga(radice)).conClasse('adesso-meteo');
      expect(riquadro.conClasse('lettura-avviso').map((p) => p.textContent)).toEqual([
        "In questo momento per la temperatura e l'umidità si usa la stima del modello meteo: la stazione ARPAV non ha una misura recente.",
      ]);
      // La regola di sempre resta scritta sotto, anche durante la lettura.
      expect(riquadro.conClasse('adesso-nota')[0].textContent).toContain('misurati dalla stazione ARPAV di Bassano');
      ui.distruggi();
    });

    it('con la sola stazione e la neve, dice che la neve è una deduzione dalla temperatura', async () => {
      live.leggiMeteo.mockResolvedValue(
        lettura({
          fonti: ['arpav'],
          stato: { ...PIOGGIA, precipitazione: 'neve' },
          descrizione: 'neve debole',
          temperatura: 0.2,
          precipitazione15Min: 0.4,
          quandoPrecipitazione: '2026-12-10T09:50:00',
        }),
      );
      const { radice, ui } = monta();
      const [riquadro] = (await apriDallaRiga(radice)).conClasse('adesso-meteo');
      expect(riquadro.conClasse('meteo-cielo')[0].textContent).toBe('Neve debole');
      // La riga dei mm non dice «pioggia» mentre nevica.
      expect(riquadro.conClasse('meteo-riga')[0].textContent).toBe('Pioggia o neve in 15 minuti, fino alle 09:50: 0,4 mm');
      expect(riquadro.conClasse('lettura-avviso').map((p) => p.textContent)).toEqual([METEO_SOLO_STAZIONE, METEO_NEVE_DEDOTTA]);
      expect(METEO_NEVE_DEDOTTA).toBe(
        'La stazione misura quanto cade, non se è pioggia o neve: con 0,5 °C o meno il sito lo considera neve.',
      );
      ui.distruggi();
    });

    it('se la lettura non riesce lo dice, tiene le fonti e offre «Riprova»', async () => {
      live.leggiMeteo.mockRejectedValue(new Error('rete'));
      const { radice, ui } = monta();
      await respira();
      // La riga resta nascosta: la scheda si apre dall'elenco dei luoghi.
      expect(radice.conClasse('meteo-breve')[0].hidden).toBe(true);
      const voce = radice.trova((n) => n.tag === 'button' && n.conClasse('elenco-voce-nome')[0]?.textContent === 'Meteo adesso')[0];
      voce.click();
      await respira();
      const finestra = radice.conClasse('finestra')[0];
      expect(radice.lanciati.at(-1)).toMatchObject({ type: 'ba:punto', detail: { id: 'meteo-adesso' } });
      const [riquadro] = finestra.conClasse('adesso-meteo');
      expect(riquadro.conClasse('adesso-errore')[0].textContent).toContain('non riusciamo a leggere il meteo');
      expect(riquadro.conTag('a').map((a) => a.getAttribute('href'))).toContain('https://open-meteo.com/');
      live.leggiMeteo.mockResolvedValue(lettura());
      riquadro.trova((n) => n.tag === 'button' && n.textContent === 'Riprova')[0].click();
      await respira();
      expect(riquadro.conClasse('adesso-errore')).toHaveLength(0);
      expect(riquadro.conClasse('meteo-cielo')[0].textContent).toBe('Nebbia');
      ui.distruggi();
    });

    it('«Meteo adesso» sta nell’elenco sotto «Dati e servizi»', () => {
      const { radice, ui } = monta();
      const [gruppo] = radice.conClasse('elenco-gruppo').filter((g) => g.conTag('h3')[0].textContent === 'Dati e servizi');
      expect(gruppo.conClasse('elenco-voce-nome').map((n) => n.textContent)).toContain('Meteo adesso');
      ui.distruggi();
    });

    it('«Fonti e licenze» spiega il meteo: chi misura, cosa è stimato, licenza, privacy', () => {
      const fonti = comeFinto(creaFonti({ strati: STRATI }).nodo);
      const testo = fonti.textContent;
      expect(testo).toContain('Il meteo di adesso: ARPAV e Open-Meteo');
      expect(testo).toContain('Fonte: ARPAV, dati non validati.');
      expect(testo).toContain('CC BY 4.0');
      expect(testo).toContain('sono una stima');
      expect(testo).toContain('ogni 10 minuti');
      expect(testo).toContain('api.arpa.veneto.it');
      expect(testo).toContain('api.open-meteo.com');
      expect(testo).toContain('Anche il meteo sulla mappa è un disegno');
      // Il modello è di DWD, Open-Meteo lo distribuisce; la licenza porta al suo testo.
      expect(testo).toContain('modello meteo ICON-D2 del servizio meteorologico tedesco (DWD), distribuito da Open-Meteo.com');
      const indirizzi = fonti.conTag('a').map((a) => a.getAttribute('href'));
      expect(indirizzi).toContain('https://open-meteo.com/');
      expect(indirizzi).toContain('https://creativecommons.org/licenses/by/4.0/');
      // Quando una fonte manca, che cosa cambia.
      expect(testo).toContain('al suo posto c\'è la stima del modello');
      expect(testo).toContain('la neve è una deduzione del sito');
      expect(testo).toContain('con 0,5 °C o meno');
    });

    it('la Content-Security-Policy lascia leggere Open-Meteo e ARPAV', () => {
      const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
        headers: { headers: { key: string; value: string }[] }[];
      };
      const csp = config.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
      const connetti = /connect-src([^;]*)/.exec(csp)?.[1] ?? '';
      expect(connetti).toContain('https://api.open-meteo.com');
      expect(connetti).toContain('https://api.arpa.veneto.it');
    });
  });
});

describe('crediti, fonti e indirizzi del progetto', () => {
  const REPOSITORY = 'https://github.com/evapassarini/bassano-aperta';
  const STRATI: DatiStrati = { fonti: [], punti: [], linee: [] };

  beforeEach(() => {
    fuoco.attivo = null;
    vi.stubGlobal('document', {
      createElement: (tag: string) => new Finto(tag),
      createElementNS: (_spazio: string, tag: string) => new Finto(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
      visibilityState: 'visible',
      get activeElement() {
        return fuoco.attivo;
      },
    });
    vi.stubGlobal('HTMLElement', Finto);
    for (const finta of Object.values(live)) finta.mockReset();
    live.leggiAria.mockRejectedValue(new Error('nessuna rete nei test'));
    live.leggiMeteo.mockRejectedValue(new Error('nessuna rete nei test'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const link = (nodo: Finto, testo: string): Finto | undefined =>
    nodo.conTag('a').find((a) => a.textContent.startsWith(testo));

  it('il credito di OpenStreetMap è sempre sulla mappa, con il link al copyright', () => {
    const radice = new Finto('div');
    const ui = creaUI({
      radice: radice as unknown as HTMLElement,
      storie: [],
      strati: STRATI,
      alCambioStrato: () => {},
      alVaiA: () => {},
      allaChiusura: () => {},
    });
    const [credito] = radice.conClasse('credito-mappa');
    expect(credito).toBeDefined();
    expect(credito.hidden).toBe(false);
    expect(TESTO_CREDITO_OSM).toBe('© OpenStreetMap contributors');
    expect(URL_CREDITO_OSM).toBe('https://www.openstreetmap.org/copyright');
    const [a] = credito.conTag('a');
    expect(a.textContent).toContain('© OpenStreetMap contributors');
    expect(a.getAttribute('href')).toBe('https://www.openstreetmap.org/copyright');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    ui.distruggi();
  });

  it('index.html porta gli indirizzi del codice e delle segnalazioni', () => {
    const pagina = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const ui = /<div[^>]*\bid="ui"[^>]*>/.exec(pagina)?.[0] ?? '';
    expect(ui).toContain(`data-codice="${REPOSITORY}"`);
    expect(ui).toContain(`data-segnalazioni="${REPOSITORY}/issues"`);
  });

  it('«Fonti e licenze» mostra «Vai al codice» e «Segnala un errore» con gli indirizzi scritti sulla radice', () => {
    const radice = new Finto('div');
    radice.dataset.codice = REPOSITORY;
    radice.dataset.segnalazioni = `${REPOSITORY}/issues`;
    const ui = creaUI({
      radice: radice as unknown as HTMLElement,
      storie: [],
      strati: STRATI,
      alCambioStrato: () => {},
      alVaiA: () => {},
      allaChiusura: () => {},
    });
    const [fonti] = radice.conClasse('fonti');
    expect(link(fonti, 'Vai al codice')?.getAttribute('href')).toBe(REPOSITORY);
    expect(link(fonti, 'Segnala un errore')?.getAttribute('href')).toBe(`${REPOSITORY}/issues`);
    ui.distruggi();
  });

  it('senza indirizzi «Fonti e licenze» non mostra link vuoti', () => {
    const fonti = comeFinto(creaFonti({ strati: STRATI }).nodo);
    expect(link(fonti, 'Vai al codice')).toBeUndefined();
    expect(link(fonti, 'Segnala un errore')).toBeUndefined();
  });

  it('«Fonti e licenze» non promette più la sezione «Le fonti non concordano»', () => {
    const testo = comeFinto(creaFonti({ strati: STRATI }).nodo).textContent;
    expect(testo).not.toMatch(/fonti non concordano/i);
    expect(testo).toContain('Livello della Brenta: letto in diretta');
  });

  it('«Fonti e licenze» parla delle illustrazioni: luoghi simbolo e quello che si muove', () => {
    const testo = comeFinto(creaFonti({ strati: STRATI }).nodo).textContent;
    expect(testo).toContain('Le illustrazioni: luoghi simbolo, fontana, treni, macchine e persone');
    expect(testo).toContain('non seguono gli orari di Trenitalia');
    expect(testo).toContain('non sono il traffico vero');
    expect(testo).toContain('non sono presenze vere');
    expect(testo).toContain('a partire dalle sagome degli edifici su OpenStreetMap');
    expect(testo).toContain('Altezze e dettagli sono in gran parte stime');
  });

  it('degli alberi dice il numero solo se la mappa di base lo porta, altrimenti lo dice a parole', () => {
    const frase = (opzioni: { alberiVeri?: string; alberiTutti?: string }): string =>
      comeFinto(creaFonti({ strati: STRATI, ...opzioni }).nodo)
        .conTag('p')
        .map((p) => p.textContent)
        .find((t) => t.startsWith('Gli alberi')) ?? '';
    const aParole = frase({});
    expect(aParole).toContain('una parte è segnata su OpenStreetMap');
    expect(aParole).toContain('dentro boschi e parchi, a scopo illustrativo');
    expect(aParole).not.toMatch(/\d/);
    // Numeri che non tornano: di nuovo a parole.
    expect(frase({ alberiVeri: '500', alberiTutti: '400' })).not.toMatch(/\d/);
    expect(frase({ alberiVeri: 'tanti', alberiTutti: '6000' })).not.toMatch(/\d/);
    const conNumeri = frase({ alberiVeri: '12345', alberiTutti: '60000' });
    expect(conNumeri).toContain('12.345 sono segnati su OpenStreetMap');
    expect(conNumeri).toContain('Gli altri 47.655');
    expect(conNumeri).toContain('a scopo illustrativo');
  });

  describe('didascalie dei media', () => {
    const media = (parziale: Partial<Media>): Media => ({
      tipo: 'immagine',
      titolo: 'Il ponte',
      url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Ponte.jpg?width=960',
      pagina: 'https://commons.wikimedia.org/wiki/File:Ponte.jpg',
      autore: '',
      licenza: '',
      ...parziale,
    });

    it('il nome di una licenza Creative Commons è un link al testo della licenza', () => {
      const riga = comeFinto(creditiMedia(media({ autore: 'Autore di prova', licenza: 'CC BY-SA 4.0' }), 'https://commons.wikimedia.org/wiki/File:Ponte.jpg', 'Pagina del file'));
      const [licenza, pagina] = riga.conTag('a');
      expect(licenza.textContent).toContain('CC BY-SA 4.0');
      expect(licenza.getAttribute('href')).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
      expect(licenza.getAttribute('target')).toBe('_blank');
      expect(licenza.getAttribute('rel')).toContain('noopener');
      expect(pagina.getAttribute('href')).toBe('https://commons.wikimedia.org/wiki/File:Ponte.jpg');
      expect(riga.textContent.startsWith('Autore di prova, CC BY-SA 4.0')).toBe(true);
    });

    it('le altre licenze restano testo semplice', () => {
      const riga = comeFinto(creditiMedia(media({ autore: 'Autore di prova', licenza: 'Pubblico dominio' }), null, 'Pagina del file'));
      expect(riga.conTag('a')).toHaveLength(0);
      expect(riga.textContent).toBe('Autore di prova, Pubblico dominio. ');
    });

    it('senza autore né licenza resta solo il link alla pagina', () => {
      const riga = comeFinto(creditiMedia(media({}), 'https://commons.wikimedia.org/wiki/File:Ponte.jpg', 'Pagina del file'));
      expect(riga.conTag('a')).toHaveLength(1);
      expect(riga.textContent.startsWith('Pagina del file')).toBe(true);
    });
  });

  describe('sezioni del racconto', () => {
    const tappa = {
      anno: '1569',
      titolo: 'Il progetto di Palladio',
      testo: 'Un testo di prova.',
      fonte: { titolo: 'Fonte di prova', url: 'https://example.org/fonte' },
    };
    const immagine: Media = {
      tipo: 'immagine',
      titolo: 'Il ponte',
      alt: 'Il ponte di legno',
      url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Ponte.jpg?width=960',
      pagina: 'https://commons.wikimedia.org/wiki/File:Ponte.jpg',
      autore: 'Autore di prova',
      licenza: 'CC BY-SA 4.0',
    };
    const racconto = (parziale: Partial<Storia>): Finto =>
      comeFinto(
        creaRacconto(storia({ id: 'ponte-vecchio', nome: 'Ponte Vecchio', tappe: [tappa], media: [immagine], ...parziale }), {
          apriLente: () => {},
        }).nodo,
      );
    /** Le classi delle sezioni, nell'ordine in cui stanno nel racconto. */
    const ordine = (nodo: Finto): string[] =>
      nodo.figli
        .filter((f): f is Finto => typeof f !== 'string')
        .map((f) => (f.getAttribute('class') ?? '').split(' ').find((c) => c.startsWith('sezione-')) ?? f.tag);

    it('mostra le curiosità in un elenco, dopo la linea del tempo e prima di «Da vedere e da ascoltare»', () => {
      const nodo = racconto({ curiosita: ['Si racconta una prima cosa.', 'Secondo una guida, una seconda.'] });
      const [sezione] = nodo.conClasse('sezione-curiosita');
      expect(sezione).toBeDefined();
      expect(sezione.conTag('h3')[0].textContent).toBe('Curiosità');
      expect(sezione.conTag('li').map((li) => li.textContent)).toEqual([
        'Si racconta una prima cosa.',
        'Secondo una guida, una seconda.',
      ]);
      expect(ordine(nodo)).toEqual(['header', 'sezione-tappe', 'sezione-curiosita', 'sezione-media', 'sezione-fonti']);
    });

    it('senza curiosità la sezione non c\'è', () => {
      const nodo = racconto({ curiosita: [] });
      expect(nodo.conClasse('sezione-curiosita')).toHaveLength(0);
      expect(nodo.textContent).not.toContain('Curiosità');
    });

    it('«Le fonti non concordano» non si mostra più: le incertezze restano una nota interna', () => {
      const nodo = racconto({ incertezze: ['Una nota interna di redazione.'] });
      expect(nodo.conClasse('sezione-incertezze')).toHaveLength(0);
      expect(nodo.textContent).not.toContain('Le fonti non concordano');
      expect(nodo.textContent).not.toContain('Una nota interna di redazione.');
    });
  });
});

describe('cartelli degli avvisi sulla mappa', () => {
  const ADESSO = new Date('2026-11-19T10:00:00Z');
  const evento = (o: Partial<Avviso> = {}): Avviso => ({
    tipo: 'evento',
    strada: 'SP73 (VI) Campesana Valvecchia',
    testo: 'Tratto chiuso causa lavori',
    quando: '2026-10-12T08:41:00.000Z',
    fonte: 'CCISS Viaggiare Informati',
    url: 'https://www.cciss.it/web/cciss/situazione-della-viabilita',
    attivo: true,
    inizio: { lon: 11.72676, lat: 45.77569 },
    fine: { lon: 11.62982, lat: 45.90025 },
    ...o,
  });
  const dati = (avvisi: Avviso[], generato = '2026-11-19T09:00:00Z'): DatiAvvisi => ({ generato, fonti: [], avvisi });
  // Finta posizione: si vede solo quello che sta a est di 11.7 gradi.
  const dove = (ll: { lon: number; lat: number }) => (ll.lon > 11.7 ? { x: (ll.lon - 11.7) * 1000, y: (ll.lat - 45.7) * 1000 } : null);

  it("mette il cartello sull'incrocio che si vede, con testo e link della fonte", () => {
    const [p, ...altri] = puntiAvvisi(dati([evento()]), ADESSO, dove);
    expect(altri).toHaveLength(0);
    expect(p).toMatchObject({ strato: 'mobilita', tipo: 'avviso', nome: 'SP73 (VI) Campesana Valvecchia', nota: 'Tratto chiuso causa lavori' });
    expect(p.x).toBeCloseTo(26.76, 1);
    // Se l'inizio non si vede si prova la fine.
    const [q] = puntiAvvisi(dati([evento({ inizio: { lon: 11.6, lat: 45.7 }, fine: { lon: 11.8, lat: 45.8 } })]), ADESSO, dove);
    expect(q.x).toBeCloseTo(100, 5);
  });

  it('niente cartello per ordinanze, eventi senza coordinate o fuori vista, coordinate rotte', () => {
    const ordinanza: Avviso = { ...evento(), tipo: 'ordinanza', attivo: undefined };
    const senza = evento({ inizio: undefined, fine: undefined });
    const fuori = evento({ inizio: { lon: 11.6, lat: 45.7 }, fine: { lon: 11.5, lat: 45.7 } });
    const rotto = evento({ inizio: { lon: 'x' } as unknown as { lon: number; lat: number }, fine: undefined });
    expect(puntiAvvisi(dati([ordinanza, senza, fuori, rotto]), ADESSO, dove)).toEqual([]);
  });

  it('con la fotografia vecchia di giorni non mette i cartelli degli eventi di settimane prima', () => {
    expect(puntiAvvisi(dati([evento()], '2026-11-10T09:00:00Z'), ADESSO, dove)).toEqual([]);
  });

  it('due avvisi della stessa strada sullo stesso incrocio diventano un cartello con due testi', () => {
    const punti = puntiAvvisi(dati([evento(), evento({ testo: 'Senso unico alternato', quando: '2026-11-01T08:00:00.000Z' })]), ADESSO, dove);
    expect(punti).toHaveLength(1);
    expect(punti[0].nota!.split('\n').sort()).toEqual(['Senso unico alternato', 'Tratto chiuso causa lavori']);
  });


});

// ---------------------------------------------------------------------------
// Giro «Scopri Bassano»: la voce nell'elenco, le tre schermate nella finestra, i bottoni per
// muoversi, il ritorno dal racconto, il tasto Esc e l'indirizzo. Le funzioni pure (ordine
// delle tappe, testi, indirizzo) sono provate in tests/giro.test.ts.
// ---------------------------------------------------------------------------
describe('giro «Scopri Bassano»', () => {
  const STRATI: DatiStrati = { fonti: [], punti: [], linee: [] };
  // Del giro vero qui ci sono tre tappe con le coordinate. Una quarta non le ha, le altre sei
  // mancano: vanno saltate, e i numeri seguono le tre che restano.
  const DEL_GIRO: Storia[] = [
    storia({
      id: 'ponte-vecchio',
      nome: 'Ponte Vecchio',
      sottotitolo: 'Il ponte di legno di Palladio',
      intro: 'Tre nomi per lo stesso ponte.\n\nOgni volta la città lo ha rifatto.',
      lat: 45.76751,
      lon: 11.73111,
      landmark: 'ponte-vecchio',
    }),
    storia({ id: 'brenta', nome: 'La Brenta', sottotitolo: 'Il fiume delle zattere', lat: 45.7668, lon: 11.731 }),
    storia({ id: 'castello-ezzelini', nome: 'Castello degli Ezzelini e Duomo', intro: 'Senza coordinate non è una tappa.' }),
    storia({ id: 'museo-grappa-poli', nome: 'Poli Museo della Grappa', intro: 'Una distilleria e il suo museo.', lat: 45.76763, lon: 11.73221 }),
    storia({ id: 'palazzo-sturm', nome: 'Palazzo Sturm', sottotitolo: 'Il palazzo sul fiume', intro: 'Un palazzo del Settecento.', lat: 45.76633, lon: 11.73167 }),
  ];
  const PUNTO: Punto = { id: 'fontana', strato: 'cultura', tipo: 'luogo-storico', nome: 'Fontana Bonaguro', x: 0, y: 0 };

  let pagina: Map<string, (evento: unknown) => void>;

  beforeEach(() => {
    fuoco.attivo = null;
    pagina = new Map();
    vi.stubGlobal('document', {
      createElement: (tag: string) => new Finto(tag),
      createElementNS: (_spazio: string, tag: string) => new Finto(tag),
      addEventListener: (tipo: string, ascolto: (evento: unknown) => void) => void pagina.set(tipo, ascolto),
      removeEventListener: () => {},
      visibilityState: 'visible',
      get activeElement() {
        return fuoco.attivo;
      },
    });
    vi.stubGlobal('HTMLElement', Finto);
    for (const finta of Object.values(live)) finta.mockReset();
    live.leggiAria.mockRejectedValue(new Error('nessuna rete nei test'));
    live.leggiMeteo.mockRejectedValue(new Error('nessuna rete nei test'));
    live.leggiBrenta.mockRejectedValue(new Error('nessuna rete nei test'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const monta = (storie: Storia[] = DEL_GIRO, landmark?: Landmark[]) => {
    const radice = new Finto('div');
    const alVaiA = vi.fn();
    const allaChiusura = vi.fn();
    const ui = creaUI({
      radice: radice as unknown as HTMLElement,
      storie,
      strati: STRATI,
      landmark,
      alCambioStrato: () => {},
      alVaiA,
      allaChiusura,
    });
    const [finestra] = radice.conClasse('finestra');
    const [elenco] = radice.conClasse('elenco');
    const uno = (classe: string): Finto => finestra.conClasse(classe)[0];
    const titolo = (): Finto => finestra.conTag('h2')[0];
    /** Quello che sta in testa alla barra della finestra: «Tappa 2 di 3» o «Torna al giro». */
    const barra = (): Finto[] => finestra.conClasse('finestra-giro')[0].figli.filter((f): f is Finto => typeof f !== 'string');
    /** Gli eventi `ba:giro` lanciati sulla radice, in ordine. */
    const avvisi = (): unknown[] => radice.lanciati.filter((e) => e.type === 'ba:giro').map((e) => e.detail);
    return { radice, ui, alVaiA, allaChiusura, finestra, elenco, uno, titolo, barra, avvisi };
  };

  describe('voce nell’elenco «Luoghi»', () => {
    it('sta in cima, prima della ricerca, con il numero vero delle tappe', () => {
      const { elenco } = monta();
      const classi = elenco.figli.map((f) => (typeof f === 'string' ? f : f.getAttribute('class')));
      expect(classi.slice(0, 3)).toEqual(['elenco-testata', 'elenco-in-cima', 'cerca']);
      const [voce] = elenco.conClasse('elenco-giro');
      expect(voce.tag).toBe('button');
      expect(voce.getAttribute('type')).toBe('button');
      expect(voce.conClasse('elenco-giro-nome')[0].textContent).toBe('Scopri Bassano');
      // Tre tappe, non dieci: quelle senza racconto o senza coordinate non si contano.
      expect(voce.conClasse('elenco-giro-sotto')[0].textContent).toBe('Un giro a piedi in tre tappe, per chi viene da fuori.');
    });

    it('resta dov’è mentre si cerca', () => {
      const { elenco } = monta();
      const [campo] = elenco.conClasse('cerca-campo');
      campo.value = 'parola che non trova nulla';
      campo.emetti('input');
      expect(elenco.conClasse('elenco-vuoto')).toHaveLength(1);
      expect(elenco.conClasse('elenco-giro')).toHaveLength(1);
    });

    it('apre la schermata iniziale e chiude l’elenco', () => {
      const { radice, elenco, finestra, titolo, alVaiA, avvisi } = monta();
      radice.conClasse('bottone-luoghi')[0].click();
      expect(elenco.hidden).toBe(false);
      elenco.conClasse('elenco-giro')[0].click();
      expect(elenco.hidden).toBe(true);
      expect(finestra.hidden).toBe(false);
      // È una scheda (il foglio corto su telefono) con in più il segno del giro.
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.dataset.giro).toBe('inizio');
      expect(radice.dataset.finestra).toBe('punto');
      expect(titolo().textContent).toBe('Scopri Bassano');
      expect(finestra.getAttribute('aria-labelledby')).toBe(titolo().id);
      expect(fuoco.attivo).toBe(titolo());
      expect(finestra.conClasse('finestra-chiudi')[0].getAttribute('aria-label')).toBe('Chiudi il giro: Scopri Bassano');
      // La schermata iniziale non sposta la mappa e non accende nessun luogo.
      expect(alVaiA).not.toHaveBeenCalled();
      expect(avvisi()).toEqual([{ aperto: true, tappa: null, id: null }]);
    });

    it('senza tappe la voce non c’è e apriGiro non fa nulla', () => {
      const soloAltre = [storia({ id: 'brenta', nome: 'La Brenta', lat: 45.7668, lon: 11.731 }), storia({ id: 'ponte-vecchio', nome: 'Ponte Vecchio' })];
      for (const storie of [[], soloAltre]) {
        const { ui, elenco, finestra, avvisi } = monta(storie);
        expect(elenco.conClasse('elenco-giro')).toHaveLength(0);
        expect(elenco.conClasse('elenco-in-cima')).toHaveLength(0);
        ui.apriGiro();
        ui.apriGiro(0);
        expect(finestra.hidden).toBe(true);
        expect(avvisi()).toEqual([]);
      }
    });
  });

  describe('schermata iniziale', () => {
    it('due frasi, l’elenco ordinato delle tappe e «Inizia»', () => {
      const { ui, finestra, uno } = monta();
      ui.apriGiro();
      expect(finestra.conClasse('giro-testo').map((p) => p.textContent)).toEqual([
        'Un giro a piedi in tre tappe, per chi viene da fuori.',
        "A ogni tappa la mappa si sposta sul luogo e trovi l'inizio del suo racconto.",
      ]);
      const lista = uno('giro-lista');
      expect(lista.tag).toBe('ol');
      expect(lista.getAttribute('role')).toBe('list');
      const [sezione] = finestra.conTag('h3');
      expect(sezione.textContent).toBe('Le tappe');
      expect(lista.getAttribute('aria-labelledby')).toBe(sezione.id);
      // Una riga per tappa, nell'ordine del giro: mancano il castello (senza coordinate) e la Brenta (fuori dal giro).
      const righe = lista.figli.filter((f): f is Finto => typeof f !== 'string');
      expect(righe.map((li) => li.tag)).toEqual(['li', 'li', 'li']);
      const voci = lista.conClasse('giro-voce');
      expect(voci.map((v) => v.conClasse('giro-voce-nome')[0].textContent)).toEqual(['Ponte Vecchio', 'Poli Museo della Grappa', 'Palazzo Sturm']);
      // Il numero si vede; per chi ascolta lo dice l'elenco ordinato.
      expect(voci.map((v) => v.conClasse('giro-numero')[0].textContent)).toEqual(['1', '2', '3']);
      expect(voci.every((v) => v.conClasse('giro-numero')[0].getAttribute('aria-hidden') === 'true')).toBe(true);
      // Il giro non è cominciato: nessuna tappa è segnata.
      expect(voci.map((v) => v.getAttribute('aria-current'))).toEqual([null, null, null]);
      expect(uno('giro-inizia').textContent).toBe('Inizia');
      // Niente in testa alla barra: «Tappa N di M» c'è solo sulle tappe.
      expect(finestra.conClasse('finestra-giro')[0].figli).toEqual([]);
    });

    it('«Inizia» porta alla prima tappa', () => {
      const { ui, finestra, uno, titolo } = monta();
      ui.apriGiro();
      uno('giro-inizia').click();
      expect(finestra.dataset.giro).toBe('tappa');
      expect(titolo().textContent).toBe('Ponte Vecchio');
    });

    it('una voce dell’elenco salta a quella tappa', () => {
      const { ui, finestra, titolo, barra, alVaiA, avvisi } = monta();
      ui.apriGiro();
      finestra.conClasse('giro-voce')[2].click();
      expect(titolo().textContent).toBe('Palazzo Sturm');
      expect(barra()[0].textContent).toContain('Tappa 3 di 3');
      expect(alVaiA).toHaveBeenCalledTimes(1);
      expect(alVaiA.mock.calls[0][0]).toEqual({ lon: 11.73167, lat: 45.76633 });
      expect(avvisi().at(-1)).toEqual({ aperto: true, tappa: 2, id: 'palazzo-sturm' });
    });
  });

  describe('schermata di una tappa', () => {
    it('mostra numero, nome, sottotitolo, l’apertura del racconto parola per parola e il disegno', () => {
      const { ui, finestra, uno, titolo, barra, alVaiA, avvisi } = monta();
      ui.apriGiro(0);
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.dataset.giro).toBe('tappa');
      const nome = titolo();
      expect(nome.textContent).toBe('Ponte Vecchio');
      expect(nome.getAttribute('tabindex')).toBe('-1');
      expect(fuoco.attivo).toBe(nome);
      expect(finestra.getAttribute('aria-labelledby')).toBe(nome.id);
      expect(uno('giro-tappa').getAttribute('aria-labelledby')).toBe(nome.id);

      // «Tappa 1 di 3» sta in testa alla barra della finestra, e chi ascolta la sente con il nome.
      const [passo, ...altri] = barra();
      expect(altri).toEqual([]);
      expect(passo.tag).toBe('button');
      expect(passo.textContent).toBe('Tappa 1 di 3: vedi tutte le tappe');
      const [etichetta] = passo.trova((n) => n.id !== '');
      expect(etichetta.textContent).toBe('Tappa 1 di 3');
      expect(nome.getAttribute('aria-describedby')).toBe(etichetta.id);

      expect(uno('giro-sottotitolo').textContent).toBe('Il ponte di legno di Palladio');
      // L'apertura del racconto com'è scritta, un paragrafo per capoverso.
      expect(finestra.conClasse('giro-intro').map((p) => p.textContent)).toEqual(['Tre nomi per lo stesso ponte.', 'Ogni volta la città lo ha rifatto.']);
      const disegno = uno('giro-disegno');
      expect(disegno.tag).toBe('img');
      expect(disegno.getAttribute('src')).toMatch(/landmarks\/ponte-vecchio\.svg$/);
      expect(disegno.getAttribute('alt')).toBe('');

      // La mappa va sul luogo e lo accende.
      expect(alVaiA).toHaveBeenCalledTimes(1);
      expect(alVaiA.mock.calls[0][0]).toEqual({ lon: 11.73111, lat: 45.76751 });
      expect(avvisi()).toEqual([{ aperto: true, tappa: 0, id: 'ponte-vecchio' }]);
    });

    it('senza sottotitolo e senza disegno non lascia pezzi vuoti', () => {
      const { ui, finestra, titolo } = monta();
      ui.apriGiro(1);
      expect(titolo().textContent).toBe('Poli Museo della Grappa');
      expect(finestra.conClasse('giro-sottotitolo')).toHaveLength(0);
      expect(finestra.conClasse('giro-disegno')).toHaveLength(0);
      expect(finestra.conClasse('giro-intro').map((p) => p.textContent)).toEqual(['Una distilleria e il suo museo.']);
    });

    it('ha il posto per il bottone «Timbra» del gioco: per ora vuoto e nascosto', () => {
      const { ui, uno } = monta();
      ui.apriGiro(0);
      const posto = uno('giro-posto-timbro');
      expect(posto.hidden).toBe(true);
      expect(posto.figli).toEqual([]);
      // Sta con «Leggi tutto il racconto», sopra la riga per muoversi.
      const azioni = uno('giro-azioni');
      expect(azioni.figli.map((f) => (typeof f === 'string' ? f : f.getAttribute('class')))).toEqual(['bottone giro-racconto', 'giro-posto-timbro']);
    });

    it('«Avanti» e «Indietro» passano da una tappa all’altra, e il fuoco va ogni volta sul nome', () => {
      const { ui, uno, titolo, barra, alVaiA, avvisi } = monta();
      ui.apriGiro(0);
      expect(uno('giro-avanti').textContent).toBe('Avanti');
      expect(uno('giro-indietro').textContent).toBe('Indietro');

      uno('giro-avanti').click();
      expect(titolo().textContent).toBe('Poli Museo della Grappa');
      expect(barra()[0].textContent).toContain('Tappa 2 di 3');
      expect(fuoco.attivo).toBe(titolo());
      expect(alVaiA.mock.calls.at(-1)?.[0]).toEqual({ lon: 11.73221, lat: 45.76763 });

      uno('giro-indietro').click();
      expect(titolo().textContent).toBe('Ponte Vecchio');
      expect(barra()[0].textContent).toContain('Tappa 1 di 3');
      expect(fuoco.attivo).toBe(titolo());
      expect(alVaiA).toHaveBeenCalledTimes(3);
      expect(avvisi()).toEqual([
        { aperto: true, tappa: 0, id: 'ponte-vecchio' },
        { aperto: true, tappa: 1, id: 'museo-grappa-poli' },
        { aperto: true, tappa: 0, id: 'ponte-vecchio' },
      ]);
    });

    it('dalla prima tappa «Indietro» torna alla schermata iniziale, che segna la tappa in corso', () => {
      const { ui, finestra, uno, titolo } = monta();
      ui.apriGiro(1);
      uno('giro-indietro').click();
      uno('giro-indietro').click();
      expect(finestra.dataset.giro).toBe('inizio');
      expect(titolo().textContent).toBe('Scopri Bassano');
      expect(fuoco.attivo).toBe(titolo());
      // L'ultima tappa vista era la prima.
      expect(finestra.conClasse('giro-voce').map((v) => v.getAttribute('aria-current'))).toEqual(['step', null, null]);
    });

    it('«Tappa N di M» nella barra apre l’elenco delle tappe con quella in corso segnata', () => {
      const { ui, finestra, barra, titolo, avvisi } = monta();
      ui.apriGiro(1);
      barra()[0].click();
      expect(finestra.dataset.giro).toBe('inizio');
      expect(titolo().textContent).toBe('Scopri Bassano');
      expect(barra()).toEqual([]);
      expect(finestra.conClasse('giro-voce').map((v) => v.getAttribute('aria-current'))).toEqual([null, 'step', null]);
      // Sull'elenco nessun luogo è acceso.
      expect(avvisi().at(-1)).toEqual({ aperto: true, tappa: null, id: null });
    });

    it('sull’ultima tappa «Avanti» diventa «Fine del giro» e porta alla schermata finale', () => {
      const { ui, finestra, uno, titolo, barra, alVaiA } = monta();
      ui.apriGiro(2);
      expect(barra()[0].textContent).toContain('Tappa 3 di 3');
      expect(uno('giro-avanti').textContent).toBe('Fine del giro');
      alVaiA.mockClear();
      uno('giro-avanti').click();
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.dataset.giro).toBe('fine');
      expect(titolo().textContent).toBe('Fine del giro');
      expect(fuoco.attivo).toBe(titolo());
      expect(barra()).toEqual([]);
      // Fuori dal giro restano due racconti: la frase dice dove trovarli.
      expect(finestra.conClasse('giro-testo').map((p) => p.textContent)).toEqual([
        "Queste erano le tre tappe: gli altri racconti sono nell'elenco «Luoghi».",
      ]);
      expect(alVaiA).not.toHaveBeenCalled();
    });
  });

  describe('schermata finale', () => {
    it('«Ricomincia» torna alla prima tappa', () => {
      const { ui, uno, titolo, barra } = monta();
      ui.apriGiro(2);
      uno('giro-avanti').click();
      expect(uno('giro-ricomincia').textContent).toBe('Ricomincia');
      uno('giro-ricomincia').click();
      expect(titolo().textContent).toBe('Ponte Vecchio');
      expect(barra()[0].textContent).toContain('Tappa 1 di 3');
    });

    it('«Chiudi» chiude la finestra e con lei il giro', () => {
      const { radice, ui, finestra, uno, allaChiusura, avvisi } = monta();
      ui.apriGiro(2);
      uno('giro-avanti').click();
      expect(uno('giro-chiudi').textContent).toBe('Chiudi');
      uno('giro-chiudi').click();
      expect(finestra.hidden).toBe(true);
      expect(finestra.dataset.giro).toBeUndefined();
      expect(radice.dataset.finestra).toBeUndefined();
      expect(finestra.conClasse('finestra-corpo')[0].figli).toEqual([]);
      expect(avvisi().at(-1)).toEqual({ aperto: false, tappa: null, id: null });
      expect(allaChiusura).toHaveBeenCalledTimes(1);
      // Il fuoco torna a un comando che si vede.
      expect(fuoco.attivo).toBe(radice.conClasse('bottone-luoghi')[0]);
    });
  });

  describe('la mappa va sul luogo, nella parte libera', () => {
    /** Le misure che il browser dà agli elementi: nel DOM finto si scrivono a mano. */
    const misura = (nodo: Finto, misure: Record<string, number>): void => void Object.assign(nodo, misure);

    it('senza misure (come nei test) passa solo le coordinate', () => {
      const { ui, alVaiA } = monta();
      ui.apriGiro(0);
      expect(alVaiA.mock.calls).toEqual([[{ lon: 11.73111, lat: 45.76751 }, undefined]]);
    });

    it('va sul disegno del luogo, quando il racconto ne ha uno sulla mappa', () => {
      const disegno: Landmark = {
        id: 'ponte-vecchio',
        file: 'ponte-vecchio.svg',
        nome: 'Ponte Vecchio',
        storia: 'ponte-vecchio',
        lat: 45.767517,
        lon: 11.731115,
        larghezzaMetri: 66.3,
        ancora: [0.483, 0.6076],
      };
      const { ui, uno, alVaiA } = monta(DEL_GIRO, [disegno]);
      ui.apriGiro(0);
      expect(alVaiA.mock.calls[0][0]).toEqual({ lon: 11.731115, lat: 45.767517 });
      // La tappa dopo non ha un disegno: valgono le coordinate del racconto.
      uno('giro-avanti').click();
      expect(alVaiA.mock.calls[1][0]).toEqual({ lon: 11.73221, lat: 45.76763 });
    });

    it('su telefono è la fascia tra i comandi in alto e il foglio', () => {
      const { radice, ui, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 375, clientHeight: 812 });
      misura(finestra, { offsetWidth: 375, offsetHeight: 455, offsetLeft: 0 });
      misura(radice.conClasse('controlli')[0], { offsetTop: 8, offsetHeight: 95, offsetLeft: 8, offsetWidth: 359 });
      ui.apriGiro(0);
      expect(alVaiA.mock.calls[0][1]).toEqual({ sinistra: 0, alto: 103, destra: 375, basso: 357 });
    });

    it('su un telefono basso, se sotto i comandi resta poco, la fascia si conta dall’alto', () => {
      const { radice, ui, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 320, clientHeight: 400 });
      misura(finestra, { offsetWidth: 320, offsetHeight: 224, offsetLeft: 0 });
      misura(radice.conClasse('controlli')[0], { offsetTop: 8, offsetHeight: 95, offsetLeft: 8, offsetWidth: 304 });
      ui.apriGiro(0);
      expect(alVaiA.mock.calls[0][1]).toEqual({ sinistra: 0, alto: 0, destra: 320, basso: 176 });
    });

    it('su schermo largo è la fascia tra la colonna dei comandi e la finestra', () => {
      const { radice, ui, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 1280, clientHeight: 800 });
      misura(finestra, { offsetWidth: 372, offsetHeight: 544, offsetLeft: 892 });
      misura(radice.conClasse('controlli')[0], { offsetTop: 8, offsetHeight: 403, offsetLeft: 8, offsetWidth: 292 });
      misura(radice.conClasse('in-basso')[0], { offsetTop: 625 });
      ui.apriGiro(1);
      // La fascia è larga 592 px; il riquadro tra i comandi è alto solo 214.
      expect(alVaiA.mock.calls[0]).toEqual([{ lon: 11.73221, lat: 45.76763 }, { sinistra: 300, alto: 0, destra: 892, basso: 800 }]);
    });

    it('su uno schermo stretto e alto è il riquadro tra i comandi in alto e quelli in basso', () => {
      const { radice, ui, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 768, clientHeight: 1024 });
      misura(finestra, { offsetWidth: 372, offsetHeight: 544, offsetLeft: 380 });
      misura(radice.conClasse('controlli')[0], { offsetTop: 8, offsetHeight: 403, offsetLeft: 8, offsetWidth: 292 });
      misura(radice.conClasse('in-basso')[0], { offsetTop: 849 });
      ui.apriGiro(1);
      // Tra la colonna e la finestra restano 80 px: sotto i comandi c'è un riquadro di 380 per 438.
      expect(alVaiA.mock.calls[0][1]).toEqual({ sinistra: 0, alto: 411, destra: 380, basso: 849 });
    });

    it('su uno schermo stretto e basso, dove i comandi riempiono la colonna, resta la fascia', () => {
      const { radice, ui, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 800, clientHeight: 600 });
      misura(finestra, { offsetWidth: 372, offsetHeight: 544, offsetLeft: 412 });
      misura(radice.conClasse('controlli')[0], { offsetTop: 8, offsetHeight: 403, offsetLeft: 8, offsetWidth: 292 });
      misura(radice.conClasse('in-basso')[0], { offsetTop: 425 });
      ui.apriGiro(1);
      expect(alVaiA.mock.calls[0][1]).toEqual({ sinistra: 300, alto: 0, destra: 412, basso: 600 });
    });

    it('se dei comandi in basso manca la misura vale la fascia', () => {
      const { radice, ui, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 768, clientHeight: 1024 });
      misura(finestra, { offsetWidth: 372, offsetHeight: 544, offsetLeft: 380 });
      misura(radice.conClasse('controlli')[0], { offsetTop: 8, offsetHeight: 403, offsetLeft: 8, offsetWidth: 292 });
      ui.apriGiro(1);
      expect(alVaiA.mock.calls[0][1]).toEqual({ sinistra: 300, alto: 0, destra: 380, basso: 1024 });
    });

    it('i racconti aperti dall’elenco continuano a passare solo le coordinate', () => {
      const { radice, elenco, finestra, alVaiA } = monta();
      misura(radice, { clientWidth: 375, clientHeight: 812 });
      misura(finestra, { offsetWidth: 375, offsetHeight: 700, offsetLeft: 0 });
      const voce = elenco.conClasse('elenco-voce').find((v) => v.textContent.startsWith('La Brenta'));
      voce?.click();
      expect(alVaiA.mock.calls).toEqual([[{ lon: 11.731, lat: 45.7668 }]]);
    });
  });

  describe('racconto intero e ritorno al giro', () => {
    it('«Leggi tutto il racconto» apre il racconto, con «Torna al giro» nella barra', () => {
      const { radice, ui, finestra, uno, titolo, barra, alVaiA } = monta();
      ui.apriGiro(0);
      expect(uno('giro-racconto').textContent).toBe('Leggi tutto il racconto');
      uno('giro-racconto').click();
      // È il racconto di sempre, nel foglio alto.
      expect(finestra.dataset.tipo).toBe('storia');
      expect(finestra.dataset.giro).toBeUndefined();
      expect(radice.dataset.finestra).toBe('storia');
      expect(finestra.conClasse('racconto-nome')[0].textContent).toBe('Ponte Vecchio');
      expect(radice.lanciati.at(-1)).toMatchObject({ type: 'ba:storia', detail: { id: 'ponte-vecchio' } });
      const [torna, ...altri] = barra();
      expect(altri).toEqual([]);
      expect(torna.tag).toBe('button');
      expect(torna.textContent).toBe('Torna al giro');

      // Si torna alla tappa da cui si era partiti.
      alVaiA.mockClear();
      torna.click();
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.dataset.giro).toBe('tappa');
      expect(titolo().textContent).toBe('Ponte Vecchio');
      expect(barra()[0].textContent).toContain('Tappa 1 di 3');
      expect(fuoco.attivo).toBe(titolo());
      expect(alVaiA).toHaveBeenCalledTimes(1);
      ui.distruggi();
    });

    it('anche un altro racconto o una scheda aperti durante il giro riportano al giro', () => {
      const { ui, finestra, titolo, barra } = monta();
      ui.apriGiro(1);
      ui.apriStoria('brenta');
      expect(finestra.dataset.tipo).toBe('storia');
      expect(barra().map((b) => b.textContent)).toEqual(['Torna al giro']);
      ui.apriPunto(PUNTO);
      expect(finestra.dataset.tipo).toBe('punto');
      expect(finestra.dataset.giro).toBeUndefined();
      expect(barra().map((b) => b.textContent)).toEqual(['Torna al giro']);
      barra()[0].click();
      expect(titolo().textContent).toBe('Poli Museo della Grappa');
      expect(barra()[0].textContent).toContain('Tappa 2 di 3');

      // Dalla schermata iniziale si torna alla schermata iniziale, dalla finale alla finale.
      barra()[0].click();
      ui.apriPunto(PUNTO);
      barra()[0].click();
      expect(finestra.dataset.giro).toBe('inizio');
      ui.apriGiro(2);
      finestra.conClasse('giro-avanti')[0].click();
      ui.apriStoria('brenta');
      barra()[0].click();
      expect(finestra.dataset.giro).toBe('fine');
      ui.distruggi();
    });

    it('fuori dal giro racconti e schede non hanno «Torna al giro»', () => {
      const { ui, finestra, barra } = monta();
      ui.apriStoria('ponte-vecchio');
      expect(barra()).toEqual([]);
      ui.apriPunto(PUNTO);
      expect(barra()).toEqual([]);
      // Chiuso il giro, il racconto aperto dopo non lo ricorda più.
      ui.apriGiro(0);
      finestra.conClasse('giro-racconto')[0].click();
      expect(barra()).toHaveLength(1);
      ui.chiudi();
      expect(barra()).toEqual([]);
      ui.apriStoria('ponte-vecchio');
      expect(barra()).toEqual([]);
      ui.distruggi();
    });
  });

  describe('chiusura', () => {
    it('Esc chiude il giro come le altre finestre', () => {
      const { ui, finestra, allaChiusura, avvisi } = monta();
      ui.apriGiro(1);
      const esc = { key: 'Escape', defaultPrevented: false, fermato: false, preventDefault: () => void (esc.fermato = true) };
      pagina.get('keydown')?.(esc);
      expect(esc.fermato).toBe(true);
      expect(finestra.hidden).toBe(true);
      expect(finestra.dataset.giro).toBeUndefined();
      expect(allaChiusura).toHaveBeenCalledTimes(1);
      expect(avvisi().at(-1)).toEqual({ aperto: false, tappa: null, id: null });
      // Un secondo Esc non trova più nulla da chiudere.
      const altro = { key: 'Escape', defaultPrevented: false, fermato: false, preventDefault: () => void (altro.fermato = true) };
      pagina.get('keydown')?.(altro);
      expect(altro.fermato).toBe(false);
      expect(allaChiusura).toHaveBeenCalledTimes(1);
    });

    it('il bottone di chiusura della finestra chiude il giro e non lascia nulla nella barra', () => {
      const { ui, finestra, barra, avvisi } = monta();
      ui.apriGiro(0);
      finestra.conClasse('finestra-chiudi')[0].click();
      expect(finestra.hidden).toBe(true);
      expect(barra()).toEqual([]);
      expect(avvisi().at(-1)).toEqual({ aperto: false, tappa: null, id: null });
      // Riaperto, il giro riparte da capo: nessuna tappa è segnata.
      ui.apriGiro();
      expect(finestra.conClasse('giro-voce').map((v) => v.getAttribute('aria-current'))).toEqual([null, null, null]);
    });

    it('una finestra chiusa fuori dal giro non manda l’avviso del giro', () => {
      const { ui, avvisi } = monta();
      ui.apriStoria('brenta');
      ui.chiudi();
      expect(avvisi()).toEqual([]);
      ui.distruggi();
    });
  });

  describe('indirizzo e apriGiro', () => {
    /** Una pagina finta con l'hash dato: basta al collegamento dell'indirizzo. */
    const paginaCon = (hash: string) => {
      const scritti: string[] = [];
      return {
        scritti,
        finta: {
          location: { hash, pathname: '/', search: '' },
          history: { state: null, replaceState: (_s: unknown, _t: string, indirizzo: string) => void scritti.push(indirizzo) },
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      };
    };

    it('l’indirizzo «#giro» apre la schermata iniziale e lascia l’hash alla mappa', () => {
      const { ui, finestra, titolo } = monta();
      const p = paginaCon('#giro');
      collegaIndirizzoGiro(p.finta, () => ui.apriGiro());
      expect(finestra.hidden).toBe(false);
      expect(finestra.dataset.giro).toBe('inizio');
      expect(titolo().textContent).toBe('Scopri Bassano');
      expect(fuoco.attivo).toBe(titolo());
      expect(p.scritti).toEqual(['/']);
    });

    it('un indirizzo qualunque non apre nulla', () => {
      const { ui, finestra } = monta();
      const p = paginaCon('#@-235,100,2.40');
      collegaIndirizzoGiro(p.finta, () => ui.apriGiro());
      expect(finestra.hidden).toBe(true);
      expect(p.scritti).toEqual([]);
    });

    it('apriGiro con un numero apre quella tappa; con un numero che non esiste, la schermata iniziale', () => {
      const { ui, finestra, titolo } = monta();
      ui.apriGiro(1);
      expect(titolo().textContent).toBe('Poli Museo della Grappa');
      for (const no of [3, -1, 1.5, Number.NaN]) {
        ui.apriGiro(no);
        expect(finestra.dataset.giro).toBe('inizio');
        ui.apriGiro(1);
      }
    });
  });
});
