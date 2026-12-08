-- ════════════════════════════════════════════════════════════════
--  ProLycée — AUDIT des élèves et noms (LECTURE SEULE : ne supprime ni ne modifie rien)
--  Supabase > SQL Editor > New query > Run, puis regarde chaque résultat.
--  Un nom inconnu ne prouve PAS qu'un compte est fictif : décide toi-même avec les colonnes d'origine.
-- ════════════════════════════════════════════════════════════════

-- 1. Liste de classe complète, avec ce qui prouve qu'un élève est « réel » (date d'ajout, parties jouées, XP).
--    Un élève que tu as ajouté ou importé a une date d'ajout qui correspond à tes séances ;
--    « nom_demo = oui » signale seulement un nom identique aux 7 faux élèves du code d'origine.
select r.id, r.classe, r.nom, r.code, r.xp, r.created_at::date as ajoute_le,
       (select count(*) from live_players lp where lp.roster_id = r.id)  as parties_jouees,
       (select count(*) from live_answers a join live_players lp on lp.id = a.player_id where lp.roster_id = r.id) as reponses,
       (r.nom in ('Amara D.','Youssef M.','Kevin T.','Saliou B.','Lucas P.','Fatou N.','Thomas R.')) as nom_demo
from roster r
order by r.created_at, r.classe, r.nom;

-- 2. Ajouts groupés (un import de classe crée beaucoup de lignes à la même minute) :
select date_trunc('minute', created_at) as minute, classe, count(*) as nb_eleves
from roster group by 1, 2 order by 1;

-- 3. Anciens profils créés avec le système e-mail (table désormais illisible depuis le site).
select * from profiles order by 1;

-- 4. Parties enregistrées (titres, classe, dates) : repère les parties de test.
select pin, titre, mode, classe, status, created_at::date as le,
       (select count(*) from live_players lp where lp.game_id = g.id) as joueurs
from live_games g order by created_at desc;

-- ── SUPPRESSION (à n'exécuter qu'après avoir vérifié les listes ci-dessus) ─────────────────────────
-- Remplace les identifiants par ceux des élèves que TU reconnais comme fictifs (colonne id : ajoute « r.id » au select 1).
-- La suppression d'un élève retire sa fiche, son XP et son code ; ses parties passent en « joueur anonyme ».
-- delete from roster where id in ('00000000-0000-0000-0000-000000000000');
-- Parties de test :
-- delete from live_games where pin in ('123456');

-- ════════════════════════════════════════════════════════════════
--  5. QUIZ À TITRE IDENTIQUE (LECTURE SEULE) — compare avant d'archiver
--  « meme_contenu = oui » : les questions sont strictement identiques (empreinte md5 du contenu).
--  Une partie ne garde que le TITRE du quiz (pas son identifiant) : « parties_meme_titre » compte les parties jouées sous ce titre.
-- ════════════════════════════════════════════════════════════════
select q.titre, q.id, q.classe, q.created_at::date as cree_le, q.updated_at::date as modifie_le,
       jsonb_array_length(q.questions) as nb_questions,
       md5(q.questions::text) as empreinte_contenu,
       (count(*) over (partition by q.titre, md5(q.questions::text)) > 1) as meme_contenu,
       (select count(*) from live_games g where g.titre = q.titre) as parties_meme_titre,
       (q.archived_at is not null) as archive
from quizzes q
where q.titre in (select titre from quizzes group by titre having count(*) > 1)
order by q.titre, q.updated_at desc;

-- Archivage RÉVERSIBLE (masque le quiz, ne supprime rien) — ou bouton « Archiver » dans la bibliothèque QCM :
-- update quizzes set archived_at = now() where id = '00000000-0000-0000-0000-000000000000';
-- Restaurer :
-- update quizzes set archived_at = null where id = '00000000-0000-0000-0000-000000000000';
