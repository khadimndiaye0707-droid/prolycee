# Test de la progression automatique (SQL réel sur Postgres local, voir securite.py pour la mise en place).
import subprocess, json
import os
PSQL=[os.environ.get("PROLYCEE_PSQL", "psql"), "-q", "-At",
      "-h", os.environ.get("PROLYCEE_PGHOST", "/tmp/pgtest"),
      "-p", os.environ.get("PROLYCEE_PGPORT", "54329"), "-U", "postgres", "-d", "t"]
def run(sql, role=None, uid=None):
    pre=""
    if role: pre+=f"set role {role};"
    if uid: pre+=f"set request.jwt.claim.sub='{uid}';"
    r=subprocess.run(PSQL+["-c",pre+sql],capture_output=True,text=True)
    return (r.stdout+r.stderr).strip()
fails=0
def check(name, got, cond):
    global fails
    ok = cond(got) if callable(cond) else (cond in got)
    print(("OK   " if ok else "FAIL ")+name+("" if ok else f"\n     -> {got!r}"))
    if not ok: fails+=1
adm=lambda s: run(s)
P="00000000-0000-0000-0000-0000000000a1"; B="00000000-0000-0000-0000-00000000000b"; C="00000000-0000-0000-0000-00000000000c"
PROF="Prof-Secret-2026!"; ELEVE="Classe-2026"
adm("truncate access_grants, access_attempts, live_answers, live_players, live_games, live_secrets, quizzes, roster cascade;")
adm(f"update app_config set value='{PROF}' where key='prof_secret'; insert into app_config(key,value) values ('student_code','{ELEVE}') on conflict (key) do update set value=excluded.value;")
run(f"select redeem_code('{PROF}','prof')",'authenticated',P)
run(f"select redeem_code('{ELEVE}','eleve')",'authenticated',B)
run(f"select redeem_code('{ELEVE}','eleve')",'authenticated',C)

def new_game(mode="revision", auto=True, secs=3, total=2):
    out=run(f"select (host_create_game('{PROF}','Test','{mode}','',{total},{'true' if auto else 'false'},{secs})).id",'authenticated',P)
    return out.splitlines()[-1]
def join(pin_sql, uid, nom):
    return run(f"select player_id from join_game({pin_sql},'','{nom}')",'authenticated',uid).splitlines()[-1]
def pin(g): return run(f"select pin from live_games where id='{g}'")
def st(g): return run(f"select status||'|'||q_index||'|'||paused from live_games where id='{g}'")
def start(g, qs):
    pub=[{"type":"qcm","q":f"Q{i}","answers":["a","b","c","d"],"time":20} for i in range(qs)]
    spec=[{"type":"qcm","correct":1,"explication":"parce que"} for _ in range(qs)]
    return run(f"select host_auto_start('{PROF}','{g}','{json.dumps(pub)}'::jsonb,'{json.dumps(spec)}'::jsonb)",'authenticated',P)
past=lambda g: adm(f"update live_games set phase_ends_at=now()-interval '1 second' where id='{g}'")
tick=lambda: adm("select live_tick()")

print("== 1. QCM auto : salle d'attente, top départ prof, correction, pause, fin")
g=new_game(); pb=join(f"'{pin(g)}'",B,"Amara"); pc=join(f"'{pin(g)}'",C,"Youssef")
check("deux élèves vus par le prof", run(f"select count(*) from live_players where game_id='{g}'",'authenticated',P), "2")
tick(); check("personne ne commence avant le top départ", st(g), "lobby|-1|f")
check("un élève ne peut pas lancer la partie", run(f"select host_auto_start('{PROF}','{g}','[]','[]')",'authenticated',B), "Accès refusé")
check("lancement refusé si questions vides", start(g,0), "Questions invalides")
start(g,2); check("top départ → question 1", st(g), "question|0|f")
check("la bonne réponse n'est pas publiée", run(f"select question::text from live_games where id='{g}'",'authenticated',B), lambda t: "correct" not in t and "explication" not in t)
check("élève ne lit pas live_secrets", run("select * from live_secrets",'authenticated',B), "permission denied")
run(f"select submit_answer('{pb}',0,1,2000)",'authenticated',B)
tick(); check("1 réponse sur 2 : on attend", st(g), "question|0|f")
run(f"select submit_answer('{pc}',0,2,5000)",'authenticated',C)
tick(); check("tous ont répondu → correction automatique", st(g), "reveal|0|f")
check("scores : bon > 0, mauvais = 0", run(f"select string_agg(points::text, ',' order by points desc) from live_answers where game_id='{g}'"), lambda t: t.split(",")[0]!="0" and t.split(",")[1]=="0")
check("explication visible à la correction", run(f"select reveal->>'explication' from live_games where id='{g}'"), "parce que")
check("correction visible ~3 s (réglable)", run(f"select round(extract(epoch from phase_ends_at-now()))::int from live_games where id='{g}'"), lambda t: t in ("2","3"))
tick(); check("correction encore affichée : pas d'avance", st(g), "reveal|0|f")
run(f"select host_pause('{PROF}','{g}',true)",'authenticated',P)
past(g); tick(); check("en pause : rien n'avance même temps écoulé", st(g), "reveal|0|t")
check("temps restant figé", run(f"select paused_left_ms>=0 from live_games where id='{g}'"), "t")
run(f"select host_pause('{PROF}','{g}',false)",'authenticated',P)
check("reprise : le temps repart", run(f"select phase_ends_at>now() from live_games where id='{g}'"), "t")
past(g); tick(); check("fin de correction → question 2 automatiquement", st(g), "question|1|f")
run(f"select host_pause('{PROF}','{g}',true)",'authenticated',P)
run(f"select submit_answer('{pb}',1,1,1000)",'authenticated',B)
check("réponse refusée pendant la pause", run(f"select count(*) from live_answers where game_id='{g}' and q_index=1"), "0")
run(f"select host_pause('{PROF}','{g}',false)",'authenticated',P)
run(f"select submit_answer('{pb}',1,1,1000)",'authenticated',B)
past(g); tick(); check("temps écoulé (1 seul répondant) → correction", st(g), "reveal|1|f")
check("sans réponse = faux", run(f"select count(*) from live_answers where game_id='{g}' and q_index=1"), "1")
past(g); tick(); check("après la dernière question → fini (bilan)", st(g), "finished|1|f")
check("résultats enregistrés (totaux)", run(f"select count(*) from live_totals where game_id='{g}'",'authenticated',P), "2")

print("== 2. Plusieurs parties en parallèle, sans le prof")
g1=new_game(); g2=new_game()
join(f"'{pin(g1)}'",B,"Amara"); join(f"'{pin(g2)}'",C,"Youssef")
start(g1,3); start(g2,2)
adm(f"update live_games set phase_ends_at=now()-interval '1 second' where id in ('{g1}','{g2}')")
tick(); check("les deux parties passent en correction", run(f"select string_agg(status,',') from live_games where id in ('{g1}','{g2}')"), "reveal,reveal")
adm(f"update live_games set phase_ends_at=now()-interval '1 second' where id='{g1}'"); tick()
check("g1 avance sans toucher g2", run(f"select (select status||q_index from live_games where id='{g1}')||','||(select status||q_index from live_games where id='{g2}')"), "question1,reveal0")

print("== 3. Mode manuel inchangé")
gm=new_game(auto=False); join(f"'{pin(gm)}'",B,"Amara")
check("host_auto_start refusé en manuel", run(f"select host_auto_start('{PROF}','{gm}','[{{\"q\":1}}]','[{{}}]')",'authenticated',P), "progression manuelle")
run(f"select host_set_question('{PROF}','{gm}',0,'{{\"type\":\"qcm\",\"q\":\"x\",\"answers\":[\"a\",\"b\"],\"time\":5}}')",'authenticated',P)
adm(f"update live_games set q_started_at=now()-interval '1 hour' where id='{gm}'"); tick()
check("tick ne touche pas une partie manuelle", st(gm), "question|0|f")
pm=run(f"select id from live_players where game_id='{gm}'")
run(f"select submit_answer('{pm}',0,1,1000)",'authenticated',B)
run(f"select host_reveal('{PROF}','{gm}','{{\"type\":\"qcm\",\"correct\":1}}',5)",'authenticated',P)
check("host_reveal manuel : correction + points", run(f"select status||'|'||(select points>0 from live_answers where game_id='{gm}') from live_games where id='{gm}'"), "reveal|t")

print("== 4. Tir à la corde auto : équipes ensemble, victoire corde")
gt=new_game(mode="tug",total=4); pa=join(f"'{pin(gt)}'",B,"Bleu"); pr=join(f"'{pin(gt)}'",C,"Rouge")
run(f"select host_set_team('{PROF}','{pa}','A'); select host_set_team('{PROF}','{pr}','B')",'authenticated',P)
start(gt,4)
for i in range(3):
    run(f"select submit_answer('{pa}',{i},1,1000)",'authenticated',B)
    run(f"select submit_answer('{pr}',{i},0,1000)",'authenticated',C)
    tick(); check(f"tug q{i+1}: les deux équipes ont répondu → correction", st(gt), f"reveal|{i}|f")
    past(gt); tick()
check("corde au bout (écart 3) → partie finie avant la dernière question", st(gt), "finished|2|f")

print("== 5. Relais de secours (sans pg_cron) et droits")
gs=new_game(); join(f"'{pin(gs)}'",B,"Amara"); start(gs,2); past(gs)
run(f"select host_tick('{PROF}','{gs}')",'authenticated',P)
check("host_tick fait avancer la partie", st(gs), "reveal|0|f")
check("élève ne peut pas appeler host_tick", run(f"select host_tick('{PROF}','{gs}')",'authenticated',B), "Accès refusé")
check("élève ne peut pas mettre en pause", run(f"select host_pause('{PROF}','{gs}',true)",'authenticated',B), "Accès refusé")
check("live_tick non appelable depuis le site", run("select live_tick()",'authenticated',B), "permission denied")
check("_tick_game non appelable depuis le site", run(f"select _tick_game('{gs}')",'authenticated',B), "permission denied")
print("\nÉCHECS:",fails)

