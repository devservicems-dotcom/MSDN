let msdnTurnstileScript;
export async function verifyHuman(action) {
  const configResponse = await fetch("/fn/turnstile-config", { cache: "no-store", credentials: "same-origin" });
  if (!configResponse.ok) throw new Error("Impossible de vérifier la protection anti-robot.");
  const config = await configResponse.json();
  // Le parcours reste accessible tant que le secret serveur n'a pas été configuré.
  // Dès que TURNSTILE_SECRET est présent sur le Worker, la vérification devient obligatoire.
  if (!config.enabled) return true;
  if (!window.turnstile) {
    msdnTurnstileScript ||= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Impossible de charger la protection Cloudflare."));
      document.head.appendChild(script);
    });
    await msdnTurnstileScript;
  }
  const parent = document.querySelector(".auth-form-wrap") || document.querySelector(".auth-card") || document.body;
  let slot = document.getElementById("msdn-turnstile-slot");
  if (!slot) {
    slot = document.createElement("div");
    slot.id = "msdn-turnstile-slot";
    slot.style.cssText = "display:flex;justify-content:center;min-height:0;margin:12px 0";
    parent.appendChild(slot);
  }
  slot.replaceChildren();
  return await new Promise((resolve, reject) => {
    let widgetId;
    let settled = false;
    const finish = async (token) => {
      if (settled) return;
      settled = true;
      try {
        const response = await fetch("/fn/turnstile-verify", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, action }),
          cache: "no-store"
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.message || "Vérification humaine refusée.");
        resolve(true);
      } catch (error) {
        reject(error);
      } finally {
        if (widgetId !== undefined) window.turnstile.remove(widgetId);
        slot.replaceChildren();
      }
    };
    try {
      widgetId = window.turnstile.render(slot, {
        sitekey: config.sitekey,
        action,
        theme: "auto",
        callback: finish,
        "error-callback": () => { if (!settled) { settled = true; reject(new Error("La vérification Cloudflare a échoué. Réessaie.")); slot.replaceChildren(); } },
        "expired-callback": () => { if (!settled) { settled = true; reject(new Error("La vérification a expiré. Réessaie.")); slot.replaceChildren(); } }
      });
    } catch (error) {
      reject(error);
    }
  });
}
