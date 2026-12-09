import subprocess, json, sys, time, os
from playwright.sync_api import sync_playwright
BASE="http://127.0.0.1:5173"; SB="https://winfcuvshinsxielsnln.supabase.co"
PROF="Prof-Secret-2026!"; ELEVE="Classe-2026"
def sql(q):
    r=subprocess.run(["psql","-q","-At","-h","/tmp/pgtest","-p","54329","-U","postgres","-d","t","-c",q],capture_output=True,text=True); return (r.stdout+r.stderr).strip()
results=[]
def check(name, ok, info=""):
    results.append((name,ok)); print(("OK   " if ok else "FAIL ")+name+(f"  [{info}]" if info and not ok else ""), flush=True)

def mkq(n, t=8): return [{"type":"qcm","q":f"Question {i+1} ?","answers":["Faux A","Bonne","Faux C","Faux D"],"correct":1,"time":t,"explication":"parce que"} for i in range(n)]
sql("truncate access_grants, access_attempts, live_answers, live_players, live_games, live_secrets, quizzes, roster cascade;")
sql(f"update app_config set value='{PROF}' where key='prof_secret'; insert into app_config(key,value) values ('student_code','{ELEVE}') on conflict (key) do update set value=excluded.value;")
sql("insert into roster(classe,nom,code) values ('terminale','Amara D.','AAAA'),('terminale','Youssef M.','AAAB'),('premiere','Kader P.','BBBB');")
sql(f"insert into quizzes(titre,classe,questions) values ('QCM test','terminale','{json.dumps(mkq(3))}'),('Tug test','terminale','{json.dumps(mkq(4))}'),('Doublon X','terminale','{json.dumps(mkq(2))}'),('Doublon X','terminale','{json.dumps(mkq(2))}');")

def forward(route):
    url=route.request.url.replace(SB,"http://127.0.0.1:54500")
    route.fulfill(response=route.fetch(url=url))
def new_ctx(p_browser, role, mobile=False):
    kw=dict(viewport={"width":390,"height":844},device_scale_factor=3,is_mobile=True,has_touch=True,user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148") if mobile else dict(viewport={"width":1280,"height":900},device_scale_factor=2)
    ctx=p_browser.new_context(**kw)     # contexte neuf = navigation privée (aucun stockage partagé)
    ctx.route(SB+"/**",forward)
    code = PROF if role=="prof" else ELEVE
    ctx.add_init_script(f"try{{sessionStorage.setItem('pl_boot',JSON.stringify({{role:'{role}',code:'{code}'}}))}}catch(e){{}}")
    if role=="prof": ctx.grant_permissions(["clipboard-read","clipboard-write"],origin=BASE)
    return ctx

class T:
    def __init__(s,pump): s.pump=pump
def until(pump, fn, timeout=25, step=0.25):
    end=time.time()+timeout
    while time.time()<end:
        try:
            if fn(): return True
        except Exception: pass
        pump.wait_for_timeout(int(step*1000))
    return False
def has(page,text): return page.get_by_text(text,exact=False).first.is_visible()

def run(browser, kind, prog):
    tag=f"[{kind} / {prog}]"
    print(f"\n=== {tag} ===",flush=True)
    title="QCM test" if kind=="qcm" else "Tug test"; nq=3 if kind=="qcm" else 4
    pc_ctx=new_ctx(browser,"eleve"); ph_ctx=new_ctx(browser,"eleve",True); pr_ctx=new_ctx(browser,"prof")
    prof=pr_ctx.new_page(); prof.goto(BASE+"/")
    pump=prof
    if not until(pump, lambda: prof.get_by_role("button",name="QCM").first.is_visible() or has(prof,"Tableau de bord"),30): print("prof page:", prof.inner_text("body")[:300])
    # ── prof : choix de l'activité (inchangé) ──
    if kind=="qcm":
        prof.locator("nav").get_by_role("button",name="QCM").click()
        until(pump, lambda: prof.locator(".quiz-row",has_text=title).count()>0,20)
        prof.locator(".quiz-row",has_text=title).get_by_role("button",name="En direct").click()
        prof.locator(".mode-card",has_text="Révision").click()
    else:
        prof.locator("nav").get_by_text("Tir à la corde").click()
        until(pump, lambda: prof.locator(".quiz-row",has_text=title).count()>0,20)
        prof.locator(".quiz-row",has_text=title).get_by_role("button",name="Lancer").click()
    prof.get_by_role("button",name="Automatique" if prog=="auto" else "Manuelle").click()
    if prog=="auto": prof.locator("#live-reveal").fill("3")
    prof.get_by_role("button",name="Ouvrir la salle").click()
    until(pump, lambda: prof.locator(".pin-display").is_visible(),20)
    pin=prof.locator(".pin-display").inner_text().strip()
    # ── lien élève = QR code ──
    link=prof.locator("input.join-link-url").input_value()
    prof.locator("img.live-qr").screenshot(path="/tmp/e2e/qr.png")
    qr=subprocess.run(["node","/tmp/e2e/decode.mjs","/tmp/e2e/qr.png"],capture_output=True,text=True,cwd="/tmp/e2e").stdout.strip()
    check(f"{tag} le lien affiché pointe vers /jouer de la bonne session", link==f"{BASE}/jouer?pin={pin}", link)
    check(f"{tag} le QR code encode exactement le même lien", qr==link, f"qr={qr!r} lien={link!r}")
    check(f"{tag} le lien n'est pas l'adresse de l'écran prof", prof.url.rstrip("/")!=link and "/jouer" in link)
    prof.get_by_role("button",name="Copier le lien élève").click()
    prof.wait_for_timeout(300)
    clip=prof.evaluate("navigator.clipboard.readText()")
    check(f"{tag} « Copier le lien élève » copie ce même lien", clip==link, clip)
    # ── élève PC (navigation privée) via le lien ──
    pc=pc_ctx.new_page(); pc.goto(link)
    ok=until(pump, lambda: has(pc,"ouverte"),25)
    check(f"{tag} le lien ouvre la salle de la bonne session (PC privé)", ok, pc.inner_text("body")[:200])
    pc.locator("#j-code").fill("AAAA"); pc.get_by_role("button",name="Rejoindre").click()
    # ── élève téléphone via le QR code décodé ──
    ph=ph_ctx.new_page(); ph.goto(qr)
    until(pump, lambda: has(ph,"ouverte"),25)
    check(f"{tag} le QR code ouvre aussi la salle (téléphone)", has(ph,"ouverte"))
    ph.locator("#j-code").fill("AAAB"); ph.get_by_role("button",name="Rejoindre").click()
    ok=until(pump, lambda: has(pc,"C'est bon, Amara") or (kind=="tug" and has(pc,"Tu es")) or has(pc,"va bientôt commencer"),20) and until(pump, lambda: has(ph,"va bientôt commencer") or has(ph,"C'est bon") ,20)
    check(f"{tag} les deux élèves sont dans la salle d'attente", ok, pc.inner_text("body")[:150]+" | "+ph.inner_text("body")[:150])
    ok=until(pump, lambda: has(prof,"2 connecté"),20)
    names=prof.locator(".live-players, .tug-teams").inner_text()
    check(f"{tag} le prof voit les deux élèves", ok and "amara" in names.lower() and "youssef" in names.lower(), names)
    if kind=="tug":
        rows=prof.locator(".tug-teams .score-row")
        for i in range(rows.count()):
            nm=rows.nth(i).inner_text()
            rows.nth(i).get_by_role("button",name="Bleue" if "amara" in nm.lower() else "Rouge").click()
        prof.wait_for_timeout(500)
    # ── personne ne commence avant le top départ ──
    prof.wait_for_timeout(4000)
    st=sql(f"select status||'|'||q_index from live_games where pin='{pin}' order by created_at desc limit 1")
    check(f"{tag} personne ne commence avant le top départ prof", st=="lobby|-1" and pc.locator(".kh-q").count()==0 and ph.locator(".kh-q").count()==0, st)
    start="Top départ" if prog=="auto" else "Lancer la 1ère question"
    prof.get_by_role("button",name=start).click()
    def student_answer(page, good):
        until(pump, lambda: page.locator(".kh-answer").count()>0,20)
        page.locator(".kh-answer",has_text="Bonne" if good else "Faux A").first.click()
    def qshown(page,i): return has(page,f"Question {i+1}/{nq}") 
    humain_clicks=0
    for i in range(nq):
        ok=until(pump, lambda: qshown(pc,i) and qshown(ph,i),25)
        check(f"{tag} question {i+1} affichée aux deux élèves", ok, pc.inner_text("body")[:120])
        if prog=="auto" and kind=="qcm" and i==1:   # pause / reprise
            prof.get_by_role("button",name="Pause").first.click()
            ok=until(pump, lambda: has(pc,"Pause") and has(ph,"Pause"),15)
            gp=sql(f"select paused from live_games where pin='{pin}' order by created_at desc limit 1")
            left=sql(f"select paused_left_ms from live_games where pin='{pin}' order by created_at desc limit 1")
            pc.wait_for_timeout(5000)
            st=sql(f"select status||'|'||q_index from live_games where pin='{pin}' order by created_at desc limit 1")
            check(f"{tag} en pause : élèves informés, rien n'avance, temps figé", ok and gp=="t" and st=="question|1" and pc.locator(".kh-answer").count()==0, f"{gp} {st} {left}")
            prof.get_by_role("button",name="Reprendre").first.click()
            until(pump, lambda: pc.locator(".kh-answer").count()>0,15)
        student_answer(pc, True)
        if kind=="qcm" and i==nq-1:
            pass  # dernier tour : Youssef ne répond pas → fin par temps écoulé
        else:
            student_answer(ph, False)
        ok=until(pump, lambda: has(pc,"Bonne réponse") or has(pc,"Raté"),30)
        check(f"{tag} correction affichée (q{i+1})", ok)
        if prog=="manual":
            btn=prof.get_by_role("button",name="Terminer").or_(prof.get_by_role("button",name="Question suivante"))
            until(pump, lambda: btn.first.is_visible(),20)
            btn.first.click(); humain_clicks+=1
            if tug_over(kind,i,nq): break
        else:
            nxt_ok = until(pump, lambda: has(pc,"Question suivante dans") or has(pc,"Bilan dans"),10)
            check(f"{tag} compte à rebours avant la suite visible côté élève (q{i+1})", nxt_ok)
            t0=time.time()
            if tug_over(kind,i,nq): break
    ok=until(pump, lambda: has(pc,"Partie terminée") and has(ph,"Partie terminée"),40)
    check(f"{tag} fin de partie affichée aux élèves (bilan)", ok, pc.inner_text("body")[:120])
    fin=sql(f"select status from live_games where pin='{pin}' order by created_at desc limit 1")
    check(f"{tag} partie enregistrée comme terminée", fin=="finished", fin)
    na=sql(f"select count(*) from live_answers a join live_games g on g.id=a.game_id where g.pin='{pin}'")
    check(f"{tag} réponses enregistrées", int(na)>=nq, na)
    if prog=="auto": check(f"{tag} aucun clic prof pour avancer (mode auto)", humain_clicks==0)
    if kind=="tug": check(f"{tag} tir à la corde : l'équipe bleue gagne", has(pc,"Ton équipe a gagné"), pc.inner_text("body")[:150])
    for c in (pc_ctx,ph_ctx,pr_ctx): c.close()

def tug_over(kind,i,nq):
    # tir à la corde : 3 bonnes réponses d'écart suffisent (max=3 pour 4 questions) → la partie s'arrête à la q3
    return kind=="tug" and i==2


def body(page): return page.inner_text("body")
def login_student(browser, code=None, guest=None):
    ctx=new_ctx(browser,"eleve"); pg=ctx.new_page(); pg.goto(BASE+"/")
    until(pg, lambda: pg.locator("#id-perso").count()>0 or pg.locator("#id-nom").count()>0 or has(pg,"Accueil"),30)
    if code:
        pg.locator("#id-perso").fill(code)
    else:
        pg.get_by_role("button",name="Je n'ai pas de code").click(); pg.locator("#id-nom").fill(guest)
    pg.get_by_role("button",name="Continuer").click()
    until(pg, lambda: pg.locator("nav").count()>0,20)
    return ctx,pg

def run_iso(browser):
    print("\n=== [isolation par classe : 2 élèves de classes différentes, 1 invité, le prof] ===",flush=True)
    sql("update progressions set sequences='[{\"num\":\"01\",\"title\":\"Etude TERMINALE\",\"periode\":\"S1\",\"semaines\":\"1-6\",\"resources\":[]}]' where classe='terminale'")
    sql("update progressions set sequences='[{\"num\":\"01\",\"title\":\"Etude PREMIERE\",\"periode\":\"S1\",\"semaines\":\"1-6\",\"resources\":[]}]' where classe='premiere'")
    sql("update progressions set sequences='[{\"num\":\"01\",\"title\":\"Etude SECONDE\",\"periode\":\"S1\",\"semaines\":\"1-6\",\"resources\":[]}]' where classe='seconde'")
    sql("truncate live_answers, live_players, live_games cascade;")
    sql("insert into live_games(pin,titre,mode,classe,status,total) values ('810001','Partie Terminale','revision','terminale','lobby',2),('810002','Partie Premiere','revision','premiere','lobby',2),('810003','Partie Ouverte','revision',null,'lobby',2);")
    for pinv,titre,cl,rows in (("820001","Compet T","terminale",[("Amara D.",900),("Youssef M.",700)]),("820002","Compet P","premiere",[("Kader P.",800)])):
        sql(f"insert into live_games(pin,titre,mode,classe,status,total) values ('{pinv}','{titre}','competition','{cl}','finished',1);")
        gid=sql(f"select id from live_games where pin='{pinv}'")
        for nom,pts in rows:
            rid=sql(f"select id from roster where nom='{nom}'")
            sql(f"insert into live_players(game_id,roster_id,nom) values ('{gid}','{rid}','{nom}');")
            pid=sql(f"select id from live_players where game_id='{gid}' and nom='{nom}'")
            sql(f"insert into live_answers(game_id,player_id,q_index,choice,ms,correct,points) values ('{gid}','{pid}',0,1,500,true,{pts});")
    ctxA,A=login_student(browser,"AAAA"); ctxB,B=login_student(browser,"BBBB"); ctxG,G=login_student(browser,guest="Invité")
    # ── menus et contenus de chaque élève
    menu=lambda pg: pg.locator("nav").inner_text()
    mA=menu(A)
    check("élève : menu = Accueil, Mes activités, Rejoindre une partie, Mes résultats, Classement de ma classe", all(x in mA for x in ("Accueil","Mes activités","Rejoindre une partie","Mes résultats","Classement de ma classe")), mA)
    check("élève : aucun menu de gestion prof", not any(x in mA for x in ("Notes","Élèves & codes","QCM","Tir à la corde","Moodle","Mes Classes")), mA)
    check("A (terminale) voit sa progression", has(A,"Etude TERMINALE") and not has(A,"Etude PREMIERE") and not has(A,"Etude SECONDE"), body(A)[:300])
    check("B (1ère) voit sa progression, pas celle de A", has(B,"Etude PREMIERE") and not has(B,"Etude TERMINALE"), body(B)[:300])
    check("A : plus de données de démonstration (moyenne, notes inventées)", not any(x in body(A) for x in ("14.5","87%","TP réalisés","Kevin","Saliou","Fatou")), body(A)[:200])
    check("A voit sa classe, B la sienne", "Terminale" in body(A) and "1ère" in body(B))
    # ── championnat : sa classe seulement
    A.locator("nav").get_by_text("Classement de ma classe").click(); B.locator("nav").get_by_text("Classement de ma classe").click()
    until(A, lambda: has(A,"Classement de ma classe"),15); until(B, lambda: has(B,"Classement de ma classe"),15)
    tA=body(A); tB=body(B)
    check("A : classement de SA classe avec prénoms et points", "Amara D." in tA and "Youssef M." in tA and "900" in tA and "700" in tA, tA[:300])
    check("A : aucun élève ni point d'une autre classe", "Kader" not in tA and "800" not in tA)
    check("B : seulement sa classe", "Kader P." in tB and "Amara" not in tB and "Youssef" not in tB, tB[:300])
    # ── Mes résultats : seulement SES tentatives
    A.locator("nav").get_by_text("Mes résultats").click(); B.locator("nav").get_by_text("Mes résultats").click()
    until(A, lambda: has(A,"Mes parties") and has(A,"Compet T"),15); until(B, lambda: has(B,"Compet P"),15)
    rA=body(A); rB=body(B)
    check("A : Mes résultats = sa partie (score 900), rien de la 1ère", "Compet T" in rA and "900" in rA and "Compet P" not in rA and "Kader" not in rA, rA[:300])
    check("A : pas les points de son camarade de classe dans ses résultats", "Youssef" not in rA and "700" not in rA.split("Mes parties")[-1][:400], rA[:300])
    check("B : Mes résultats = sa partie seulement", "Compet P" in rB and "800" in rB and "Compet T" not in rB, rB[:300])
    # ── Rejoindre une partie par PIN saisi (PC, sans QR ni lien)
    A.locator("nav").get_by_text("Rejoindre une partie").click(); until(A, lambda: A.locator("#pin-partie").count()>0,10)
    A.locator("#pin-partie").fill("810001"); A.get_by_role("button",name="Rejoindre →").click()
    until(A, lambda: "/jouer" in A.url and has(A,"ouverte"),15)
    check("A : PIN saisi dans l'app → salle d'attente de la bonne partie", "pin=810001" in A.url and "Session introuvable" not in body(A), A.url)
    A.goto(BASE+"/"); until(A, lambda: A.locator("nav").count()>0,20)
    A.locator("nav").get_by_text("Rejoindre une partie").click(); until(A, lambda: A.locator("#pin-partie").count()>0,10)
    A.locator("#pin-partie").fill("810002"); A.get_by_role("button",name="Rejoindre →").click()
    until(A, lambda: has(A,"Session introuvable"),15)
    check("A : PIN d'une autre classe saisi → « session introuvable »", has(A,"Session introuvable") and "Partie Premiere" not in body(A), body(A)[:200])
    A.goto(BASE+"/"); until(A, lambda: A.locator("nav").count()>0,20)
    # ── liens directs vers les parties
    for pg,who,pinv,expect in ((A,"A","810001","ouverte"),(A,"A","810002","introuvable"),(B,"B","810001","introuvable"),(B,"B","810002","ouverte")):
        pg.goto(f"{BASE}/jouer?pin={pinv}")
        until(pg, lambda: has(pg,"Session introuvable") or has(pg,"ouverte"),15)
        t=body(pg)
        check(f"lien direct {pinv} pour {who} : {expect}", (("Session introuvable" in t) if expect=="introuvable" else ("ouverte" in t and "Session introuvable" not in t)), t[:150])
        other={"810001":"Partie Premiere","810002":"Partie Terminale"}[pinv]
        check(f"lien direct {pinv} pour {who} : aucune info sur l'autre classe", other not in t, t[:150])
        if expect=="ouverte": check(f"  … {who} peut entrer dans sa salle", "Session introuvable" not in t)
        else: check(f"  … {who} : message clair « session introuvable »", "Session introuvable" in t, t[:150])
    # A (code AAAA) tente de rejoindre la partie 1ère malgré tout
    A.goto(f"{BASE}/jouer?pin=810002"); until(A, lambda: has(A,"Session introuvable"),15)
    A.get_by_role("button",name="Entrer un autre code").click(); A.locator("#j-pin").fill("810002"); A.locator("#j-code").fill("AAAA"); A.get_by_role("button",name="Rejoindre").click()
    until(A, lambda: has(A,"introuvable"),10)
    check("A ne peut pas forcer l'entrée dans la partie d'une autre classe", sql("select count(*) from live_players lp join live_games g on g.id=lp.game_id where g.pin='810002'")=="0" and has(A,"introuvable"), body(A)[:200])
    # ── invité sans code
    check("invité : menu élève réduit et message sur le code personnel", "code personnel" in body(G) and "Etude" not in body(G), body(G)[:250])
    G.locator("nav").get_by_text("Mes activités").click(); until(G, lambda: has(G,"code personnel"),10)
    check("invité : aucune progression de classe", "Etude" not in body(G))
    G.locator("nav").get_by_text("Classement de ma classe").click(); until(G, lambda: has(G,"Pas encore de classement"),10)
    check("invité : aucun classement", "Amara" not in body(G) and "Kader" not in body(G))
    G.goto(f"{BASE}/jouer?pin=810001"); until(G, lambda: has(G,"une classe"),15)
    G.locator("#j-pseudo").fill("Intrus"); G.get_by_role("button",name="Rejoindre").click(); until(G, lambda: has(G,"réservée"),10)
    check("invité refusé sur une partie de classe, même avec un pseudo", has(G,"réservée à une classe") and sql("select count(*) from live_players lp join live_games g on g.id=lp.game_id where g.pin='810001'")=="0", body(G)[:200])
    G.goto(f"{BASE}/jouer?pin=810003"); until(G, lambda: has(G,"ouverte"),15)
    G.locator("#j-pseudo").fill("Invité"); G.get_by_role("button",name="Rejoindre").click(); until(G, lambda: has(G,"va bientôt commencer"),10)
    check("invité peut rejoindre une partie ouverte à tous", has(G,"va bientôt commencer"), body(G)[:150])
    # ── prof : garde tout + modifie une progression
    ctxP=new_ctx(browser,"prof"); P=ctxP.new_page(); P.goto(BASE+"/"); until(P, lambda: P.locator("nav").count()>0,30)
    mP=menu(P)
    check("prof : menus de gestion présents", all(x in mP for x in ("Mes Classes","Notes & Suivi","Élèves & codes","QCM","Tir à la corde","Moodle")), mP)
    P.locator("nav").get_by_text("Notes & Suivi").click(); until(P, lambda: has(P,"Amara D."),15)
    tN=body(P)
    check("prof : voit tous ses élèves, sans élève fictif", all(x in tN for x in ("Amara D.","Youssef M.","Kader P.")) and not any(x in tN for x in ("Kevin T.","Saliou","Fatou","Thomas R.","Lucas P.")), tN[:300])
    P.locator("nav").get_by_text("Notes & Suivi").click(); until(P, lambda: has(P,"Suivi XP des élèves"),15)
    P.get_by_role("button",name="Tentatives").click(); until(P, lambda: has(P,"Compet T"),15)
    tT=body(P)
    check("prof : suivi par tentative (activité, élève, classe, score) de toutes les classes", all(x in tT for x in ("Compet T","Compet P","Amara D.","Kader P.","900","800")), tT[:400])
    P.locator("nav").get_by_role("button",name="QCM").click(); until(P, lambda: P.locator(".quiz-row",has_text="Doublon X").count()==2,20)
    tQ=body(P)
    check("prof : bibliothèque QCM = compteur explicite, aucun quiz d'exemple intégré", "enregistré" in tQ and "Bienvenue TBAA" not in tQ and "exemple" not in tQ.lower() and P.locator(".quiz-row",has_text="Doublon X").count()==2, tQ[:400])
    check("prof : doublon de titre signalé", "même titre" in tQ, tQ[:300])
    P.get_by_label("Rechercher un quiz").fill("Doublon"); 
    check("prof : recherche par titre", P.locator(".quiz-row",has_text="Doublon X").count()==2 and P.locator(".quiz-row",has_text="QCM test").count()==0)
    P.once("dialog",lambda d:d.accept())
    P.locator(".quiz-row",has_text="Doublon X").first.get_by_role("button",name="Archiver").click()
    until(P, lambda: P.locator(".quiz-row",has_text="Doublon X").count()==1,10)
    check("prof : archivage masque sans supprimer (réversible)", sql("select count(*) from quizzes where titre='Doublon X'")=="2" and sql("select count(*) from quizzes where titre='Doublon X' and archived_at is not null")=="1")
    P.get_by_role("button",name="Afficher les 1 archivé").click(); until(P, lambda: P.locator(".quiz-row",has_text="Doublon X").count()==2,10)
    P.get_by_role("button",name="Restaurer").click(); until(P, lambda: sql("select count(*) from quizzes where archived_at is not null")=="0",10)
    check("prof : restauration d'un quiz archivé", sql("select count(*) from quizzes where archived_at is not null")=="0")
    P.locator("nav").get_by_text("Tir à la corde").click(); until(P, lambda: P.locator(".quiz-row",has_text="Doublon X").count()==2,20)
    check("prof : tir à la corde liste les mêmes quiz que QCM, sans exemple intégré", P.locator(".quiz-row",has_text="Doublon X").count()==2 and P.locator(".quiz-row",has_text="Bienvenue TBAA").count()==0, body(P)[:300])
    P.locator("nav").get_by_text("Mes Classes").click(); until(P, lambda: has(P,"Terminale TBAA"),15)
    P.get_by_text("Terminale TBAA").first.click(); until(P, lambda: has(P,"Etude TERMINALE"),15)
    P.get_by_role("button",name="Modifier").click(); P.get_by_label("Titre de la séquence 1").fill("Etude TERMINALE v2")
    P.get_by_role("button",name="Enregistrer").click(); until(P, lambda: has(P,"Etude TERMINALE v2"),15)
    check("prof modifie la progression d'une classe", has(P,"Etude TERMINALE v2"))
    A.goto(BASE+"/"); until(A, lambda: has(A,"Etude TERMINALE v2"),20)
    B.goto(BASE+"/"); until(B, lambda: has(B,"Etude PREMIERE"),20)
    check("A voit la modification, B reste sur sa classe", has(A,"Etude TERMINALE v2") and has(B,"Etude PREMIERE") and not has(B,"v2"))
    for c in (ctxA,ctxB,ctxG,ctxP): c.close()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    which=sys.argv[1:] or ["qcm:manual","qcm:auto","tug:manual","tug:auto"]
    for w in which:
        if w=="iso":
            try: run_iso(browser)
            except Exception as e:
                import traceback; traceback.print_exc(); check("[iso] scénario sans exception", False, str(e)[:200])
            continue
        k,pr=w.split(":")
        try: run(browser,k,pr)
        except Exception as e:
            import traceback; traceback.print_exc(); check(f"[{k} / {pr}] scénario sans exception", False, str(e)[:200])
            for c in list(browser.contexts):
                try: c.close()
                except Exception: pass
    browser.close()
bad=[n for n,o in results if not o]
print(f"\n{len(results)-len(bad)}/{len(results)} vérifications OK"); 
if bad: print("ÉCHECS:\n - "+"\n - ".join(bad))
