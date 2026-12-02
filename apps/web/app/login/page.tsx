import type { Metadata } from "next";
import { AuthShell, Notice } from "@/components/auth-shell";
import { Card } from "@/components/ui";
import { safeNextPath } from "@/lib/safe-redirect";
import { MagicLinkForm, PasswordLoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

const ERROR_MESSAGES: Record<string, string> = {
  link: "O link é inválido, já foi usado ou expirou. Solicite um novo e abra-o neste mesmo navegador.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params["next"] === "string" ? params["next"] : undefined);
  const errorKey = typeof params["error"] === "string" ? params["error"] : undefined;
  const errorMessage = errorKey ? ERROR_MESSAGES[errorKey] : undefined;

  return (
    <AuthShell title="Entrar no Prospect AI" description="Use seu e-mail e senha, ou peça um link de acesso.">
      {errorMessage ? <Notice>{errorMessage}</Notice> : null}
      <Card>
        <h2 className="mb-4 text-base font-semibold tracking-tight">Com senha</h2>
        <PasswordLoginForm next={next} />
      </Card>
      <Card>
        <h2 className="mb-1 text-base font-semibold tracking-tight">Sem senha</h2>
        <p className="mb-4 text-sm text-muted">Receba um link de acesso no e-mail.</p>
        <MagicLinkForm next={next} />
      </Card>
      <p className="text-sm text-muted">
        Recebeu um convite? Abra o link do convite para criar sua senha. Quem tem a verificação em duas etapas
        ativa confirma o código do app autenticador depois de entrar.
      </p>
    </AuthShell>
  );
}
