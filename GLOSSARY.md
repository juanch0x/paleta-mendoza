# Paleta Mendoza

The paleta federation of Mendoza: its players, its tournaments and the unofficial events run by clubs. Terms are given in the Spanish the sport uses. The term used in code is given as _Code_.

## Naming rule

Technical identifiers are in English: tables, columns and generic states such as `draft`, `in_progress` and `finished`. Sport terms with no faithful English translation stay in Spanish **as values**: `delantero`, `zaguero`, `grupo`, `repechaje`, `semifinal`, `final`. This is deliberate. Do not "fix" them to forward, back, group or playoff; "playoff", for instance, does not mean repechaje. Public URLs stay in Spanish (`/torneos`, `/eventos`, `/jugadores`).

## People

**Jugador**:
A person who plays, listed in the single player registry shared by federation and unofficial tournaments.
_Code_: player
_Avoid_: participante

**Posición**:
Whether a player plays as delantero or zaguero in a given season. It is one per player per year.
_Code_: position

**Admin**:
The person who configures everything and starts and finishes tournaments.

**Operador**:
The person responsible for a club, allowed to load a tournament in progress.
_Code_: operator
_Avoid_: encargado, responsable

## Tournaments

**Torneo**:
An official federation tournament. It counts toward rankings and annual tables.
_Code_: tournament

**Evento**:
A tournament outside the federation, such as kids' events or goma. It never counts toward federation rankings.
_Code_: unofficial tournament
_Avoid_: torneo no oficial (in UI)

**Categoría**:
In a torneo, one of the federation's official levels (Primera to Cuarta). In an evento, a free grouping defined by that event (Núcleo A, Goma B, Mujeres).
_Code_: category, unofficial category
_Avoid_: división

**Categoría oficial**:
The federation category a player belongs to on a given date. It can change by promotion or demotion.

**Ascenso / Descenso**:
A player's move to a higher or lower categoría oficial.

**Zona**:
A group within a categoría during the group stage, named by one letter or digit.
_Code_: zone
_Avoid_: grupo (for the zone itself)

**Fase**:
The stage a partido belongs to: grupo, repechaje, cuartos de final, semifinal or final.
_Code_: stage

**Repechaje**:
An extra crossover round between the second and third places of the zonas, played before the semifinals when zonas are small, so that everyone plays at least three partidos.

## Play

**Pareja**:
The two jugadores who play together in a categoría of a torneo or evento.
_Code_: pair

**Partido**:
A game between two parejas, identified by its number within the tournament.
_Code_: match

**A definir**:
A partido side whose pareja isn't known yet, such as a semifinal before the zonas finish.

**Puntuación**:
The scoring rule: how many sets are played and the points needed in each (12, 12, 7 for the federation).
_Code_: scoring

**W.O.**:
A pareja that doesn't show up or retires. The other pareja wins by the maximum score of the puntuación.
_Avoid_: walkover field (no such field; it is loaded as a result)

**Demora**:
How late the tournament is running, shown to the public.
_Code_: delay

**Aviso**:
An important message shown on the tournament page.
_Code_: notice
_Avoid_: mensaje importante
