import { PASSWORD_MIN_LENGTH } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/actions";
import { AuthShell, Notice } from "@/components/auth-shell";
import { Button, Card, buttonStyles } from "@/components/ui";
import { requireSession } from "@/lib/session";
import { ChangePasswordForm } from "./account-forms";

export const metadata: Metadata = { title: "Minha conta" };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { email, aal } = await requireSession();
  const params = await searchParams;
  const recovering = params["recuperacao"] === "1";

  return (
    <AuthShell title="Minha conta" description={email ? `Conectado como ${email}.` : undefined} wide>
      {recovering ? (
        <Notice tone="info">Link de recuperação confirmado. Crie a senha nova abaixo.</Notice>
      ) : null}
      <Card>
        <h2 id="senha" className="text-base font-semibold tracking-tight">
          Senha
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          Crie uma senha para entrar sem esperar o link por e-mail, ou troque a atual. O link de acesso continua
          funcionando.
        </p>
        <ChangePasswordForm minLength={PASSWORD_MIN_LENGTH} />
      </Card>
      <Card>
        <h2 className="text-base font-semibold tracking-tight">Verificação em duas etapas</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          {aal === "aal2"
            ? "Ativa nesta sessão: você confirmou o código do app autenticador."
            : "Além da senha ou do link, peça um código do app autenticador. Obrigatória para Proprietário e Administrador."}
        </p>
        <Link href="/conta/2fa" className={buttonStyles.secondary}>
          Gerenciar verificação em duas etapas
        </Link>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/" className={buttonStyles.ghost}>
          Voltar para o workspace
        </Link>
        <form action={signOut}>
          <Button type="submit" variant="ghost">
            Sair
          </Button>
        </form>
      </div>
    </AuthShell>
  );
}
