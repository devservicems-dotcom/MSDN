# Contrôle de l'espace livreur connecté. Firebase Auth et /fn/delivery sont simulés ici :
# aucune donnée réelle n'est lue ni écrite.
import asyncio, json, base64, time, sys
from playwright.async_api import async_playwright, expect
def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")
now=int(time.time())
jwt=b64({"alg":"RS256","typ":"JWT"})+"."+b64({"iss":"https://securetoken.google.com/x","aud":"x","auth_time":now,"user_id":"courier_1","sub":"courier_1","iat":now,"exp":now+3600,"email":"livreur@example.test","email_verified":True,"firebase":{"sign_in_provider":"password"}})+".sig"
USER={"localId":"courier_1","email":"livreur@example.test","displayName":"Abdou Livreur","emailVerified":True,"providerUserInfo":[{"providerId":"password","email":"livreur@example.test"}],"lastLoginAt":str(now*1000),"createdAt":str(now*1000)}
MODE=sys.argv[1] if len(sys.argv)>1 else "approved"
calls=[]
def overview():
    t=now*1000
    if MODE=="none": return {"ok":True,"profile":{"name":"Abdou Livreur","phone":""},"courier":None,"missions":[],"disputes":[]}
    c={"status":"approved","name":"Abdou Livreur","phone":"+227 90 00 00 00","country":"Niger","city":"Niamey","zone":"Yantala, Centre","availability":"online","tariffs":[{"country":"","city":"Niamey","zone":"Yantala","fee":1000},{"country":"Bénin","city":"Cotonou","zone":"Tous les quartiers","fee":2500}]}
    if MODE=="pending": c["status"]="pending"; c["availability"]="offline"
    ms=[
     {"id":"m1","orderId":"CMD-1001","orderTitle":"Sweat à capuche unisexe","status":"offered","createdAt":t-600000,"expectedDeliveryAt":t+86400000,"city":"Niamey","zone":"Yantala","courierFee":1000,"myRole":"courier"},
     {"id":"m2","orderId":"CMD-1002","orderTitle":"Tissu wax 6 yards avec un titre de commande particulièrement long","status":"picked_up","createdAt":t-7200000,"expectedDeliveryAt":t-3600000,"late":True,"city":"Niamey","zone":"Centre","courierFee":1500,"myRole":"courier","tracking":{"active":False},"privatePickup":{"storeName":"NOVA E-BOOKS","address":"Rue du Marché, face pharmacie","phone":"+227 91 11 11 11","city":"Niamey"},"privateDelivery":{"buyerName":"Mariama I.","phone":"+227 92 22 22 22","address":"Quartier Centre, villa 12","country":"Niger","city":"Niamey","zone":"Centre"}},
     {"id":"m3","orderId":"CMD-0990","orderTitle":"T-shirt basique","status":"delivered","createdAt":t-90000000,"deliveredAt":t-80000000,"city":"Niamey","zone":"Yantala","courierFee":1000,"myRole":"courier"},
     {"id":"m4","orderId":"CMD-0980","orderTitle":"Chaussures","status":"declined","createdAt":t-190000000,"city":"Niamey","zone":"Cité","courierFee":800,"myRole":"courier"},
    ] if MODE=="approved" else []
    ds=[{"id":"d1","missionId":"m3","reason":"damaged","details":"L’acheteur signale un emballage abîmé à la réception.","status":"in_review","createdAt":t-70000000,"replies":{"r1":{"uid":"buyer","message":"Photo envoyée au support.","createdAt":t-60000000}}}] if MODE=="approved" else []
    return {"ok":True,"profile":{"name":"Abdou Livreur","phone":""},"courier":c,"missions":ms,"disputes":ds}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        for name,vp in (("m",{"width":390,"height":844}),("d",{"width":1280,"height":900})):
            c = await b.new_context(viewport=vp); pg = await c.new_page()
            errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            async def idt(route):
                u=route.request.url
                if "signInWithPassword" in u: body={"kind":"x","localId":"courier_1","email":USER["email"],"displayName":USER["displayName"],"idToken":jwt,"registered":True,"refreshToken":"r","expiresIn":"3600"}
                elif "lookup" in u: body={"users":[USER]}
                else: body={}
                await route.fulfill(status=200,content_type="application/json",body=json.dumps(body))
            await pg.route("**/identitytoolkit.googleapis.com/**", idt)
            await pg.route("**/securetoken.googleapis.com/**", lambda r: r.fulfill(status=200,content_type="application/json",body=json.dumps({"access_token":jwt,"id_token":jwt,"refresh_token":"r","expires_in":"3600","user_id":"courier_1"})))
            async def api(route):
                d=json.loads(route.request.post_data or "{}"); calls.append(d)
                if MODE=="error": return await route.fulfill(status=503,content_type="application/json",body=json.dumps({"ok":False,"message":""}))
                body=overview() if d.get("action")=="overview" else {"ok":True,"message":"Action enregistrée (simulation)."}
                await route.fulfill(status=200,content_type="application/json",body=json.dumps(body))
            await pg.route("**/fn/delivery", api)
            await pg.goto("http://localhost:5199/shop/livreur")
            await pg.get_by_label("E-mail").fill("livreur@example.test")
            await pg.get_by_label("Mot de passe", exact=True).fill("motdepasse1")
            await pg.get_by_role("button", name="Se connecter", exact=True).click()
            if MODE=="error":
                await expect(pg.get_by_role("heading", name="Espace livreur indisponible")).to_be_visible(timeout=20000)
                await expect(pg.get_by_role("button", name="Réessayer")).to_be_visible()
                await pg.screenshot(path=f"{MODE}-{name}.png")
            elif MODE=="none":
                await expect(pg.get_by_role("heading", name="Demande d’accès livreur")).to_be_visible(timeout=20000)
                await expect(pg.get_by_role("tablist")).to_have_count(0)
                await pg.screenshot(path=f"{MODE}-{name}.png")
            elif MODE=="pending":
                await expect(pg.get_by_text("Ta demande est en cours de vérification")).to_be_visible(timeout=20000)
                await expect(pg.get_by_role("switch")).to_have_count(0)
                await pg.get_by_role("tab", name="Tarifs").click()
                await expect(pg.get_by_role("heading", name="Tarifs indisponibles")).to_be_visible()
                await pg.screenshot(path=f"{MODE}-{name}.png")
            else:
                await expect(pg.get_by_role("heading", name="Nouvelles propositions")).to_be_visible(timeout=20000)
                await pg.screenshot(path=f"missions-{name}.png")
                await pg.get_by_role("heading", name="Mes livraisons en cours").scroll_into_view_if_needed()
                await pg.screenshot(path=f"missions2-{name}.png")
                for tab,head in (("Historique","T-shirt basique"),("Tarifs","Mes tarifs de livraison"),("Réclamations","Signaler un incident"),("Profil","Mon profil livreur"),("Alertes","Alertes sur cet appareil")):
                    await pg.get_by_role("tab", name=tab).click()
                    await expect(pg.get_by_text(head).first).to_be_visible()
                    await pg.get_by_role("tablist").scroll_into_view_if_needed()
                    await pg.screenshot(path=f"{tab}-{name}.png")
                # actions réelles vers l'API simulée
                await pg.get_by_role("tab", name="Tarifs").click()
                await pg.get_by_role("button", name="Enregistrer mes tarifs").click()
                await expect(pg.get_by_text("Action enregistrée (simulation).").first).to_be_visible()
                await pg.get_by_role("switch").click()
                ov = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                print("overflow px:", ov)
            print(MODE, name, "errors:", errs)
            await c.close()
        await b.close()
    acts=[c for c in calls if c.get("action")!="overview"]
    print("api calls:", json.dumps(acts, ensure_ascii=False)[:900])
asyncio.run(main())
