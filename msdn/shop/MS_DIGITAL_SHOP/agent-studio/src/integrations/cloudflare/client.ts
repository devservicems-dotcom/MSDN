import { createD1Client } from "@/lib/cloudflare/d1-client";
// Toutes les requêtes du navigateur passent par /api/db et une session HttpOnly.
export const db = createD1Client();
