"""Régressions SQL sur une base locale dédiée, jamais sur une base de classe."""
import json
import os
import subprocess

PSQL = [os.environ.get('PROLYCEE_PSQL', 'psql'), '-q', '-At',
        '-h', os.environ.get('PROLYCEE_PGHOST', '/tmp/pgtest'),
        '-p', os.environ.get('PROLYCEE_PGPORT', '54329'), '-U', 'postgres', '-d', 't']
P = '00000000-0000-0000-0000-0000000000a1'
A = '00000000-0000-0000-0000-00000000000a'
B = '00000000-0000-0000-0000-00000000000b'
G = '00000000-0000-0000-0000-00000000000c'
D = '00000000-0000-0000-0000-00000000000d'
PROF = 'Prof-Secret-2026!'
ELEVE = 'Classe-2026'
checks = 0


def run(sql, uid=None, error=False, ip=None):
    pre = f"set role authenticated;set request.jwt.claim.sub='{uid}';" if uid else ''
    if ip:
        pre += "set request.headers='" + json.dumps({'x-forwarded-for': ip}) + "';"
    r = subprocess.run(PSQL + ['-v', 'ON_ERROR_STOP=1', '-c', pre + sql], capture_output=True, text=True)
    if not error:
        assert r.returncode == 0, r.stderr
    return (r.stdout + r.stderr).strip()


def check(name, condition):
    global checks
    assert condition, name
    checks += 1
    print('OK  ', name)


def rpc(name, *args, uid=P, ip=None):
    values = ','.join('null' if a is None else "'" + str(a).replace("'", "''") + "'" for a in args)
    return run(f'select {name}({values})', uid, ip=ip)


run('truncate access_grants, access_attempts, live_answers, live_players, live_games, quizzes, roster cascade;')
run(f"update app_config set value='{PROF}' where key='prof_secret';"
    f"insert into app_config(key,value) values ('student_code','{ELEVE}') on conflict(key) do update set value=excluded.value;")
for uid, code, role in [(P, PROF, 'prof'), (A, ELEVE, 'eleve'), (B, ELEVE, 'eleve'), (G, ELEVE, 'eleve'), (D, ELEVE, 'eleve')]:
    rpc('redeem_code', code, role, uid=uid)
run("insert into roster(classe,nom,code,xp) values ('seconde','Test A','AAAA',40),('seconde','Test B','BBBB',0);")
rpc('set_identity', 'AAAA', '', '', uid=A)
rpc('set_identity', 'BBBB', '', '', uid=B)


def new_game(mode='revision', total=3, auto=False):
    g = run(f"select (host_create_game('{PROF}','Test','{mode}','', {total}, {str(auto).lower()}, 5)).id", P)
    pin = run(f"select pin from live_games where id='{g}'")
    return g, pin


g, pin = new_game()
for i in range(4):
    check('join_game invalide ne crée aucun joueur', rpc('join_game', pin, 'ZZZZ', '', uid=G, ip='10.0.0.1') == '')
    check('set_identity invalide reste un retour normal', 'Code personnel inconnu' in rpc('set_identity', 'ZZZZ', '', '', uid=G, ip='10.0.0.1'))
check('huit échecs conservés par session après les retours RPC', run("select count(*) from access_attempts where who like 'perso:uid:%'") == '8')
check('limite partagée bloque join_game avec un code valide', "Trop d'essais" in run(f"select * from join_game('{pin}','AAAA','')", G, error=True))
check('limite partagée bloque set_identity', "Trop d'essais" in run("select set_identity('AAAA','','')", G, error=True))
check('autre élève sur la même IP autorisé', json.loads(rpc('set_identity', 'AAAA', '', '', uid=A, ip='10.0.0.1'))['ok'])
check('changer l’en-tête ne débloque pas la session', "Trop d'essais" in run("select set_identity('AAAA','','')", G, error=True, ip='adresse-client-truquee'))
blocked = 0
for i in range(30):
    result = run("select set_identity('ZZZZ','','')", D, error=True, ip=f'198.51.100.{i}')
    blocked += "Trop d'essais" in result
check('30 en-têtes différents : seulement huit recherches autorisées', blocked == 22)
check('compteur lié à l’identité, pas aux en-têtes', run(f"select count(*) from access_attempts where who='perso:uid:{D}'") == '8')
run("insert into access_attempts(who) select 'perso:global' from generate_series(1,600)")
check('plafond global indépendant des en-têtes', 'Trop de tentatives' in run("select set_identity('AAAA','','')", A, error=True, ip='autre-adresse-truquee'))
gp, pinp = new_game()
check('le professeur peut tester un code personnel même pendant le blocage', len(run(f"select player_id from join_game('{pinp}','BBBB','')", P)) == 36)
run("delete from access_attempts where who='perso:global'")
check('RPC interne non accessible', 'permission denied' in run("select _personal_code('AAAA')", A, error=True))
check('montant XP arbitraire interdit', 'permission denied' in run('select add_xp(500)', A, error=True))
check('XP existants inchangés', run("select xp from roster where code='AAAA'") == '40')
check('registre XP non lisible par élève', 'permission denied' in run('select * from live_xp_awards', A, error=True))
check('registre XP non modifiable par élève', 'permission denied' in run('delete from live_xp_awards', A, error=True))


def join(g, pin, uid):
    return run(f"select player_id from join_game('{pin}','','')", uid)


pa = join(g, pin, A)
for q in range(3):
    rpc('host_set_question', PROF, g, q, json.dumps({'q': 'Q', 'answers': ['oui', 'non'], 'time': 30}))
    rpc('submit_answer', pa, q, 0, 100, uid=A)
    rpc('host_reveal', PROF, g, json.dumps({'type': 'qcm', 'correct': 0}), 30)
check('pas de gain avant fin validée', run("select xp from roster where code='AAAA'") == '40')
rpc('host_finish', PROF, g)
check('QCM corrigé : 300 bonnes réponses + 50 combo + 300 fin', run("select xp from roster where code='AAAA'") == '690')
rpc('host_finish', PROF, g)
run(f"update live_games set status='reveal' where id='{g}';")
rpc('host_finish', PROF, g)
check('aucun double gain même après une nouvelle transition de fin', run("select xp from roster where code='AAAA'") == '690')
check('une seule attribution par partie et élève', run(f"select count(*) from live_xp_awards where game_id='{g}'") == '1')

# Le mode automatique atteint le même déclencheur de fin, sans dépendre de l'écran élève.
ga, pina = new_game(total=2, auto=True)
paa = join(ga, pina, A)
questions = json.dumps([{'type': 'qcm', 'q': 'Q', 'answers': ['oui', 'non'], 'time': 30}] * 2)
specs = json.dumps([{'type': 'qcm', 'correct': 0}] * 2)
rpc('host_auto_start', PROF, ga, questions, specs)
for q in range(2):
    rpc('submit_answer', paa, q, 0, 100, uid=A)
    rpc('host_tick', PROF, ga)
    run(f"update live_games set phase_ends_at=now()-interval '1 second' where id='{ga}'")
    rpc('host_tick', PROF, ga)
check('QCM automatique terminé', run(f"select status from live_games where id='{ga}'") == 'finished')
check('gain auto attribué une fois côté base', run("select xp from roster where code='AAAA'") == '1190')
check('my_access retrouve les XP persistés', json.loads(rpc('my_access', uid=A))['xp'] == 1190)

gt, pint = new_game(mode='tug', total=1)
pat, pbt = join(gt, pint, A), join(gt, pint, B)
rpc('host_set_team', PROF, pat, 'A')
rpc('host_set_team', PROF, pbt, 'B')
rpc('host_tug_start', PROF, gt, json.dumps([{'type': 'qcm', 'q': 'Q', 'answers': ['oui', 'non']}]), json.dumps([{'type': 'qcm', 'correct': 0}]))
check('tir manuel : index négatif refusé', rpc('submit_tug_answer', pat, -1, 0, 100, uid=A) == '')
check('tir manuel : question inexistante refusée', rpc('submit_tug_answer', pat, 1, 0, 100, uid=A) == '')
rpc('submit_tug_answer', pat, 0, 0, 100, uid=A)
rpc('submit_tug_answer', pbt, 0, 1, 100, uid=B)
rpc('host_finish', PROF, gt)
check('tir à la corde : 150 bonne réponse + 200 victoire', run("select xp from roster where code='AAAA'") == '1540')
check('équipe perdante sans réponse juste : zéro gain', run("select xp from roster where code='BBBB'") == '0')

# Une fin sans participation ne doit pas produire un bonus gratuit.
ge, pine = new_game(total=1)
join(ge, pine, B)
rpc('host_finish', PROF, ge)
check('aucun bonus pour partie sans réponse', run("select xp from roster where code='BBBB'") == '0')

# Cinq bonnes réponses : chaque seuil de série est attribué une seule fois.
gc, pinc = new_game(total=5)
pc = join(gc, pinc, B)
for q in range(5):
    rpc('host_set_question', PROF, gc, q, json.dumps({'q': 'Q', 'answers': ['oui', 'non'], 'time': 30}))
    rpc('submit_answer', pc, q, 0, 100, uid=B)
    rpc('host_reveal', PROF, gc, json.dumps({'type': 'qcm', 'correct': 0}), 30)
rpc('host_finish', PROF, gc)
check('série de cinq : 500 + 50 + 150 + 300 XP', run("select xp from roster where code='BBBB'") == '1000')

# Une fin prématurée ne doit pas oublier silencieusement les réponses de la dernière question.
gf, pinf = new_game(total=1)
pf = join(gf, pinf, B)
rpc('host_set_question', PROF, gf, 0, json.dumps({'q': 'Q', 'answers': ['oui', 'non'], 'time': 30}))
rpc('submit_answer', pf, 0, 0, 100, uid=B)
check('fin manuelle sans correction : message explicite', 'Corrige la question' in run(f"select host_finish('{PROF}','{gf}')", P, error=True))
check('partie conservée pour correction, XP inchangés', run(f"select status from live_games where id='{gf}'") == 'question' and run("select xp from roster where code='BBBB'") == '1000')
rpc('host_reveal', PROF, gf, json.dumps({'type': 'qcm', 'correct': 0}), 30)
rpc('host_finish', PROF, gf)
check('correction puis fin : dernière réponse créditée', run("select xp from roster where code='BBBB'") == '1400')

gf, pinf = new_game(total=1, auto=True)
pf = join(gf, pinf, B)
rpc('host_auto_start', PROF, gf, json.dumps([{'type': 'qcm', 'q': 'Q', 'answers': ['oui', 'non'], 'time': 30}]), json.dumps([{'type': 'qcm', 'correct': 0}]))
rpc('submit_answer', pf, 0, 0, 100, uid=B)
rpc('host_finish', PROF, gf)
check('fin anticipée en auto : correction serveur et XP crédités', run("select xp from roster where code='BBBB'") == '1800')
print(f'\n{checks} contrôles de durcissement, 0 échec')
