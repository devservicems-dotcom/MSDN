import asyncio, sys
from playwright.async_api import async_playwright, expect
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        for name,vp in (("m",{"width":390,"height":844}),("d",{"width":1280,"height":900})):
            c = await b.new_context(viewport=vp)
            pg = await c.new_page()
            errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
            await pg.goto("http://localhost:5199/shop/")
            await expect(pg.get_by_role("navigation", name="Catégories")).to_be_visible(timeout=30000)
            await expect(pg.locator("article.product-card").first).to_be_visible(timeout=20000)
            await pg.screenshot(path=f"home-{name}.png")
            await pg.get_by_role("button", name="Ouvrir le menu").click()
            await expect(pg.get_by_role("link", name="Ouvrir MSDN DELIVERY, espace livreur partenaire")).to_be_visible()
            await pg.screenshot(path=f"menu-{name}.png")
            await pg.keyboard.press("Escape")
            await pg.locator("article.product-card").first.get_by_role("button").first.click()
            await expect(pg.get_by_role("button", name="Copier le lien")).to_be_visible()
            await pg.screenshot(path=f"product-{name}.png")
            await pg.goto("http://localhost:5199/shop/livreur")
            await expect(pg.get_by_role("heading", name="Comment obtenir l’accès")).to_be_visible(timeout=30000)
            await pg.screenshot(path=f"livreur-{name}.png")
            print(name, "errors:", errs)
            await c.close()
        await b.close()
asyncio.run(main())
