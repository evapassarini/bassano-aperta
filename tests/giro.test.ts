// Il giro «Scopri Bassano»: le funzioni pure di src/ui/giro.ts. L'ordine delle tappe, i testi
// che dipendono dal loro numero e l'indirizzo che avvia il giro. Le schermate e i clic sono
// provati in tests/ui.test.ts, dove c'è il DOM finto.

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { lonLatInMetri } from '../src/map/proiezione';
import type { Landmark, Storia } from '../src/types';
import {
  NOME_GIRO,
  TAPPE_GIRO,
  chiedeIlGiro,
  collegaIndirizzoGiro,
  etichettaTappa,
  numeroInLettere,
  quanteTappe,
  sottoGiro,
  tappaDopo,
  tappaPrima,
  tappaValida,
  tappeDelGiro,
  testiInizioGiro,
  testoFineGiro,
  togliGiro,
} from '../src/ui/giro';
import type { PaginaGiro } from '../src/ui/giro';

function storia(parziale: Partial<Storia> & { id: string }): Storia {
  return {
    nome: parziale.id,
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

/** I racconti veri, quelli che entrano nel sito. */
const cartella = new URL('../content/luoghi/', import.meta.url);
const VERE: Storia[] = readdirSync(cartella)
  .filter((nome) => nome.endsWith('.json'))
  .map((nome) => JSON.parse(readFileSync(new URL(nome, cartella), 'utf8')) as Storia);

/** I luoghi simbolo veri, quelli disegnati sulla mappa. */
const DISEGNI = JSON.parse(readFileSync(new URL('../public/landmarks/indice.json', import.meta.url), 'utf8')) as Landmark[];

describe('tappe del giro', () => {
  it('sono dieci, nell’ordine di cammino, senza ripetizioni', () => {
    expect(NOME_GIRO).toBe('Scopri Bassano');
    expect(TAPPE_GIRO).toEqual([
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
    ]);
    expect(new Set(TAPPE_GIRO).size).toBe(TAPPE_GIRO.length);
  });

  it('ogni tappa ha un racconto vero con le coordinate: un id sbagliato non passa in silenzio', () => {
    const tappe = tappeDelGiro(VERE);
    expect(tappe.map((t) => t.storia.id)).toEqual([...TAPPE_GIRO]);
    for (const t of tappe) {
      expect(t.dove).toEqual({ lon: t.storia.lon, lat: t.storia.lat });
      // Il testo della tappa è l'apertura del racconto: deve esserci.
      expect(t.storia.intro.trim()).not.toBe('');
      expect(t.storia.genere).toBe('luogo');
    }
  });

  it('il cammino non torna sui suoi passi: dal ponte a Palazzo Sturm non c’è un ordine più corto', () => {
    const punti = tappeDelGiro(VERE).map((t) => lonLatInMetri(t.dove));
    const lunghezza = (ordine: number[]): number => {
      let metri = 0;
      for (let i = 1; i < ordine.length; i++) {
        metri += Math.hypot(punti[ordine[i]].x - punti[ordine[i - 1]].x, punti[ordine[i]].y - punti[ordine[i - 1]].y);
      }
      return metri;
    };
    const ultimo = punti.length - 1;
    const scelto = lunghezza(punti.map((_, i) => i));
    // Tutti gli ordini delle tappe di mezzo, con la stessa partenza e lo stesso arrivo.
    let migliore = Infinity;
    const prova = (fatti: number[], restanti: number[]): void => {
      if (restanti.length === 0) {
        migliore = Math.min(migliore, lunghezza([0, ...fatti, ultimo]));
        return;
      }
      for (let i = 0; i < restanti.length; i++) {
        prova([...fatti, restanti[i]], [...restanti.slice(0, i), ...restanti.slice(i + 1)]);
      }
    };
    prova(
      [],
      punti.map((_, i) => i).slice(1, ultimo),
    );
    expect(scelto).toBeCloseTo(migliore, 6);
    // Un giro a piedi: tappe vicine, e l'ultima a due passi dalla prima.
    for (let i = 1; i < punti.length; i++) expect(lunghezza([i - 1, i])).toBeLessThan(400);
    expect(lunghezza([ultimo, 0])).toBeLessThan(200);
  });

  it('salta le tappe senza racconto, senza coordinate e ripetute; l’ordine è quello dell’elenco', () => {
    const storie = [
      storia({ id: 'c', lat: 45.76, lon: 11.73 }),
      storia({ id: 'a', lat: 45.77, lon: 11.74 }),
      storia({ id: 'senza-coordinate' }),
      storia({ id: 'mezza', lat: 45.77 }),
      storia({ id: 'rotta', lat: Number.NaN, lon: 11.73 }),
      storia({ id: 'fuori-dal-giro', lat: 45.7, lon: 11.7 }),
    ];
    const tappe = tappeDelGiro(storie, ['a', 'manca', 'senza-coordinate', 'mezza', 'rotta', 'c', 'a']);
    expect(tappe.map((t) => t.storia.id)).toEqual(['a', 'c']);
    expect(tappe[0].dove).toEqual({ lon: 11.74, lat: 45.77 });
    expect(tappeDelGiro([], ['a'])).toEqual([]);
    expect(tappeDelGiro(storie, [])).toEqual([]);
  });

  it('la mappa va sul disegno del luogo, se il racconto ne ha uno; altrimenti sulle coordinate del racconto', () => {
    const storie = [storia({ id: 'a', lat: 45.77, lon: 11.74 }), storia({ id: 'c', lat: 45.76, lon: 11.73 })];
    const disegni = [
      { storia: 'altro', lat: 45.1, lon: 11.1 },
      { storia: 'a', lat: Number.NaN, lon: 11.7401 },
      { storia: 'a', lat: 45.7702, lon: 11.7403 },
      { storia: 'a', lat: 45.9, lon: 11.9 },
      { lat: 45.2, lon: 11.2 },
    ];
    const tappe = tappeDelGiro(storie, ['a', 'c'], disegni);
    // Il primo disegno del racconto con le coordinate a posto; il racconto senza disegno resta dov'è.
    expect(tappe.map((t) => t.dove)).toEqual([
      { lon: 11.7403, lat: 45.7702 },
      { lon: 11.73, lat: 45.76 },
    ]);
    // Un disegno non rimette in gioco una tappa che non ha le coordinate.
    expect(tappeDelGiro([storia({ id: 'a' })], ['a'], disegni)).toEqual([]);
  });

  it('con i disegni veri ogni tappa resta a due passi dal punto del suo racconto', () => {
    const senza = tappeDelGiro(VERE);
    const con = tappeDelGiro(VERE, TAPPE_GIRO, DISEGNI);
    expect(con.map((t) => t.storia.id)).toEqual(senza.map((t) => t.storia.id));
    let spostate = 0;
    con.forEach((tappa, i) => {
      const a = lonLatInMetri(tappa.dove);
      const b = lonLatInMetri(senza[i].dove);
      const metri = Math.hypot(a.x - b.x, a.y - b.y);
      // Un disegno legato al racconto sbagliato porterebbe la mappa altrove.
      expect(metri).toBeLessThan(100);
      if (metri > 0) spostate += 1;
    });
    // La maggior parte delle tappe ha un disegno: Poli e il viale no.
    expect(spostate).toBeGreaterThanOrEqual(6);
  });

  it('prima, dopo e indice valido', () => {
    expect(tappaPrima(0)).toBeNull();
    expect(tappaPrima(3)).toBe(2);
    expect(tappaDopo(0, 10)).toBe(1);
    expect(tappaDopo(8, 10)).toBe(9);
    expect(tappaDopo(9, 10)).toBeNull();
    expect(tappaDopo(0, 1)).toBeNull();
    expect(tappaValida(0, 3)).toBe(0);
    expect(tappaValida(2, 3)).toBe(2);
    for (const no of [3, -1, 1.5, Number.NaN, undefined, null, '1']) expect(tappaValida(no, 3)).toBeNull();
    expect(tappaValida(0, 0)).toBeNull();
  });
});

describe('testi del giro', () => {
  it('conta le tappe da uno', () => {
    expect(etichettaTappa(0, 10)).toBe('Tappa 1 di 10');
    expect(etichettaTappa(9, 10)).toBe('Tappa 10 di 10');
    expect(etichettaTappa(2, 9)).toBe('Tappa 3 di 9');
  });

  it('scrive i numeri in lettere fino a venti, poi in cifre', () => {
    expect(numeroInLettere(0)).toBe('zero');
    expect(numeroInLettere(3)).toBe('tre');
    expect(numeroInLettere(10)).toBe('dieci');
    expect(numeroInLettere(17)).toBe('diciassette');
    expect(numeroInLettere(20)).toBe('venti');
    expect(numeroInLettere(21)).toBe('21');
    expect(numeroInLettere(2.5)).toBe('2.5');
    expect(quanteTappe(1)).toBe('una tappa');
    expect(quanteTappe(2)).toBe('due tappe');
    expect(quanteTappe(10)).toBe('dieci tappe');
    expect(quanteTappe(24)).toBe('24 tappe');
  });

  it('la riga del giro e le frasi iniziali seguono il numero vero delle tappe', () => {
    expect(sottoGiro(10)).toBe('Un giro a piedi in dieci tappe, per chi viene da fuori.');
    expect(sottoGiro(9)).toBe('Un giro a piedi in nove tappe, per chi viene da fuori.');
    expect(sottoGiro(1)).toBe('Un giro a piedi in una tappa, per chi viene da fuori.');
    const frasi = testiInizioGiro(10);
    expect(frasi).toHaveLength(2);
    expect(frasi[0]).toBe(sottoGiro(10));
    expect(frasi[1]).toBe("A ogni tappa la mappa si sposta sul luogo e trovi l'inizio del suo racconto.");
  });

  it('la frase finale dice quante erano e dove sono gli altri racconti, se ce ne sono', () => {
    expect(testoFineGiro(10, true)).toBe("Queste erano le dieci tappe: gli altri racconti sono nell'elenco «Luoghi».");
    expect(testoFineGiro(10, false)).toBe('Queste erano le dieci tappe.');
    expect(testoFineGiro(1, true)).toBe("Il giro aveva una tappa sola: gli altri racconti sono nell'elenco «Luoghi».");
  });

  it('nei testi non ci sono distanze né durate: nessuna è verificata', () => {
    const testi = [sottoGiro(10), ...testiInizioGiro(10), testoFineGiro(10, true)].join(' ');
    expect(testi).not.toMatch(/\bkm\b|\bmetri\b|\bminut|\bor[ae]\b/i);
    // E niente lineette lunghe: la regola vale per ogni testo del sito.
    expect(testi).not.toMatch(/[—–]/);
  });
});

describe('indirizzo del giro', () => {
  it('«#giro» lo chiede, da solo o dopo la posizione della mappa', () => {
    for (const si of ['#giro', 'giro', '#/giro', '#giro/', '#GIRO', ' #giro ', '#@-235,100,2.40/giro', '#@0,0,1.00/giro/']) {
      expect(chiedeIlGiro(si), si).toBe(true);
    }
    for (const no of [
      '',
      '#',
      '#@-235,100,2.40',
      '#@-235,100,2.40/fonti',
      '#@-235,100,2.40giro',
      '#@-235,100,2.40&giro',
      '#giro2',
      '#giro/3',
      '#il-giro',
      '#fonti',
    ]) {
      expect(chiedeIlGiro(no), no).toBe(false);
    }
  });

  it('tolta la richiesta resta la posizione della mappa, com’era scritta', () => {
    expect(togliGiro('#giro')).toBe('');
    expect(togliGiro('#/giro')).toBe('');
    expect(togliGiro('#@-235,100,2.40/giro')).toBe('#@-235,100,2.40');
    expect(togliGiro('#@-235,100,2.4/giro/')).toBe('#@-235,100,2.4');
    // Un hash che non chiede il giro non si tocca.
    expect(togliGiro('#@-235,100,2.40/fonti')).toBe('#@-235,100,2.40/fonti');
    expect(togliGiro('#altro')).toBe('#altro');
  });

  /** Una pagina finta: l'indirizzo, la cronologia e gli ascolti che servono al collegamento. */
  const pagina = (hash: string, opzioni: { search?: string; vietato?: boolean } = {}) => {
    const ascolti: (() => void)[] = [];
    const scritti: string[] = [];
    const finta: PaginaGiro = {
      location: { hash, pathname: '/mappa/', search: opzioni.search ?? '' },
      history: {
        state: { prova: 1 },
        replaceState: (_stato, _titolo, indirizzo) => {
          if (opzioni.vietato) throw new Error('non permesso');
          scritti.push(indirizzo);
        },
      },
      addEventListener: (_tipo, ascolto) => void ascolti.push(ascolto),
      removeEventListener: (_tipo, ascolto) => void ascolti.splice(ascolti.indexOf(ascolto), 1),
    };
    const cambia = (nuovo: string): void => {
      finta.location.hash = nuovo;
      for (const a of [...ascolti]) a();
    };
    return { finta, ascolti, scritti, cambia };
  };

  it('con «#giro» nell’indirizzo apre il giro e toglie la richiesta, senza perdere il resto', () => {
    const apri = vi.fn();
    const p = pagina('#giro', { search: '?luce=notte' });
    collegaIndirizzoGiro(p.finta, apri);
    expect(apri).toHaveBeenCalledTimes(1);
    expect(p.scritti).toEqual(['/mappa/?luce=notte']);
  });

  it('dopo la posizione della mappa la posizione resta', () => {
    const apri = vi.fn();
    const p = pagina('#@-235,100,2.40/giro');
    collegaIndirizzoGiro(p.finta, apri);
    expect(apri).toHaveBeenCalledTimes(1);
    expect(p.scritti).toEqual(['/mappa/#@-235,100,2.40']);
  });

  it('con un altro indirizzo non fa nulla, e ascolta i cambi successivi finché non lo si scollega', () => {
    const apri = vi.fn();
    const p = pagina('#@-235,100,2.40');
    const scollega = collegaIndirizzoGiro(p.finta, apri);
    expect(apri).not.toHaveBeenCalled();
    expect(p.scritti).toEqual([]);
    expect(p.ascolti).toHaveLength(1);

    p.cambia('#fonti');
    expect(apri).not.toHaveBeenCalled();
    p.cambia('#giro');
    expect(apri).toHaveBeenCalledTimes(1);
    expect(p.scritti).toEqual(['/mappa/']);

    scollega();
    expect(p.ascolti).toHaveLength(0);
    p.cambia('#giro');
    expect(apri).toHaveBeenCalledTimes(1);
  });

  it('se la cronologia non si può scrivere il giro si apre lo stesso', () => {
    const apri = vi.fn();
    const p = pagina('#giro', { vietato: true });
    expect(() => collegaIndirizzoGiro(p.finta, apri)).not.toThrow();
    expect(apri).toHaveBeenCalledTimes(1);
  });
});
