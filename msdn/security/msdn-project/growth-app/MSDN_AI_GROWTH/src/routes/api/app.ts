import { createFileRoute } from "@tanstack/react-router";

import { handleAction } from "@/lib/growth/actions.server";
import { errorResponse, requireFounder } from "@/lib/growth/auth.server";
import { sendMsdnNotificationEvent } from "@/lib/growth/fire.server";

// Point d'entrée unique des actions de l'application. Chaque appel vérifie le compte Fondateur.
export const ACTION_NOTICES: Record<string, { title: string; message: string }> = {
  "courses.create": { title: "Cours créé", message: "Un nouveau cours a été créé dans MSDN AI Growth." },
  "courses.outline": { title: "Plan de cours généré", message: "Le plan de votre cours a été généré." },
  "courses.generateModule": { title: "Module de cours généré", message: "Un module de votre cours a été généré." },
  "courses.finalize": { title: "Cours finalisé", message: "Votre cours a été finalisé dans MSDN AI Growth." },
  "courses.preparePosts": { title: "Publications préparées", message: "Les contenus de publication du cours ont été préparés." },
  "courses.approveAll": { title: "Cours approuvé", message: "Les modules du cours ont été approuvés." },
  "lessons.generateVoice": { title: "Audio de leçon généré", message: "La génération audio de votre leçon est terminée." },
  "posts.save": { title: "Publication enregistrée", message: "Votre publication a été enregistrée." },
  "posts.setStatus": { title: "Statut de publication modifié", message: "Le statut de votre publication a été mis à jour." },
  "posts.schedule": { title: "Publication planifiée", message: "Votre publication a été ajoutée au calendrier." },
  "posts.publishNow": { title: "Publication traitée", message: "Le résultat de votre demande de publication est disponible." },
  "posts.retry": { title: "Nouvelle tentative traitée", message: "Le résultat de la nouvelle tentative est disponible." },
  "plans.create": { title: "Plan créé", message: "Un nouveau plan a été créé dans MSDN AI Growth." },
  "plans.setStatus": { title: "Plan mis à jour", message: "Le statut de votre plan a été modifié." },
  "tasks.runDueNow": { title: "Tâches planifiées exécutées", message: "L'exécution des tâches arrivées à échéance est terminée." },
  "content.generate": { title: "Contenu généré", message: "La génération de contenu est terminée." },
  "campaigns.create": { title: "Campagne créée", message: "Votre campagne a été créée dans MSDN AI Growth." },
  "campaigns.setStatus": { title: "Campagne mise à jour", message: "Le statut de votre campagne a été modifié." },
  "motion.generate": { title: "Création média terminée", message: "La génération média demandée est terminée." },
  "channels.add": { title: "Canal ajouté", message: "Un canal a été ajouté à votre espace Growth." },
  "channels.test": { title: "Test de canal terminé", message: "Le test du canal est terminé." },
  "telegram.saveToken": { title: "Configuration Telegram modifiée", message: "La configuration Telegram a été mise à jour." },
};

export const Route = createFileRoute("/api/app")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let firebaseIdToken = "";
        let trackedAction = "";
        try {
          await requireFounder(request);
          firebaseIdToken = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
          const raw = await request.text();
          if (raw.length > 200_000) return Response.json({ ok: false, message: "Demande trop volumineuse." }, { status: 413 });
          const body = JSON.parse(raw) as { action?: unknown; payload?: unknown };
          const action = typeof body.action === "string" ? body.action : "";
          trackedAction = action;
          const payload = body.payload && typeof body.payload === "object" ? (body.payload as Record<string, unknown>) : {};
          const data = await handleAction(action, payload);
          const notice = ACTION_NOTICES[action];
          if (notice) {
            const actionSucceeded = !(data && typeof data === "object" && (data as Record<string, unknown>).ok === false);
            const resultId = (data as Record<string, unknown> | null)?.id ?? payload.id ?? payload.courseId ?? payload.postId ?? "result";
            await sendMsdnNotificationEvent(firebaseIdToken, {
              title: actionSucceeded ? notice.title : "Action non terminée",
              message: actionSucceeded
                ? notice.message
                : `L’action « ${notice.title} » n’a pas abouti. Ouvrez MSDN AI Growth pour consulter le message et réessayer si nécessaire.`,
              eventId: `${action}:${actionSucceeded ? "success" : "failed"}:${String(resultId).slice(0, 80)}`,
            }).catch((error) => console.warn("Growth notification dispatch failed", String(error instanceof Error ? error.message : error).slice(0, 120)));
          }
          return Response.json({ ok: true, data }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          const notice = ACTION_NOTICES[trackedAction];
          if (notice && firebaseIdToken) {
            await sendMsdnNotificationEvent(firebaseIdToken, {
              title: "Action non terminée",
              message: `L’action « ${notice.title} » n’a pas abouti. Ouvrez MSDN AI Growth pour consulter le message et réessayer si nécessaire.`,
              eventId: `${trackedAction}:failed:${crypto.randomUUID()}`,
            }).catch((notificationError) => console.warn("Growth failure notification dispatch failed", String(notificationError instanceof Error ? notificationError.message : notificationError).slice(0, 120)));
          }
          return errorResponse(error);
        }
      },
    },
  },
});
