// Les trois applications partagent UNE seule Realtime Database : publier un fichier de règles
// remplace toutes les règles. Les trois copies doivent donc rester strictement identiques,
// sinon un déploiement efface les règles d'une autre application (boutique vide, planificateur en panne).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const read = (p) => JSON.parse(readFileSync(root + p, "utf8"));
const member = read("msdn-project/member/database.rules.json");
const founder = read("msdn-project/founder/database.rules.json");
const shop = read("../shop/MS_DIGITAL_SHOP/firebase/database.rules.json");
const fragment = read("../shop/MS_DIGITAL_SHOP/firebase/shop.rules.fragment.json");

assert.deepEqual(member, founder, "Règles Membres et Fondateur différentes.");
assert.deepEqual(member, shop, "Règles Membres et Shop différentes : un déploiement effacerait l'autre.");
assert.deepEqual(shop.rules.msdn.v3.shop, fragment.msdn_v3_shop_node, "Fragment Shop désynchronisé.");
// Les permissions vendeur doivent respecter la première boutique gratuite et les magasins supplémentaires payants,
// tout en gardant chaque écriture liée au propriétaire vérifié et en refusant les comptes suspendus.
const shopNode = member.rules.msdn.v3.shop;
const storeWrite = shopNode.stores["$uid"][".write"];
const productWrite = shopNode.products["$id"][".write"];
const productFileWrite = shopNode.productFiles["$id"][".write"];
assert.ok(storeWrite.includes("newData.child('ownerUid').val() === auth.uid"), "Un utilisateur ne doit créer/modifier que sa boutique.");
assert.ok(storeWrite.includes("root.child('msdn/v3/users/'+auth.uid+'/banned').val() !== true"), "Un compte suspendu ne peut pas gérer une boutique.");
assert.ok(storeWrite.includes("!data.exists() && $uid === auth.uid"), "La première boutique gratuite doit être limitée à la clé UID.");
assert.ok(storeWrite.includes("shopCreation/status').val() === 'paid'"), "Une boutique supplémentaire exige un droit payé (sauf VIP).");
assert.ok(productWrite.includes("root.child('msdn/v3/shop/stores/'+newData.child('storeId').val()+'/ownerUid').val() === auth.uid"), "Un produit doit appartenir à une boutique du vendeur.");
assert.ok(productWrite.includes("data.child('moderationStatus').val() !== 'blocked'"), "Un produit bloqué ne peut pas être modifié par le vendeur.");
assert.ok(productFileWrite.includes("newData.child('sellerUid').val() === auth.uid"), "Un fichier privé doit rester rattaché au vendeur authentifié.");
assert.equal(member.rules[".read"], false, "La racine doit rester fermée en lecture.");
assert.equal(member.rules[".write"], false, "La racine doit rester fermée en écriture.");
assert.ok(member.rules.msdn.v3.shop, "Le nœud msdn/v3/shop est absent des règles.");
assert.deepEqual(member.rules.msdn.v3.shop.motionDesigns, {"$uid": {".read": "auth != null && (auth.uid === $uid || auth.uid === '8hq8VLvE3VXVPNANM6kyuWmw4k43')", ".write": "false"}}, "Les projets Motion Design doivent rester privés et non modifiables par le navigateur.");
assert.deepEqual(member.rules.msdn.v3.scheduledNotifications[".indexOn"], ["status", "runAt"], "Index du planificateur absent.");
// Aucune confirmation de paiement ni commission ne doit être inscriptible par un client.
for (const node of ["affiliateCommissions", "affiliateCodes", "affiliates"]) {
  const text = JSON.stringify(member.rules.msdn.v3.shop[node]);
  assert.ok(!/"\.write":\s*"(?!false)[^"]*auth\.uid === \$uid/u.test(text), `Écriture cliente possible sur shop/${node}.`);
}
console.log("Règles Firebase unifiées : Membres = Fondateur = Shop, racine fermée, index planificateur présent : OK.");
