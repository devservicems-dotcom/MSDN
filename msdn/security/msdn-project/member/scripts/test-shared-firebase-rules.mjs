import fs from 'node:fs';
import assert from 'node:assert/strict';
const member = JSON.parse(fs.readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
const founder = JSON.parse(fs.readFileSync(new URL('../../founder/database.rules.json', import.meta.url), 'utf8'));
assert.deepEqual(member, founder, 'Membres et Fondateur doivent partager les mêmes règles Firebase.');
const data = member.rules?.msdn?.v3;
const accessRules = member.rules;
const versionedRules = data;
assert.equal(versionedRules['.read'], undefined, 'Le parent msdn/v3 ne doit pas bloquer les lectures autorisées par sous-chemin.');
assert.equal(versionedRules['.write'], undefined, 'Le parent msdn/v3 ne doit pas bloquer les écritures autorisées par sous-chemin.');
assert.ok(data?.partnerApplications, 'Règles des candidatures partenaires manquantes.');
assert.ok(data?.safetyReports, 'Règles des signalements manquantes.');
assert.ok(versionedRules.shop?.motionDesigns?.["$uid"]?.[".read"]?.includes("auth.uid === $uid"), "Les projets motion design doivent être lisibles uniquement par leur propriétaire.");
assert.equal(versionedRules.shop?.motionDesigns?.["$uid"]?.[".write"], "false", "Les clients ne doivent pas modifier directement les projets motion design : écriture serveur MCP uniquement.");
const owner = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
for (const section of ["businessOs", "skillProfiles"]) {
  const gate = accessRules[section]?.["$uid"];
  assert.ok(gate?.[".read"]?.includes(`auth.uid === '${owner}'`), section + " doit rester accessible au fondateur.");
  assert.ok(gate?.[".write"]?.includes(`auth.uid === '${owner}'`), section + " doit autoriser les actions du fondateur.");
  assert.ok(gate?.[".read"]?.includes("partnerStatus") && gate[".read"].includes("partnerPlan/expiresAt"), section + " doit conserver le contrôle Partenaire pour les membres.");
  assert.ok(gate?.[".read"]?.includes("partnerApproved") && gate[".read"].includes("partnerExpiresAt"), section + " doit accepter les anciens profils Partenaire encore actifs.");
  assert.ok(versionedRules[section], section + " doit aussi avoir une règle sous msdn/v3 pour les chemins versionnés.");
}
assert.equal(accessRules.skillDirectory?.[".read"], "auth != null", "Le répertoire public sur consentement doit être lisible uniquement par les utilisateurs authentifiés.");
assert.equal(versionedRules.skillDirectory?.[".read"], "auth != null", "Le répertoire versionné doit être lisible uniquement par les utilisateurs authentifiés.");
assert.ok(accessRules.skillDirectory?.["$uid"]?.[".write"]?.includes("partnerStatus"), "La publication du répertoire doit rester réservée aux Partenaires VIP autorisés.");
assert.ok(versionedRules.skillDirectory?.["$uid"]?.[".write"]?.includes("partnerStatus"), "La publication du répertoire versionné doit rester réservée aux Partenaires VIP autorisés.");
assert.ok(versionedRules.skillDirectory, "Le répertoire versionné doit être protégé sous msdn/v3.");
for (const section of ["publicOpportunities","userJobApplications","opportunityReports","businessCampaignRequests","businessCampaignRequestLocks"]) {
  assert.ok(accessRules[section], section + " doit conserver ses règles sur le chemin historique utilisé par le module.");
  assert.ok(versionedRules[section], section + " doit aussi protéger le chemin versionné msdn/v3.");
}

console.log('Règles Firebase synchronisées, candidatures Partenaire et signalements présents : OK');
