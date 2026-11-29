import {
  activitySchema,
  evidenceSummarySchema,
  followUpSchema,
  pilotOverviewSchema,
  pipelineSchema,
} from "@prospect-ai/contracts";
import { canManageProfiles, weekOverWeek, type ActivityMetric } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ActivityChart } from "@/components/activity-chart";
import { FunnelChart } from "@/components/funnel-chart";
import { Icon, type IconName } from "@/components/icons/icon";
import {
  Card,
  CardHeader,
  EmptyState,
  IconChip,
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

const today = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Sao_Paulo",
});

const QUICK: ReadonlyArray<{ path: string; title: string; text: string; icon: IconName }> = [
  { path: "/search", title: "Buscar empresas", text: "Nichos e cidades do perfil", icon: "search" },
  { path: "/evidences", title: "Revisar evidências", text: "Aprovar antes de abordar", icon: "review" },
  { path: "/radar", title: "Radar da semana", text: "Quem priorizar agora", icon: "radar" },
  { path: "/messages", title: "Mensagens", text: "Rascunhos e envios", icon: "messages" },
];

export default async function WorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, userId, api } = await loadWorkspace(workspaceId);
  const w = `/w/${workspace.id}`;
  const [profiles, pipeline, followUps, evidences, pilot, activity] = await Promise.all([
    listProfiles(api, workspace.id),
    api.get(`/v1/workspaces/${workspace.id}/pipeline`, pipelineSchema),
    api.get(
      `/v1/workspaces/${workspace.id}/follow-ups?status=PENDING&limit=5`,
      z.object({ items: z.array(followUpSchema) }),
    ),
    api.get(`/v1/workspaces/${workspace.id}/evidences/summary`, evidenceSummarySchema),
    api.get(`/v1/workspaces/${workspace.id}/pilot`, pilotOverviewSchema),
    api.get(`/v1/workspaces/${workspace.id}/activity?weeks=8`, activitySchema),
  ]);
  const hasProfiles = profiles.ok && profiles.data.items.length > 0;
  const numbers = pipeline.ok ? overviewNumbers(pipeline.data) : null;
  const pilotData = pilot.ok ? pilot.data : null;
  const weeks = activity.ok ? activity.data.weeks : [];
  const now = new Date();

  /** Fluxo da semana (não o estoque do cartão): "+4 entraram em contato nesta semana · 0 na anterior". */
  const kpi = (metric: ActivityMetric, verb: string) => {
    if (!activity.ok) return {};
    const wow = weekOverWeek(weeks, metric);
    return {
      trend: { id: metric, values: weeks.map((wk) => wk[metric]) },
      delta: { value: wow.current, suffix: `${verb} nesta semana · ${wow.previous} na anterior` },
    };
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="hero-glow flex flex-col gap-4 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className="font-medium text-primary">{workspace.name}</span>
            <span aria-hidden>·</span>
            <span className="first-letter:uppercase">{today.format(now)}</span>
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-[2.25rem]">Visão geral</h1>
          <p className="text-sm text-muted sm:text-base">O funil de hoje e o que pede atenção agora.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`${w}/radar`} className={`${buttonStyles.secondary} group`}>
            <Icon name="radar" size={16} /> Radar
          </Link>
          <Link href={`${w}/search`} className={`${buttonStyles.primary} group`}>
            <Icon name="search" size={16} /> Buscar empresas
            <Icon name="arrowRight" size={14} className="nudge" />
          </Link>
        </div>
      </header>

      {!hasProfiles && profiles.ok ? (
        <section className="interactive relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-primary/30 bg-primary-soft p-5 sm:flex-row sm:items-center sm:p-6">
          <div aria-hidden className="dot-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(90deg,transparent,black)]" />
          <span className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface text-primary shadow-[var(--shadow-card)]">
            <Icon name="profiles" size={20} />
          </span>
          <div className="relative min-w-0 flex-1">
            <h2 className="font-semibold">Comece pelo perfil comercial</h2>
            <p className="mt-1 text-sm text-muted">
              Diga quais serviços você vende, para quais nichos e em quais cidades. A busca de empresas e o radar
              partem daqui.
            </p>
          </div>
          {canManageProfiles(workspace.role) ? (
            <Link href={`${w}/settings/profiles/new`} className={`${buttonStyles.primary} group relative`}>
              Criar primeiro perfil
              <Icon name="arrowRight" size={14} className="nudge" />
            </Link>
          ) : (
            <p className="relative text-sm text-muted">Peça a um proprietário ou administrador para criar o perfil.</p>
          )}
        </section>
      ) : null}

      {numbers ? (
        <section aria-label="Indicadores do pipeline" className="stagger grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:gap-4 xl:grid-cols-4">
          <StatTile label="Leads" value={numbers.total} icon="leads" href={`${w}/leads`} {...kpi("newLeads", "novos")} />
          <StatTile label="Em contato" value={numbers.inProgress} icon="send" href={`${w}/pipeline`} {...kpi("contacted", "em contato")} />
          <StatTile label="Responderam" value={numbers.replied} icon="reply" href={`${w}/pipeline`} {...kpi("replied", "responderam")} />
          <StatTile
            label="Clientes"
            value={numbers.won}
            icon="star"
            href={`${w}/pipeline`}
            {...kpi("won", "fecharam")}
            hint={activity.ok ? undefined : numbers.lost > 0 ? `${formatCount(numbers.lost)} perdidos` : "Nenhum perdido"}
          />
        </section>
      ) : (
        <Card>
          <p role="alert" className="text-danger">
            Não foi possível carregar o pipeline agora. Tente recarregar a página.
          </p>
        </Card>
      )}

      <div className="stagger grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            icon="gauge"
            title="Atividade semanal"
            description="Leads novos, contatos, respostas e clientes por semana."
            actions={
              <span className="inline-flex items-center gap-2 text-xs text-muted">
                <span className="live-dot" aria-hidden /> Atualizado ao abrir
              </span>
            }
          />
          {activity.ok ? (
            <ActivityChart weeks={weeks} />
          ) : (
            <p role="alert" className="text-sm text-danger">
              Não foi possível carregar a atividade agora.
            </p>
          )}
        </Card>

        <Card>
          <CardHeader icon="calendar" title="Próximos retornos" description="Follow-ups pendentes, do mais próximo." />
          {followUps.ok && followUps.data.items.length > 0 ? (
            <ul className="-mx-2 flex flex-col">
              {followUps.data.items.map((f) => {
                const label = dueLabel(new Date(f.dueAt), now);
                return (
                  <li key={f.id}>
                    <Link
                      href={`${w}/leads/${f.leadId}`}
                      className="group flex min-h-12 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface-2"
                    >
                      <IconChip name={f.messageId ? "send" : "bell"} tone="neutral" size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{f.leadName}</span>
                        {f.note ? <span className="block truncate text-xs text-muted">{f.note}</span> : null}
                      </span>
                      <StatusPill tone={f.overdue ? "danger" : label === "Hoje" ? "warning" : "neutral"}>
                        {f.overdue ? "Atrasado" : label}
                      </StatusPill>
                      <Icon name="chevronRight" size={14} className="nudge text-muted" />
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
          <Link href={`${w}/messages`} className={`${buttonStyles.ghost} group mt-2 w-full`}>
            Ver mensagens <Icon name="arrowRight" size={16} className="nudge" />
          </Link>
        </Card>
      </div>

      <div className="stagger grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            icon="pipeline"
            title="Funil de prospecção"
            description="Leads por etapa do pipeline, agora."
            actions={
              <Link href={`${w}/pipeline`} className={`${buttonStyles.ghost} group`}>
                Abrir pipeline <Icon name="arrowRight" size={16} className="nudge" />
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
          <CardHeader icon="arrowRight" title="Ações rápidas" description="Atalhos para o ciclo da semana." />
          <ul className="-mx-2 flex flex-col">
            {QUICK.map((q) => (
              <li key={q.path}>
                <Link
                  href={`${w}${q.path}`}
                  className="group flex min-h-12 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface-2"
                >
                  <IconChip name={q.icon} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{q.title}</span>
                    <span className="block truncate text-xs text-muted">{q.text}</span>
                  </span>
                  <Icon name="chevronRight" size={14} className="nudge text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center gap-2 px-1 text-xs text-muted">
            <kbd className="rounded-md border border-border bg-surface-2 px-1.5 font-sans">Ctrl K</kbd>
            (⌘K no Mac) abre a busca de telas, ações e leads.
          </p>
        </Card>
      </div>

      <div className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {evidences.ok ? (
          <Card interactive>
            <CardHeader icon="review" title="Revisão de evidências" />
            <p className="text-[1.9rem] leading-none font-semibold tabular-nums">{formatCount(evidences.data.pending)}</p>
            <p className="mt-1 text-sm text-muted">
              aguardando revisão
              {evidences.data.conflicts > 0 ? ` · ${formatCount(evidences.data.conflicts)} com conflito` : ""}
            </p>
            <div className="mt-4">
              <div className="flex justify-between text-xs text-muted">
                <span>Precisão revisada</span>
                <span className="font-semibold text-text tabular-nums">{formatRatio(evidences.data.precision)}</span>
              </div>
              <svg aria-hidden viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1.5 h-1.5 w-full">
                <rect width="100" height="6" rx="3" className="fill-surface-2" />
                <rect
                  width={(evidences.data.precision ?? 0) * 100}
                  height="6"
                  rx="3"
                  className="grow-x fill-primary"
                />
                <line
                  x1={evidences.data.target.precision * 100}
                  x2={evidences.data.target.precision * 100}
                  y1="0"
                  y2="6"
                  strokeWidth="0.8"
                  className="stroke-text"
                />
              </svg>
              <p className="mt-1 text-xs text-muted">Meta: {formatRatio(evidences.data.target.precision)}</p>
            </div>
            <Link href={`${w}/evidences`} className={`${buttonStyles.secondary} group mt-4`}>
              Revisar evidências <Icon name="arrowRight" size={14} className="nudge" />
            </Link>
          </Card>
        ) : null}

        {pilotData?.plan && pilotData.metrics ? (
          <Card interactive>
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
            <Link href={`${w}/pilot`} className={`${buttonStyles.secondary} group mt-4`}>
              Abrir o piloto <Icon name="arrowRight" size={14} className="nudge" />
            </Link>
          </Card>
        ) : null}

        <Card interactive>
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
