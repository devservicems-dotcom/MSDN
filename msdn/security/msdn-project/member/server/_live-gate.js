// MS Live — contrôle d'ouverture côté serveur.
// Le service reste fermé aux membres tant que le Fondateur principal ne l'a pas ouvert
// (msdn/v3/publicSettings/msLive.enabled === true). Le Fondateur principal garde l'accès pour ses tests.
const DB_ROOT = "msdn/v3";
const OWNER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";

export function msLiveAllowed(setting, uid) {
  if (uid && uid === OWNER_UID) return true;
  return Boolean(setting && typeof setting === "object" && setting.enabled === true);
}

export async function msLiveGate(db, uid) {
  const setting = (await db.ref(`${DB_ROOT}/publicSettings/msLive`).get()).val();
  if (msLiveAllowed(setting, uid)) return { ok: true };
  return { ok: false, status: 403, code: "MS_LIVE_CLOSED", message: "MS Live n’est pas encore ouvert. Le service sera annoncé dès sa validation officielle." };
}
