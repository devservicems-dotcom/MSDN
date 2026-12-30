import { isPushConfigurationReady } from '../server/_push-readiness.js';
const valid = { vapidConfigured: true, keyPairMatches: true, memberUrlConfigured: true, sameKeys: true, memberKeyPairMatches: true, memberSubjectConfigured: true, sameSubject: true, sameShopKeys: true, sameDeliveryKeys: true };
if (!isPushConfigurationReady(valid)) throw new Error('Une configuration Push complète doit être déclarée prête.');
for (const key of Object.keys(valid)) {
  if (isPushConfigurationReady({ ...valid, [key]: false })) throw new Error(`Une configuration incomplète a été déclarée prête (${key}).`);
  if (isPushConfigurationReady({ ...valid, [key]: null })) throw new Error(`Une configuration non vérifiée a été déclarée prête (${key}).`);
}
if (isPushConfigurationReady({ ...valid, sameKeys: null })) throw new Error('Une comparaison de clé inaccessible ne doit pas être déclarée prête.');
console.log('Tests de disponibilité Web Push OK : les trois applications doivent être configurées et vérifiées.');
