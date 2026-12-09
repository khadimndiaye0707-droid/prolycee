# Quiz live — progression automatique et lien élève

## Mise en route (une seule fois)
1. **Supabase → SQL Editor** : recoller `supabase/live_schema.sql` et **Run** (relançable sans risque).
2. **Supabase → Database → Extensions** : activer **pg_cron**, puis relancer le script SQL (il planifie `live_tick()` chaque seconde).
   Sans pg_cron, la progression auto fonctionne tant que l'écran prof reste ouvert (relais `host_tick`) ; avec pg_cron, les parties avancent seules, même plusieurs en parallèle.

## Côté prof
- Au lancement : **Progression manuelle / automatique** (+ durée de la correction, 5 s par défaut).
- Salle d'attente : QR code **et** lien élève (même adresse) avec **Copier le lien élève** → à coller dans l'ENT.
- Le top départ reste au prof. En auto : ⏸ Pause / ▶ Reprendre (le temps est figé), « Corriger maintenant » et « Question suivante » restent disponibles.

## Côté élève
- Le lien `/jouer?pin=123456` (ou le QR code) ouvre la bonne salle d'attente. Session terminée ou introuvable : message clair.
- Le site reste fermé : sur un appareil neuf, l'élève saisit d'abord le code élève de la classe, puis arrive sur la bonne salle.

## Tests
- `python3 supabase/tests/auto.py` : progression auto sur un vrai Postgres local (voir `securite.py` pour la mise en place).
- `node --test src/liveUrl.test.mjs` : adresse élève.
- `supabase/tests/e2e/` : parcours bout en bout (2 navigateurs) ; l'API Supabase y est simulée par `shim.mjs` au-dessus du vrai Postgres.
