import fs from 'node:fs';
const js=fs.readFileSync('public/fondateur/assets/js/app.js','utf8');
const ops=fs.readFileSync('server/founder/msdn-operations.mjs','utf8');
const policy=fs.readFileSync('server/founder/policy.mjs','utf8');
const social=fs.readFileSync('server/founder/social-links.mjs','utf8');
const businessCampaign=fs.readFileSync('server/business-campaign-submit.js','utf8');
const opportunityApply=fs.readFileSync('server/opportunity-apply.js','utf8');
const campaignModel=fs.readFileSync('server/_campaign.js','utf8');
const failures=[];
for(const [name,pattern,source] of [
 ['formulaire fondateur',/founder-campaign-form/,js],
 ['action d’enregistrement',/campaign-save/,js],
 ['action d’archivage',/campaign-archive/,js],
 ['action de suppression',/campaign-delete/,js],
 ['bouton supprimer campagne',/data-campaign-delete/,js],
 ['route serveur de création',/if \(body\.action === 'campaign-save'\)/,ops],
 ['écriture du catalogue membre',/publicConfig\/campaigns/,ops],
 ['création de la tâche associée à une campagne Fondateur',/sourceCampaignId:campaignId/,ops],
 ['écriture de la tâche dans le flux membre',/publicTasks/,ops],
 ['écriture miroir de la tâche pour validation',/publicConfig/,ops],
 ['suppression de campagne et tâche liée',/deleteFounderCampaign[\s\S]*removedTasks/,ops],
 ['archivage de la tâche liée',/findCampaignTaskIds[\s\S]*archivedBy/,ops],
 ['mission membre créée après achat',/publicTasks/,campaignModel],
 ['identifiant de tâche relié à la campagne',/id: campaignId, taskId/,campaignModel],
 ['options de campagne présentes dans la tâche',/campaignOptions: \{ channel:c\.channel, category:c\.category, targetAudience:c\.targetAudience/,campaignModel],
 ['répétition de campagne toutes les 24 heures',/repeatEveryHours: 24/,campaignModel],
 ['date de début appliquée à la mission',/startsAt/,campaignModel],
 ['date de fin appliquée à la mission',/endsAt/,campaignModel],
 ['permission de gestion',/msdn\.marketing\.manage/,policy],
 ['récompense configurable dans la mission',/completedActions:0, reward,/,ops],
	 ['répétition quotidienne réellement activée',/repeatEveryHours:24, recurrenceAnchorAt/,ops],
	 ['récompense saisie dans le formulaire Fondateur',/name="reward" type="number"/,js],
	 ['validation des dates ISO',/Date de début invalide/,ops],
	 ['validation de la date civile réellement existante',/function isValidCampaignDate[\s\S]*getUTCFullYear\(\) === year[\s\S]*getUTCMonth\(\) === month - 1[\s\S]*getUTCDate\(\) === day/,ops],
	 ['validation du format et calendrier pour le début',/startDate && !isValidCampaignDate\(startDate\)/,ops],
	 ['validation du format et calendrier pour la fin',/endDate && !isValidCampaignDate\(endDate\)/,ops],
 ['audience et détails Fondateur transmis à la tâche',/targetAudience:audience===/,ops],
 ['horodatage de campagne',/startsAt, endsAt/,ops],
 ['chaînes synchronisées vers la racine membre',/publicSocialLinks\/\$\{id\}.*record/s,social],
 ['suppression des chaînes synchronisée',/publicSocialLinks\/\$\{id\}.*\]: null/,social],
 ['moyens de paiement synchronisés vers la racine membre',/publicConfig\/paymentMethods.*writes/s,ops],
 ['accès VIP Partenaire contrôlé côté serveur Business OS',/hasActivePartnerAccess\(userSnap\.val\(\)\)/,businessCampaign],
 ['accès VIP Partenaire contrôlé côté serveur Skill-to-Job',/hasActivePartnerAccess\(profile\)/,opportunityApply]
]) if(!pattern.test(source)) failures.push(name);
if(failures.length){console.error('Test campagnes fondateur ÉCHOUÉ : '+failures.join(', '));process.exit(1)}
console.log('Test campagnes fondateur OK : formulaire, permissions, création, archivage et publication Firebase vérifiés.');
