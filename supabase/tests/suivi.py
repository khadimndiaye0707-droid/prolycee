# Suivi par tentative, résultats personnels et archivage des quiz (SQL réel, Postgres local).
import subprocess
import os
PSQL=[os.environ.get("PROLYCEE_PSQL", "psql"), "-q", "-At",
      "-h", os.environ.get("PROLYCEE_PGHOST", "/tmp/pgtest"),
      "-p", os.environ.get("PROLYCEE_PGPORT", "54329"), "-U", "postgres", "-d", "t"]
def run(sql, role=None, uid=None):
    pre=""
    if role: pre+=f"set role {role};"
    if uid: pre+=f"set request.jwt.claim.sub='{uid}';"
    r=subprocess.run(PSQL+["-c",pre+sql],capture_output=True,text=True); return (r.stdout+r.stderr).strip()
fails=0
def check(name, got, cond):
    global fails
    ok = cond(got) if callable(cond) else (cond in got)
    print(("OK   " if ok else "FAIL ")+name+("" if ok else f"\n     -> {got!r}"))
    if not ok: fails+=1
adm=lambda s: run(s)
P="00000000-0000-0000-0000-0000000000a1"; A="00000000-0000-0000-0000-00000000000a"; B="00000000-0000-0000-0000-00000000000b"; G="00000000-0000-0000-0000-00000000000c"
PROF="Prof-Secret-2026!"; ELEVE="Classe-2026"
adm("truncate access_grants, access_attempts, live_answers, live_players, live_games, live_secrets, quizzes, roster cascade;")
adm(f"update app_config set value='{PROF}' where key='prof_secret'; insert into app_config(key,value) values ('student_code','{ELEVE}') on conflict (key) do update set value=excluded.value;")
for u,role,code in ((P,'prof',PROF),(A,'eleve',ELEVE),(B,'eleve',ELEVE),(G,'eleve',ELEVE)): run(f"select redeem_code('{code}','{role}')",'authenticated',u)
adm("insert into roster(classe,nom,code) values ('terminale','Awa T.','AAAA'),('premiere','Kader P.','BBBB');")
run("select set_identity('AAAA','','')",'authenticated',A); run("select set_identity('BBBB','','')",'authenticated',B)
# deux parties terminées (une par classe) avec une tentative chacune, ajoutées directement (test des lectures)
adm("""
insert into live_games(id,pin,titre,mode,classe,status,total) values
 ('11111111-1111-1111-1111-111111111111','111111','QCM terminale','competition','terminale','finished',2),
 ('22222222-2222-2222-2222-222222222222','222222','QCM 1ère','competition','premiere','finished',2),
 ('33333333-3333-3333-3333-333333333333','333333','QCM incomplet','competition','terminale','finished',3);
insert into live_players(id,game_id,roster_id,nom)
 select '"""+"aaaaaaaa-0000-0000-0000-000000000001"+"""', '11111111-1111-1111-1111-111111111111', id, nom from roster where code='AAAA';
insert into live_players(id,game_id,roster_id,nom)
 select 'bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', id, nom from roster where code='BBBB';
insert into live_players(id,game_id,roster_id,nom)
 select 'aaaaaaaa-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', id, nom from roster where code='AAAA';
insert into live_answers(game_id,player_id,q_index,choice,ms,correct,points) values
 ('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001',0,1,1000,true,900),
 ('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-000000000001',1,0,1000,false,0),
 ('22222222-2222-2222-2222-222222222222','bbbbbbbb-0000-0000-0000-000000000001',0,1,1000,true,800),
 ('22222222-2222-2222-2222-222222222222','bbbbbbbb-0000-0000-0000-000000000001',1,1,1000,true,700),
 ('33333333-3333-3333-3333-333333333333','aaaaaaaa-0000-0000-0000-000000000002',0,1,1000,true,500);
""")
print("== 1. Suivi professeur")
r=run(f"select count(*) from host_attempts('{PROF}')",'authenticated',P)
check("le prof voit les 3 tentatives", r, "3")
check("le prof filtre par classe", run(f"select count(*) from host_attempts('{PROF}','premiere')",'authenticated',P), "1")
check("tentative incomplète signalée", run(f"select terminee from host_attempts('{PROF}') where titre='QCM incomplet'",'authenticated',P), "f")
check("tentative complète + bonnes réponses + score", run(f"select terminee::text||bonnes::text||points::text from host_attempts('{PROF}') where titre='QCM terminale'",'authenticated',P), "true1900")
check("mauvais code prof refusé", run("select count(*) from host_attempts('faux')",'authenticated',P), lambda t:"refus" in t.lower() or "ERROR" in t)
check("un élève ne peut pas appeler host_attempts", run(f"select count(*) from host_attempts('{PROF}')",'authenticated',A), lambda t:"ERROR" in t or "refus" in t.lower())
print("== 2. Résultats personnels")
ra=run("select titre||'/'||points from mes_resultats() order by titre",'authenticated',A)
check("Awa voit ses 2 tentatives", ra, lambda t: "QCM terminale/900" in t and "QCM incomplet/500" in t)
check("Awa ne voit rien de la 1ère", ra, lambda t: "1ère" not in t)
rb=run("select titre from mes_resultats()",'authenticated',B)
check("Kader ne voit que sa tentative", rb, lambda t: t=="QCM 1ère")
check("invité sans code : aucun résultat", run("select count(*) from mes_resultats()",'authenticated',G), "0")
check("_attempts non appelable par un élève", run("select count(*) from _attempts(null,null)",'authenticated',A), lambda t:"ERROR" in t or "permission" in t.lower())
print("== 3. Archivage réversible des quiz")
adm("insert into quizzes(id,titre,classe,questions) values ('99999999-9999-9999-9999-999999999991','Doublon','terminale','[{\"q\":\"x\"}]'),('99999999-9999-9999-9999-999999999992','Doublon','terminale','[{\"q\":\"x\"}]');")
run(f"select host_quiz_archive('{PROF}','99999999-9999-9999-9999-999999999992',true)",'authenticated',P)
check("archivé : toujours en base (rien supprimé)", adm("select count(*) from quizzes"), "2")
check("archivé : archived_at renseigné", adm("select (archived_at is not null) from quizzes where id='99999999-9999-9999-9999-999999999992'"), "t")
run(f"select host_quiz_archive('{PROF}','99999999-9999-9999-9999-999999999992',false)",'authenticated',P)
check("désarchivé : archived_at vide", adm("select (archived_at is null) from quizzes where id='99999999-9999-9999-9999-999999999992'"), "t")
check("un élève ne peut pas archiver", run(f"select host_quiz_archive('{PROF}','99999999-9999-9999-9999-999999999991',true)",'authenticated',A), lambda t:"ERROR" in t or "refus" in t.lower())
check("un élève ne lit pas les quiz", run("select count(*) from quizzes",'authenticated',A), lambda t:"0"==t or "ERROR" in t or "permission" in t.lower())
print("\nECHECS:",fails)
raise SystemExit(1 if fails else 0)

