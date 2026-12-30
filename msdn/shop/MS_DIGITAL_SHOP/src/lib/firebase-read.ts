import type { DataSnapshot } from "firebase/database";
import type { z } from "zod";

// The children of a Firebase node that match the schema, with their keys; the others are ignored.
export function snapshotEntries<T>(
  snapshot: DataSnapshot,
  schema: z.ZodType<T>,
): Array<[string, T]> {
  const entries: Array<[string, T]> = [];
  snapshot.forEach((child) => {
    const value: unknown = child.val();
    const parsed = schema.safeParse(value);
    if (parsed.success) {
      entries.push([child.key, parsed.data]);
    }
  });
  return entries;
}

// The children of a Firebase node that match the schema; the others are ignored.
export function snapshotValues<T>(snapshot: DataSnapshot, schema: z.ZodType<T>): Array<T> {
  return snapshotEntries(snapshot, schema).map(([, value]) => value);
}

// The grandchildren of a Firebase node that match the schema, with the key of their parent.
export function snapshotGroups<T>(
  snapshot: DataSnapshot,
  schema: z.ZodType<T>,
): Array<[string, T]> {
  const rows: Array<[string, T]> = [];
  snapshot.forEach((group) => {
    for (const value of snapshotValues(group, schema)) {
      rows.push([group.key, value]);
    }
  });
  return rows;
}

// The value of a Firebase node when it matches the schema, otherwise null.
export function snapshotValue<T>(snapshot: DataSnapshot, schema: z.ZodType<T>): T | null {
  const value: unknown = snapshot.val();
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// For an effect that subscribed to nothing.
export function noCleanup(): void {
  // Nothing was subscribed.
}
