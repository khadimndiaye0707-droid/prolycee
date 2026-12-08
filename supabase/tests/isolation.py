# Cloisonnement par classe : deux élèves de classes différentes, un élève sans code, le prof (SQL réel, Postgres local).
import subprocess, json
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
adm("update progressions set sequences='[{\"num\":\"01\",\"title\":\"Progression à venir\",\"resources\":[]}]'")
adm(f"update app_config set value='{PROF}' where key='prof_secret'; insert into app_config(key,value) values ('student_code','{ELEVE}') on conflict (key) do update set value=excluded.value;")
for u,role,code in ((P,'prof',PROF),(A,'eleve',ELEVE),(B,'eleve',ELEVE),(G,'eleve',ELEVE)): run(f"select redeem_code('{code}','{role}')",'authenticated',u)
adm("insert into roster(classe,nom,code) values ('terminale','Awa T.','AAAA'),('terminale','Moussa T.','AAAB'),('premiere','Kader P.','BBBB');")
# A = Awa (terminale), B = Kader (1ère), G = invité sans code
print("== 1. Identité : la classe vient de la liste du prof")
check("A identifié → terminale", run("select set_identity('AAAA','','')",'authenticated',A), '"classe": "terminale"')
check("B identifié → 1ère", run("select set_identity('BBBB','','')",'authenticated',B), '"classe": "premiere"')
r=run("select set_identity('','Invité','premiere')",'authenticated',G)
check("invité : choisir « premiere » ne donne AUCUNE classe", r, lambda t: '"classe": null' in t and "premiere" not in t.replace('"classe": null',''))
check("my_access invité sans classe", run("select my_access()",'authenticated',G), '"classe": null')

def new_game(classe, mode="revision"):
    return run(f"select (host_create_game('{PROF}','Jeu {classe or 'ouvert'}','{mode}','{classe}',2)).id",'authenticated',P).splitlines()[-1]
def pin(g): return run(f"select pin from live_games where id='{g}'")
gT=new_game('terminale'); gP=new_game('premiere'); gO=new_game('')
print("== 2. Parties : accès à sa classe seulement")
check("A rejoint la partie terminale (code déjà connu, sans retaper)", run(f"select player_id from join_game('{pin(gT)}','','')",'authenticated',A), lambda t: len(t.splitlines()[-1])==36)
check("A ne peut PAS rejoindre la partie 1ère (avec son code)", run(f"select * from join_game('{pin(gP)}','AAAA','')",'authenticated',A), "introuvable")
check("A ne peut pas rejoindre la partie 1ère en changeant de pseudo", run(f"select * from join_game('{pin(gP)}','','Pirate')",'authenticated',A), lambda t: "introuvable" in t or "réservée" in t or len(t.splitlines()[-1])!=36 or "ERROR" in t)
check("l'invité ne peut pas rejoindre une partie de classe (pseudo)", run(f"select * from join_game('{pin(gT)}','','Intrus')",'authenticated',G), "réservée à une classe")
check("l'invité rejoint la partie ouverte à tous", run(f"select player_id from join_game('{pin(gO)}','','Intrus')",'authenticated',G), lambda t: len(t.splitlines()[-1])==36)
check("B (1ère) ne peut pas rejoindre la partie terminale avec le code d'un autre... code inconnu pour sa classe", run(f"select * from join_game('{pin(gT)}','BBBB','')",'authenticated',B), "introuvable")
print("== 3. Lecture : seulement ce qu'on a rejoint")
check("A ne voit que sa partie", run("select count(*)||':'||min(titre) from live_games",'authenticated',A), "1:Jeu terminale")
check("B ne voit aucune partie (n'a rien rejoint)", run("select count(*) from live_games",'authenticated',B), "0")
check("l'invité ne voit que la partie ouverte", run("select string_agg(titre,',') from live_games",'authenticated',G), "Jeu ouvert")
pa=run(f"select id from live_players where game_id='{gT}'")
run(f"select host_auto_start('{PROF}','{gT}','[{{\"type\":\"qcm\",\"q\":\"x\",\"answers\":[\"a\",\"b\"],\"time\":9}}]','[{{\"type\":\"qcm\",\"correct\":1}}]')",'authenticated',P) if False else None
adm(f"update live_games set status='question', q_index=0 where id='{gT}'")
run(f"select submit_answer('{pa}',0,1,1000)",'authenticated',A)
check("B ne lit aucun joueur de la classe terminale", run("select count(*) from live_players",'authenticated',B), "0")
check("B ne lit aucune réponse", run("select count(*) from live_answers",'authenticated',B), "0")
check("B ne lit pas les scores d'une partie non rejointe", run(f"select count(*) from live_totals where game_id='{gT}'",'authenticated',B), "0")
check("A lit ses propres réponses", run("select count(*) from live_answers",'authenticated',A), "1")
check("A lit les participants de SA partie (nom+score)", run(f"select string_agg(nom,',') from live_totals where game_id='{gT}'",'authenticated',A), "Awa T.")
check("tug_state refusé hors partie rejointe", run(f"select tug_state('{gT}')",'authenticated',B), lambda t: t.strip()=="")
check("tug_state ok pour un participant", run(f"select tug_state('{gT}')",'authenticated',A), '"players"')
check("le prof voit toutes les parties", run("select count(*) from live_games",'authenticated',P), "3")
print("== 4. Lien direct (game_by_pin)")
check("A : sa partie visible", run(f"select game_by_pin('{pin(gT)}')",'authenticated',A), '"titre": "Jeu terminale"')
check("A : partie 1ère → introuvable, sans titre", run(f"select game_by_pin('{pin(gP)}')",'authenticated',A), lambda t: '"notfound"' in t and "Jeu premiere" not in t)
check("invité non identifié : partie de classe → restreinte, sans titre", run(f"select game_by_pin('{pin(gT)}')",'authenticated',G), lambda t: '"restricted": true' in t and "Jeu terminale" not in t)
check("code inexistant → introuvable", run("select game_by_pin('999999')",'authenticated',A), '"notfound"')
print("== 5. Championnat : sa classe seulement, détail personnel")
for g,u,code in ((gT,A,'AAAA'),):
    pass
adm(f"insert into live_games(pin,titre,mode,classe,status,total) values ('700001','Compét T','competition','terminale','finished',1),('700002','Compét P','competition','premiere','finished',1);")
for pinv,cl in (('700001','terminale'),('700002','premiere')):
    gid=run(f"select id from live_games where pin='{pinv}'")
    for nom in (('Awa T.','Moussa T.') if cl=='terminale' else ('Kader P.',)):
        rid=run(f"select id from roster where nom='{nom}'")
        adm(f"insert into live_players(game_id,roster_id,nom) values ('{gid}','{rid}','{nom}');")
        pid=run(f"select id from live_players where game_id='{gid}' and nom='{nom}'")
        adm(f"insert into live_answers(game_id,player_id,q_index,choice,ms,correct,points) values ('{gid}','{pid}',0,1,500,true,{900 if nom=='Awa T.' else 700 if nom=='Moussa T.' else 800});")
check("A : classement de sa classe avec prénoms et points", run("select string_agg(nom||'='||total,',' order by total desc) from classement_classe()",'authenticated',A), "Awa T.=900,Moussa T.=700")
check("A : aucun élève d'une autre classe", run("select count(*) from classement_classe() where nom='Kader P.'",'authenticated',A), "0")
check("B : voit seulement la 1ère", run("select string_agg(nom,',') from classement_classe()",'authenticated',B), "Kader P.")
check("invité : pas de classement", run("select count(*) from classement_classe()",'authenticated',G), "0")
check("A : détail par partie = seulement le sien", run("select string_agg(nom,',') from championnat",'authenticated',A), lambda t: t.strip()=="Awa T.")
check("B ne voit pas le détail des terminales", run("select count(*) from championnat where nom like '%T.'",'authenticated',B), "0")
check("prof : classement de toutes les classes", run("select count(*) from classement_classe()",'authenticated',P), "3")
print("== 6. Progressions")
check("A : progression de SA classe", run("select get_progression()",'authenticated',A), "Progression à venir")
run(f"select host_progression_save('{PROF}','terminale','[{{\"num\":\"01\",\"title\":\"Etude A\",\"periode\":\"S1\",\"semaines\":\"1-6\",\"resources\":[]}}]')",'authenticated',P)
check("prof modifie la progression terminale", run("select get_progression('terminale')",'authenticated',P), "Etude A")
check("A (terminale) voit la modification", run("select get_progression()",'authenticated',A), "Etude A")
check("B (1ère) ne voit pas la terminale, même en la demandant", run("select get_progression('terminale')",'authenticated',B), lambda t: "Etude A" not in t)
check("invité : aucune progression", run("select get_progression('terminale')",'authenticated',G), lambda t: t.strip()=="[]")
check("élève : table progressions illisible", run("select * from progressions",'authenticated',A), "permission denied")
check("élève : modification refusée", run(f"select host_progression_save('{PROF}','terminale','[]')",'authenticated',A), "Accès refusé")
check("modification refusée avec un mauvais format", run(f"select host_progression_save('{PROF}','terminale','{{}}')",'authenticated',P), "invalide")
check("prof : toutes les classes", run(f"select count(*) from jsonb_object_keys(host_progression_all('{PROF}'))",'authenticated',P), "3")
adm("select 1") ; 
print("== 7. Relance du schéma : contenus conservés")
import os
subprocess.run(PSQL+["-v","ON_ERROR_STOP=1","-f","../live_schema.sql"],capture_output=True)
check("progression modifiée conservée après relance du script", run("select get_progression('terminale')",'authenticated',P), "Etude A")
check("élèves conservés après relance", run("select count(*) from roster"), "3")
print("\nÉCHECS:",fails)

