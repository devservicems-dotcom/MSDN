import type { Database, Json as DbJson } from "@/integrations/cloudflare/types";
export type Row<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type Insert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
export type Json = NonNullable<DbJson>;
