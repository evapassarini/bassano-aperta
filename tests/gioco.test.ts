import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { TESTI_GIOCO, testoLontano, testoProssimo, testoVicino } from '../src/ui/gioco';
import {
  conta, decidi, distanzaMetri, giudica, leggiTimbri, livello, luogoVicino, migliore, oggettiRaccolti, prossimoLivello, scarto,
  scriviTimbri, timbra, type DatiGioco, type Timbri,
} from '../src/gioco/regole';

const dati = JSON.parse(readFileSync('content/gioco.json', 'utf8')) as DatiGioco;
const luogo = (id: string) => dati.luoghi.find((l) => l.id === id)!;
/** Sposta un punto di `metri` verso nord. */
const aNord = (lat: number, metri: number) => lat + metri / 111195;
const giorno = '2026-12-10';
const presi = (ids: string[]): Timbri => Object.fromEntries(ids.map((id) => [id, giorno]));

describe('gioco: i dati', () => {
  it('ha 26 luoghi, 11 nascosti, id unici', () => {
    expect(dati.luoghi).toHaveLength(26);
    expect(dati.luoghi.filter((l) => l.tipo === 'nascosto')).toHaveLength(11);
    expect(new Set(dati.luoghi.map((l) => l.id)).size).toBe(26);
  });
  it('ogni luogo con racconto ha il suo file, ogni nascosto no', () => {
    const storie = new Set(readdirSync('content/luoghi').map((f) => f.replace('.json', '')));
    for (const l of dati.luoghi) expect(storie.has(l.id), l.id).toBe(l.tipo === 'racconto');
  });
  it('i nascosti hanno indizio, testo e fonti https; l’indizio non dice il nome', () => {
    for (const l of dati.luoghi.filter((x) => x.tipo === 'nascosto')) {
      expect(l.indizio, l.id).toBeTruthy();
      expect(l.cosa, l.id).toBeTruthy();
      expect(l.fonti!.length, l.id).toBeGreaterThan(0);
      for (const u of l.fonti!) expect(u.startsWith('https://'), u).toBe(true);
      expect(l.indizio!.includes(l.nome), l.id).toBe(false);
    }
  });
  it('i punti hanno raggi fra 10 e 30 metri', () => {
    for (const l of dati.luoghi) {
      expect(l.punti.length, l.id).toBeGreaterThan(0);
      for (const p of l.punti) {
        expect(p.raggio, l.id).toBeGreaterThanOrEqual(10);
        expect(p.raggio, l.id).toBeLessThanOrEqual(30);
      }
    }
  });
  it('i cerchi di due luoghi diversi non si sovrappongono', () => {
    for (const a of dati.luoghi) for (const b of dati.luoghi) {
      if (a.id >= b.id) continue;
      for (const p of a.punti) for (const q of b.punti) {
        expect(distanzaMetri(p.lat, p.lon, q.lat, q.lon), `${a.id} / ${b.id}`).toBeGreaterThan(p.raggio + q.raggio);
      }
    }
  });
  it('i luoghi della memoria non hanno oggetti', () => {
    for (const l of dati.luoghi.filter((x) => x.memoria)) expect(l.oggetti, l.id).toEqual([]);
    for (const id of ['belvedere-sammy-basso', 'monumento-ragazzi-del-99', 'croci-di-viale-venezia', 'tempio-ossario', 'viale-dei-martiri']) {
      expect(luogo(id).memoria, id).toBe(true);
    }
  });
  it('oggetti e livelli si riferiscono a cose che esistono', () => {
    const ids = new Set(dati.oggetti.map((o) => o.id));
    for (const l of dati.luoghi) for (const o of l.oggetti) expect(ids.has(o), o).toBe(true);
    for (const l of dati.livelli) if (l.oggetto) expect(ids.has(l.oggetto), l.oggetto).toBe(true);
    expect(ids.has('mezzo-e-mezzo')).toBe(true);
    const ultimo = dati.livelli[dati.livelli.length - 1];
    expect(ultimo.timbri).toBe(26);
    expect(ultimo.nascosti).toBe(11);
  });
  it('scrive «la Brenta» al femminile', () => {
    expect(readFileSync('content/gioco.json', 'utf8')).not.toMatch(/\b(?:il|del|nel|al|dal|sul|lungo il) Brenta\b/i);
  });
});

describe('gioco: il GPS', () => {
  const sturm = luogo('palazzo-sturm').punti[0];
  it('misura le distanze', () => {
    expect(distanzaMetri(45, 11, 45, 11)).toBe(0);
    expect(distanzaMetri(sturm.lat, sturm.lon, aNord(sturm.lat, 100), sturm.lon)).toBeCloseTo(100, 0);
  });
  it('lo scarto è negativo dentro il cerchio', () => {
    expect(scarto(luogo('palazzo-sturm'), sturm.lat, sturm.lon)).toBeCloseTo(-15, 5);
    expect(scarto(luogo('palazzo-sturm'), aNord(sturm.lat, 40), sturm.lon)).toBeCloseTo(25, 0);
  });
  it('dentro il cerchio dice sì', () => {
    expect(giudica(dati.luoghi, 'palazzo-sturm', { lat: aNord(sturm.lat, 10), lon: sturm.lon, precisione: 30 })).toEqual({ esito: 'si' });
  });
  it('fuori dal cerchio vale solo il margine della lettura, mai più di 20 metri', () => {
    const a = (m: number, precisione: number) => giudica(dati.luoghi, 'palazzo-sturm', { lat: aNord(sturm.lat, m), lon: sturm.lon, precisione });
    expect(a(23, 10).esito).toBe('si');
    expect(a(26.5, 10)).toEqual({ esito: 'lontano', mancano: 12 });
    expect(a(34, 30).esito).toBe('si');
    expect(a(37, 30).esito).toBe('lontano');
    expect(a(80, 5).esito).toBe('lontano');
  });
  it('scarta le letture troppo imprecise', () => {
    expect(giudica(dati.luoghi, 'palazzo-sturm', { lat: sturm.lat, lon: sturm.lon, precisione: 36 })).toEqual({ esito: 'impreciso' });
    expect(giudica(dati.luoghi, 'palazzo-sturm', { lat: sturm.lat, lon: sturm.lon, precisione: NaN })).toEqual({ esito: 'impreciso' });
  });
  it('fra ponte e grapperia il margine va solo al luogo più vicino', () => {
    const ponte = luogo('ponte-vecchio').punti[2];
    const nardini = luogo('nardini-basso').punti[0];
    // a metà fra i due cerchi, un poco più verso la grapperia
    const lon = ponte.lon + (nardini.lon - ponte.lon) * 0.56;
    const lettura = { lat: ponte.lat + (nardini.lat - ponte.lat) * 0.56, lon, precisione: 15 };
    expect(giudica(dati.luoghi, 'nardini-basso', lettura).esito).toBe('si');
    expect(giudica(dati.luoghi, 'ponte-vecchio', lettura).esito).toBe('lontano');
  });
  it('sceglie la lettura più precisa, a parità l’ultima', () => {
    expect(migliore([])).toBeNull();
    expect(migliore([{ lat: 1, lon: 1, precisione: 50 }])).toBeNull();
    expect(migliore([{ lat: 1, lon: 1, precisione: 30 }, { lat: 2, lon: 2, precisione: 12 }, { lat: 3, lon: 3, precisione: 12 }])!.lat).toBe(3);
  });
  it('decide: sì subito, lontano dopo quattro secondi, il resto a tempo scaduto', () => {
    const dentro = { lat: sturm.lat, lon: sturm.lon, precisione: 10 };
    const fuori = { lat: aNord(sturm.lat, 200), lon: sturm.lon, precisione: 10 };
    const grossa = { lat: sturm.lat, lon: sturm.lon, precisione: 30 };
    expect(decidi(dati.luoghi, 'palazzo-sturm', [dentro], 500)).toEqual({ esito: 'si' });
    expect(decidi(dati.luoghi, 'palazzo-sturm', [fuori], 500)).toBeNull();
    expect(decidi(dati.luoghi, 'palazzo-sturm', [fuori], 4000)!.esito).toBe('lontano');
    expect(decidi(dati.luoghi, 'palazzo-sturm', [grossa], 6000)).toBeNull();
    expect(decidi(dati.luoghi, 'palazzo-sturm', [grossa], 12000)).toEqual({ esito: 'si' });
    expect(decidi(dati.luoghi, 'palazzo-sturm', [], 12000)).toEqual({ esito: 'impreciso' });
    expect(decidi(dati.luoghi, 'palazzo-sturm', [{ ...dentro, precisione: 80 }], 12000)).toEqual({ esito: 'impreciso' });
  });
});

describe('gioco: livelli e oggetti', () => {
  const visibili = dati.luoghi.filter((l) => l.tipo === 'racconto').map((l) => l.id);
  const nascosti = dati.luoghi.filter((l) => l.tipo === 'nascosto').map((l) => l.id);
  it('sale di livello come scritto', () => {
    expect(livello(dati, {}).id).toBe('foresto');
    expect(livello(dati, presi(visibili.slice(0, 2))).id).toBe('foresto');
    expect(livello(dati, presi(visibili.slice(0, 3))).id).toBe('turista');
    expect(livello(dati, presi(visibili.slice(0, 8))).id).toBe('mezzo-bassanese');
    expect(livello(dati, presi(visibili)).id).toBe('mezzo-bassanese'); // 15 timbri ma nessun nascosto
    expect(livello(dati, presi([...visibili.slice(0, 11), ...nascosti.slice(0, 3)])).id).toBe('bassanese');
    expect(livello(dati, presi([...visibili, ...nascosti.slice(0, 10)])).id).toBe('bassanese');
    expect(livello(dati, presi([...visibili, ...nascosti])).id).toBe('bassanese-doc');
  });
  it('dice cosa manca al livello dopo', () => {
    expect(prossimoLivello(dati, {})).toMatchObject({ livello: { id: 'turista' }, timbri: 3, nascosti: 0 });
    expect(prossimoLivello(dati, presi(visibili))).toMatchObject({ livello: { id: 'bassanese' }, timbri: 0, nascosti: 3 });
    expect(prossimoLivello(dati, presi([...visibili, ...nascosti]))).toBeNull();
  });
  it('ignora i timbri di luoghi che non esistono', () => {
    expect(conta(dati, { 'non-esiste': giorno, 'ponte-vecchio': giorno })).toMatchObject({ timbri: 1, nascosti: 0, totale: 26, totaleNascosti: 11 });
  });
  it('un luogo della memoria dà il timbro e nessun oggetto', () => {
    expect(conta(dati, presi(['belvedere-sammy-basso'])).timbri).toBe(1);
    expect(oggettiRaccolti(dati, presi(['belvedere-sammy-basso', 'croci-di-viale-venezia']))).toEqual([]);
  });
  it('ogni altro timbro vale un mezzo e mezzo, più gli oggetti del luogo', () => {
    const o = oggettiRaccolti(dati, presi(['ponte-vecchio', 'palazzo-sturm']));
    expect(o.map((x) => [x.oggetto.id, x.quanti])).toEqual([['mezzo-e-mezzo', 2], ['ceramica', 1], ['stampa-remondini', 1], ['cappello-alpino', 1]]);
  });
  it('i livelli danno asparago, broccolo e, solo alla fine, lo stemma', () => {
    const ids = (t: Timbri) => oggettiRaccolti(dati, t).map((x) => x.oggetto.id);
    expect(ids(presi(visibili.slice(0, 3)))).toContain('asparago');
    expect(ids(presi(visibili.slice(0, 3)))).not.toContain('broccolo');
    expect(ids(presi(visibili.slice(0, 8)))).toContain('broccolo');
    expect(ids(presi([...visibili, ...nascosti.slice(0, 10)]))).not.toContain('stemma');
    expect(ids(presi([...visibili, ...nascosti]))).toContain('stemma');
  });
});

describe('gioco: la memoria sul telefono', () => {
  it('legge solo ciò che è scritto bene', () => {
    expect(leggiTimbri(null)).toEqual({});
    expect(leggiTimbri('non è json')).toEqual({});
    expect(leggiTimbri('[1,2]')).toEqual({});
    expect(leggiTimbri('{"a":"2026-12-10","b":5,"c":"ieri"}')).toEqual({ a: '2026-12-10' });
  });
  it('scrive e rilegge', () => {
    const t = timbra({}, 'ponte-vecchio', giorno);
    expect(leggiTimbri(scriviTimbri(t))).toEqual(t);
  });
  it('un timbro già preso tiene la sua data', () => {
    const t = timbra({}, 'ponte-vecchio', '2026-01-01');
    expect(timbra(t, 'ponte-vecchio', giorno)).toBe(t);
  });
});

describe('gioco: i testi della scheda', () => {
  const visibili = dati.luoghi.filter((l) => l.tipo === 'racconto').map((l) => l.id);
  const nascosti = dati.luoghi.filter((l) => l.tipo === 'nascosto').map((l) => l.id);
  it('dice cosa manca, al singolare e al plurale', () => {
    expect(testoProssimo(dati, {})).toBe('Per diventare «Turista» mancano 3 timbri.');
    expect(testoProssimo(dati, presi(visibili.slice(0, 2)))).toBe('Per diventare «Turista» manca 1 timbro.');
    expect(testoProssimo(dati, presi(visibili.slice(0, 8)))).toBe('Per diventare «Bassanese» mancano 6 timbri: almeno 3 in luoghi nascosti.');
    expect(testoProssimo(dati, presi(visibili))).toBe('Per diventare «Bassanese» mancano 3 luoghi nascosti.');
    expect(testoProssimo(dati, presi([...visibili, ...nascosti.slice(0, 10)]))).toBe('Per diventare «Bassanese doc» manca 1 timbro, in un luogo nascosto.');
    expect(testoProssimo(dati, presi([...visibili, ...nascosti]))).toBe('Hai timbrato tutti i luoghi.');
  });
  it('ogni oggetto ha il suo disegno', () => {
    const sorgente = readFileSync('src/ui/gioco.ts', 'utf8');
    for (const o of dati.oggetti) expect(sorgente.includes(`${o.id.includes('-') ? `'${o.id}'` : o.id}: '`), o.id).toBe(true);
  });
  it('dice quanto si è lontani', () => {
    expect(testoLontano(42)).toBe('Sei a circa 42 metri dal punto. Avvicinati e riprova.');
  });
  it('non usa parole enfatiche né trattini lunghi', () => {
    for (const t of Object.values(TESTI_GIOCO)) expect(t).not.toMatch(/—|davvero|!/);
  });
});

describe('avviso di vicinanza', () => {
  const ponte = dati.luoghi.find((l) => l.id === 'ponte-vecchio')!;
  const qui = { lat: ponte.punti[0].lat, lon: ponte.punti[0].lon };

  it('dentro il cerchio di un luogo non timbrato propone quel luogo', () => {
    expect(luogoVicino(dati.luoghi, {}, { ...qui, precisione: 8 })?.id).toBe('ponte-vecchio');
  });

  it('un luogo già timbrato non si ripropone', () => {
    expect(luogoVicino(dati.luoghi, { 'ponte-vecchio': '2026-12-10' }, { ...qui, precisione: 8 })?.id).not.toBe('ponte-vecchio');
  });

  it('con una lettura poco precisa o lontano dai luoghi non dice niente', () => {
    expect(luogoVicino(dati.luoghi, {}, { ...qui, precisione: 30 })).toBeNull();
    expect(luogoVicino(dati.luoghi, {}, { lat: 45.7, lon: 11.6, precisione: 8 })).toBeNull();
  });

  it('di un luogo nascosto non dice il nome', () => {
    const nascosto = dati.luoghi.find((l) => l.tipo === 'nascosto')!;
    expect(testoVicino(nascosto)).not.toContain(nascosto.nome);
    expect(testoVicino(ponte)).toBe(`Sei vicino a ${ponte.nome}.`);
  });
});
