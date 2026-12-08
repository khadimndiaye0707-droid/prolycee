# Mise à jour de la base existante et déploiement (version du 8 décembre 2026)

Cette mise à jour **ne supprime ni ne modifie** les élèves, leurs codes, leur XP, les parties et résultats, les quiz ni les codes d'accès :
le script SQL ne fait que créer ce qui manque (colonnes, fonctions, vues, table `progressions`) et remplace des fonctions et règles d'accès.
Vérifié en local : base au schéma de `main` remplie (élèves + codes + XP, quiz, partie + réponses), puis nouveau script appliqué → mêmes lignes, mêmes totaux (voir « Tests »).

## 0. Avant de commencer (5 min)
1. **Supabase → Project Settings → Database → Backups** : vérifier qu'une sauvegarde récente existe (ou exporter la liste de classe depuis « Élèves & codes »).
2. Choisir un moment **sans classe en cours** : entre l'étape 1 et la fusion (étape 5), l'ancien site et la nouvelle base cohabitent quelques minutes.

## 1. Supabase — mettre la base à jour
1. **SQL Editor → New query** : coller **tout** `supabase/live_schema.sql` → **Run**. Relançable sans risque. Aucune erreur attendue ; en cas d'erreur, ne rien faire d'autre et me l'envoyer.
2. **New query** : coller `supabase/seed/qcm-premiere-lecture-plans.sql` → **Run**. Ajoute le QCM « Lecture de plans - Catenoy et Le Clos des Oliviers » (20 questions, 1ère) à ta bibliothèque, **seulement s'il n'y existe pas déjà** (relançable, ne crée jamais de doublon).
3. **Database → Extensions** : activer **pg_cron**, puis **relancer `live_schema.sql`** (il planifie `live_tick()` chaque seconde). Sans pg_cron, la progression automatique fonctionne seulement tant que l'écran prof reste ouvert.
4. Contrôles rapides (New query, lecture seule) :
   - `select count(*) from roster;` → même nombre qu'avant.
   - `select count(*) from quizzes;` → ton nombre de quiz (+1 si « Lecture de plans » n'existait pas).
   - `select classe, jsonb_array_length(sequences) from progressions;` → 3 lignes (seconde, première, terminale).
   - `select jobname, schedule from cron.job;` → `prolycee_live_tick` (si pg_cron activé).
5. **`supabase/audit-donnees.sql`** (lecture seule) : sections 1 à 4 = tes élèves et parties ; section 5 = quiz de même titre (contenu identique ou non, parties jouées). **Ne rien supprimer sans me dire lesquels.**

## 2. Netlify — déployer la bonne version
Le site est relié au dépôt GitHub : **fusionner la PR dans `main` déclenche la publication** (aucun réglage ne change ; `GATE_SECRET` est déjà défini).
1. **Netlify → Deploys** : à l'ouverture de la PR, Netlify peut construire un *Deploy Preview* — il utilise la **même base Supabase** que la production (à ouvrir seulement après l'étape 1).
2. Fusionner la PR (**Merge pull request**) → **Deploys** : attendre « Published » sur le dernier commit de `main`.
3. Vérifier que c'est la bonne version : ouvrir le site en **navigation privée**, onglet Élève : le menu doit afficher *Accueil, Mes activités, Rejoindre une partie, Mes résultats, Classement de ma classe*. L'ancien site affichait *Ma classe / Championnat / Mon XP*.
4. Vider le cache du navigateur (ou Ctrl+F5) sur les appareils de test.

## 3. Retour arrière
- **Site** : Netlify → Deploys → l'ancien déploiement → **Publish deploy**.
- **Base** : le script ne supprime aucune donnée ; l'ancien site fonctionne mal avec la nouvelle base (parties de classe, lien élève), donc revenir en arrière sur le site seulement en cas d'urgence et le temps de corriger.

## 4. Vérifications sur le vrai site (à faire ensemble)
Tout ce qui suit **reste à vérifier en production** — les tests locaux (ci-dessous) n'ont pas touché Supabase ni Netlify. Utiliser des élèves et parties **de test**, sans écrire sur les comptes réels.

| # | Vérification | Résultat attendu |
|---|---|---|
| 1 | Prof : menus (Tableau de bord, Mes Classes, Notes & Suivi, Élèves & codes, QCM, Tir à la corde, Championnat) | Tout présent ; plus de faux élèves ni de faux chiffres |
| 2 | Prof : Notes & Suivi → onglet « Tentatives » | Une ligne par élève et par partie |
| 3 | Prof : bibliothèque QCM | Compteur « x affichés sur y enregistrés », recherche, filtre de classe, doublons signalés, « Lecture de plans » présent |
| 4 | Élève A (classe 1) et élève B (classe 2), codes personnels de test | Chacun : son menu réduit, sa progression, son classement de classe, ses résultats seulement |
| 5 | A ouvre le lien ou saisit le PIN d'une partie de la classe de B | « Session introuvable », aucune info sur l'autre classe |
| 6 | Élève sans code personnel (pseudo) | Aucune classe ; parties ouvertes à tous seulement |
| 7 | PC en navigation privée : « Rejoindre une partie » → PIN (et lien copié) | Salle d'attente de la bonne partie, sans QR |
| 8 | QCM en **automatique** (2 élèves, PC + téléphone) | Top départ prof, correction temporisée, question suivante seule, bilan, scores enregistrés |
| 9 | Tir à la corde en **automatique** | Idem ; équipes avancent ensemble |
| 10 | Recharger (élève, prof) après la partie | « Mes résultats » et « Tentatives » montrent la partie, sans double score |
| 11 | Partie ouverte sans clic prof, pg_cron actif : fermer l'écran prof | La partie continue d'avancer |
