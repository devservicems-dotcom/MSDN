// Câblage de production des routes device-trust : Firebase Admin, Gmail OAuth MSDN, horloge, drapeau d'application.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { deriveKey } from "./_device-trust.js";
import { buildDeviceCodeEmail, buildRecoveryNoticeEmail } from "./_device-mail.js";
import { sendWithMemberGmail } from "./_gmail-sender.js";

function cleanEnv(raw) {
  let v = String(raw ?? "").trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) v = v.slice(1, -1).trim();
  return v;
}
function masterKey() {
  const raw = cleanEnv(process.env.GMAIL_TOKEN_ENCRYPTION_KEY);
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const b = Buffer.from(raw, "base64");
  if (b.length !== 32) throw new Error("GMAIL_TOKEN_ENCRYPTION_KEY_INVALID");
  return b;
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = cleanEnv(process.env.FIREBASE_SERVICE_ACCOUNT_JSON), databaseURL = cleanEnv(process.env.FIREBASE_DATABASE_URL);
  if (!raw || !databaseURL) throw new Error("FIREBASE_CONFIG_MISSING");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export function productionDeps() {
  const app = adminApp();
  const db = getDatabase(app);
  return {
    verifyIdToken: (token) => getAuth(app).verifyIdToken(token, true),
    db,
    key: deriveKey(masterKey()),
    now: () => Date.now(),
    // Drapeau : tant qu'il vaut autre chose que "1", aucune route existante n'est bloquée.
    enforce: process.env.DEVICE_TRUST_ENFORCE === "1",
    sendCode: async ({ to, code, deviceLabel }) => {
      const mail = buildDeviceCodeEmail({ code, expiresMinutes: 5, deviceLabel });
      const sent = await sendWithMemberGmail({ db, to, subject: mail.subject, html: mail.html, text: mail.text });
      if (!sent?.ok || !sent?.id) throw new Error("DEVICE_CODE_EMAIL_SEND_FAILED");
    },
    notifyRecoveryUse: async ({ to, when, label }) => {
      const mail = buildRecoveryNoticeEmail({ when, label });
      const sent = await sendWithMemberGmail({ db, to, subject: mail.subject, html: mail.html, text: mail.text });
      if (!sent?.ok || !sent?.id) throw new Error("DEVICE_RECOVERY_EMAIL_SEND_FAILED");
    }
  };
}
