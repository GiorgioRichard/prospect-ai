import { PASSWORD_MIN_LENGTH, requiresMfa } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/actions";
import { AuthShell, Notice } from "@/components/auth-shell";
import { Button, Card, buttonStyles } from "@/components/ui";
import { invitationPath, loadInvitationPreview } from "@/lib/invitations";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AcceptInvitationForm, InvitationSignUpForm } from "./invitation-forms";

export const metadata: Metadata = { title: "Convite", referrer: "no-referrer", robots: { index: false } };

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" });

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preview = await loadInvitationPreview(token);

  // A página abre com ou sem sessão (proxy): aqui só lemos quem está logado, se houver.
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const sessionEmail = typeof data?.claims?.email === "string" ? data.claims.email.toLowerCase() : null;
  const loggedIn = typeof data?.claims?.sub === "string";

  if (!preview) {
    return (
      <AuthShell title="Convite indisponível">
        <Notice>O convite é inválido, expirou, foi revogado ou já foi usado. Peça um novo a quem convidou você.</Notice>
        <p>
          <Link href={loggedIn ? "/" : "/login"} className={buttonStyles.secondary}>
            {loggedIn ? "Ir para o início" : "Entrar"}
          </Link>
        </p>
      </AuthShell>
    );
  }

  const summary = (
    <Card>
      <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted">Workspace</dt>
        <dd className="font-medium">{preview.workspaceName}</dd>
        <dt className="text-muted">Papel</dt>
        <dd>{ROLE_LABELS[preview.role]}</dd>
        <dt className="text-muted">E-mail</dt>
        <dd className="break-all">{preview.email}</dd>
        <dt className="text-muted">Válido até</dt>
        <dd>{dateFormat.format(new Date(preview.expiresAt))}</dd>
      </dl>
      {requiresMfa(preview.role) ? (
        <p className="mt-4 text-sm text-muted">
          Este papel exige verificação em duas etapas: depois de aceitar, você configura um app autenticador.
        </p>
      ) : null}
    </Card>
  );

  if (loggedIn && sessionEmail === preview.email) {
    return (
      <AuthShell title="Aceitar convite" description={`Você entrou como ${sessionEmail}.`}>
        {summary}
        <Card>
          <AcceptInvitationForm token={token} />
        </Card>
      </AuthShell>
    );
  }

  if (loggedIn) {
    return (
      <AuthShell title="Convite para outro e-mail">
        {summary}
        <Notice>
          Você entrou como {sessionEmail ?? "outra conta"}, mas o convite é para {preview.email}. Saia e entre com o
          e-mail do convite.
        </Notice>
        <form action={signOut}>
          <Button type="submit" variant="secondary">
            Sair
          </Button>
        </form>
      </AuthShell>
    );
  }

  const loginHref = `/login?next=${encodeURIComponent(invitationPath(token))}`;
  return (
    <AuthShell
      title={`Convite para ${preview.workspaceName}`}
      description="Crie sua senha para entrar. Depois, confirme o e-mail pelo link que enviaremos."
    >
      {summary}
      <Card>
        <h2 className="mb-4 text-base font-semibold tracking-tight">Criar conta com senha</h2>
        <InvitationSignUpForm token={token} minLength={PASSWORD_MIN_LENGTH} />
      </Card>
      <p className="text-sm">
        Já tem conta com {preview.email}?{" "}
        <Link href={loginHref} className="text-primary underline underline-offset-4">
          Entre para aceitar
        </Link>
        .
      </p>
    </AuthShell>
  );
}
