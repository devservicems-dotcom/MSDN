import asyncio
from playwright.async_api import async_playwright, expect
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        c = await b.new_context(viewport={"width":360,"height":740}, reduced_motion="reduce"); pg = await c.new_page()
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        await pg.goto("http://localhost:5199/shop/")
        await expect(pg.locator("article.product-card").first).to_be_visible(timeout=30000)
        await pg.get_by_role("button", name="Ouvrir le menu").click()
        d = pg.get_by_role("dialog")
        await expect(d.get_by_role("link", name="Ouvrir MSDN DELIVERY, espace livreur partenaire")).to_be_visible()
        await pg.wait_for_function("document.getAnimations().every(a => a.playState !== 'running')")
        await pg.screenshot(path="menu.png")
        # aucun chevauchement entre les deux lignes de services
        a = await d.get_by_role("link", name="Ouvrir MSDN DELIVERY, espace livreur partenaire").bounding_box()
        e = await d.get_by_role("link", name="Ouvrir l’espace membre MS DIGITAL NETWORK").bounding_box()
        nav = d.get_by_role("navigation", name="Menu")
        await nav.evaluate("n => n.scrollTo(0, n.scrollHeight)")
        await pg.screenshot(path="menu2.png")
        a = await d.get_by_role("link", name="Ouvrir MSDN DELIVERY, espace livreur partenaire").bounding_box()
        e = await d.get_by_role("link", name="Ouvrir l’espace membre MS DIGITAL NETWORK").bounding_box()
        print("livreur", a, "msdn", e, "chevauchement:", not (a["y"]+a["height"] <= e["y"]))
        assert a["y"]+a["height"] <= e["y"]
        # mode sombre puis lien livreur
        await d.get_by_role("button", name="Mode sombre").click()
        href = await d.get_by_role("link", name="Ouvrir MSDN DELIVERY, espace livreur partenaire").get_attribute("href")
        print("href livreur:", href); assert href == "/livreur/"
        # /livreur/ est servi en production par le Worker msdn-delivery ; en local la page est sous /shop/livreur
        await pg.goto("http://localhost:5199/shop/livreur")
        await expect(pg.get_by_role("heading", name="Comment obtenir l’accès")).to_be_visible(timeout=30000)
        print("url:", pg.url)
        await pg.screenshot(path="livreur-dark.png")
        await pg.goto("http://localhost:5199/shop/")
        await expect(pg.locator("article.product-card").first).to_be_visible(timeout=30000)
        await pg.screenshot(path="home-dark.png")
        await pg.goto("http://localhost:5199/shop/?produit=inexistant-xyz")
        await expect(pg.get_by_text("Produit introuvable")).to_be_visible(timeout=30000)
        await expect(pg.get_by_role("button", name="Voir le catalogue")).to_be_visible()
        for v,t in (("panier","Panier"),("boutiques","Boutiques"),("assistance","Assistance"),("apropos","")):
            await pg.goto(f"http://localhost:5199/shop/?vue={v}")
            await expect(pg.get_by_role("navigation", name="Navigation mobile")).to_be_visible(timeout=30000)
            ov = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            await pg.screenshot(path=f"v-{v}.png")
            print(v, "overflow", ov)
        print("errors", errs)
        await b.close()
asyncio.run(main())
