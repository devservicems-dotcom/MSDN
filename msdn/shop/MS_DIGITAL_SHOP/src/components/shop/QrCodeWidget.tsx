import { useEffect, useRef, useState } from "react";
import { Download, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";

type QrOptions = { text: string; width: number; height: number; correctLevel?: number };
type QrConstructor = new (element: HTMLElement, options: QrOptions) => unknown;
declare global {
  interface Window {
    QRCode?: QrConstructor & { CorrectLevel?: { M?: number } };
  }
}

/** Creates a downloadable QR code locally, using the existing MSDN-vendored QR encoder. */
export function QrCodeWidget({ url, label }: { url: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !holder.current) return;
    const target = holder.current;
    target.replaceChildren();
    setError("");
    const Qr = window.QRCode;
    if (!Qr) {
      setError("Le générateur QR n’a pas pu être chargé. Actualisez la page.");
      return;
    }
    try {
      new Qr(target, {
        text: url,
        width: 176,
        height: 176,
        correctLevel: Qr.CorrectLevel?.M ?? 0,
      });
    } catch {
      setError("Impossible de générer ce QR Code.");
    }
    return () => target.replaceChildren();
  }, [open, url]);

  function download() {
    const target = holder.current;
    if (!target) return;
    const qrCanvas = target.querySelector("canvas");
    const qrImage = target.querySelector("img");
    const source = qrCanvas instanceof HTMLCanvasElement ? qrCanvas : qrImage;
    if (!source) {
      setError("Le QR Code est encore en préparation. Réessayez dans un instant.");
      return;
    }

    // Export compact: a shareable 480 × 540 card, never a full-screen-sized QR image.
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 540;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Le téléchargement du QR Code n’est pas disponible sur cet appareil.");
      return;
    }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#d7e2f2";
    context.lineWidth = 3;
    context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
    context.fillStyle = "#10254b";
    context.textAlign = "center";
    context.font = "bold 20px Arial, sans-serif";
    context.fillText("MS DIGITAL NETWORK", 240, 38);
    context.font = "bold 24px Arial, sans-serif";
    const safeLabel = label.length > 30 ? `${label.slice(0, 27)}…` : label;
    context.fillText(safeLabel, 240, 74);
    context.imageSmoothingEnabled = false;
    context.drawImage(source, 80, 100, 320, 320);
    context.fillStyle = "#526176";
    context.font = "14px Arial, sans-serif";
    context.fillText(url.length > 58 ? `${url.slice(0, 55)}…` : url, 240, 454);
    context.font = "12px Arial, sans-serif";
    context.fillText("Scannez pour ouvrir la boutique", 240, 500);

    const anchor = document.createElement("a");
    anchor.href = canvas.toDataURL("image/png");
    anchor.download = `msdn-qr-${label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 40) || "partage"}.png`;
    anchor.click();
  }

  return (
    <div className="mt-2 rounded-xl border border-border bg-card p-3">
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen((value) => !value)}>
        <QrCode className="h-4 w-4" /> {open ? "Masquer le QR Code" : "Créer le QR Code"}
      </Button>
      {open && (
        <div className="mt-3 flex min-w-0 flex-col items-center gap-3 sm:flex-row sm:items-center">
          <div ref={holder} className="msdn-qr-holder grid h-[192px] w-[192px] min-w-0 shrink-0 place-items-center rounded-xl border bg-white p-2" aria-label={`QR Code de ${label}`} />
          <div className="min-w-0 w-full flex-1 space-y-2 text-center sm:text-left">
            <p className="text-sm font-bold">{label}</p>
            <p className="break-all text-xs text-muted-foreground">{url}</p>
            <Button type="button" size="sm" onClick={download} disabled={!!error}>
              <Download className="h-4 w-4" /> Télécharger le PNG
            </Button>
            {error && <p role="status" className="text-xs text-destructive">{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
