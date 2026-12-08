# ProLycée — espace élève cloisonné par classe

## Règle
La **classe d'un élève vient uniquement de ta liste de classe** (son code personnel). Choisir une classe dans un formulaire ne donne
aucun accès. Sans code personnel, un élève n'accède qu'aux activités **explicitement ouvertes à tous** (partie créée avec « Toutes »).

## Ce que voit un élève (vérifié par la base, pas seulement par l'écran)
- Les parties **qu'il a rejointes**, avec les participants et scores de **cette** partie seulement.
- Ses propres réponses et ses points (le détail des autres reste privé).
- Le **classement de sa classe** (prénoms + points cumulés) ; aucune autre classe.
- La **progression de sa classe** ; les autres lui sont refusées même en les demandant.
- Un lien `/jouer?pin=…` d'une autre classe répond « session introuvable », sans rien révéler (ni titre, ni classe).
- Menus : Accueil, Ma classe, Championnat, Mon XP. Aucun menu de gestion.

## Ce que garde le professeur
Toutes les classes : élèves et codes, notes et suivi, quiz, parties, classements, **progressions modifiables** (Mes Classes → classe → ✏️ Modifier).

## Mise en route après mise à jour
1. Supabase → SQL Editor : recoller `supabase/live_schema.sql`, **Run** (relançable : garde élèves, quiz, parties et progressions modifiées).
2. **Audit des élèves** : exécuter `supabase/audit-donnees.sql` (lecture seule), repérer ceux qui ne viennent pas de toi, puis supprimer
   uniquement ceux-là avec le modèle de suppression en bas du fichier. Le code ne recrée plus aucune donnée fictive.

## Tests
`python3 supabase/tests/isolation.py` (cloisonnement SQL) · `supabase/tests/e2e/e2e.py iso` (navigateurs, 2 élèves de classes différentes).

## Ajouts (audits des 7 et 8 décembre)
- **Menu élève** : Accueil, Mes activités, Rejoindre une partie (PIN saisissable), Mes résultats, Classement de ma classe.
- **Mes résultats** : `mes_resultats()` ne renvoie que les tentatives de l'élève, retrouvées par son code personnel (pas par l'appareil). Sans code personnel : liste vide.
- **Suivi professeur** : `host_attempts(secret, classe)` = une ligne par élève et par partie (activité, date, classe, bonnes réponses, score, terminée ou non). L'XP reste cumulé sur la fiche élève ; aucune note sur 20 n'existe en base.
- **Quiz** : `host_quiz_archive` masque un quiz sans le supprimer (réversible). La bibliothèque signale les titres identiques ; `audit-donnees.sql` (section 5) compare leur contenu et les parties jouées.
- **15 / 17** : la bibliothèque enregistrée contient 15 quiz ; 2 exemples intégrés à l'application (« Bienvenue TBAA » et « Lecture de plans ») s'y ajoutaient seulement dans la liste QCM. Ils sont maintenant listés à part, dans QCM et Tir à la corde.
