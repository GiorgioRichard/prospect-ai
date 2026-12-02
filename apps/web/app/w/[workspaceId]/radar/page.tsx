import { randomUUID } from "node:crypto";
import { pageSchema, radarItemSchema, radarRunSchema } from "@prospect-ai/contracts";
import { INTENT_LABELS, NICHES, SERVICE_CODES, SERVICE_LABELS, canWrite, type ServiceCode } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Button, Card, EmptyState, buttonStyles, inputStyles } from "@/components/ui";
import { JOB_STATUS_LABELS, isActiveJob } from "@/lib/jobs";
import { listProfiles } from "@/lib/profiles";
import { ACTION_LABELS, CONFIDENCE_LABELS, CONFIDENCE_STYLES, FACTOR_LABELS, FACTOR_ORDER, formatFactor, scoreLabel } from "@/lib/radar";
import { loadWorkspace } from "@/lib/workspace";
import { AutoRefresh } from "../jobs/[jobId]/job-live";
import { FeedbackForm, GenerateRadarButton } from "./radar-forms";
import { Icon } from "@/components/icons/icon";
import { WorkTypeChip } from "@/components/work-type";
import { workTypeIcon } from "@/lib/work-types";

export const metadata: Metadata = { title: "Radar" };

const CLASSES = ["A", "B", "C"] as const;
const CONFIDENCES = ["HIGH", "MEDIUM", "LOW"] as const;
const weekLabel = (weekStart: string) =>
  new Date(`${weekStart}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function RadarPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const base = `/w/${workspace.id}/radar`;
  const writer = canWrite(workspace.role);

  const profiles = await listProfiles(api, workspace.id);
  const profileList = profiles.ok ? profiles.data.items : [];
  const profile = profileList.find((p) => p.id === str(sp["profile"])) ?? profileList[0];
  if (!profile) {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Radar</h1>
        <Card>
          <EmptyState
            icon="radar"
            title="Configure o radar"
            action={
              <Link href={`/w/${workspace.id}/settings/profiles`} className={buttonStyles.primary}>
                Crie um perfil
              </Link>
            }
          >
            O radar usa os serviços, nichos e cidades de um perfil comercial para começar.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const runs = await api.get(`/v1/workspaces/${workspace.id}/radar-runs?profileId=${profile.id}&limit=12`, pageSchema(radarRunSchema));
  const runList = runs.ok ? runs.data.items : [];
  const run = runList.find((r) => r.id === str(sp["run"])) ?? runList[0];

  const filters = {
    scoreClass: CLASSES.find((c) => c === str(sp["scoreClass"])) ?? "",
    confidence: CONFIDENCES.find((c) => c === str(sp["confidence"])) ?? "",
    service: (SERVICE_CODES as readonly string[]).includes(str(sp["service"])) ? (str(sp["service"]) as ServiceCode) : "",
    municipalityId: /^\d{7}$/.test(str(sp["municipalityId"])) ? str(sp["municipalityId"]) : "",
  };
  const query = new URLSearchParams({ limit: "25" });
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const cursor = str(sp["cursor"]);
  if (cursor) query.set("cursor", cursor);

  const items =
    run && run.status === "SUCCEEDED"
      ? await api.get(`/v1/workspaces/${workspace.id}/radar-runs/${run.id}/items?${query.toString()}`, pageSchema(radarItemSchema))
      : null;
  const link = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ profile: profile.id, ...(run ? { run: run.id } : {}) });
    for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `${base}?${p.toString()}`;
  };

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <AutoRefresh active={run ? isActiveJob(run.status) : false} />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Radar</h1>
        <p className="mt-1 text-sm text-muted">
          Empresas do perfil ordenadas por score por serviço. O score indica necessidade e aderência observáveis, não probabilidade de
          compra; só evidências aprovadas e dentro da validade contam. Pesos em versão proposta, ainda não calibrada.
        </p>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <form method="get" action={base} className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="radar-profile" className="text-sm font-medium">
              Perfil comercial
            </label>
            <select id="radar-profile" name="profile" defaultValue={profile.id} className={`${inputStyles} w-64`}>
              {profileList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="secondary">
            Abrir
          </Button>
        </form>
        {writer ? <GenerateRadarButton workspaceId={workspace.id} profileId={profile.id} idempotencyKey={randomUUID()} /> : null}
      </div>

      {runList.length === 0 ? (
        <Card>
          <p>
            Ainda não há radar para este perfil. Ele é gerado automaticamente toda segunda-feira às 6h (horário de Brasília){writer ? " ou pelo botão acima" : ""}.
          </p>
        </Card>
      ) : (
        <nav aria-label="Semanas" className="flex flex-wrap gap-2 text-sm">
          {runList.map((r) => (
            <Link
              key={r.id}
              href={`${base}?profile=${profile.id}&run=${r.id}`}
              aria-current={r.id === run?.id ? "page" : undefined}
              className={`rounded-md border px-3 py-1 ${r.id === run?.id ? "border-primary text-primary" : "border-border"}`}
            >
              Semana de {weekLabel(r.weekStart)}
            </Link>
          ))}
        </nav>
      )}

      {run ? (
        <Card>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">Semana</dt>
            <dd>
              {weekLabel(run.weekStart)} · {run.trigger === "SCHEDULED" ? "agendado" : "gerado manualmente"}
            </dd>
            <dt className="text-muted">Situação</dt>
            <dd role="status" aria-live="polite">
              {JOB_STATUS_LABELS[run.status]}{" "}
              <Link href={`/w/${workspace.id}/jobs/${run.jobId}`} className="text-primary underline">
                ver job
              </Link>
            </dd>
            <dt className="text-muted">Resultado</dt>
            <dd>
              {run.completedAt ? `${run.itemCount} no radar de ${run.candidates} leads do perfil` : "—"} · método {run.methodologyVersion}
            </dd>
          </dl>
        </Card>
      ) : null}

      {run && run.status === "SUCCEEDED" ? (
        <form method="get" action={base} className="flex flex-wrap items-end gap-4" role="search">
          <input type="hidden" name="profile" value={profile.id} />
          <input type="hidden" name="run" value={run.id} />
          <div className="flex flex-col gap-1">
            <label htmlFor="f-class" className="text-sm font-medium">
              Classe
            </label>
            <select id="f-class" name="scoreClass" defaultValue={filters.scoreClass} className={`${inputStyles} w-28`}>
              <option value="">Todas</option>
              {CLASSES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="f-conf" className="text-sm font-medium">
              Confiança
            </label>
            <select id="f-conf" name="confidence" defaultValue={filters.confidence} className={`${inputStyles} w-32`}>
              <option value="">Todas</option>
              {CONFIDENCES.map((c) => (
                <option key={c} value={c}>
                  {CONFIDENCE_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="f-service" className="text-sm font-medium">
              Serviço
            </label>
            <select id="f-service" name="service" defaultValue={filters.service} className={`${inputStyles} w-56`}>
              <option value="">Todos</option>
              {profile.services.map((s) => (
                <option key={s} value={s}>
                  {SERVICE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="f-city" className="text-sm font-medium">
              Cidade
            </label>
            <select id="f-city" name="municipalityId" defaultValue={filters.municipalityId} className={`${inputStyles} w-56`}>
              <option value="">Todas</option>
              {profile.regions.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.name}/{m.uf}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="secondary">
            Filtrar
          </Button>
        </form>
      ) : null}

      {items && !items.ok ? (
        <p role="alert" className="text-danger">
          Não foi possível carregar o radar (requestId {items.error.requestId}).
        </p>
      ) : null}
      {items?.ok && items.data.items.length === 0 ? (
        <Card>
          <p>Nenhuma empresa {Object.values(filters).some(Boolean) ? "com esses filtros" : "do nicho e das cidades do perfil"} neste radar.</p>
        </Card>
      ) : null}
      {items?.ok && items.data.items.length > 0 ? (
        <div tabIndex={0} className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Radar da semana</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">#</th>
                <th scope="col" className="px-3 py-2 font-medium">Empresa</th>
                <th scope="col" className="px-3 py-2 font-medium">Score</th>
                <th scope="col" className="px-3 py-2 font-medium">Confiança</th>
                <th scope="col" className="px-3 py-2 font-medium">Intenção</th>
                <th scope="col" className="px-3 py-2 font-medium">Ação sugerida</th>
                {writer ? <th scope="col" className="px-3 py-2 font-medium">Feedback</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.data.items.map((item) => (
                <tr key={item.id} className="border-t border-border align-top">
                  <td className="px-3 py-3 text-muted">{item.rank}</td>
                  <th scope="row" className="px-3 py-3 font-normal">
                    <Link href={`/w/${workspace.id}/leads/${item.lead.id}`} className="text-primary underline">
                      {item.lead.name}
                    </Link>
                    <p className="mt-1 text-xs text-muted">
                      {[item.lead.niche ? NICHES[item.lead.niche].label : null, item.lead.municipality ? `${item.lead.municipality.name}/${item.lead.municipality.uf}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </th>
                  <td className="px-3 py-3">
                    <p className="font-medium">{scoreLabel(item)}</p>
                    <p className="mt-1 text-xs">
                      <WorkTypeChip code={item.service} />
                    </p>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-primary">Fatores e evidências</summary>
                      <ul className="mt-1 flex flex-col gap-0.5 text-xs">
                        {FACTOR_ORDER.map((f) => (
                          <li key={f}>
                            {FACTOR_LABELS[f]}: {formatFactor(item.factors[f])}
                          </li>
                        ))}
                        <li className="text-muted">
                          {item.evidenceIds.length} evidências aprovadas usadas · {item.methodologyVersion}
                        </li>
                      </ul>
                      {item.services.length > 1 ? (
                        <ul className="mt-2 flex flex-col gap-0.5 text-xs text-muted">
                          {item.services.slice(1).map((s) => (
                            <li key={s.service} className="flex items-center gap-1">
                              <Icon name={workTypeIcon(s.service)} size={12} />
                              {SERVICE_LABELS[s.service]}: {scoreLabel(s)} · confiança {CONFIDENCE_LABELS[s.confidence].toLowerCase()}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </details>
                  </td>
                  <td className={`px-3 py-3 ${CONFIDENCE_STYLES[item.confidence]}`}>
                    {CONFIDENCE_LABELS[item.confidence]}
                    <p className="text-xs text-muted">{Math.round(item.coverage * 100)}% dos fatores conhecidos</p>
                  </td>
                  <td className={`px-3 py-3 ${item.intent === "NO_INTERACTION" ? "text-muted" : ""}`}>{INTENT_LABELS[item.intent]}</td>
                  <td className="px-3 py-3">
                    {item.contactBlocked ? <span className="text-danger">Contato bloqueado (opt-out)</span> : ACTION_LABELS[item.action]}
                  </td>
                  {writer ? (
                    <td className="px-3 py-3">
                      <p className="mb-1 text-xs text-muted">
                        {item.feedback.relevant} relevante · {item.feedback.notRelevant} não relevante
                      </p>
                      <FeedbackForm workspaceId={workspace.id} itemId={item.id} mine={item.feedback.mine?.relevant ?? null} leadName={item.lead.name} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {items?.ok && items.data.nextCursor ? (
        <Link href={link({ cursor: items.data.nextCursor })} className="text-primary underline">
          Próxima página
        </Link>
      ) : null}
    </div>
  );
}
