// Lavori lunghi a pezzetti: un generatore si ferma ogni tanto (yield) e la pagina intanto respira.

/** Fa tutto subito, senza fermarsi. */
export function subito<T>(lavoro: Generator<void, T>): T {
  for (;;) {
    const r = lavoro.next();
    if (r.done) return r.value;
  }
}

/** Lavora al massimo `ms` millisecondi per volta, poi lascia passare un fotogramma o un tocco. */
export async function aPassi<T>(lavoro: Generator<void, T>, ms = 7): Promise<T> {
  for (;;) {
    const fine = performance.now() + ms;
    do {
      const r = lavoro.next();
      if (r.done) return r.value;
    } while (performance.now() < fine);
    await new Promise((avanti) => setTimeout(avanti, 0));
  }
}
