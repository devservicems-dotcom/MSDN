import { FileText } from "lucide-react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Asset, Channel } from "@/lib/growth/types";

import { useAction } from "./hooks";
import { formatSize } from "./ui";

export function ChannelSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const channels = useAction<Array<Channel>>("channels.list");
  const rows = channels.data ?? [];
  return (
    <Select value={value === "" ? "none" : value} onValueChange={(next) => onChange(next === "none" ? "" : next)}>
      <SelectTrigger>
        <SelectValue placeholder="Choisir une chaîne" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">{rows.length === 0 ? "Aucune chaîne enregistrée" : "Choisir plus tard"}</SelectItem>
        {rows.map((channel) => (
          <SelectItem key={channel.id} value={channel.id}>
            {channel.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function AssetPicker({
  value,
  onChange,
  categories,
  max = 12,
}: {
  value: Array<string>;
  onChange: (value: Array<string>) => void;
  categories?: Array<Asset["category"]>;
  max?: number;
}) {
  const assets = useAction<Array<Asset>>("assets.list");
  const rows = (assets.data ?? []).filter((asset) => !categories || categories.includes(asset.category));
  if (assets.isLoading) return <p className="text-sm text-muted-foreground">Chargement de la bibliothèque…</p>;
  if (rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">Aucun fichier compatible dans la bibliothèque. Ajoute-en depuis « Bibliothèque ».</p>;
  }
  return (
    <ul className="grid max-h-56 gap-1.5 overflow-y-auto pr-1">
      {rows.map((asset) => {
        const checked = value.includes(asset.id);
        return (
          <li key={asset.id}>
            <label className={`grid cursor-pointer grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-3 rounded-xl border px-3 py-2 text-sm transition-colors ${checked ? "border-primary bg-primary/15" : "border-border bg-muted/30 hover:border-accent/50"}`}>
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--primary)]"
                checked={checked}
                onChange={() => onChange(checked ? value.filter((id) => id !== asset.id) : value.length >= max ? value : [...value, asset.id])}
              />
              <FileText className="h-4 w-4 text-accent" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-foreground">{asset.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {asset.category.toUpperCase()} · {formatSize(asset.size)}
                  {asset.textLength > 0 ? ` · ${asset.textLength.toLocaleString("fr-FR")} caractères lus` : ""}
                </span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
