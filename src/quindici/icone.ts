// I disegni dei servizi, su una griglia di 24: gli stessi sulla mappa (Path2D) e nella scheda (SVG).
import type { IdServizio } from './rete';

export const ICONE_SERVIZI: Record<IdServizio, string> = {
  farmacia: 'M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z',
  medico: 'M12 20C5 15.5 3 12 3 8.8A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 9 1.8C21 12 19 15.5 12 20zM7 12h2.5l1.5-3 2 5 1.5-2H17',
  ospedale: 'M4 20V7l8-4 8 4v13zM9.5 9v7M14.5 9v7M9.5 12.5h5',
  infanzia: 'M12 4a8 8 0 0 1 8 8H4M12 4v8M4 12c0 3 2.5 5 6 5h2c4 0 6-2 8-5M8 20h.01M15 20h.01M4 12L3 8',
  scuola: 'M2 9l10-5 10 5-10 5zM6 11.5V17c3 2.5 9 2.5 12 0v-5.500M22 9v6',
  supermercato: 'M2 4h3l2.500 11h11L21 7.500H6M9 19.500h.01M17 19.500h.01',
  alimentari: 'M12 8C9 5.500 4 7 4 12.500 4 17 7 20.500 9.500 20.500c1 0 1.500-.5 2.500-.5s1.500.5 2.500.5C17 20.500 20 17 20 12.500 20 7 15 5.500 12 8zM12 8c0-2 1-4 3-5',
  parco: 'M12 3c-4 0-6.500 3-6 6.500C3.500 11 4 16 8 16h8c4 0 4.500-5 2-6.500C18.500 6 16 3 12 3zM12 21v-9M12 15l3-2.500',
  fermata: 'M5 17V6c0-1.500 1-2 2.500-2h9C18 4 19 4.500 19 6v11zM5 11h14M7.500 17v3M16.500 17v3M8 14h.01M16 14h.01',
  posta: 'M3 6h18v12H3zM3 7l9 6.500L21 7',
};
