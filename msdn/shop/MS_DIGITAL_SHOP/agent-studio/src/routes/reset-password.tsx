import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/app/logo";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Connexion MS DIGITAL NETWORK — MS AGENT STUDIO" },
      {
        name: "description",
        content: "La connexion à MS AGENT STUDIO utilise votre compte MS DIGITAL NETWORK.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="glass animate-rise w-full max-w-md rounded-3xl p-6 sm:p-8">
        <Link to="/" className="mb-6 inline-block">
          <Logo />
        </Link>
        <h1 className="text-2xl font-bold">Connexion avec MSDN</h1>
        <p className="mt-4 text-sm text-muted-foreground">
          La connexion locale et la réinitialisation par e-mail ne sont pas utilisées.
          Connectez-vous avec votre compte MS DIGITAL NETWORK; pour réinitialiser son mot de passe,
          utilisez les outils de récupération MSDN.
        </p>
        <Button asChild className="mt-6 w-full bg-brand text-primary-foreground">
          <Link to="/auth">Continuer avec MS DIGITAL NETWORK</Link>
        </Button>
      </div>
    </div>
  );
}
