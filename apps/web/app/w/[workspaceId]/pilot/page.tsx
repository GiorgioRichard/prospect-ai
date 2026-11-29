import { pilotOverviewSchema } from "@prospect-ai/contracts";
import {
  LOST_REASON_LABELS,
  NICHES,
  PILOT_DECISION_LABELS,
  PILOT_GATE_LABELS,
  canManageMembers,
  type LostReason,
  type NicheCode,
} from "@prospect-ai/domain";
import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { GATE_STATUS_LABELS, GATE_STATUS_STYLES, formatCents, formatHours, formatRatio } from "@/lib/pilot";
import { loadWorkspace } from "@/lib/workspace";
import { AddCostForm, CreatePilotForm, DecisionForm, GateForm, RemoveCostButton } from "./pilot-forms";

export const metadata: Metadata = { title: "Piloto" };

const dateFmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const SOURCE_LABELS: Record<string, string> = { OSM: "OpenStreetMap", CSV: "CSV", MANUAL: "Manual" };
const segmentLabel = (s: string) => (s === "ALL" ? "Todos" : s === "UNKNOWN" ? "Sem nicho" : (NICHES[s as NicheCode]?.label ?? s));

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-lg font-semibold tracking-tight">{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  );
}

export default async function PilotPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api, userId } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/pilot`, pilotOverviewSchema);
  const manager = canManageMembers(workspace.role);
  const today = new Date().toISOString().slice(0, 10);

  if (!result.ok) {
    return (
      <p role="alert" className="text-danger">
        {result.error.message} (código {result.error.requestId})
      </p>
    );
  }
  const { plan, metrics, costs, gates, decision } = result.data;
  const active = plan?.status === "ACTIVE";
  const allPass = gates.length > 0 && gates.every((g) => g.status === "PASS");

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Piloto</h1>
        <p className="mt-1 text-sm text-muted">
          Métricas do PRD calculadas a partir dos dados do workspace, sem promessa de conversão. Se um gate falha, não se avança pelo
          calendário (ROADMAP).
        </p>
      </div>

      {!plan || !active ? (
        manager ? (
          <Card>
            <h2 className="mb-4 text-base font-semibold tracking-tight">{plan ? "Novo piloto" : "Criar o piloto"}</h2>
            <CreatePilotForm workspaceId={workspace.id} today={today} />
          </Card>
        ) : !plan ? (
          <Card>
            <p className="text-sm text-muted">Nenhum piloto ainda. Proprietários e administradores criam o piloto.</p>
          </Card>
        ) : null
      ) : null}

      {plan && metrics ? (
        <>
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold tracking-tight">
                {plan.name} <span className="text-sm font-normal text-muted">· {active ? "em andamento" : "encerrado"}</span>
              </h2>
              <a href={`/w/${workspace.id}/pilot/${plan.id}/metrics.csv`} className="text-sm text-primary underline">
                Exportar métricas (CSV)
              </a>
            </div>
            <p className="mt-1 text-sm text-muted">
              {dateFmt.format(new Date(`${plan.startDate}T00:00:00Z`))} a {dateFmt.format(new Date(`${plan.endDate}T00:00:00Z`))} ·{" "}
              {plan.segments.map((s) => NICHES[s].label).join(", ")} · {plan.municipalities.map((m) => `${m.name}/${m.uf}`).join(", ")}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Empresas" value={`${metrics.companies.total} / ${metrics.companies.target}`} />
              <Stat
                label="Precisão dos sinais"
                value={formatRatio(metrics.precision.value)}
                hint={`${metrics.precision.sample} de ${metrics.precision.sampleTarget} revisões · meta ${formatRatio(metrics.precision.target)}`}
              />
              <Stat
                label="Tempo até diagnóstico"
                value={formatHours(metrics.timeToDiagnosticHours.median)}
                hint={`mediana · p90 ${formatHours(metrics.timeToDiagnosticHours.p90)} · ${metrics.timeToDiagnosticHours.count} leads`}
              />
              <Stat
                label="Custo por oportunidade"
                value={formatCents(metrics.cost.perOpportunityCents)}
                hint={`${formatCents(metrics.cost.totalCents)} ÷ ${metrics.cost.opportunities} interessados ou mais`}
              />
            </dl>
          </Card>

          <Card>
            <h2 className="text-base font-semibold tracking-tight">Funil</h2>
            <dl className="mt-3 grid grid-cols-3 gap-4 sm:grid-cols-6">
              <Stat label="Empresas" value={String(metrics.funnel.companies)} />
              <Stat label="Contatadas" value={String(metrics.funnel.contacted)} />
              <Stat label="Responderam" value={String(metrics.funnel.replied)} hint={`taxa ${formatRatio(metrics.responseRate)}`} />
              <Stat label="Interessadas" value={String(metrics.funnel.interested)} />
              <Stat label="Clientes" value={String(metrics.funnel.won)} />
              <Stat label="Perdidas" value={String(metrics.funnel.lost)} />
            </dl>
            {Object.keys(metrics.lostReasons).length > 0 ? (
              <p className="mt-3 text-sm text-muted">
                Motivos de perda:{" "}
                {Object.entries(metrics.lostReasons)
                  .map(([r, n]) => `${r === "UNKNOWN" ? "não informado" : LOST_REASON_LABELS[r as LostReason]} (${n})`)
                  .join(", ")}
              </p>
            ) : null}
            <p className="mt-2 text-xs text-muted">
              Contatada = envio confirmado ou etapa Contatado em diante; os números dependem do registro no app.
            </p>
          </Card>

          <Card>
            <h2 className="text-base font-semibold tracking-tight">Cobertura de campos e fontes</h2>
            <div tabIndex={0} className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Cobertura de campos por segmento</caption>
                <thead className="text-muted">
                  <tr>
                    <th scope="col" className="py-2 pr-4 font-medium">Segmento</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Empresas</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Site</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Telefone</th>
                    <th scope="col" className="py-2 pr-4 font-medium">E-mail</th>
                    <th scope="col" className="py-2 font-medium">Endereço</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.coverage.map((c) => (
                    <tr key={c.segment} className="border-t border-border">
                      <th scope="row" className="py-2 pr-4 font-normal">{segmentLabel(c.segment)}</th>
                      <td className="py-2 pr-4">{c.total}</td>
                      <td className="py-2 pr-4">{formatRatio(c.website)}</td>
                      <td className="py-2 pr-4">{formatRatio(c.phone)}</td>
                      <td className="py-2 pr-4">{formatRatio(c.email)}</td>
                      <td className="py-2">{formatRatio(c.address)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-muted">
              Fontes:{" "}
              {Object.entries(metrics.companies.bySource)
                .map(([s, n]) => `${SOURCE_LABELS[s] ?? s} (${n})`)
                .join(", ") || "—"}
            </p>
          </Card>

          <Card>
            <h2 className="text-base font-semibold tracking-tight">Custos</h2>
            {active && manager ? (
              <div className="mt-3">
                <AddCostForm workspaceId={workspace.id} planId={plan.id} today={today} />
              </div>
            ) : null}
            {costs.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Nenhum custo lançado.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2 text-sm">
                {costs.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                    <span>
                      {dateFmt.format(new Date(`${c.incurredOn}T00:00:00Z`))} · {c.description} · <strong>{formatCents(c.amountCents)}</strong>
                      {c.hours !== null ? (
                        <span className="text-muted">
                          {" "}
                          ({c.hours.toLocaleString("pt-BR")} h × {formatCents(c.hourlyRateCents)})
                        </span>
                      ) : null}
                    </span>
                    {active && manager ? <RemoveCostButton workspaceId={workspace.id} planId={plan.id} costId={c.id} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2 className="text-base font-semibold tracking-tight">Gates</h2>
            <ul className="mt-3 flex flex-col gap-4">
              {gates.map((g) => (
                <li key={g.gate} className="border-t border-border pt-3 text-sm">
                  <p>
                    <span className="font-medium">{PILOT_GATE_LABELS[g.gate]}</span> ·{" "}
                    <span className={GATE_STATUS_STYLES[g.status]}>{GATE_STATUS_LABELS[g.status]}</span>
                    {g.automatic ? <span className="text-muted"> · calculado pelo sistema</span> : null}
                  </p>
                  {g.gate === "G4_JOURNEY" ? (
                    <p className="text-xs text-muted">
                      Auditoria aprovada {metrics.journey.audited ? "✓" : "✗"} · diagnóstico compartilhado{" "}
                      {metrics.journey.diagnosticShared ? "✓" : "✗"} · envio confirmado {metrics.journey.messageSent ? "✓" : "✗"} · supressão
                      testada {metrics.journey.suppressionTested ? "✓" : "✗"}
                    </p>
                  ) : null}
                  {!g.automatic && g.note ? (
                    <p className="text-xs text-muted">
                      “{g.note}” · {g.checkedBy === userId ? "você" : "outro membro"}
                      {g.checkedAt ? `, ${dateTime.format(new Date(g.checkedAt))}` : ""}
                    </p>
                  ) : null}
                  {!g.automatic && active && manager ? (
                    <div className="mt-2">
                      <GateForm
                        workspaceId={workspace.id}
                        planId={plan.id}
                        gate={g.gate}
                        status={g.status}
                        note={g.note}
                        label={PILOT_GATE_LABELS[g.gate]}
                      />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <h2 className="text-base font-semibold tracking-tight">Decisão go/no-go</h2>
            {decision ? (
              <div className="mt-2 text-sm">
                <p>
                  <strong>{PILOT_DECISION_LABELS[decision.decision]}</strong> · {dateTime.format(new Date(decision.decidedAt))} ·{" "}
                  {decision.decidedBy === userId ? "você" : "outro membro"}
                </p>
                <p className="mt-1 whitespace-pre-line">{decision.justification}</p>
                <p className="mt-2 text-xs text-muted">As métricas e os gates acima são o retrato congelado no momento da decisão.</p>
              </div>
            ) : manager ? (
              <div className="mt-3">
                <DecisionForm workspaceId={workspace.id} planId={plan.id} allPass={allPass} />
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">Proprietários e administradores registram a decisão.</p>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
