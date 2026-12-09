-- ════════════════════════════════════════════════════════════════
--  ProLycée — Base de données : quiz live, quiz BTP, ACCÈS FERMÉ PAR CODES
--  À coller dans Supabase > SQL Editor > New query > Run.
--  Ce script peut être relancé sans risque (même s'il a déjà été exécuté) :
--  il garde tes codes, ta liste de classe et tes quiz.
--
--  Principe : rien n'est lisible sans code valide. Deux codes :
--    • le code PROF (personnel)  → administration
--    • le code ÉLÈVE (commun)    → entrée sur le site, jamais les fonctions prof
--  Les droits sont vérifiés ICI, côté serveur (règles RLS + fonctions).
--  Changer un code révoque tout de suite tous les accès obtenus avec l'ancien.
-- ════════════════════════════════════════════════════════════════

begin;
create extension if not exists pgcrypto with schema extensions;

-- ── 1. Configuration et codes ────────────────────────────────────
create table if not exists app_config (key text primary key, value text not null);
alter table app_config enable row level security;   -- aucune policy = illisible depuis le site

-- Code prof : remplace MON-CODE-PROF par ton vrai code (12 caractères ou plus) AVANT de lancer.
-- Tant qu'il vaut « MON-CODE-PROF », la connexion prof est refusée (code d'exemple interdit).
insert into app_config (key, value) values ('prof_secret', 'MON-CODE-PROF')
  on conflict (key) do nothing;
-- Clé serveur aléatoire : sert à la fois à signer le portail Netlify et à masquer les empreintes des codes.
insert into app_config (key, value) values ('gate_key', encode(extensions.gen_random_bytes(32), 'hex'))
  on conflict (key) do nothing;

-- ── 2. Tables ────────────────────────────────────────────────────
create table if not exists roster (                  -- liste de classe + code personnel
  id uuid primary key default gen_random_uuid(),
  classe text not null check (classe in ('seconde','premiere','terminale')),
  nom text not null,
  code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists live_games (
  id uuid primary key default gen_random_uuid(),
  pin text not null,
  titre text not null,
  mode text not null check (mode in ('competition','revision')),
  classe text,                                       -- null = ouvert à toutes les classes
  status text not null default 'lobby' check (status in ('lobby','question','reveal','finished')),
  q_index int not null default -1,
  total int not null default 0,
  question jsonb,                                    -- question en cours SANS la bonne réponse
  correct int,                                       -- renseignée seulement à la correction
  q_started_at timestamptz,
  created_at timestamptz not null default now()
);
alter table live_games add column if not exists reveal jsonb;   -- bonne réponse affichée à la correction
create unique index if not exists live_games_pin_actif on live_games (pin) where status <> 'finished';

create table if not exists live_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references live_games(id) on delete cascade,
  roster_id uuid references roster(id) on delete set null,
  nom text not null,
  created_at timestamptz not null default now(),
  unique (game_id, roster_id)
);

create table if not exists live_answers (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references live_games(id) on delete cascade,
  player_id uuid not null references live_players(id) on delete cascade,
  q_index int not null,
  choice int not null,
  ms int not null,
  correct boolean,
  points int not null default 0,
  created_at timestamptz not null default now(),
  unique (player_id, q_index)
);

alter table live_answers alter column choice drop not null;
alter table live_answers add column if not exists x numeric;      -- clic sur le plan (0 à 1)
alter table live_answers add column if not exists y numeric;
alter table live_answers add column if not exists value numeric;  -- réponse numérique

alter table roster add column if not exists xp int not null default 0;          -- progression de l'élève
alter table live_players add column if not exists owner uuid;                    -- session qui joue ce joueur

-- Quiz sauvegardés (contiennent les bonnes réponses : lisibles uniquement avec le code prof)
create table if not exists quizzes (
  id uuid primary key default gen_random_uuid(),
  titre text not null,
  classe text,
  theme text,
  questions jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table quizzes enable row level security;

-- ── 2 bis. Accès fermé : sessions, codes, empreintes, anti-essais ─────────
-- Chaque appareil reçoit une session anonyme Supabase (aucun e-mail). Elle ne donne AUCUN droit
-- tant que le bon code n'a pas été saisi : le code valide crée une « autorisation » (access_grants).
-- L'autorisation porte l'empreinte du code utilisé : si le code change, elle devient invalide.

create table if not exists access_grants (
  user_id uuid primary key,
  role text not null check (role in ('prof','eleve')),
  fp text not null,                                  -- empreinte (HMAC) du code utilisé
  roster_id uuid references roster(id) on delete set null,   -- identité de l'élève (code personnel)
  guest_nom text,                                    -- élève sans code personnel : prénom et classe
  guest_classe text check (guest_classe in ('seconde','premiere','terminale')),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
alter table access_grants enable row level security;

create table if not exists access_attempts (
  id bigserial primary key,
  who text not null,
  at timestamptz not null default now()
);
create index if not exists access_attempts_who_at on access_attempts (who, at);
alter table access_attempts enable row level security;

revoke all on app_config, roster, access_grants, access_attempts from anon, authenticated;
revoke all on sequence access_attempts_id_seq from anon, authenticated;

-- Code « utilisable » : null si absent ou si c'est encore le code d'exemple.
create or replace function _secret(p_role text) returns text
language sql stable security definer set search_path = public as $$
  select case p_role
    when 'prof'  then nullif((select value from app_config where key = 'prof_secret'), 'MON-CODE-PROF')
    when 'eleve' then (select value from app_config where key = 'student_code')
  end
$$;

-- Normalisation : le code élève ignore majuscules et espaces autour ; le code prof est exact.
create or replace function _norm(p_role text, p_code text) returns text
language sql immutable as $$
  select case when p_role = 'eleve' then lower(trim(coalesce(p_code, ''))) else trim(coalesce(p_code, '')) end
$$;

-- Empreinte d'un code (HMAC avec la clé serveur) : ne permet pas de retrouver le code.
create or replace function _fp(p_role text, p_code text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select case when p_code is null then null else
    encode(hmac(convert_to(_norm(p_role, p_code), 'utf8'),
                convert_to((select value from app_config where key = 'gate_key'), 'utf8'), 'sha256'), 'hex') end
$$;

-- Rôle de la session courante, ou null si elle n'a pas (ou plus) de droit.
create or replace function my_role() returns text
language sql stable security definer set search_path = public as $$
  select g.role from access_grants g
  where g.user_id = auth.uid() and g.fp = _fp(g.role, _secret(g.role))
$$;
create or replace function is_member() returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(my_role() is not null, false) $$;
create or replace function is_prof() returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(my_role() = 'prof', false) $$;

-- Identifiant de l'appelant pour limiter les essais (IP réelle si disponible).
create or replace function _who() returns text
language sql stable as $$
  select coalesce(
    nullif(trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), ''),
    'uid:' || coalesce(auth.uid()::text, 'anon'))
$$;

-- Teste un code. 8 essais ratés en 10 minutes bloquent l'appelant 10 minutes.
create or replace function _try_code(p_role text, p_code text, p_who text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_expected text := _secret(p_role); v_in text := _norm(p_role, p_code);
begin
  if p_role not in ('prof', 'eleve') then return jsonb_build_object('ok', false); end if;
  delete from access_attempts where at < now() - interval '1 day';
  if (select count(*) from access_attempts where who = p_who and at > now() - interval '10 minutes') >= 8 then
    return jsonb_build_object('ok', false, 'locked', true);
  end if;
  if v_expected is not null and v_in <> '' and v_in = _norm(p_role, v_expected) then
    return jsonb_build_object('ok', true, 'fp', _fp(p_role, v_expected));
  end if;
  insert into access_attempts (who) values (p_who);
  return jsonb_build_object('ok', false);
end $$;

-- Vérifie le code prof à chaque action d'administration : session prof valide ET code exact.
create or replace function _check_prof(p_secret text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_prof() then raise exception 'Accès refusé'; end if;
  if _secret('prof') is null or _norm('prof', p_secret) is distinct from _norm('prof', _secret('prof')) then
    raise exception 'Code prof incorrect';
  end if;
end $$;

-- Saisie d'un code depuis le site : crée l'autorisation de cet appareil.
create or replace function redeem_code(p_code text, p_role text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Session requise'; end if;
  r := _try_code(p_role, p_code, _who());
  if coalesce((r ->> 'ok')::boolean, false) then
    insert into access_grants (user_id, role, fp) values (auth.uid(), p_role, r ->> 'fp')
    on conflict (user_id) do update set
      roster_id    = case when access_grants.role = excluded.role and access_grants.fp = excluded.fp then access_grants.roster_id else null end,
      guest_nom    = case when access_grants.role = excluded.role and access_grants.fp = excluded.fp then access_grants.guest_nom else null end,
      guest_classe = case when access_grants.role = excluded.role and access_grants.fp = excluded.fp then access_grants.guest_classe else null end,
      role = excluded.role, fp = excluded.fp, last_seen = now();
    delete from access_grants where last_seen < now() - interval '120 days';
  end if;
  return r - 'fp';
end $$;

-- État de la session : null = pas (ou plus) de droit → le site renvoie à l'écran de connexion.
create or replace function my_access() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_role text := my_role(); g access_grants; r roster;
begin
  if v_role is null then return null; end if;
  update access_grants set last_seen = now() where user_id = auth.uid();
  if v_role = 'prof' then return jsonb_build_object('role', 'prof'); end if;
  select * into g from access_grants where user_id = auth.uid();
  select * into r from roster where id = g.roster_id;
  return jsonb_build_object('role', 'eleve',
    'identified', (r.id is not null or g.guest_nom is not null),
    'roster', (r.id is not null),
    'nom', coalesce(r.nom, g.guest_nom),
    'classe', coalesce(r.classe, g.guest_classe),
    'xp', coalesce(r.xp, 0));
end $$;

-- Identité de l'élève : code personnel (déjà donné par le prof) → retrouve sa progression ;
-- sinon prénom + classe (sans sauvegarde de progression).
create or replace function set_identity(p_perso text, p_nom text, p_classe text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r roster; v_who text := 'perso:' || _who(); v_code text := upper(trim(coalesce(p_perso, '')));
begin
  if my_role() is distinct from 'eleve' then raise exception 'Accès refusé'; end if;
  if v_code <> '' then
    if (select count(*) from access_attempts where who = v_who and at > now() - interval '10 minutes') >= 8 then
      raise exception 'Trop d''essais, réessaie dans quelques minutes';
    end if;
    select * into r from roster where code = v_code;
    if not found then
      insert into access_attempts (who) values (v_who);
      return jsonb_build_object('ok', false, 'error', 'Code personnel inconnu');
    end if;
    update access_grants set roster_id = r.id, guest_nom = null, guest_classe = null where user_id = auth.uid();
  else
    if length(trim(coalesce(p_nom, ''))) = 0 or p_classe not in ('seconde', 'premiere', 'terminale') then
      return jsonb_build_object('ok', false, 'error', 'Indique ton prénom et ta classe');
    end if;
    update access_grants set roster_id = null, guest_nom = left(trim(p_nom), 20), guest_classe = p_classe where user_id = auth.uid();
  end if;
  return jsonb_build_object('ok', true) || my_access();
end $$;

-- Ancienne RPC : aucun montant fourni par le navigateur n'est accepté.
create or replace function add_xp(p_gain int) returns int
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Les XP sont attribués uniquement par les activités validées côté serveur';
end $$;
revoke all on function add_xp(int) from public, anon, authenticated;

create or replace function sign_out_access() returns void
language sql security definer set search_path = public as $$ delete from access_grants where user_id = auth.uid() $$;

-- ── Administration des codes (prof uniquement) ───────────────────
create or replace function host_get_student_code(p_secret text) returns text
language plpgsql security definer set search_path = public as $$
begin perform _check_prof(p_secret); return _secret('eleve'); end $$;

-- Change le code élève : tous les accès obtenus avec l'ancien code sont supprimés immédiatement.
create or replace function host_set_student_code(p_secret text, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v_code text := trim(coalesce(p_code, ''));
begin
  perform _check_prof(p_secret);
  if length(v_code) < 6 then raise exception 'Le code élève doit faire au moins 6 caractères'; end if;
  if lower(v_code) = lower(coalesce(_secret('prof'), '')) then raise exception 'Le code élève doit être différent du code prof'; end if;
  insert into app_config (key, value) values ('student_code', v_code)
    on conflict (key) do update set value = excluded.value;
  delete from access_grants where role = 'eleve';
end $$;

-- Change le code prof : les autres appareils prof sont déconnectés, celui-ci reste connecté.
create or replace function host_set_prof_secret(p_secret text, p_new text) returns void
language plpgsql security definer set search_path = public as $$
declare v_new text := trim(coalesce(p_new, ''));
begin
  perform _check_prof(p_secret);
  if length(v_new) < 12 then raise exception 'Le code prof doit faire au moins 12 caractères'; end if;
  if v_new = 'MON-CODE-PROF' then raise exception 'Choisis un autre code'; end if;
  if lower(v_new) = lower(coalesce(_secret('eleve'), '')) then raise exception 'Le code prof doit être différent du code élève'; end if;
  delete from access_grants where role = 'prof' and user_id <> auth.uid();
  update app_config set value = v_new where key = 'prof_secret';
  update access_grants set fp = _fp('prof', v_new) where user_id = auth.uid();
end $$;

-- ── Portail Netlify : vérification serveur à serveur (clé = gate_key) ──
create or replace function gate_login(p_key text, p_role text, p_code text, p_client text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_key is distinct from (select value from app_config where key = 'gate_key') then
    return jsonb_build_object('ok', false);
  end if;
  return _try_code(p_role, p_code, 'ip:' || left(coalesce(nullif(p_client, ''), '?'), 64));
end $$;

create or replace function gate_versions(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_key is distinct from (select value from app_config where key = 'gate_key') then return null; end if;
  return jsonb_build_object('prof', _fp('prof', _secret('prof')), 'eleve', _fp('eleve', _secret('eleve')));
end $$;

-- Les fonctions internes ne sont jamais appelables depuis le site.
revoke execute on function _secret(text), _norm(text, text), _fp(text, text), _who(),
  _try_code(text, text, text), _check_prof(text) from public, anon, authenticated;
-- Le portail (clé anonyme) appelle gate_*, protégées par la clé serveur ; le site appelle les autres.

-- ── 3. Sécurité : lecture réservée aux sessions autorisées, écriture uniquement par les fonctions ──
alter table quizzes      enable row level security;
alter table roster       enable row level security;   -- illisible : les codes restent secrets
alter table live_games   enable row level security;
alter table live_players enable row level security;
alter table live_answers enable row level security;
drop policy if exists lecture_games   on live_games;
drop policy if exists lecture_players on live_players;
drop policy if exists lecture_answers on live_answers;
create policy lecture_games   on live_games   for select to authenticated using (is_member());
create policy lecture_players on live_players for select to authenticated using (is_member());
create policy lecture_answers on live_answers for select to authenticated using (is_member());
revoke all on live_games, live_players, live_answers, quizzes from anon;
revoke insert, update, delete, truncate on live_games, live_players, live_answers from authenticated;
revoke all on quizzes from authenticated;

-- ── 4. Vues : classement d'une partie + championnat ──────────────
create or replace view live_totals as
  select p.game_id, p.id as player_id, p.nom, p.roster_id,
         coalesce(sum(a.points), 0)::int as total,
         count(*) filter (where a.correct)::int as bonnes
  from live_players p left join live_answers a on a.player_id = p.id
  where is_member()
  group by p.game_id, p.id, p.nom, p.roster_id;

create or replace view championnat as
  select t.roster_id, t.nom, r.classe, g.id as game_id, g.titre, g.created_at, t.total as pts
  from live_totals t
  join live_games g on g.id = t.game_id
  join roster r on r.id = t.roster_id
  where g.mode = 'competition' and g.status = 'finished' and is_member();

revoke all on live_totals, championnat from anon;
grant select on live_totals, championnat to authenticated;

-- ── 5. Fonctions prof (protégées par le code prof) ───────────────
create or replace function host_roster_list(p_secret text) returns setof roster
language plpgsql security definer set search_path = public as $$
begin perform _check_prof(p_secret); return query select * from roster order by classe, nom; end $$;

create or replace function host_roster_add(p_secret text, p_classe text, p_nom text) returns roster
language plpgsql security definer set search_path = public as $$
declare alpha text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v_code text; r roster;
begin
  perform _check_prof(p_secret);
  loop
    v_code := '';
    for i in 1..4 loop v_code := v_code || substr(alpha, 1 + floor(random()*length(alpha))::int, 1); end loop;
    exit when not exists (select 1 from roster where code = v_code);
  end loop;
  insert into roster (classe, nom, code) values (p_classe, trim(p_nom), v_code) returning * into r;
  return r;
end $$;

create or replace function host_roster_delete(p_secret text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform _check_prof(p_secret); delete from roster where id = p_id; end $$;

create or replace function host_create_game(p_secret text, p_titre text, p_mode text, p_classe text, p_total int)
returns live_games language plpgsql security definer set search_path = public as $$
declare v_pin text; g live_games;
begin
  perform _check_prof(p_secret);
  update live_games set status = 'finished' where status <> 'finished' and created_at < now() - interval '12 hours';
  loop
    v_pin := lpad((floor(random()*900000)+100000)::int::text, 6, '0');
    exit when not exists (select 1 from live_games where pin = v_pin and status <> 'finished');
  end loop;
  insert into live_games (pin, titre, mode, classe, total)
    values (v_pin, p_titre, p_mode, nullif(p_classe, ''), p_total) returning * into g;
  return g;
end $$;

create or replace function host_set_question(p_secret text, p_game uuid, p_index int, p_question jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  update live_games set status = 'question', q_index = p_index, question = p_question,
         correct = null, reveal = null, q_started_at = now() where id = p_game;
end $$;

-- Correction : évalue chaque réponse (QCM, zone sur le plan, valeur numérique) et calcule les points
-- p_answer : {"type":"qcm","correct":1} | {"type":"zone","x":.2,"y":.3,"w":.1,"h":.1} | {"type":"num","value":2.5,"tol":0.1}
drop function if exists host_reveal(text, uuid, int, int);
create or replace function host_reveal(p_secret text, p_game uuid, p_answer jsonb, p_time int)
returns void language plpgsql security definer set search_path = public as $$
declare v_q int; v_t numeric := greatest(p_time, 1) * 1000; v_type text := coalesce(p_answer->>'type', 'qcm');
begin
  perform _check_prof(p_secret);
  select q_index into v_q from live_games where id = p_game;
  update live_answers a set correct = case
      when v_type = 'zone' then
        a.x is not null and a.y is not null
        and a.x between (p_answer->>'x')::numeric and (p_answer->>'x')::numeric + (p_answer->>'w')::numeric
        and a.y between (p_answer->>'y')::numeric and (p_answer->>'y')::numeric + (p_answer->>'h')::numeric
      when v_type = 'num' then
        a.value is not null
        and abs(a.value - (p_answer->>'value')::numeric) <= coalesce((p_answer->>'tol')::numeric, 0)
      else a.choice is not null and a.choice = (p_answer->>'correct')::int
    end
  where a.game_id = p_game and a.q_index = v_q;
  update live_answers set
    points = case when correct then round(1000 * (1 - (least(ms, v_t) / v_t) / 2))::int else 0 end
  where game_id = p_game and q_index = v_q;
  update live_games set status = 'reveal', reveal = p_answer,
         correct = case when v_type = 'qcm' then (p_answer->>'correct')::int end
   where id = p_game;
end $$;

create or replace function host_finish(p_secret text, p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g live_games; v_spec jsonb;
begin
  perform _check_prof(p_secret);
  select * into g from live_games where id = p_game for update;
  if not found then return; end if;
  if g.status = 'question' then
    if g.auto then
      -- Une fin anticipée utilise la correction de la question réellement en cours,
      -- pas un index éventuellement périmé reçu depuis l'écran professeur.
      select specs -> g.q_index into v_spec from live_secrets where game_id = g.id;
      if v_spec is null then raise exception 'Correction indisponible : la partie ne peut pas être terminée'; end if;
      perform _reveal_game(g.id, v_spec, coalesce((g.questions -> g.q_index ->> 'time')::int, 30));
    elsif g.mode <> 'tug' and exists (
      select 1 from live_answers where game_id = g.id and q_index = g.q_index and correct is null
    ) then
      raise exception 'Corrige la question en cours avant de terminer la partie';
    end if;
  end if;
  update live_games set status = 'finished' where id = p_game;
end $$;

-- ── 6. Fonctions élèves ──────────────────────────────────────────
create or replace function join_game(p_pin text, p_code text, p_nom text)
returns table (player_id uuid, game_id uuid, nom text, mode text)
language plpgsql security definer set search_path = public as $$
declare g live_games; r roster; p live_players; v_nom text; v_n int := 1;
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  select * into g from live_games where pin = trim(p_pin) and status <> 'finished';
  if not found then raise exception 'Code de partie introuvable'; end if;

  if nullif(trim(coalesce(p_code, '')), '') is not null then
    select * into r from roster where code = upper(trim(p_code));
    if not found then raise exception 'Code personnel inconnu'; end if;
    if g.classe is not null and r.classe <> g.classe then raise exception 'Ce code n''est pas de la classe de cette partie'; end if;
    select * into p from live_players where live_players.game_id = g.id and roster_id = r.id;
    if not found then
      insert into live_players (game_id, roster_id, nom, owner) values (g.id, r.id, r.nom, auth.uid()) returning * into p;
    else
      update live_players set owner = auth.uid() where id = p.id;
    end if;
  else
    if g.mode = 'competition' then raise exception 'Code personnel obligatoire pour une compétition'; end if;
    v_nom := left(trim(coalesce(p_nom, '')), 20);
    if v_nom = '' then raise exception 'Choisis un pseudo'; end if;
    while exists (select 1 from live_players lp where lp.game_id = g.id and lp.nom = v_nom) loop
      v_n := v_n + 1; v_nom := left(trim(p_nom), 17) || v_n;
    end loop;
    insert into live_players (game_id, nom, owner) values (g.id, v_nom, auth.uid()) returning * into p;
  end if;
  return query select p.id, g.id, p.nom, g.mode;
end $$;

drop function if exists submit_answer(uuid, int, int, int);
create or replace function submit_answer(p_player uuid, p_q int, p_choice int, p_ms int,
                                         p_x numeric default null, p_y numeric default null, p_value numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare g live_games; v_game uuid;
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  select live_players.game_id into v_game from live_players where id = p_player and owner = auth.uid();
  select * into g from live_games where id = v_game;
  if not found or g.status <> 'question' or g.q_index <> p_q then return; end if;  -- trop tard : ignoré
  insert into live_answers (game_id, player_id, q_index, choice, ms, x, y, value)
    values (g.id, p_player, p_q, p_choice, greatest(p_ms, 0),
            least(greatest(p_x, 0), 1), least(greatest(p_y, 0), 1), p_value)
    on conflict (player_id, q_index) do nothing;
end $$;

-- ── 6 bis. Quiz sauvegardés (code prof requis) ───────────────────
create or replace function host_quiz_list(p_secret text) returns setof quizzes
language plpgsql security definer set search_path = public as $$
begin perform _check_prof(p_secret); return query select * from quizzes order by updated_at desc; end $$;

create or replace function host_quiz_save(p_secret text, p_id uuid, p_titre text, p_classe text, p_theme text, p_questions jsonb)
returns quizzes language plpgsql security definer set search_path = public as $$
declare q quizzes;
begin
  perform _check_prof(p_secret);
  if p_id is not null and exists (select 1 from quizzes where id = p_id) then
    update quizzes set titre = p_titre, classe = nullif(p_classe, ''), theme = nullif(p_theme, ''),
           questions = p_questions, updated_at = now() where id = p_id returning * into q;
  else
    insert into quizzes (titre, classe, theme, questions)
      values (p_titre, nullif(p_classe, ''), nullif(p_theme, ''), p_questions) returning * into q;
  end if;
  return q;
end $$;

create or replace function host_quiz_delete(p_secret text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform _check_prof(p_secret); delete from quizzes where id = p_id; end $$;

-- ── 6 ter. Stockage des plans, images et modèles 3D (bucket PRIVÉ « quiz-media ») ──
-- Lecture : sessions autorisées (liens signés temporaires). Envoi : prof uniquement.
do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('quiz-media', 'quiz-media', false, 26214400,
              array['image/png','image/jpeg','image/webp','model/gltf-binary','application/octet-stream'])
      on conflict (id) do update set public = false, file_size_limit = 26214400,
        allowed_mime_types = array['image/png','image/jpeg','image/webp','model/gltf-binary','application/octet-stream'];
    drop policy if exists quiz_media_lecture on storage.objects;
    drop policy if exists quiz_media_envoi on storage.objects;
    create policy quiz_media_lecture on storage.objects for select to authenticated
      using (bucket_id = 'quiz-media' and is_member());
    create policy quiz_media_envoi on storage.objects for insert to authenticated
      with check (bucket_id = 'quiz-media' and is_prof());
  end if;
end $$;

-- ── 7. Temps réel ────────────────────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['live_games','live_players','live_answers'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- ── 7. Tug of War (équipes, chacun à son rythme) ─────────────────
alter table live_games drop constraint if exists live_games_mode_check;
alter table live_games add constraint live_games_mode_check check (mode in ('competition','revision','tug'));
alter table live_games add column if not exists questions jsonb;            -- questions SANS réponses (mode tug)
alter table live_players add column if not exists team text check (team in ('A','B'));

create table if not exists live_secrets (game_id uuid primary key references live_games(id) on delete cascade, specs jsonb not null);
alter table live_secrets enable row level security;                         -- aucune policy : illisible côté client

create or replace function host_set_team(p_secret text, p_player uuid, p_team text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  update live_players set team = nullif(p_team, '') where id = p_player;
end $$;

create or replace function host_tug_start(p_secret text, p_game uuid, p_public jsonb, p_specs jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  insert into live_secrets (game_id, specs) values (p_game, p_specs)
    on conflict (game_id) do update set specs = excluded.specs;
  update live_games set questions = p_public, status = 'question', q_index = 0, q_started_at = now() where id = p_game;
end $$;

create or replace function submit_tug_answer(p_player uuid, p_q int, p_choice int, p_ms int,
                                             p_x numeric default null, p_y numeric default null, p_value numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g live_games; v_game uuid; v_spec jsonb; v_type text; v_ok boolean;
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  select game_id into v_game from live_players where id = p_player and owner = auth.uid();
  select * into g from live_games where id = v_game;
  if not found or g.mode <> 'tug' or g.status <> 'question' or g.auto or g.paused then return null; end if;
  -- Le tir manuel avance par joueur : ni index négatif JSON, ni saut vers une future correction.
  if p_q is null or p_q < 0 or p_q >= jsonb_array_length(g.questions)
     or p_q <> (select count(*) from live_answers where player_id = p_player) then return null; end if;
  if exists (select 1 from live_answers where player_id = p_player and q_index = p_q) then return null; end if;
  select specs -> p_q into v_spec from live_secrets where game_id = g.id;
  if v_spec is null then return null; end if;
  v_type := coalesce(v_spec->>'type', 'qcm');
  v_ok := case
    when v_type = 'zone' then p_x is not null and p_y is not null
      and p_x between (v_spec->>'x')::numeric and (v_spec->>'x')::numeric + (v_spec->>'w')::numeric
      and p_y between (v_spec->>'y')::numeric and (v_spec->>'y')::numeric + (v_spec->>'h')::numeric
    when v_type = 'num' then p_value is not null
      and abs(p_value - (v_spec->>'value')::numeric) <= coalesce((v_spec->>'tol')::numeric, 0)
    else p_choice is not null and p_choice = (v_spec->>'correct')::int
  end;
  insert into live_answers (game_id, player_id, q_index, choice, ms, correct, points, x, y, value)
    values (g.id, p_player, p_q, p_choice, greatest(p_ms, 0), v_ok, 0,
            least(greatest(p_x, 0), 1), least(greatest(p_y, 0), 1), p_value)
    on conflict (player_id, q_index) do nothing;
  return jsonb_build_object('correct', v_ok, 'spec', v_spec);
end $$;

-- join_game : pseudo autorisé aussi pour le Tug of War (déjà vrai : seule la compétition exige le code)

-- ── 7 bis. Progression automatique (les parties avancent seules, côté serveur) ──
-- En mode « auto », le serveur fait avancer chaque partie indépendamment : correction quand tout le monde
-- a répondu ou que le temps est écoulé, correction visible quelques secondes, question suivante, puis fin
-- de partie (qui alimente le championnat). Le prof garde le choix de l'activité, le lancement, la pause.
-- Le métronome est pg_cron (Database → Extensions → pg_cron). Sans lui, l'écran prof ouvert prend le relais
-- (host_tick) ; avec lui, plusieurs parties tournent en parallèle sans aucune intervention du prof.
alter table live_games add column if not exists auto boolean not null default false;
alter table live_games add column if not exists reveal_secs int not null default 5 check (reveal_secs between 2 and 60);
alter table live_games add column if not exists paused boolean not null default false;
alter table live_games add column if not exists phase_ends_at timestamptz;   -- fin de la phase en cours (question ou correction)
alter table live_games add column if not exists paused_left_ms int;          -- temps restant figé pendant la pause

-- Création de partie : même fonction qu'avant, avec le réglage de progression.
drop function if exists host_create_game(text, text, text, text, int);
create or replace function host_create_game(p_secret text, p_titre text, p_mode text, p_classe text, p_total int,
                                            p_auto boolean default false, p_reveal_secs int default 5)
returns live_games language plpgsql security definer set search_path = public as $$
declare v_pin text; g live_games;
begin
  perform _check_prof(p_secret);
  update live_games set status = 'finished' where status <> 'finished' and created_at < now() - interval '12 hours';
  loop
    v_pin := lpad((floor(random()*900000)+100000)::int::text, 6, '0');
    exit when not exists (select 1 from live_games where pin = v_pin and status <> 'finished');
  end loop;
  insert into live_games (pin, titre, mode, classe, total, auto, reveal_secs)
    values (v_pin, p_titre, p_mode, nullif(p_classe, ''), p_total, coalesce(p_auto, false),
            least(greatest(coalesce(p_reveal_secs, 5), 2), 60)) returning * into g;
  return g;
end $$;

-- Correction d'une question (partagée par le mode manuel et le mode auto : une seule logique de score).
create or replace function _reveal_game(p_game uuid, p_answer jsonb, p_time int) returns void
language plpgsql security definer set search_path = public as $$
declare v_q int; v_t numeric := greatest(p_time, 1) * 1000; v_type text := coalesce(p_answer->>'type', 'qcm');
begin
  select q_index into v_q from live_games where id = p_game;
  update live_answers a set correct = case
      when v_type = 'zone' then
        a.x is not null and a.y is not null
        and a.x between (p_answer->>'x')::numeric and (p_answer->>'x')::numeric + (p_answer->>'w')::numeric
        and a.y between (p_answer->>'y')::numeric and (p_answer->>'y')::numeric + (p_answer->>'h')::numeric
      when v_type = 'num' then
        a.value is not null
        and abs(a.value - (p_answer->>'value')::numeric) <= coalesce((p_answer->>'tol')::numeric, 0)
      else a.choice is not null and a.choice = (p_answer->>'correct')::int
    end
  where a.game_id = p_game and a.q_index = v_q;
  update live_answers set
    points = case when correct then round(1000 * (1 - (least(ms, v_t) / v_t) / 2))::int else 0 end
  where game_id = p_game and q_index = v_q;
  update live_games set status = 'reveal', reveal = p_answer,
         correct = case when v_type = 'qcm' then (p_answer->>'correct')::int end
   where id = p_game;
end $$;

create or replace function host_reveal(p_secret text, p_game uuid, p_answer jsonb, p_time int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  perform _reveal_game(p_game, p_answer, p_time);
end $$;

-- Tir à la corde : la corde est-elle au bout ? (même règle que l'écran : écart de bonnes réponses par élève)
create or replace function _tug_won(p_game uuid, p_total int) returns boolean
language sql stable security definer set search_path = public as $$
  with sz as (select count(*) filter (where team = 'A') as a, count(*) filter (where team = 'B') as b
              from live_players where game_id = p_game),
       per as (select a.q_index,
                      count(*) filter (where a.correct and p.team = 'A') as ca,
                      count(*) filter (where a.correct and p.team = 'B') as cb
               from live_answers a join live_players p on p.id = a.player_id
               where a.game_id = p_game and a.correct is not null and p.team is not null
               group by a.q_index)
  select abs(coalesce((select sum((case when sz.a > 0 then ca::numeric / sz.a else 0 end)
                                - (case when sz.b > 0 then cb::numeric / sz.b else 0 end)) from per, sz), 0))
         >= greatest(3, round(coalesce(nullif(p_total, 0), 10) * 0.4))
$$;

-- Fait avancer UNE partie auto si sa phase est terminée. Verrou par partie : appels concurrents sans risque.
create or replace function _tick_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g live_games; v_players int; v_answers int; v_spec jsonb; v_q jsonb; v_last boolean;
begin
  select * into g from live_games where id = p_game for update skip locked;
  if not found or not g.auto or g.paused or g.questions is null or g.status not in ('question', 'reveal') then return; end if;

  if g.status = 'question' then
    select count(*) into v_players from live_players where game_id = g.id;
    select count(*) into v_answers from live_answers where game_id = g.id and q_index = g.q_index;
    if now() >= coalesce(g.phase_ends_at, now()) or (v_players > 0 and v_answers >= v_players) then
      select specs -> g.q_index into v_spec from live_secrets where game_id = g.id;
      perform _reveal_game(g.id, coalesce(v_spec, jsonb_build_object('type', 'qcm', 'correct', -1)),
                           coalesce((g.questions -> g.q_index ->> 'time')::int, 30));
      update live_games set phase_ends_at = now() + make_interval(secs => g.reveal_secs) where id = g.id;
    end if;
  elsif now() >= coalesce(g.phase_ends_at, now()) then
    v_last := g.q_index + 1 >= jsonb_array_length(g.questions) or (g.mode = 'tug' and _tug_won(g.id, g.total));
    if v_last then
      update live_games set status = 'finished', phase_ends_at = null where id = g.id;   -- bilan + championnat
    else
      v_q := g.questions -> (g.q_index + 1);
      update live_games set status = 'question', q_index = g.q_index + 1, question = v_q, correct = null, reveal = null,
             q_started_at = now(), phase_ends_at = now() + make_interval(secs => coalesce((v_q->>'time')::int, 30))
       where id = g.id;
    end if;
  end if;
end $$;

-- Métronome (pg_cron, chaque seconde) : toutes les parties auto non en pause.
create or replace function live_tick() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from live_games where auto and not paused and status in ('question', 'reveal') loop
    begin perform _tick_game(r.id);
    exception when others then raise warning 'live_tick % : %', r.id, sqlerrm; end;
  end loop;
end $$;

-- Top départ d'une partie auto : le prof envoie les questions publiques et les bonnes réponses (gardées côté serveur).
create or replace function host_auto_start(p_secret text, p_game uuid, p_public jsonb, p_specs jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g live_games;
begin
  perform _check_prof(p_secret);
  select * into g from live_games where id = p_game for update;
  if not found then raise exception 'Partie introuvable'; end if;
  if not g.auto then raise exception 'Cette partie est en progression manuelle'; end if;
  if g.status <> 'lobby' then raise exception 'La partie a déjà commencé'; end if;
  if jsonb_typeof(p_public) <> 'array' or jsonb_typeof(p_specs) <> 'array'
     or jsonb_array_length(p_public) = 0 or jsonb_array_length(p_public) <> jsonb_array_length(p_specs) then
    raise exception 'Questions invalides';
  end if;
  insert into live_secrets (game_id, specs) values (p_game, p_specs)
    on conflict (game_id) do update set specs = excluded.specs;
  update live_games set questions = p_public, total = jsonb_array_length(p_public), status = 'question', q_index = 0,
         question = p_public -> 0, correct = null, reveal = null, paused = false, paused_left_ms = null,
         q_started_at = now(), phase_ends_at = now() + make_interval(secs => coalesce((p_public->0->>'time')::int, 30))
   where id = p_game;
end $$;

-- Pause / reprise : le temps restant est gelé puis repart là où il en était.
create or replace function host_pause(p_secret text, p_game uuid, p_paused boolean) returns void
language plpgsql security definer set search_path = public as $$
declare g live_games;
begin
  perform _check_prof(p_secret);
  select * into g from live_games where id = p_game for update;
  if not found or not g.auto or g.status not in ('question', 'reveal') then return; end if;
  if p_paused and not g.paused then
    update live_games set paused = true,
           paused_left_ms = greatest(0, (extract(epoch from (coalesce(phase_ends_at, now()) - now())) * 1000)::int)
     where id = p_game;
  elsif not p_paused and g.paused then
    update live_games set paused = false, phase_ends_at = now() + make_interval(secs => coalesce(paused_left_ms, 0) / 1000.0),
           paused_left_ms = null where id = p_game;
  end if;
end $$;

-- « Corriger maintenant » / « Question suivante » en mode auto : termine la phase en cours tout de suite.
create or replace function host_auto_skip(p_secret text, p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  update live_games set phase_ends_at = now()
   where id = p_game and auto and not paused and status in ('question', 'reveal');
  perform _tick_game(p_game);
end $$;

-- Relais de secours quand pg_cron n'est pas activé : l'écran prof ouvert fait avancer sa partie.
create or replace function host_tick(p_secret text, p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform _check_prof(p_secret); perform _tick_game(p_game); end $$;

-- Pendant la pause, les réponses ne sont plus acceptées.
create or replace function submit_answer(p_player uuid, p_q int, p_choice int, p_ms int,
                                         p_x numeric default null, p_y numeric default null, p_value numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare g live_games; v_game uuid;
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  select live_players.game_id into v_game from live_players where id = p_player and owner = auth.uid();
  select * into g from live_games where id = v_game;
  if not found or g.status <> 'question' or g.q_index <> p_q or g.paused then return; end if;  -- trop tard ou en pause : ignoré
  insert into live_answers (game_id, player_id, q_index, choice, ms, x, y, value)
    values (g.id, p_player, p_q, p_choice, greatest(p_ms, 0),
            least(greatest(p_x, 0), 1), least(greatest(p_y, 0), 1), p_value)
    on conflict (player_id, q_index) do nothing;
end $$;

revoke execute on function _reveal_game(uuid, jsonb, int), _tug_won(uuid, int), _tick_game(uuid), live_tick()
  from public, anon, authenticated;

-- Planification : chaque seconde, si l'extension pg_cron est activée.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('prolycee_live_tick', '1 seconds', 'select public.live_tick()');
  else
    raise notice 'pg_cron n''est pas activé : active-le (Database → Extensions) pour que les parties auto avancent sans le prof.';
  end if;
end $$;

-- ── 7 ter. Cloisonnement par classe (vérifié par la base, pas par l'écran) ──────────────────────────
-- La classe d'un élève vient UNIQUEMENT de la liste de classe du prof (code personnel). Choisir une classe
-- dans un formulaire ne donne aucun accès. Sans code personnel : seulement les activités ouvertes à tous.
-- Un élève ne lit que : les parties qu'il a rejointes (participants + scores de CETTE partie), ses propres
-- réponses, le classement de SA classe, la progression de SA classe. Le prof garde tout.

create or replace function my_roster_id() returns uuid
language sql stable security definer set search_path = public as $$
  select g.roster_id from access_grants g where g.user_id = auth.uid() and my_role() = 'eleve'
$$;
create or replace function my_classe() returns text
language sql stable security definer set search_path = public as $$
  select r.classe from roster r where r.id = my_roster_id()
$$;
-- Cet appelant joue-t-il dans cette partie ?
create or replace function _joined(p_game uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from live_players lp where lp.game_id = p_game
                 and (lp.owner = auth.uid() or (lp.roster_id is not null and lp.roster_id = my_roster_id())))
$$;
revoke execute on function _joined(uuid) from public, anon;

drop policy if exists lecture_games   on live_games;
drop policy if exists lecture_players on live_players;
drop policy if exists lecture_answers on live_answers;
create policy lecture_games   on live_games   for select to authenticated using (is_prof() or (is_member() and _joined(id)));
create policy lecture_players on live_players for select to authenticated using (is_prof() or (is_member() and _joined(game_id)));
create policy lecture_answers on live_answers for select to authenticated using (
  is_prof() or (is_member() and exists (select 1 from live_players lp where lp.id = live_answers.player_id
                and (lp.owner = auth.uid() or (lp.roster_id is not null and lp.roster_id = my_roster_id())))));

-- Participants et scores de la partie rejointe seulement.
create or replace view live_totals as
  select p.game_id, p.id as player_id, p.nom, p.roster_id,
         coalesce(sum(a.points), 0)::int as total,
         count(*) filter (where a.correct)::int as bonnes
  from live_players p left join live_answers a on a.player_id = p.id
  where is_prof() or (is_member() and _joined(p.game_id))
  group by p.game_id, p.id, p.nom, p.roster_id;

-- Détail par partie : le prof voit tout, un élève ne voit que SES lignes.
create or replace view championnat as
  select lp.roster_id, lp.nom, r.classe, g.id as game_id, g.titre, g.created_at, coalesce(sum(a.points), 0)::int as pts
  from live_players lp
  join live_games g on g.id = lp.game_id and g.mode = 'competition' and g.status = 'finished'
  join roster r on r.id = lp.roster_id
  left join live_answers a on a.player_id = lp.id
  where is_prof() or (is_member() and lp.roster_id = my_roster_id())     -- un élève : seulement SES lignes, quel que soit l'appareil
  group by lp.roster_id, lp.nom, r.classe, g.id, g.titre, g.created_at;

-- Classement de la classe : prénoms et points cumulés (jamais le détail des réponses ni les autres classes).
create or replace function classement_classe(p_classe text default null)
returns table (nom text, classe text, total int, parties int)
language plpgsql stable security definer set search_path = public as $$
declare v_c text;
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  v_c := case when is_prof() then nullif(p_classe, '') else my_classe() end;
  if not is_prof() and v_c is null then return; end if;          -- sans code personnel : pas de classement
  return query
    select r.nom, r.classe, coalesce(sum(a.points), 0)::int, count(distinct g.id)::int
    from roster r
    join live_players lp on lp.roster_id = r.id
    join live_games g on g.id = lp.game_id and g.mode = 'competition' and g.status = 'finished'
    left join live_answers a on a.player_id = lp.id
    where v_c is null or r.classe = v_c
    group by r.id, r.nom, r.classe
    order by 3 desc, 1;
end $$;

-- Corde du tir à la corde : équipes et bonnes réponses de la partie rejointe (sans les choix des autres).
create or replace function tug_state(p_game uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_prof() or (is_member() and _joined(p_game))) then return null; end if;
  return jsonb_build_object(
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'team', team)) from live_players where game_id = p_game), '[]'),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('player_id', player_id, 'q_index', q_index, 'correct', correct))
                         from live_answers where game_id = p_game), '[]'));
end $$;

-- Lien élève : que sait-on de cette session ? Jamais d'information sur une autre classe.
create or replace function game_by_pin(p_pin text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g live_games; v_c text := my_classe();
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  select * into g from live_games where pin = trim(p_pin) order by (status <> 'finished') desc, created_at desc limit 1;
  if not found then return jsonb_build_object('kind', 'notfound'); end if;
  if is_prof() or g.classe is null or g.classe = v_c then
    return jsonb_build_object('kind', case when g.status = 'finished' then 'finished' else 'open' end,
                              'titre', g.titre, 'mode', g.mode);
  end if;
  if v_c is null and g.status <> 'finished' then          -- pas encore identifié : on ne dit rien de la partie
    return jsonb_build_object('kind', 'open', 'restricted', true);
  end if;
  return jsonb_build_object('kind', 'notfound');           -- autre classe (ou partie finie d'une classe inconnue)
end $$;

-- Un seul compteur pour tous les chemins de vérification du code personnel.
-- Retour normal sur code inconnu : une exception annulerait le compteur d'échec.
create or replace function _personal_code(p_code text) returns roster
language plpgsql security definer set search_path = public as $$
declare r roster; v_who text := 'perso:uid:' || auth.uid()::text;
begin
  -- Le professeur connaît déjà la liste et ses codes ; il peut tester une partie.
  if is_prof() then
    select * into r from roster where code = upper(trim(coalesce(p_code, '')));
    return r;
  end if;
  if my_role() is distinct from 'eleve' then raise exception 'Accès refusé'; end if;
  -- auth.uid() est établi par Supabase : aucune valeur d'en-tête fournie par le client.
  -- Un plafond serveur global freine aussi le renouvellement des sessions anonymes.
  perform pg_advisory_xact_lock(hashtextextended('perso:global', 0));
  if (select count(*) from access_attempts where who = v_who and at > now() - interval '10 minutes') >= 8 then
    raise exception 'Trop d''essais, réessaie dans quelques minutes';
  end if;
  if (select count(*) from access_attempts where who = 'perso:global' and at > now() - interval '1 minute') >= 600 then
    raise exception 'Trop de tentatives sur le service, réessaie dans une minute';
  end if;
  select * into r from roster where code = upper(trim(coalesce(p_code, '')));
  if not found then insert into access_attempts (who) values (v_who), ('perso:global'); end if;
  return r;
end $$;
revoke all on function _personal_code(text) from public, anon, authenticated;

-- Rejoindre : la classe de la partie est vérifiée avec la liste de classe, jamais avec un choix libre.
create or replace function join_game(p_pin text, p_code text, p_nom text)
returns table (player_id uuid, game_id uuid, nom text, mode text)
language plpgsql security definer set search_path = public as $$
declare g live_games; r roster; p live_players; v_nom text; v_n int := 1; v_code text := nullif(trim(coalesce(p_code, '')), '');
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  select * into g from live_games where pin = trim(p_pin) and status <> 'finished';
  if not found then raise exception 'Code de partie introuvable'; end if;

  if v_code is not null then
    r := _personal_code(v_code);
    if r.id is null then return; end if;
  elsif my_roster_id() is not null then
    select * into r from roster where id = my_roster_id();          -- déjà identifié par son code personnel
  end if;

  if r.id is not null then
    if g.classe is not null and r.classe <> g.classe then raise exception 'Code de partie introuvable'; end if;
    select * into p from live_players where live_players.game_id = g.id and roster_id = r.id;
    if not found then
      insert into live_players (game_id, roster_id, nom, owner) values (g.id, r.id, r.nom, auth.uid()) returning * into p;
    else
      update live_players set owner = auth.uid() where id = p.id;
    end if;
  else
    if g.classe is not null then raise exception 'Partie réservée à une classe : entre ton code personnel'; end if;
    if g.mode = 'competition' then raise exception 'Code personnel obligatoire pour une compétition'; end if;
    v_nom := left(trim(coalesce(p_nom, '')), 20);
    if v_nom = '' then raise exception 'Choisis un pseudo'; end if;
    while exists (select 1 from live_players lp where lp.game_id = g.id and lp.nom = v_nom) loop
      v_n := v_n + 1; v_nom := left(trim(p_nom), 17) || v_n;
    end loop;
    insert into live_players (game_id, nom, owner) values (g.id, v_nom, auth.uid()) returning * into p;
  end if;
  return query select p.id, g.id, p.nom, g.mode;
end $$;

-- Identité : le code personnel donne la classe. Sans code, seulement un prénom : AUCUNE classe (choisie ou non).
create or replace function set_identity(p_perso text, p_nom text, p_classe text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r roster; v_who text := 'perso:' || _who(); v_code text := upper(trim(coalesce(p_perso, '')));
begin
  if my_role() is distinct from 'eleve' then raise exception 'Accès refusé'; end if;
  if v_code <> '' then
    r := _personal_code(v_code);
    if r.id is null then
      return jsonb_build_object('ok', false, 'error', 'Code personnel inconnu');
    end if;
    update access_grants set roster_id = r.id, guest_nom = null, guest_classe = null where user_id = auth.uid();
  else
    if length(trim(coalesce(p_nom, ''))) = 0 then
      return jsonb_build_object('ok', false, 'error', 'Indique ton prénom');
    end if;
    update access_grants set roster_id = null, guest_nom = left(trim(p_nom), 20), guest_classe = null where user_id = auth.uid();
  end if;
  return jsonb_build_object('ok', true) || my_access();
end $$;

create or replace function my_access() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_role text := my_role(); g access_grants; r roster;
begin
  if v_role is null then return null; end if;
  update access_grants set last_seen = now() where user_id = auth.uid();
  if v_role = 'prof' then return jsonb_build_object('role', 'prof'); end if;
  select * into g from access_grants where user_id = auth.uid();
  select * into r from roster where id = g.roster_id;
  return jsonb_build_object('role', 'eleve',
    'identified', (r.id is not null or g.guest_nom is not null),
    'roster', (r.id is not null),
    'nom', coalesce(r.nom, g.guest_nom),
    'classe', r.classe,                                   -- jamais déduite d'un choix libre
    'xp', coalesce(r.xp, 0));
end $$;

-- ── Progressions annuelles en base (une par classe) ──────────────────────────────────────────────
create table if not exists progressions (
  classe text primary key check (classe in ('seconde','premiere','terminale')),
  sequences jsonb not null check (jsonb_typeof(sequences) = 'array'),
  updated_at timestamptz not null default now()
);
alter table progressions enable row level security;      -- aucune policy : seulement via les fonctions ci-dessous
revoke all on progressions from anon, authenticated;
-- Contenus existants (reprise des progressions du site) : n'écrase jamais ce que le prof a modifié.
insert into progressions (classe, sequences) values
  ('seconde',   '[{"num":"01","title":"Progression à venir","periode":"Année scolaire","semaines":"À définir","resources":[{"icon":"📋","name":"Contenu à importer depuis le fichier Excel de progression","s":"soon"}]}]'),
  ('premiere',  '[{"num":"01","title":"Progression à venir","periode":"Année scolaire","semaines":"À définir","resources":[{"icon":"📋","name":"Contenu à importer depuis le fichier Excel de progression","s":"soon"}]}]'),
  ('terminale', '[{"num":"01","title":"Progression à venir","periode":"Année scolaire","semaines":"À définir","resources":[{"icon":"📋","name":"Contenu à importer depuis le fichier Excel de progression","s":"soon"}]}]')
  on conflict (classe) do nothing;

-- Élève : sa classe uniquement (le paramètre est ignoré). Prof : la classe demandée.
create or replace function get_progression(p_classe text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_c text;
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  v_c := case when is_prof() then p_classe else my_classe() end;
  if v_c is null then return '[]'::jsonb; end if;
  return coalesce((select sequences from progressions where classe = v_c), '[]'::jsonb);
end $$;

create or replace function host_progression_all(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  return coalesce((select jsonb_object_agg(classe, sequences) from progressions), '{}'::jsonb);
end $$;

create or replace function host_progression_save(p_secret text, p_classe text, p_sequences jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  if p_classe not in ('seconde', 'premiere', 'terminale') then raise exception 'Classe inconnue'; end if;
  if jsonb_typeof(p_sequences) <> 'array' or pg_column_size(p_sequences) > 200000 then raise exception 'Progression invalide'; end if;
  insert into progressions (classe, sequences) values (p_classe, p_sequences)
    on conflict (classe) do update set sequences = excluded.sequences, updated_at = now();
end $$;

-- ── 7 quater. Quiz archivables, suivi par tentative, résultats personnels ───
-- Archiver = masquer sans rien supprimer (réversible). Les parties passées gardent leur titre.
alter table quizzes add column if not exists archived_at timestamptz;

create or replace function host_quiz_archive(p_secret text, p_id uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  update quizzes set archived_at = case when p_archived then now() else null end where id = p_id;
end $$;

-- Une ligne par élève et par partie : activité, date, classe, bonnes réponses, score, complétude.
create or replace function _attempts(p_roster uuid, p_classe text)
returns table (game_id uuid, titre text, mode text, kind text, created_at timestamptz, statut text,
               roster_id uuid, nom text, classe text, repondues int, total int, bonnes int, points int, terminee boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.titre, g.mode, case when g.mode = 'tug' then 'tir' else 'qcm' end, g.created_at, g.status, lp.roster_id, lp.nom,
         coalesce(r.classe, g.classe),
         count(a.id)::int, g.total, (count(*) filter (where a.correct))::int, coalesce(sum(a.points), 0)::int,
         (g.status = 'finished' and (g.mode = 'tug' or count(a.id) >= g.total))
  from live_players lp
  join live_games g on g.id = lp.game_id
  left join roster r on r.id = lp.roster_id
  left join live_answers a on a.player_id = lp.id
  where (p_roster is null or lp.roster_id = p_roster)
    and (p_classe is null or coalesce(r.classe, g.classe) = p_classe)
  group by g.id, g.titre, g.mode, g.created_at, g.status, g.total, g.classe, lp.id, lp.roster_id, lp.nom, r.classe
$$;
revoke all on function _attempts(uuid, text) from public, anon, authenticated;

create or replace function host_attempts(p_secret text, p_classe text default null)
returns table (game_id uuid, titre text, mode text, kind text, created_at timestamptz, statut text,
               roster_id uuid, nom text, classe text, repondues int, total int, bonnes int, points int, terminee boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _check_prof(p_secret);
  return query select * from _attempts(null, nullif(p_classe, '')) order by 5 desc, 8;
end $$;

-- Un élève ne voit que SES tentatives, retrouvées par son code personnel (pas par l'appareil).
create or replace function mes_resultats()
returns table (game_id uuid, titre text, mode text, kind text, created_at timestamptz, statut text,
               roster_id uuid, nom text, classe text, repondues int, total int, bonnes int, points int, terminee boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_r uuid := my_roster_id();
begin
  if not is_member() then raise exception 'Accès refusé'; end if;
  if v_r is null then return; end if;
  return query select * from _attempts(v_r, null) order by 5 desc;
end $$;
grant execute on function host_attempts(text, text), mes_resultats() to authenticated;

-- ── 8. Fin des comptes par e-mail : l'ancienne table « profiles » n'est plus accessible depuis le site ──
-- (tes données restent dans la base ; la progression vit maintenant dans la liste de classe, par code personnel)
do $$ declare pol record; begin
  if to_regclass('public.profiles') is not null then
    execute 'alter table public.profiles enable row level security';
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'profiles' loop
      execute format('drop policy %I on public.profiles', pol.policyname);
    end loop;
    execute 'revoke all on public.profiles from anon, authenticated';
  end if;
end $$;
revoke all on live_secrets from anon, authenticated;


-- ── XP vérifiés : une attribution par élève et partie, après correction serveur ──
-- Pas de recalcul des anciennes parties pendant la migration : les XP existants restent inchangés.
create table if not exists live_xp_awards (
  game_id uuid not null references live_games(id) on delete cascade,
  roster_id uuid not null references roster(id) on delete cascade,
  amount int not null check (amount >= 0),
  created_at timestamptz not null default now(),
  primary key (game_id, roster_id)
);
alter table live_xp_awards enable row level security;
revoke all on live_xp_awards from public, anon, authenticated;

create or replace function _award_finished_game() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record; a record; v_gain int; v_streak int; v_previous int;
        v_answered int; v_balance numeric; v_inserted int;
begin
  -- Les droits d'écriture sur live_games sont déjà réservés aux RPC professeur.
  -- Verrou + registre unique protègent aussi un second passage en état finished.
  if new.status <> 'finished' or old.status = 'finished' then return new; end if;
  if new.mode = 'tug' then
    select coalesce(sum(case when team = 'A' then n_correct::numeric / nullif(n_players, 0)
                             when team = 'B' then -n_correct::numeric / nullif(n_players, 0)
                             else 0 end), 0) into v_balance
    from (select lp.team, count(distinct lp.id) as n_players,
                 count(la.id) filter (where la.correct) as n_correct
          from live_players lp left join live_answers la on la.player_id = lp.id and la.game_id = new.id
            and la.q_index >= 0 and la.q_index < new.total
          where lp.game_id = new.id group by lp.team) teams;
  end if;
  for p in select id, roster_id, team from live_players
           where game_id = new.id and roster_id is not null order by roster_id loop
    v_gain := 0; v_streak := 0; v_previous := -1; v_answered := 0;
    for a in select q_index, correct from live_answers
             where game_id = new.id and player_id = p.id and correct is not null
               and q_index >= 0 and q_index < new.total order by q_index loop
      v_answered := v_answered + 1;
      if a.correct then
        v_gain := v_gain + case when new.mode = 'tug' then 150 else 100 end;
        v_streak := case when a.q_index = v_previous + 1 then v_streak + 1 else 1 end;
        if new.mode <> 'tug' then
          if v_streak = 3 then v_gain := v_gain + 50; end if;
          if v_streak = 5 then v_gain := v_gain + 150; end if;
        end if;
      else v_streak := 0;
      end if;
      v_previous := a.q_index;
    end loop;
    -- Bonus de fin QCM : toutes les questions de la partie ont une réponse corrigée.
    if new.mode <> 'tug' and new.total > 0 and v_answered = new.total then v_gain := v_gain + 300; end if;
    if new.mode = 'tug' and v_answered > 0
       and ((p.team = 'A' and v_balance > 0) or (p.team = 'B' and v_balance < 0)) then
      v_gain := v_gain + 200;
    end if;
    insert into live_xp_awards(game_id, roster_id, amount) values (new.id, p.roster_id, v_gain)
      on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 1 then
      update roster set xp = least(xp + v_gain, 1000000) where id = p.roster_id;
    end if;
  end loop;
  return new;
end $$;
revoke all on function _award_finished_game() from public, anon, authenticated;
drop trigger if exists award_finished_game on live_games;
create trigger award_finished_game after update of status on live_games
  for each row when (new.status = 'finished' and old.status is distinct from new.status)
  execute function _award_finished_game();

commit;
