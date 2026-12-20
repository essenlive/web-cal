/**
 * Text returned by the `describe_app` MCP tool: the semantics an agent cannot guess from the data
 * (it once read presets inverted). Keep in step with docs/ARCHITECTURE.md — that file is the long form.
 */
export const APP_GUIDE = `web-cal / overcal — comment lire la configuration et les événements.

SOURCES (connections)
- Une connexion = un calendrier (ICS en lecture seule, ou CalDAV inscriptible). \`hidden: true\` la retire des vues, pas des données : list_events la renvoie quand même (champ \`hidden\` de la connexion et de chaque événement).
- Les identifiants d'événements sont "<connexion>::<uid>"; une occurrence d'une série récurrente est "<connexion>::<uid>::<recurrenceId>" (\`recurring: true\`).

TYPES D'ÉVÉNEMENTS (eventTypes)
- Un type = couleur, icône, styles d'affichage. Un seul type est \`isDefault\`. \`hidden: true\` sur un type masque tous les événements qui y aboutissent.
- Le type n'est JAMAIS lu sur l'événement source : il est résolu par les règles. Dans list_events/search_events, \`eventTypeId\`/\`typeLabel\` sont le type résolu et \`ruleId\` la règle qui l'a choisi.

RÈGLES (rules)
- Évaluées dans l'ordre du tableau : la première règle activée (\`enabled\`) qui correspond gagne, les suivantes sont ignorées. La règle \`matchType: "all"\` est le filet final (type par défaut).
- matchType : "name" = expression régulière insensible à la casse testée sur le titre (ex. "badminton|squash"); "source" = id de connexion; "event" = id d'événement; "all" = tout.
- Une règle dont le type cible n'existe plus retombe sur le type par défaut (elle n'est pas sautée). Une règle "source" dont la connexion n'existe plus ne correspond à rien.

PRESETS
- Un preset est une vue enregistrée, aussi publiée comme flux .ics. \`connections\` et \`eventTypes\` sont des tables id -> MASQUÉ : \`true\` = masqué, \`false\` = visible, clé absente = non restreint (visible).
- Un événement apparaît dans un preset si sa connexion et son type résolu ne sont pas masqués. preview_preset montre ce qu'un preset expose vraiment; check_settings signale règles orphelines, jamais atteintes et références périmées.

DATES
- Les événements "allDay" ont une date de fin EXCLUSIVE ("2026-12-24" → "2026-12-26" = 24 et 25).
- Les événements horodatés sont renvoyés en UTC (suffixe Z).

ÉCRITURE
- update_settings remplace une section entière : relire get_settings juste avant et repasser sa révision (baseRev).
- Seules les connexions CalDAV (\`writable: true\`) acceptent create/update/delete d'événements; update_event refuse les séries récurrentes.`;
