import { describe, expect, it } from 'vitest';
import { aPassi, subito } from '../src/passi';

function* somma(n: number): Generator<void, number> {
  let t = 0;
  for (let i = 1; i <= n; i++) {
    t += i;
    yield;
  }
  return t;
}

describe('lavori a pezzetti', () => {
  it('danno lo stesso risultato fatti subito o un poco per volta', async () => {
    expect(subito(somma(500))).toBe(125250);
    expect(await aPassi(somma(500), 1)).toBe(125250);
  });

  it('lasciano respirare la pagina tra un pezzo e l’altro', async () => {
    let respiri = 0;
    const id = setInterval(() => respiri++, 0);
    function* lento(): Generator<void, void> {
      for (let i = 0; i < 6; i++) {
        const fine = performance.now() + 3;
        while (performance.now() < fine);
        yield;
      }
    }
    await aPassi(lento(), 1);
    clearInterval(id);
    expect(respiri).toBeGreaterThan(0);
  });
});
