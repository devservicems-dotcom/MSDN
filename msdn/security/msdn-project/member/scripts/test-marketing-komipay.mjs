import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../public/utilisateur/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/utilisateur/styles.css", import.meta.url), "utf8");
const initiate = readFileSync(new URL("../server/payment-initiate.js", import.meta.url), "utf8");
const status = readFileSync(new URL("../server/payment-status.js", import.meta.url), "utf8");
const campaignModel = readFileSync(new URL("../server/_campaign.js", import.meta.url), "utf8");
const taskReview = readFileSync(new URL("../../founder/server/task-review.js", import.meta.url), "utf8");

for (const method of ["moneyfusion"]) {
  assert.ok(ui.includes(`data-pm="${method}"`), `Méthode MSDN absente du formulaire Marketing : ${method}`);
}
for (const removed of ["nita_transfert", "amana_transfert", "airtel_money"]) assert.ok(!ui.includes(`data-pm="${removed}"`), `Ancien moyen de paiement encore affiché : ${removed}`);
assert.ok(ui.includes('id="campaignPayerPhone"'), "Le numéro du payeur doit être accessible au contrôleur de formulaire.");
assert.ok(ui.includes("phoneInput.required=!card"), "Le téléphone ne doit pas être obligatoire pour une carte.");
assert.ok(ui.includes('id="campCardFields" class="msdn-card-fields" hidden'), "Les champs de carte doivent être masqués par défaut.");
assert.ok(ui.includes("payload.card={number:cardInputs[0].value,expiry:cardInputs[1].value,cvv:cardInputs[2].value}"), "Les données carte doivent être transmises au backend B2C.");
assert.ok(ui.includes("sessionStorage.setItem('msdnPendingPaymentRef',campaignRef)"), "La référence doit survivre au retour 3-D Secure.");
assert.ok(css.includes("#campCardFields[hidden]{display:none!important}"), "L’attribut hidden ne doit pas être annulé par les styles.");
assert.ok(initiate.includes("crypt-cvv") && initiate.includes("keypass:"), "Le CVV doit être chiffré selon la documentation KomiPay.");
assert.ok(initiate.includes("/b2c_standard"), "L’initiation doit utiliser l’API KomiPay B2C Standard.");
assert.ok(!initiate.includes("isCampaign && method.card"), "Le serveur ne doit pas bloquer spécifiquement les cartes pour Marketing.");
assert.ok(status.includes('order.purpose==="campaign"') && status.includes("campaignUpdates(db,order,user.uid,now)"), "Une campagne doit être publiée après confirmation serveur KomiPay.");
assert.ok(campaignModel.includes("id: campaignId, taskId"), "La campagne doit référencer sa tâche membre.");
assert.ok(campaignModel.includes("diffuseurOnly: true"), "La campagne doit être publiée pour le Diffuseur.");
assert.ok(campaignModel.includes("targetAudience") && campaignModel.includes("startDate") && campaignModel.includes("endDate"), "Les consignes de campagne doivent transmettre audience et dates.");
assert.ok(campaignModel.includes("publicConfig/tasks/") && campaignModel.includes("publicTasks/"), "La tâche doit être écrite dans les deux chemins écoutés par l’application membre.");
assert.ok(ui.includes("function diffuseurPage()") && ui.includes("Diffuse les campagnes, pas des tâches") && ui.includes("Tarif actuel"), "La page Diffuseur doit afficher les campagnes et le tarif par vue.");
assert.ok(ui.includes("unresolvedCampaignRequests") && ui.includes("x.taskId&&['approved','paid','published','completed'].includes(st)"), "Une campagne payée et publiée avec sa tâche ne doit plus rester dans les demandes Marketing.");
assert.ok(ui.includes("/ vue vérifiée") && campaignModel.includes("actionRate: pkg.action"), "Le tarif par vue et le prix du pack doivent rester associés à la campagne.");


assert.ok(ui.includes('<option>WhatsApp</option><option>TikTok</option>'), "Le client doit pouvoir acheter une campagne à exécuter sur WhatsApp ou TikTok.");
assert.ok(ui.includes("description||'Consulte les consignes de la campagne.'"), "La page Diffuseur doit afficher les consignes de la campagne.");
assert.ok(!ui.includes("waMode(t)?'Ouvre le lien, publie ton statut"), "Les consignes personnalisées WhatsApp ne doivent pas être écrasées.");

assert.ok(status.includes('paymentRequests') && status.includes('reviewedBy') && status.includes('KomiPay'), 'Une commande campagne payée doit être synchronisée dans les paiements du membre.');
assert.ok(campaignModel.includes("export function campaignPublicationIds(order)") && campaignModel.includes("`camp_task_${ref}`"), "Les identifiants campagne/tâche doivent être déterministes pour permettre une reprise sans doublon.");
assert.ok(status.includes("Reprise idempotente") && status.includes("campaignRequest.campaignId") && status.includes("if(!taskConfig.exists())repair[paths.taskConfig]=taskValue"), "Un paiement déjà confirmé doit pouvoir réparer une publication interrompue sans écraser les données déjà publiées.");
assert.ok(taskReview.includes("async function incrementCampaignCount") && taskReview.includes("countedSubmissionIds") && taskReview.includes("completedActions") && taskReview.includes("status:'completed'"), "L’approbation doit compter chaque action une seule fois et clôturer l’objectif atteint.");
assert.ok(taskReview.includes("await incrementCampaignCount(db,claimed.taskId,id,now)") && taskReview.includes("initial.status==='approved'&&initial.taskId"), "Le compteur doit aussi pouvoir être réparé lors d’une nouvelle lecture d’une preuve déjà approuvée.");
assert.ok(campaignModel.includes('title: "Diffuseur : " + c.title') && campaignModel.includes('diffuseurOnly: true'), 'Le pointeur historique doit identifier la campagne comme Diffuseur.');
assert.ok(ui.includes('Diffuse les campagnes, pas des tâches') && ui.includes('Tarif actuel'), 'La page membre doit afficher le gain par vue.');
assert.ok(ui.includes('function isCampaignTask(t)') && ui.includes('function campaignActionLabel(t)'), 'Les anciennes missions de campagne doivent être reconnues et leur action réelle doit remplacer le nom technique du pack.');
assert.ok(ui.includes("title=isCampaignTask(t)?campaignActionLabel(t):cleanText(t.title,'Mission')"), 'Le détail de mission doit afficher l’action réelle, pas le nom du pack Test 150 FCFA admin.');
assert.ok(ui.includes("cache.payments=(cache.payments||[]).map(x=>(String(x.referenceExterne||x.id||'')===refx)?{...x,status:'approved',verifiedAt:Date.now()}:x)"), 'Après confirmation serveur, le paiement en attente doit disparaître immédiatement de l’interface membre.');
assert.ok(ui.includes("Payer par Mobile Money") && ui.includes("Ouverture du paiement sécurisé") && !ui.includes('data-pm="bank_card"'), "Le parcours Marketing propose Mobile Money, sans carte bancaire ni nom de prestataire sur les boutons.");
console.log("Test Marketing/MSDN OK : Mobile Money sans carte, campagnes WhatsApp/TikTok, tâches détaillées et consignes conservées.");
