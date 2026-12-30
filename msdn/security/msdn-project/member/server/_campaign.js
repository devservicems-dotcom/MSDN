// Partagé par payment-initiate et payment-status : packs de visibilité + publication automatique après paiement KomiPay.
export const DB_ROOT = "msdn/v3";
export const AD_PACKAGES = {
  p100:  { name: "100 actions",   goal: 100,  price: 1500,  action: 10 },
  p500:  { name: "500 actions",   goal: 500,  price: 4500,  action: 6 },
  p1000: { name: "1 000 actions", goal: 1000, price: 8000,  action: 5 },
  p2500: { name: "2 500 actions", goal: 2500, price: 18000, action: 4 },
  p5000: { name: "5 000 actions", goal: 5000, price: 32000, action: 3 },
  test150: { name: "Test 150 FCFA (admin)", goal: 1, price: 150, action: 1, adminOnly: true, noFee: true }
};
const clean = (v, n) => String(v ?? "").trim().slice(0, n);
// Date AAAA-MM-JJ réellement existante (refuse 2026-02-30, 2026-13-01, 2026-00-10 ; accepte 2028-02-29).
export function isRealIsoDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
export function sanitizeCampaign(raw) {
  const c = raw || {}, pkg = AD_PACKAGES[clean(c.packageId, 20)];
  if (!pkg) return { error: "Pack de visibilité invalide." };
  const title = clean(c.title, 100), description = clean(c.description, 600), targetUrl = clean(c.targetUrl, 500), targetAudience = clean(c.targetAudience, 160), startDate = clean(c.startDate, 10), endDate = clean(c.endDate, 10);
  if (!title || !description || !targetAudience) return { error: "Nom, description et audience de la campagne obligatoires." };
  if (!/^https:\/\/.+/i.test(targetUrl)) return { error: "Le lien de campagne doit commencer par HTTPS." };
  if (!isRealIsoDate(startDate) || !isRealIsoDate(endDate) || endDate < startDate) return { error: "Dates de campagne invalides." };
  // Visuel facultatif (photo ou vidéo) : uniquement une adresse Cloudinary HTTPS.
  if (/statut|status/i.test(clean(c.channel, 60))) return { error: "Les publications de statut sont réservées aux campagnes du Fondateur." };
  const mediaUrl = clean(c.mediaUrl, 500), mm = /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/(image|video)\/upload\/[A-Za-z0-9_\-./%]+$/.exec(mediaUrl);
  if (mediaUrl && !mm) return { error: "Visuel de campagne invalide." };
  return {
    pkg,
    data: {
      packageId: clean(c.packageId, 20), title, description, targetUrl,
      category: clean(c.category, 60) || "Visibilité", channel: clean(c.channel, 60) || "Visibilité",
      productId: clean(c.productId, 80), audience: c.audience === "all" ? "all" : "users", targetAudience, startDate, endDate,
      mediaUrl: mm ? mediaUrl : "", mediaType: mm ? mm[1] : ""
    }
  };
}
// Les campagnes sont consommées exclusivement par le Diffuseur. Le pointeur taskId reste pour la compatibilité et le nettoyage des anciennes données.
export function campaignPublicationIds(order) {
  const ref = clean(order?.referenceExterne || order?.id, 170).replace(/[^A-Za-z0-9_-]/g, "_");
  if (!ref) throw new Error("Référence de paiement campagne invalide");
  return { campaignId: `camp_${ref}`, taskId: `camp_task_${ref}` };
}
export function campaignUpdates(db, order, uid, now, existingIds = {}) {
  const pkg = AD_PACKAGES[order.campaign?.packageId];
  if (!pkg) throw new Error("Pack de visibilité invalide");
  const c = order.campaign, ref = order.referenceExterne || order.id;
  const deterministicIds = campaignPublicationIds(order);
  const campaignId = clean(existingIds.campaignId || order.campaignId, 190) || deterministicIds.campaignId;
  const taskId = clean(existingIds.taskId || order.taskId, 190) || deterministicIds.taskId;
  const campaign = {
    id: campaignId, taskId, diffuseurOnly: true, sourceRequestId: ref, ownerUid: uid, title: c.title, category: c.category, channel: c.channel,
    productId: c.productId, description: c.description, targetUrl: c.targetUrl, targetAudience: c.targetAudience, startDate: c.startDate, endDate: c.endDate, packageId: c.packageId, packageName: pkg.name,
    mediaUrl: c.mediaUrl || "", mediaType: c.mediaType || "",
    goal: pkg.goal, completedActions: 0, price: pkg.price, budget: pkg.price, budgetFcfa: pkg.price, actionRate: pkg.action, audience: c.audience,
    status: "published", active: true, createdAt: order.createdAt || now, publishedAt: now, publishedBy: "KomiPay-auto", paymentReference: order.referenceTransaction || ""
  };
  const startsAt = Date.parse(`${c.startDate}T00:00:00+01:00`), endsAt = Date.parse(`${c.endDate}T23:59:59.999+01:00`);
  const instructions = [c.description, `Canal demandé : ${c.channel}.`, `Public ciblé : ${c.targetAudience}.`, `Action attendue : ${c.category}.`, `Lien à ouvrir et à promouvoir : ${c.targetUrl}.`, `Période : du ${c.startDate} au ${c.endDate}.`, "Réalise l’action sur le canal demandé, respecte le public ciblé, puis joins une capture claire et le lien public de ta publication."] .join(String.fromCharCode(10,10));
  const task = {
    id: taskId, sourceCampaignId: campaignId, diffuseurOnly: true, legacyCampaignPointer: true, sourceRequestId: ref, title: "Diffuseur : " + c.title, category: c.category, description: c.description,
    instructions,
    targetUrl: c.targetUrl, productId: c.productId, channel: c.channel, audience: "all",
    mediaUrl: c.mediaUrl || "", mediaType: c.mediaType || "",
    goal: pkg.goal, completedActions: 0, reward: pkg.action, actionRate: pkg.action, campaignPrice: pkg.price, packageName: pkg.name, campaignTitle: c.title, status: "published", active: true, startsAt, endsAt, repeatEveryHours: 24, recurrenceAnchorAt: Math.max(now, startsAt), createdAt: now, publishedAt: now, createdBy: "KomiPay-auto", proofRequired: "yes",
    campaignOptions: { channel:c.channel, category:c.category, targetAudience:c.targetAudience, targetUrl:c.targetUrl, startDate:c.startDate, endDate:c.endDate, mediaUrl:c.mediaUrl || "" }
  };
  const r = `${DB_ROOT}/campaignRequests/${uid}/${ref}`, n = db.ref(`${DB_ROOT}/notifications/${uid}`).push().key;
  const u = {};
  u[`${DB_ROOT}/publicConfig/campaigns/${campaignId}`] = campaign;
  u[`${DB_ROOT}/publicCampaigns/${campaignId}`] = campaign;
  u[`${DB_ROOT}/publicConfig/tasks/${taskId}`] = task;
  u[`${DB_ROOT}/publicTasks/${taskId}`] = task;
  u[r] = {
    uid, id: ref, title: c.title, category: c.category, channel: c.channel, productId: c.productId, description: c.description, targetUrl: c.targetUrl,
    packageId: c.packageId, packageName: pkg.name, goal: pkg.goal, price: pkg.price, amount: pkg.price, actionRate: pkg.action,
    method: order.method || "KomiPay", recipient: "KomiPay", transactionRef: order.referenceTransaction || "", source: "komipay",
    status: "approved", campaignId, taskId, createdAt: order.createdAt || now, reviewedAt: now, reviewedBy: "KomiPay", publishedAt: now, audience: c.audience
  };
  u[`${DB_ROOT}/paymentOrders/${uid}/${ref}/campaignId`] = campaignId;
  u[`${DB_ROOT}/paymentOrders/${uid}/${ref}/taskId`] = taskId;
  u[`${DB_ROOT}/notifications/${uid}/${n}`] = { id: n, title: "Campagne publiée", message: "Paiement confirmé par KomiPay : ta campagne « " + c.title + " » est publiée dans Diffuseur.", kind: "Marketing", createdAt: now, read: false };
  return { updates: u, campaignTitle: c.title, campaignId, taskId, campaign, task };
}
