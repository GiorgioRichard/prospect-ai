import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, Notice } from "@/components/auth-shell";
import { Card, buttonStyles } from "@/components/ui";
import { listVerifiedTotp } from "@/lib/mfa";
import { safeNextPath } from "@/lib/safe-redirect";
import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RemoveFactorForm, TotpEnrollment } from "../account-forms";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "America/Sao_Paulo" });

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { aal } = await requireSession();
  const params = await searchParams;
  const required = params["obrigatorio"] === "1";
  const next = safeNextPath(typeof params["next"] === "string" ? params["next"] : undefined, "");
  const supabase = await createSupabaseServerClient();
  const factors = (await listVerifiedTotp(supabase)) ?? [];

  return (
    <AuthShell
      title="Verificação em duas etapas"
      description="Ao entrar, além da senha ou do link, o Prospect AI pede o código de 6 dígitos do app autenticador do seu celular."
      wide
    >
      {required ? (
        <Notice tone="info">
          Proprietário e Administrador precisam da verificação em duas etapas para usar o workspace. Configure o app
          autenticador abaixo para continuar.
        </Notice>
      ) : null}
      {params["ativado"] === "1" ? <Notice tone="info">Verificação em duas etapas ativada.</Notice> : null}
      {params["removido"] === "1" ? <Notice tone="info">App autenticador removido.</Notice> : null}

      <Card>
        <h2 className="mb-1 text-base font-semibold tracking-tight">Apps autenticadores</h2>
        {factors.length === 0 ? (
          <p className="mb-4 text-sm text-muted">Nenhum app cadastrado ainda.</p>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-border">
            {factors.map((factor) => {
              const label = factor.friendlyName ?? "App autenticador";
              return (
                <li key={factor.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="text-sm">
                    <span className="font-medium">{label}</span>
                    <span className="block text-muted">Cadastrado em {dateFormat.format(new Date(factor.createdAt))}</span>
                  </span>
                  {aal === "aal2" ? <RemoveFactorForm factorId={factor.id} label={label} /> : null}
                </li>
              );
            })}
          </ul>
        )}
        <TotpEnrollment next={next} hasFactors={factors.length > 0} />
      </Card>

      <Card>
        <h2 className="text-base font-semibold tracking-tight">Se perder o celular</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
          <li>Cadastre um segundo app autenticador (outro celular ou um gerenciador de senhas) como reserva.</li>
          <li>
            Sem nenhum app, fale com o responsável pelo Prospect AI. Depois de confirmar sua identidade, ele remove o
            fator no painel de autenticação e você cadastra um novo no próximo acesso.
          </li>
        </ul>
      </Card>

      <p className="flex flex-wrap gap-3">
        <Link href="/conta" className={buttonStyles.ghost}>
          Minha conta
        </Link>
        {next ? (
          <Link href={next} className={buttonStyles.ghost}>
            Voltar ao workspace
          </Link>
        ) : null}
      </p>
    </AuthShell>
  );
}
