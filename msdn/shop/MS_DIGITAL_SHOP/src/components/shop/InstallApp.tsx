import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

function isInstallPrompt(event: Event): event is InstallPromptEvent {
  return "prompt" in event && "userChoice" in event;
}

// Bouton « Installer l'application » (écran d'accueil). Android/Chrome : invite native ; iPhone : instructions Partager.
export function InstallApp({
  compact = false,
  large = false,
}: {
  compact?: boolean;
  large?: boolean;
}): ReactElement | null {
  const [evt, setEvt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && navigator.standalone === true);
    setInstalled(standalone);
    setIos(/iphone|ipad|ipod/iu.test(navigator.userAgent));
    const onPrompt = (e: Event): void => {
      e.preventDefault();
      if (isInstallPrompt(e)) {
        setEvt(e);
      }
    };
    const onInstalled = () => {
      setInstalled(true);
      setEvt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  if (installed) {
    return null;
  }
  async function install() {
    if (evt) {
      await evt.prompt();
      await evt.userChoice.catch(() => {});
      setEvt(null);
      return;
    }
    setHelp(true);
  }
  return (
    <>
      <Button
        size={compact ? "sm" : large ? "lg" : "default"}
        variant="outline"
        onClick={() => {
          void install();
        }}
        className={large ? "h-12 rounded-full border-primary/40 px-6 text-primary" : "rounded-full"}
      >
        <Download />
        Installer l’app
      </Button>
      {help && (
        <div
          role="dialog"
          aria-label="Installer l’application"
          className="fixed inset-x-3 bottom-24 z-50 rounded-2xl border border-border bg-card p-4 shadow-glow"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm">
              {ios ? (
                <>
                  Sur iPhone : touchez <Share className="inline h-4 w-4" />{" "}
                  <strong>Partager</strong>, puis <strong>« Sur l’écran d’accueil »</strong>.
                </>
              ) : (
                <>
                  Ouvrez le menu <strong>⋮</strong> de Chrome, puis touchez{" "}
                  <strong>« Installer l’application »</strong> ou{" "}
                  <strong>« Ajouter à l’écran d’accueil »</strong>.
                </>
              )}
            </p>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Fermer"
              onClick={() => {
                setHelp(false);
              }}
            >
              <X />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
