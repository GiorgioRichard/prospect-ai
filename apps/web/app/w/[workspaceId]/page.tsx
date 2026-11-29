import {
  evidenceSummarySchema,
  followUpSchema,
  pilotOverviewSchema,
  pipelineSchema,
} from "@prospect-ai/contracts";
import { canManageProfiles } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { FunnelChart } from "@/components/funnel-chart";
import { Icon } from "@/components/icons/icon";
import {
  Card,
  CardHeader,
  EmptyState,
  IconChip,
  PageHeader,
  StatTile,
  StatusPill,
  buttonStyles,
} from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { dueLabel, formatCount, overviewNumbers } from "@/lib/overview";
import { formatRatio } from "@/lib/pilot";
import { listProfiles } from "@/lib/profiles";
import { loadWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Visão geral" };

export default async function WorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, userId, api } = await loadWorkspace(workspaceId);
  const w = `/w/${workspace.id}`;
  const [profiles, pipeline, followUps, evidences, pilot] = await Promise.all([
    listProfiles(api, workspace.id),
    api.get(`/v1/workspaces/${workspace.id}/pipeline`, pipelineSchema),
    api.get(
      `/v1/workspaces/${workspace.id}/follow-ups?status=PENDING&limit=5`,
      z.object({ items: z.array(followUpSchema) }),
    ),
    api.get(`/v1/workspaces/${workspace.id}/evidences/summary`, evidenceSummarySchema),
    api.get(`/v1/workspaces/${workspace.id}/pilot`, pilotOverviewSchema),
  ]);
  const hasProfiles = profiles.ok && profiles.data.items.length > 0;
  const numbers = pipeline.ok ? overviewNumbers(pipeline.data) : null;
  const pilotData = pilot.ok ? pilot.data : null;
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={workspace.name}
        title="Visão geral"
        description="O funil de hoje e o que pede atenção agora."
        actions={
          <>
            <Link href={`${w}/radar`} className={buttonStyles.secondary}>
              <Icon name="radar" size={16} /> Radar
            </Link>
            <Link href={`${w}/search`} className={buttonStyles.primary}>
              <Icon name="search" size={16} /> Buscar empresas
            </Link>
          </>
        }
      />

      {!hasProfiles && profiles.ok ? (
        <section className="flex flex-col gap-4 rounded-2xl border border-primary/30 bg-primary-soft p-5 sm:flex-row sm:items-center sm:p-6">
          <IconChip name="profiles" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Comece pelo perfil comercial</h2>
            <p className="mt-1 text-sm text-muted">
              Diga quais serviços você vende, para quais nichos e em quais cidades. A busca de empresas e o radar
              partem daqui.
            </p>
          </div>
          {canManageProfiles(workspace.role) ? (
            <Link href={`${w}/settings/profiles/new`} className={buttonStyles.primary}>
              Criar primeiro perfil
            </Link>
          ) : (
            <p className="text-sm text-muted">Peça a um proprietário ou administrador para criar o perfil.</p>
          )}
        </section>
      ) : null}

      {numbers ? (
        <section aria-label="Indicadores do pipeline" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <StatTile
            label="Leads"
            value={formatCount(numbers.total)}
            icon="leads"
            hint="Todas as etapas"
            href={`${w}/leads`}
          />
          <StatTile
            label="Em contato"
            value={formatCount(numbers.inProgress)}
            icon="send"
            hint="De Contatado a Em negociação"
            href={`${w}/pipeline`}
          />
          <StatTile
            label="Responderam"
            value={formatCount(numbers.replied)}
            icon="reply"
            hint="Respondeu em diante"
            href={`${w}/pipeline`}
          />
          <StatTile
            label="Clientes"
            value={formatCount(numbers.won)}
            icon="star"
            hint={numbers.lost > 0 ? `${formatCount(numbers.lost)} perdidos` : "Nenhum perdido"}
            href={`${w}/pipeline`}
          />
        </section>
      ) : (
        <Card>
          <p role="alert" className="text-danger">
            Não foi possível carregar o pipeline agora. Tente recarregar a página.
          </p>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            icon="pipeline"
            title="Funil de prospecção"
            description="Leads por etapa do pipeline, agora."
            actions={
              <Link href={`${w}/pipeline`} className={buttonStyles.ghost}>
                Abrir pipeline <Icon name="arrowRight" size={16} />
              </Link>
            }
          />
          {numbers && numbers.total > 0 ? (
            <FunnelChart funnel={numbers.funnel} />
          ) : (
            <EmptyState
              icon="search"
              title="Nenhum lead no funil ainda"
              action={
                <Link href={`${w}/search`} className={buttonStyles.secondary}>
                  Buscar empresas
                </Link>
              }
            >
              Busque ou importe empresas para começar a acompanhar o funil.
            </EmptyState>
          )}
        </Card>

        <Card>
          <CardHeader
            icon="calendar"
            title="Próximos retornos"
            description="Follow-ups pendentes, do mais próximo."
          />
          {followUps.ok && followUps.data.items.length > 0 ? (
            <ul className="-mx-2 flex flex-col">
              {followUps.data.items.map((f) => {
                const label = dueLabel(new Date(f.dueAt), now);
                return (
                  <li key={f.id}>
                    <Link
                      href={`${w}/leads/${f.leadId}`}
                      className="flex min-h-12 items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2"
                    >
                      <IconChip name={f.messageId ? "send" : "bell"} tone="neutral" size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{f.leadName}</span>
                        {f.note ? <span className="block truncate text-xs text-muted">{f.note}</span> : null}
                      </span>
                      <StatusPill tone={f.overdue ? "danger" : label === "Hoje" ? "warning" : "neutral"}>
                        {f.overdue ? "Atrasado" : label}
                      </StatusPill>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon="check" title="Nada pendente">
              Os retornos marcados nas mensagens aparecem aqui.
            </EmptyState>
          )}
          <Link href={`${w}/messages`} className={`${buttonStyles.ghost} mt-2 w-full`}>
            Ver mensagens <Icon name="arrowRight" size={16} />
          </Link>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {evidences.ok ? (
          <Card>
            <CardHeader icon="review" title="Revisão de evidências" />
            <p className="text-[1.75rem] leading-none font-semibold tabular-nums">
              {formatCount(evidences.data.pending)}
            </p>
            <p className="mt-1 text-sm text-muted">
              aguardando revisão
              {evidences.data.conflicts > 0 ? ` · ${formatCount(evidences.data.conflicts)} com conflito` : ""}
            </p>
            <p className="mt-3 text-sm">
              Precisão revisada: <span className="font-semibold">{formatRatio(evidences.data.precision)}</span>
            </p>
            <Link href={`${w}/evidences`} className={`${buttonStyles.secondary} mt-4`}>
              Revisar evidências
            </Link>
          </Card>
        ) : null}

        {pilotData?.plan && pilotData.metrics ? (
          <Card>
            <CardHeader icon="pilot" title={`Piloto · ${pilotData.plan.name}`} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-muted">Empresas</dt>
                <dd className="font-semibold tabular-nums">
                  {pilotData.metrics.companies.total} de {pilotData.metrics.companies.target}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Precisão</dt>
                <dd className="font-semibold tabular-nums">{formatRatio(pilotData.metrics.precision.value)}</dd>
              </div>
              <div>
                <dt className="text-muted">Contatadas</dt>
                <dd className="font-semibold tabular-nums">{pilotData.metrics.funnel.contacted}</dd>
              </div>
              <div>
                <dt className="text-muted">Gates aprovados</dt>
                <dd className="font-semibold tabular-nums">
                  {pilotData.gates.filter((g) => g.status === "PASS").length} de {pilotData.gates.length}
                </dd>
              </div>
            </dl>
            <Link href={`${w}/pilot`} className={`${buttonStyles.secondary} mt-4`}>
              Abrir o piloto
            </Link>
          </Card>
        ) : null}

        <Card>
          <CardHeader icon="members" title="Seu acesso" />
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Papel</dt>
            <dd>{ROLE_LABELS[workspace.role]}</dd>
            <dt className="text-muted">Seu ID de usuário</dt>
            <dd>
              <code className="rounded bg-surface-2 px-1.5 py-0.5 break-all">{userId}</code>
            </dd>
          </dl>
          <p className="mt-3 text-sm text-muted">
            Compartilhe este ID com um administrador de outro workspace para ser adicionado a ele.
          </p>
        </Card>
      </div>
    </div>
  );
}
