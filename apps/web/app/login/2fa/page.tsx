import type { Metadata } from "next";
import { signOut } from "@/app/actions";
import { AuthShell } from "@/components/auth-shell";
import { TotpCodeForm } from "@/components/totp-code-form";
import { Button, Card } from "@/components/ui";
import { safeNextPath } from "@/lib/safe-redirect";
import { requireSession } from "@/lib/session";
import { verifyLoginCode } from "./actions";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function MfaChallengePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { email } = await requireSession();
  const params = await searchParams;
  const next = safeNextPath(typeof params["next"] === "string" ? params["next"] : undefined);

  return (
    <AuthShell
      title="Verificação em duas etapas"
      description={`${email ? `Conectado como ${email}. ` : ""}Confirme o código do app autenticador para continuar.`}
    >
      <Card>
        <TotpCodeForm action={verifyLoginCode} hidden={{ next }} submitLabel="Confirmar e entrar" idPrefix="challenge" />
      </Card>
      <Card>
        <h2 className="text-base font-semibold tracking-tight">Perdeu o acesso ao app?</h2>
        <p className="mt-1 text-sm text-muted">
          Use outro app autenticador que você tenha cadastrado. Se não tiver nenhum, fale com o responsável pelo
          Prospect AI: depois de confirmar sua identidade, ele remove o fator no painel de autenticação e você
          cadastra um novo.
        </p>
        <form action={signOut} className="mt-4">
          <Button type="submit" variant="secondary">
            Sair
          </Button>
        </form>
      </Card>
    </AuthShell>
  );
}
