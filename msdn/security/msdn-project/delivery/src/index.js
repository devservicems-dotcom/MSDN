const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function errorResponse(status, code, message) {
  return new Response(JSON.stringify({ ok: false, code, message }), { status, headers: JSON_HEADERS });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Le service Worker, les abonnements push et les notifications restent isolés dans DELIVERY.
    if (path === "/livreur/sw.js") {
      const script = `self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{let data={title:"MSDN DELIVERY",body:"",url:"/livreur/"};try{data=Object.assign(data,event.data?event.data.json():{});}catch{}event.waitUntil(self.registration.showNotification(String(data.title||"MSDN DELIVERY").slice(0,120),{body:String(data.body||"").slice(0,220),icon:"/shop/icons/icon-192.png",badge:"/shop/icons/badge-96.png",tag:"msdn-delivery-"+String(data.tag||Date.now()),renotify:true,data:{url:data.url||"/livreur/"}}));});
self.addEventListener("notificationclick",event=>{event.notification.close();let target="/livreur/";try{const parsed=new URL(event.notification.data?.url||"/livreur/",self.location.origin);if(parsed.origin===self.location.origin&&/^\/livreur(?:\/|$)/.test(parsed.pathname))target=parsed.href;}catch{}event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{for(const client of list){if("focus" in client){if(client.navigate)client.navigate(target);return client.focus();}}return self.clients.openWindow(target);}));});`;
      return new Response(script, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", "service-worker-allowed": "/livreur/" } });
    }

    if (path === "/fn/delivery/push-config") {
      if (!env.MEMBER || typeof env.MEMBER.fetch !== "function") return errorResponse(503, "DELIVERY_API_UNAVAILABLE", "Le service de notifications livreur n'est pas configuré.");
      const target = new URL(request.url); target.pathname = "/fn/push-config"; target.search = "";
      return env.MEMBER.fetch(new Request(target.toString(), request));
    }
    if (path === "/fn/delivery/push-subscribe") {
      if (!env.MEMBER || typeof env.MEMBER.fetch !== "function") return errorResponse(503, "DELIVERY_API_UNAVAILABLE", "Le service de notifications livreur n'est pas configuré.");
      const target = new URL(request.url); target.pathname = "/fn/push-subscribe"; target.search = "?scope=delivery";
      return env.MEMBER.fetch(new Request(target.toString(), request));
    }

    // Le Worker livreur transmet les opérations métier au Worker Membres, qui conserve
    // les contrôles d'identité, de rôle et de données.
    if (path === "/fn/delivery" || path.startsWith("/fn/delivery/")) {
      if (!env.MEMBER || typeof env.MEMBER.fetch !== "function") {
        return errorResponse(503, "DELIVERY_API_UNAVAILABLE", "Le service de livraison n'est pas configuré.");
      }
      return env.MEMBER.fetch(request);
    }

    if (path === "/livreur" || path === "/livreur/" || path.startsWith("/livreur/")) {
      if (!env.SHOP || typeof env.SHOP.fetch !== "function") {
        return errorResponse(503, "DELIVERY_PORTAL_UNAVAILABLE", "Le portail livreur n'est pas configuré.");
      }
      const target = new URL(request.url);
      target.pathname = "/shop/livreur" + (path.startsWith("/livreur/") ? path.slice("/livreur".length) : "");
      return env.SHOP.fetch(new Request(target.toString(), request));
    }

    return errorResponse(404, "NOT_FOUND", "Route du service livreur introuvable.");
  }
};
