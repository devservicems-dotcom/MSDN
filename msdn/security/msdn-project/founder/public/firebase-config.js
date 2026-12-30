// Configuration web Firebase (publique côté navigateur). Ne jamais y placer de clé privée/service account.
export const firebaseConfig = {
  apiKey: "AIzaSyB70zb-CVp5PY6cOKdb-2zbpg42TCW7Qhk",
  authDomain: "ms-digital-network.firebaseapp.com",
  databaseURL: "https://ms-digital-network-default-rtdb.firebaseio.com",
  projectId: "ms-digital-network",
  storageBucket: "ms-digital-network.firebasestorage.app",
  messagingSenderId: "299448754481",
  appId: "1:299448754481:web:9f75de7dfe88bb21a39010"
};
// UID Fondateur autorisé (identique dans les règles Realtime Database).
export const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";

// Racine versionnee commune aux trois espaces dans le meme projet Firebase.
export const DB_ROOT = 'msdn/v3';
