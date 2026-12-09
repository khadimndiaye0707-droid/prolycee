# Mise à jour de la base existante et déploiement (version du 9 décembre 2026)

Cette mise à jour **ne supprime ni ne modifie** les élèves, leurs codes, leur XP, les parties et résultats, les quiz ni les codes d'accès :
le script SQL ne fait que créer ce qui manque (colonnes, fonctions, vues, table `progressions`) et remplace des fonctions et règles d'accès.
Vérifié en local : base au schéma de `main` remplie (élèves + codes + XP, quiz, partie + réponses), puis nouveau script appliqué → mêmes lignes, mêmes totaux (voir « Tests »).

## 0. Préparer une mise à jour coordonnée
1. Vérifier dans le projet Supabase les sauvegardes et possibilités de restauration effectivement disponibles avec l'offre utilisée. Préparer une **sauvegarde complète de la base** et vérifier sa restauration dans une base de test : schéma, fonctions, droits, élèves, codes, XP, quiz et résultats. L'export de la liste de classe seul ne permet pas de restaurer le service. Conserver cette sauvegarde et les secrets hors du dépôt. Prévoir séparément les fichiers de Storage : un test de restauration SQL ne vérifie pas leur disponibilité.
2. Noter le déploiement Netlify et la version SQL correspondante. Préparer une base de secours compatible avec cette version et vérifier comment Netlify sera reconfiguré vers elle si nécessaire.
3. Choisir un moment **sans classe ni partie en cours** et suspendre les nouveaux accès pendant la bascule. Mettre à jour la base et le site comme une seule opération ; rouvrir après les contrôles ci-dessous. Le schéma SQL s'exécute dans une transaction : une erreur avant COMMIT annule la migration.

## 1. Supabase — mettre la base à jour
1. **SQL Editor → New query** : coller **tout** `supabase/live_schema.sql` → **Run**. Le script est relançable et transactionnel ; en cas d'erreur, ne pas déployer le nouveau site. Vérifier que la transaction est annulée avant de réessayer.
2. **New query** : coller `supabase/seed/qcm-premiere-lecture-plans.sql` → **Run**. Ajoute le QCM « Lecture de plans - Catenoy et Le Clos des Oliviers » (20 questions, 1ère) à ta bibliothèque, **seulement s'il n'y existe pas déjà** (relançable, ne crée jamais de doublon).
3. **Database → Extensions** : activer **pg_cron**, puis **relancer `live_schema.sql`** (il planifie `live_tick()` chaque seconde). Sans pg_cron, la progression automatique fonctionne seulement tant que l'écran prof reste ouvert.
4. Contrôles rapides (New query, lecture seule) :
   - `select count(*) from roster;` → même nombre qu'avant.
   - `select count(*) from quizzes;` → ton nombre de quiz (+1 si « Lecture de plans » n'existait pas).
   - `select classe, jsonb_array_length(sequences) from progressions;` → 3 lignes (seconde, première, terminale).
   - `select jobname, schedule from cron.job;` → `prolycee_live_tick` (si pg_cron activé).
5. **`supabase/audit-donnees.sql`** (lecture seule) : sections 1 à 4 = tes élèves et parties ; section 5 = quiz de même titre (contenu identique ou non, parties jouées). **Ne rien supprimer sans me dire lesquels.**

## 2. Netlify — déployer la bonne version
Le site est relié au dépôt GitHub : **fusionner la PR dans `main` déclenche la publication**. Pour le projet actuel, les valeurs publiques historiques restent les valeurs par défaut ; le portail conserve `GATE_SECRET`. Pour une autre base (test ou secours), renseigner ensemble les variables suivantes avant de construire et déployer :

| Application Vite (valeurs intégrées au build) | Portail Netlify (valeurs à l'exécution) |
|---|---|
| `VITE_SUPABASE_URL` | `SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `SUPABASE_PUBLISHABLE_KEY` |

Les deux paires doivent désigner le **même projet Supabase**. Une paire partielle est refusée pour éviter de mélanger la clé d'un projet et l'URL d'un autre. Les clés de ces quatre variables sont publiques ; ne jamais y mettre une clé `service_role`. `GATE_SECRET` est un secret du portail et doit correspondre à `gate_key` dans la base ciblée : jamais de préfixe `VITE_` pour ce secret. Modifier les variables Vite nécessite une nouvelle construction du site ; republier un ancien artefact ne change pas l'URL qu'il contient déjà.
1. **Netlify → Deploys** : à l'ouverture de la PR, Netlify peut construire un *Deploy Preview* — il utilise la **même base Supabase** que la production (à ouvrir seulement après l'étape 1).
2. Fusionner la PR (**Merge pull request**) → **Deploys** : attendre « Published » sur le dernier commit de `main`.
3. Vérifier que c'est la bonne version : ouvrir le site en **navigation privée**, onglet Élève : le menu doit afficher *Accueil, Mes activités, Rejoindre une partie, Mes résultats, Classement de ma classe*. L'ancien site affichait *Ma classe / Championnat / Mon XP*.
4. Vider le cache du navigateur (ou Ctrl+F5) sur les appareils de test.

## 3. Retour arrière
Un ancien site ne doit pas être remis en service contre la nouvelle base incompatible.

1. Garder les accès suspendus et sauvegarder également l'état après migration pour conserver les éventuelles nouvelles tentatives.
2. Restaurer la sauvegarde complète d'avant migration dans la base de secours, puis vérifier élèves, codes, XP, quiz et résultats.
3. Rétablir ensemble l'ancien site **et sa base compatible**. Si la version de secours est antérieure aux variables ci-dessus, préparer avant la migration une version de secours qui reprend `supabase-config.js`, `src/supabase.js` et `netlify/edge-functions/gate.js` avec ce paramétrage. La reconstruire avec les quatre variables du projet de secours ; ne pas simplement republier un ancien build qui contient l'ancienne URL.
4. Réinstaller/vérifier les extensions et règles de la **version SQL retenue pour le retour arrière**. Ne pas appliquer automatiquement le dernier schéma à une ancienne application : choisir le schéma compatible avec elle. Pour rester sur la nouvelle version, relancer son `live_schema.sql` puis contrôler les tables de `supabase_realtime` et la tâche `prolycee_live_tick` de pg_cron. Vérifier les buckets, droits et fichiers de Storage séparément.
5. Vérifier l'activation de l'authentification anonyme dans le projet ciblé, reconnecter les comptes de test via le portail et leurs codes personnels, puis tester une partie et le suivi. Le test local de restauration ne couvre pas les sessions et services managés de Supabase.
6. Tester connexion professeur, connexion élève et lecture d'un résultat de test avant de rouvrir. Une restauration au point de sauvegarde ne contient pas les écritures postérieures ; ne pas rouvrir en perdant ces écritures sans les avoir traitées.

La restauration d'une sauvegarde complète dans une seconde base est couverte par `supabase/tests/run_local.py`. Ce test local ne remplace pas une répétition du retour arrière avec la configuration réelle de Supabase et Netlify.

## XP et vérification des codes personnels

- `add_xp` n'accepte plus de gains depuis le navigateur. Les XP existants restent conservés ; la migration n'attribue rien rétroactivement aux anciennes parties.
- À la fin d'une nouvelle partie, la base calcule les gains sur les réponses corrigées. QCM : 100 XP par réponse juste, bonus de séries de 3/5 réponses justes (50/150 XP), et 300 XP si toutes les questions ont une réponse corrigée. Tir à la corde : 150 XP par réponse juste et 200 XP aux participants actifs de l'équipe gagnante (égalité : aucun bonus).
- Un registre par partie et élève empêche les doubles attributions. Les invités ne cumulent pas d'XP. Les clics sur les ressources et les entraînements locaux ne créditent plus la progression persistante.
- En QCM manuel, le bouton de fin corrige la question courante avant de terminer. L'appel SQL direct refuse une fin qui oublierait des réponses non corrigées. En automatique, une fin anticipée corrige la question courante depuis les corrections stockées en base.
- L'en-tête relit les XP enregistrés lors d'un changement d'écran ou d'un retour à l'onglet. Aucun incrément optimiste n'est appliqué depuis le navigateur.
- `set_identity` et `join_game` partagent le même compteur : 8 échecs en 10 minutes **par session Supabase**, sans lire `x-forwarded-for`. Les élèves derrière le même réseau ne partagent pas ce quota. Un plafond serveur global de 600 échecs par minute limite les tentatives multipliant les sessions ; il ne dépend d'aucun en-tête client. Ce sont des protections contre les essais, pas une garantie d'identité forte avec des codes de quatre caractères.
- Le professeur peut rejoindre une partie avec un code personnel pour tester. Utiliser uniquement des comptes de test pour ne pas modifier les résultats d'un véritable élève.
- Un code inconnu dans `join_game` renvoie une liste vide, affichée comme une erreur dans l'interface : ce retour normal permet de conserver l'échec en base au lieu de l'annuler avec une exception.

## Tests SQL reproductibles sans base de production

Avec les binaires PostgreSQL et l'extension pgcrypto installés :

```sh
python supabase/tests/run_local.py --pg-bin /chemin/vers/postgresql/bin
```

Le lanceur crée une base locale jetable, exécute les cinq suites SQL, réapplique la migration sur les données de test puis vérifie la restauration d'une sauvegarde complète dans une seconde base. Il ne prend aucune URL de base existante.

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
