// Firebase web config of the shared MS Digital Network project (public by design).
// Shop reuses the same Auth users, so an MSDN account signs in here without a second account.
import { initializeApp, getApps } from "firebase/app";
import type { FirebaseApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import type { Auth } from "firebase/auth";
import { getDatabase } from "firebase/database";
import type { Database } from "firebase/database";

export const firebaseConfig = {
  apiKey: "AIzaSyB70zb-CVp5PY6cOKdb-2zbpg42TCW7Qhk",
  authDomain: "ms-digital-network.firebaseapp.com",
  databaseURL: "https://ms-digital-network-default-rtdb.firebaseio.com",
  projectId: "ms-digital-network",
  storageBucket: "ms-digital-network.firebasestorage.app",
  messagingSenderId: "299448754481",
  appId: "1:299448754481:web:9f75de7dfe88bb21a39010",
};

export const DB_ROOT = "msdn/v3";
export const SHOP_ROOT = `${DB_ROOT}/shop`;
export const MSDN_URL = "https://msdigitalnetwork.site/";
export const MSDN_VIP_URL = "https://msdigitalnetwork.site/applications/";

let app: FirebaseApp | undefined;
function firebaseApp(): FirebaseApp {
  app ??= getApps()[0] ?? initializeApp(firebaseConfig);
  return app;
}
export const auth = (): Auth => getAuth(firebaseApp());
export const db = (): Database => getDatabase(firebaseApp());
