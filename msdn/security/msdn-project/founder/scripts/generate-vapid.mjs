import webpush from 'web-push';
const keys = webpush.generateVAPIDKeys();
console.log('VAPID_PUBLIC_KEY=' + keys.publicKey);
console.log('VAPID_PRIVATE_KEY=' + keys.privateKey);
console.log('VAPID_SUBJECT=mailto:adresse-que-tu-controles@example.com');
console.log('\nCopie la clé publique sur les Workers Fondateur et Membres. Garde la clé privée uniquement dans les Secrets du Worker Fondateur. Ne publie pas ces valeurs dans GitHub.');
