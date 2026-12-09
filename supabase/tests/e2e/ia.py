from playwright.sync_api import sync_playwright
import time
BASE="http://127.0.0.1:5173"; SB="https://winfcuvshinsxielsnln.supabase.co"
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    ctx=b.new_context(viewport={"width":1200,"height":900})
    ctx.route(SB+"/**",lambda r:r.fulfill(response=r.fetch(url=r.request.url.replace(SB,"http://127.0.0.1:54500"))))
    ctx.route("https://api.anthropic.com/**",lambda r:r.abort())
    ctx.add_init_script("try{sessionStorage.setItem('pl_boot',JSON.stringify({role:'prof',code:'Prof-Secret-2026!'}))}catch(e){}")
    pg=ctx.new_page(); pg.goto(BASE+"/"); pg.wait_for_selector("nav",timeout=30000)
    pg.locator("nav").get_by_role("button",name="QCM").click()
    pg.locator(".mode-card",has_text="IA").first.click()
    pg.get_by_role("button",name="Générer les questions").first.click()
    time.sleep(3)
    t=pg.inner_text("body")
    print("erreur claire:", "génération par IA n'est pas disponible" in t)
    print("aucun faux QCM:", "Mauvaise réponse" not in t and "questions générées" not in t and "Que signifie" not in t)
    b.close()
