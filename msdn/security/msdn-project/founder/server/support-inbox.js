// Boîte de réception support du Founder Center. L'accès est délégué par permission.
import { getDb, json, methodGuard, readBody, requireAccess, appendAudit, cleanText } from "./founder/_shared.mjs";
import { pushToUid } from "./_push-helper.js";
import { enqueueNotificationEmail } from "../../member/server/_notify.js";
const ROOT = "msdn/v3";
const UID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const ID_RE = /^[A-Za-z0-9_-]{5,128}$/;
const obj = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
export default async function handler(req) {
  const guard = methodGuard(req, ["GET", "POST"]);
  if (guard) return guard;
  try {
    const body = req.method === "POST" ? await readBody(req) : {};
    const action = cleanText(body.action, 30);
    const permission = req.method === "GET" || action === "mark-read" ? "msdn.support.read" : "msdn.support.manage";
    const { user, access } = await requireAccess(req, permission);
    const db = getDb();
    if (req.method === "GET") {
      const [threadsSnap, readSnap, claimsSnap] = await Promise.all([
        db.ref(`${ROOT}/supportThreads`).limitToLast(200).get(),
        db.ref(`founderCenter/supportRead/${user.uid}`).get(),
        db.ref(`${ROOT}/supportClaims`).limitToLast(200).get()
      ]);
      const readMap = obj(readSnap.val());
      const claims = obj(claimsSnap.val());
      const ticketMetaSnap = await db.ref(`${ROOT}/supportTicketMeta`).limitToLast(200).get();
      const ticketMeta = obj(ticketMetaSnap.val());
      const threads = (await Promise.all(Object.entries(obj(threadsSnap.val())).map(async ([uid, messages]) => {
        const ticket = obj(ticketMeta[uid]);
        if (ticket.status === "closed") return null;
        const rows = Object.entries(obj(messages)).filter(([, m]) => m && typeof m === "object").sort((a, b) => (Number(a[1].at) || 0) - (Number(b[1].at) || 0));
        if (!rows.length) return null;
        const last = rows[rows.length - 1]?.[1] || {};
        const profile = (await db.ref(`${ROOT}/users/${uid}`).get()).val() || {};
        const lastAt = Number(last.at) || 0;
        const latestMemberAt = rows.reduce((value, [, message]) => message?.from === "member" ? Math.max(value, Number(message.at) || 0) : value, 0);
        const latestOtherStaffAt = rows.reduce((value, [, message]) => message?.from === "support" && message?.fromUid !== user.uid ? Math.max(value, Number(message.at) || 0) : value, 0);
        const unread = Math.max(latestMemberAt, latestOtherStaffAt) > (Number(readMap[uid]) || 0);
        const recentMessages = await Promise.all(rows.slice(-40).map(async ([, message]) => {
          const from = message.from === "support" ? "support" : message.from === "assistant" ? "assistant" : "member";
          let avatarUrl = from === "member" ? String(profile.avatarUrl || "") : "";
          if (from === "support" && /^[A-Za-z0-9_-]{8,128}$/.test(String(message.fromUid || ""))) {
            const staffProfile = (await db.ref(`${ROOT}/users/${message.fromUid}`).get().catch(() => null))?.val?.() || {};
            avatarUrl = String(staffProfile.avatarUrl || "");
          }
          if (!/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\//.test(avatarUrl)) avatarUrl = "";
          return {
            from, fromName: String(message.fromName || (from === "support" ? "Équipe MSDN" : from === "assistant" ? "Assistant MSDN" : profile.name || profile.displayName || "Membre")).slice(0, 80),
            fromAvatar: avatarUrl,
            text: String(message.text || "").slice(0, 2000), at: Number(message.at) || 0,
            attachment: message.attachment && /^https:\/\/res\.cloudinary\.com\//.test(String(message.attachment.url || "")) ? String(message.attachment.url).slice(0, 500) : ""
          };
        }));
        const claim = claims[uid] || null;
        const claimActive = !!claim && Number(claim.at) > latestMemberAt;
        return { ticketStatus: ["open","pending"].includes(ticket.status) ? ticket.status : "open", ticketUpdatedAt: Number(ticket.updatedAt) || 0, partner: Boolean(profile.partnerPlan?.status === "active" && Number(profile.partnerPlan?.expiresAt || profile.partnerExpiresAt) > Date.now()), claimedBy: claimActive ? String(claim.name || "Équipe").slice(0, 80) : "", claimedByUid: claimActive ? String(claim.uid || "") : "", claimedAt: claimActive ? Number(claim.at) : 0, uid, name: String(profile.name || profile.displayName || "Membre").slice(0, 80), avatarUrl: /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\//.test(String(profile.avatarUrl || "")) ? String(profile.avatarUrl).slice(0, 500) : "", email: String(profile.email || "").slice(0, 120), lastText: String(last.text || "").slice(0, 500), lastAt, lastFrom: last.from || "member", lastAttachment: (last.attachment && /^https:\/\/res\.cloudinary\.com\//.test(String(last.attachment.url || ""))) ? String(last.attachment.url).slice(0, 500) : "", count: rows.length, unread, messages: recentMessages };
      }))).filter(Boolean);
      threads.sort((a, b) => (Number(b.partner) - Number(a.partner)) || (b.lastAt - a.lastAt));
      const availability = (await db.ref(`${ROOT}/publicConfig/supportAvailability`).get()).val() || {};
      return json({ ok: true, threads, me: user.uid, owner: access.role === "owner", unread: threads.filter(t => t.unread).length, available: availability.available !== false }, 200, req);
    }
    if (action === "ticket-status") {
      const uid = cleanText(body.uid, 128);
      const status = cleanText(body.status, 20);
      if (!UID_RE.test(uid)) return json({ ok: false, message: "Membre invalide." }, 400, req);
      if (!["open", "pending", "closed"].includes(status)) return json({ ok: false, message: "Statut de ticket invalide." }, 400, req);
      const now = Date.now();
      if (status === "closed") {
        await Promise.all([
          db.ref(`${ROOT}/supportThreads/${uid}`).remove(),
          db.ref(`${ROOT}/supportClaims/${uid}`).remove(),
        ]);
        const memberNotices = await db.ref(`${ROOT}/notifications/${uid}`).get().catch(() => null);
        const memberDeletes = {};
        for (const [id, notice] of Object.entries(obj(memberNotices?.val()))) {
          if (/^Réponse (du support|de l’assistant) MSDN$/i.test(String(notice?.title || ""))) memberDeletes[`${ROOT}/notifications/${uid}/${id}`] = null;
        }
        const accessSnap = await db.ref("founderCenter/access").get().catch(() => null);
        const staffUids = new Set(["8hq8VLvE3VXVPNANM6kyuWmw4k43", ...Object.keys(obj(accessSnap?.val()))]);
        for (const staffUid of staffUids) {
          const [staffSnap, appSnap] = await Promise.all([
            db.ref(`${ROOT}/staffNotifications/${staffUid}`).get().catch(() => null),
            db.ref(`${ROOT}/notifications/${staffUid}`).get().catch(() => null),
          ]);
          for (const [id, notice] of Object.entries(obj(staffSnap?.val()))) if (notice?.threadUid === uid) memberDeletes[`${ROOT}/staffNotifications/${staffUid}/${id}`] = null;
          for (const [id, notice] of Object.entries(obj(appSnap?.val()))) if (notice?.threadUid === uid) memberDeletes[`${ROOT}/notifications/${staffUid}/${id}`] = null;
        }
        if (Object.keys(memberDeletes).length) await db.ref().update(memberDeletes);
      }
      await db.ref(`${ROOT}/supportTicketMeta/${uid}`).set({ status, updatedAt: now, updatedBy: user.uid });
      await appendAudit({ uid: user.uid, action: "msdn.support.ticket_status", targetType: "support_ticket", targetId: uid, details: { status, conversationErased: status === "closed" } });
      return json({ ok: true, status, message: status === "closed" ? "Ticket fermé : conversation retirée de la boîte de réception." : status === "pending" ? "Ticket mis en attente." : "Ticket rouvert." }, 200, req);
    }
    if (action === "mark-read") {
      const uid = cleanText(body.uid, 128);
      if (!UID_RE.test(uid)) return json({ ok: false, message: "Membre invalide." }, 400, req);
      const snap = await db.ref(`${ROOT}/supportThreads/${uid}`).get();
      const rows = Object.values(obj(snap.val())).filter(x => x && typeof x === "object");
      const lastAt = rows.reduce((n, m) => Math.max(n, Number(m.at) || 0), 0);
      await db.ref(`founderCenter/supportRead/${user.uid}/${uid}`).set(lastAt || Date.now());
      const notificationsRef = db.ref(`${ROOT}/notifications/${user.uid}`);
      const notificationsSnap = await notificationsRef.limitToLast(200).get();
      const notificationUpdates = {};
      for (const [notificationId, notification] of Object.entries(obj(notificationsSnap.val()))) {
        if (["support_message", "support_staff_reply"].includes(notification?.type) && notification?.threadUid === uid && notification.read !== true) {
          notificationUpdates[`${ROOT}/notifications/${user.uid}/${notificationId}/read`] = true;
          notificationUpdates[`${ROOT}/notifications/${user.uid}/${notificationId}/readAt`] = Date.now();
        }
      }
      if (Object.keys(notificationUpdates).length) await db.ref().update(notificationUpdates);
      return json({ ok: true, readAt: lastAt }, 200, req);
    }
    if (action === "claim") {
      const uid = cleanText(body.uid, 128);
      if (!UID_RE.test(uid)) return json({ ok: false, message: "Membre invalide." }, 400, req);
      const ticket = (await db.ref(`${ROOT}/supportTicketMeta/${uid}`).get()).val() || {};
      if (ticket.status === "closed") return json({ ok: false, message: "Ce ticket est fermé. Le membre doit envoyer une nouvelle demande." }, 409, req);
      const existing = (await db.ref(`${ROOT}/supportClaims/${uid}`).get()).val();
      if (existing && existing.uid !== user.uid && access.role !== "owner") return json({ ok: false, code: "CLAIMED", message: `Cette demande est déjà prise en charge par ${String(existing.name || "un membre de l’équipe").slice(0, 80)}.` }, 409, req);
      const staffName = String(access.displayName || user.name || "Équipe MSDN").slice(0, 80);
      await db.ref(`${ROOT}/supportClaims/${uid}`).set({ uid: user.uid, name: staffName, at: Date.now() });
      await appendAudit({ uid: user.uid, action: "msdn.support.claim", targetType: "support_ticket", targetId: uid });
      return json({ ok: true, message: "Demande prise en charge." }, 200, req);
    }
    if (action === "availability") {
      await db.ref(`${ROOT}/publicConfig/supportAvailability`).set({ available: body.available === true, updatedAt: Date.now(), by: user.uid });
      await appendAudit({ uid: user.uid, action: "support.availability", targetType: "support", details: { available: body.available === true } });
      return json({ ok: true, available: body.available === true }, 200, req);
    }
    if (action !== "reply") return json({ ok: false, message: "Action inconnue." }, 400, req);
    const uid = cleanText(body.uid, 128);
    const ticketState = (await db.ref(`${ROOT}/supportTicketMeta/${uid}`).get()).val() || {};
    if (ticketState.status === "closed") return json({ ok: false, message: "Ce ticket est fermé. Le membre doit créer une nouvelle demande." }, 409, req);
    const text = cleanText(body.text, 2000);
    if (!UID_RE.test(uid)) return json({ ok: false, message: "Membre invalide." }, 400, req);
    if (text.length < 2) return json({ ok: false, message: "Réponse : au moins 2 caractères." }, 400, req);
    // Verrou de prise en charge : une seule personne répond à la fois. Le verrou tombe dès que le membre écrit à nouveau.
    const threadSnap = await db.ref(`${ROOT}/supportThreads/${uid}`).get();
    const latestMemberAt = Object.values(obj(threadSnap.val())).reduce((v, m) => (m && m.from === "member" ? Math.max(v, Number(m.at) || 0) : v), 0);
    const claim = (await db.ref(`${ROOT}/supportClaims/${uid}`).get()).val();
    const heldByOther = !!claim && Number(claim.at) > latestMemberAt && claim.uid !== user.uid;
    if (heldByOther && access.role !== "owner") return json({ ok: false, code: "CLAIMED", message: `Déjà pris en charge par ${String(claim.name || "un membre de l’équipe").slice(0, 80)}. La discussion est verrouillée pour toi.` }, 409, req);
    const at = Date.now();
    const staffName = String(access.displayName || user.name || "Équipe MSDN").slice(0, 80);
    const replyRef = db.ref(`${ROOT}/supportThreads/${uid}`).push();
    await db.ref().update({
      [`${ROOT}/supportClaims/${uid}`]: { uid: user.uid, name: staffName, at },
      [`${ROOT}/supportThreads/${uid}/${replyRef.key}`]: { from: "support", fromUid: user.uid, fromName: staffName, text, at },
      [`${ROOT}/supportTicketMeta/${uid}`]: { status: "pending", updatedAt: at, updatedBy: user.uid }
    });
    await db.ref(`${ROOT}/notifications/${uid}`).push({ title: "Réponse du support MSDN", message: text.slice(0, 240), createdAt: at, read: false });
    await pushToUid(db, uid, { title: "Réponse du support MSDN", body: text.slice(0, 160), url: "/utilisateur/" }).catch(() => {});
    await enqueueNotificationEmail(db, uid, { title: "Réponse du support MSDN", message: text.slice(0, 400), url: "/utilisateur/", app: "MSDN Membres", eventId: `support-reply:${uid}:${replyRef.key}` }).catch(() => {});
    const staffAccessSnap = await db.ref("founderCenter/access").get().catch(() => null);
    const otherStaff = [];
    for (const [staffUid, staffAccess] of Object.entries(obj(staffAccessSnap?.val()))) {
      if (staffUid === user.uid || staffAccess?.status !== "active") continue;
      const permissions = Array.isArray(staffAccess.permissions) ? staffAccess.permissions : [];
      if (staffAccess.role === "owner" || permissions.includes("*") || permissions.includes("msdn.support.read") || permissions.includes("msdn.support.manage")) otherStaff.push(staffUid);
    }
    await Promise.all(otherStaff.map(async staffUid => {
      const staffMessage = `${String(access.displayName || user.name || "Équipe MSDN").slice(0, 70)} : ${text.slice(0, 150)}`;
      await db.ref(`${ROOT}/notifications/${staffUid}`).push({ type: "support_staff_reply", threadUid: uid, title: "Réponse publiée dans le support", message: staffMessage, createdAt: at, read: false }).catch(() => {});
      await pushToUid(db, staffUid, { title: "Réponse publiée dans le support", body: staffMessage.slice(0, 150), url: "/fondateur/" }).catch(() => {});
      await enqueueNotificationEmail(db, staffUid, { title: "Réponse publiée dans le support", message: staffMessage, url: "/fondateur/", app: "MSDN Fondateur", eventId: `support-staff-reply:${uid}:${replyRef.key}:${staffUid}` }).catch(() => {});
    }));
    await db.ref(`founderCenter/supportRead/${user.uid}/${uid}`).set(at);
    const { creditWorkAction } = await import("./_work-credit.js");
    await creditWorkAction(db, user.uid, "support_reply", `support_${uid}_${at}`, { text }).catch(() => {});
    await appendAudit({ uid: user.uid, action: "support.reply", targetType: "support_thread", targetId: uid, details: { length: text.length } });
    return json({ ok: true, at }, 200, req);
  } catch (e) {
    const status = Number(e?.statusCode) || 500;
    return json({ ok: false, message: status === 403 ? "La permission Support n’est pas attribuée à ce compte." : status === 401 ? "Session invalide. Reconnecte-toi." : "Boîte support indisponible pour le moment." }, status, req);
  }
}
