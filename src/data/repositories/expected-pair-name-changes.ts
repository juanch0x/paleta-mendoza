/**
 * Pair names the D1 read model derives from the registry and that differ
 * from the text typed in the Sheet, by tournament and archive pair id: all
 * accents, none in Regatas. A new difference fails the parity test
 * (`archived-tournaments-parity.test.ts`) and the tournament data
 * comparison (`scripts/compare-tournament-data.ts`).
 */
export const EXPECTED_PAIR_NAME_CHANGES: readonly (readonly [
  slug: string,
  pairId: string,
  archiveName: string,
  registryName: string,
])[] = [
  [
    "clausura-villa-emilia-2026",
    "1B-3",
    "Francisco Crespo / Andres Frugoli",
    "Francisco Crespo / Andrés Frúgoli",
  ],
  [
    "clausura-villa-emilia-2026",
    "1B-4",
    "Hernan Fontana / Luis Dario",
    "Hernán Fontana / Luis Darío",
  ],
  [
    "clausura-villa-emilia-2026",
    "2A-1",
    "Gonzalo Martínez / Martín Armenault",
    "Gonzalo Martínez / Martin Armenault",
  ],
  [
    "clausura-villa-emilia-2026",
    "2B-4",
    "Ruben Poblete / Ariel Astesiano",
    "Rubén Poblete / Ariel Astesiano",
  ],
  [
    "clausura-villa-emilia-2026",
    "3A-3",
    "Isaias Fernández / Diego Berna",
    "Isaías Fernández / Diego Berna",
  ],
  [
    "clausura-villa-emilia-2026",
    "3A-4",
    "Fabian Tello / Santiago Tello",
    "Fabián Tello / Santiago Tello",
  ],
  [
    "clausura-villa-emilia-2026",
    "3A-5",
    "Gustavo Vázquez / Pipino Cuevas",
    "Gustavo Vazquez / Pipino Cuevas",
  ],
  [
    "clausura-villa-emilia-2026",
    "3B-5",
    "Javier Ayarra / Gabriel Fernandez",
    "Javier Ayarra / Gabriel Fernández",
  ],
  [
    "clausura-villa-emilia-2026",
    "4A-2",
    "Isaias Fernández / Andrés Arrigo",
    "Isaías Fernández / Andrés Arrigo",
  ],
  [
    "clausura-club-social-maipu-2026",
    "1A-4",
    "Hernan Fontana / Fernando Laguillo",
    "Hernán Fontana / Fernando Laguillo",
  ],
  [
    "clausura-club-social-maipu-2026",
    "2A-1",
    "Gonzalo Martinez / Martin Armenault",
    "Gonzalo Martínez / Martin Armenault",
  ],
  [
    "clausura-club-social-maipu-2026",
    "2A-5",
    "Ignacio Corso / Sebastian Masetto",
    "Ignacio Corso / Sebastián Masetto",
  ],
  [
    "clausura-club-social-maipu-2026",
    "2B-3",
    "Ruben Poblete / Ariel Astesiano",
    "Rubén Poblete / Ariel Astesiano",
  ],
  [
    "clausura-club-social-maipu-2026",
    "3A-1",
    "Ignacio Corso / Sebastian Masetto",
    "Ignacio Corso / Sebastián Masetto",
  ],
  [
    "clausura-club-social-maipu-2026",
    "3A-2",
    "Álvaro Zulueta / Martin Guerra",
    "Álvaro Zulueta / Martín Guerra",
  ],
  [
    "clausura-club-social-maipu-2026",
    "4A-1",
    "Isaias Fernandez / Gabriel Fernandez",
    "Isaías Fernández / Gabriel Fernández",
  ],
  [
    "clausura-club-social-maipu-2026",
    "4A-3",
    "Benjamin Zamorano / Valentín Olguin",
    "Benjamín Zamorano / Valentín Olguín",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "1B-1",
    "Carlos Erreguerena / Andrés Frugoli",
    "Carlos Erreguerena / Andrés Frúgoli",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "1B-2",
    "Ignacio Corso / Tomas Molteno",
    "Ignacio Corso / Tomás Molteno",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "1B-3",
    "Hernan Fontana / Luis Darío",
    "Hernán Fontana / Luis Darío",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "2A-1",
    "Gonzalo Martinez / Martin Armenault",
    "Gonzalo Martínez / Martin Armenault",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "2B-2",
    "Gonzalo Zulueta / Alvaro Zulueta",
    "Gonzalo Zulueta / Álvaro Zulueta",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "3A-4",
    "Tomas Aguinaga / Valentín Olguin",
    "Tomas Aguinaga / Valentín Olguín",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "3B-1",
    "Mariano Lopez / Ignacio Corso",
    "Mariano López / Ignacio Corso",
  ],
];
