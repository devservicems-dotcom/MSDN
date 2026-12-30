// Le redessin de l'application est regroupé (un seul redessin par rafale d'événements).
import assert from "node:assert/strict";
import fs from "node:fs";
const s = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(s, /function dashboard\(\)\{if\(_dashTimer\)return;_dashTimer=setTimeout\(\(\)=>\{_dashTimer=0;if\(document\.body\.classList\.contains\('menu-open'\)&&page===_lastRenderedPage\)\{_menuDeferredRender=true;return\}_menuDeferredRender=false;_lastRenderedPage=page;dashboardNow\(\);const q=_afterRender;_afterRender=\[\];q\.forEach\(f=>\{try\{f\(\)\}catch\(e\)\{console\.warn\(e\)\}\}\)\},150\)\}/, "redessin regroupé avec file post-rendu");
assert.match(s, /function dashboardNow\(\)\{if\(!profileReady\)return;/, "redessin réel conservé");
assert.equal(s.split("function dashboard()").length - 1, 1, "une seule définition de dashboard");
console.log("test-dashboard-debounce: OK");
