import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { FileArchive, FileText, Film, Image as ImageIcon, Loader2, Trash2, UploadCloud } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useAction, useRun } from "@/components/growth/hooks";
import { Empty, ErrorNote, Loading, PageHeader, Panel, Pill, formatDate, formatSize } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { uploadFile } from "@/lib/growth/client";
import type { Asset } from "@/lib/growth/types";

export const Route = createFileRoute("/app/bibliotheque")({
  component: LibraryPage,
});

const MAX_BYTES = 200 * 1024 * 1024;

function icon(category: Asset["category"]) {
  if (category === "zip") return FileArchive;
  if (category === "image") return ImageIcon;
  if (category === "video") return Film;
  return FileText;
}

function LibraryPage() {
  const assets = useAction<Array<Asset>>("assets.list");
  const remove = useRun<{ id: string }>("assets.delete", "Fichier supprimé.");
  const client = useQueryClient();
  const input = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState("");

  async function upload(files: FileList | null) {
    if (!files || files.length === 0 || progress) return;
    let done = 0;
    for (const file of Array.from(files)) {
      if (file.size > MAX_BYTES) {
        toast.error(`« ${file.name} » dépasse 200 Mo.`);
        continue;
      }
      setProgress(`Envoi de « ${file.name} »… 0 %`);
      try {
        const result = await uploadFile(file, (percent) => setProgress(`Envoi de « ${file.name} »… ${percent} %`));
        done += 1;
        if (!result.stored) toast.warning(`« ${file.name} » : le fichier n’a pas pu être conservé. ${result.storageError}`.trim());
        else if ((file.size > 20 * 1024 * 1024)) toast.info(`« ${file.name} » est conservé dans R2. Pour préserver les limites Workers, l’extraction automatique du texte est désactivée au-delà de 20 Mo.`);
        else if (result.ignored.length > 0) toast.info(`« ${file.name} » : ${result.ignored.length} fichier(s) de l’archive ignoré(s).`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : `« ${file.name} » n’a pas pu être envoyé.`);
      }
    }
    setProgress("");
    if (input.current) input.current.value = "";
    if (done > 0) toast.success(`${done} fichier${done > 1 ? "s" : ""} ajouté${done > 1 ? "s" : ""}.`);
    await client.invalidateQueries({ queryKey: ["growth"] });
  }

  return (
    <>
      <PageHeader title="Bibliothèque" description="PDF, ZIP, DOCX, TXT, images et vidéos jusqu’à 200 Mo, conservés dans Cloudflare R2. L’extraction automatique des documents est limitée à 20 Mo pour protéger le Worker. Aucun fichier n’est exécuté." />
      <Panel>
        <input ref={input} type="file" multiple hidden accept=".pdf,.zip,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,.mp4" onChange={(event) => void upload(event.target.files)} />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={progress !== ""}
          className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center transition-colors hover:border-accent/60 disabled:opacity-70"
        >
          {progress ? <Loader2 className="h-7 w-7 animate-spin text-accent" aria-hidden /> : <UploadCloud className="h-7 w-7 text-accent" aria-hidden />}
          <span className="font-medium text-foreground">{progress || "Ajouter des fichiers"}</span>
          <span className="text-xs text-muted-foreground">Les fichiers sont envoyés par morceaux vers R2. Le texte des documents jusqu’à 20 Mo peut être lu pour l’IA.</span>
        </button>
      </Panel>

      <Panel title="Fichiers" className="mt-5">
        {assets.isLoading ? <Loading /> : null}
        {assets.error ? <ErrorNote error={assets.error} /> : null}
        {assets.data && assets.data.length === 0 ? <Empty title="La bibliothèque est vide" /> : null}
        <ul className="grid gap-3 md:grid-cols-2">
          {(assets.data ?? []).map((asset) => {
            const Icon = icon(asset.category);
            return (
              <li key={asset.id} className="rounded-xl border border-border bg-muted/30 p-3">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/20 text-accent">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{asset.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {asset.category.toUpperCase()} · {formatSize(asset.size)} · {formatDate(asset.createdAt)}
                    </p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label={`Supprimer ${asset.name}`} className="text-destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: asset.id })}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {asset.textLength > 0 ? <Pill tone="good">{asset.textLength.toLocaleString("fr-FR")} caractères lus</Pill> : <Pill>Pas de texte lu</Pill>}
                  {asset.entries.length > 0 ? <Pill tone="info">{asset.entries.length} document(s) dans l’archive</Pill> : null}
                  {asset.ignored.length > 0 ? <Pill tone="bad">{asset.ignored.length} ignoré(s)</Pill> : null}
                  {!asset.stored ? <Pill tone="bad">Non conservé</Pill> : asset.storageType === "r2" ? <Pill tone="good">Conservé dans R2</Pill> : null}
                </div>
                {asset.textPreview ? <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{asset.textPreview}</p> : null}
              </li>
            );
          })}
        </ul>
      </Panel>
    </>
  );
}
