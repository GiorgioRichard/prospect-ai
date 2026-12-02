import { randomUUID } from "node:crypto";
import {
  leadDetailSchema,
  leadEventSchema,
  leadContactStatusSchema,
  leadDiagnosticSchema,
  leadEvidenceHistorySchema,
  leadScoresSchema,
  leadWorkTypesSchema,
  pageSchema,
  templateListSchema,
  type EvidenceWithReviews,
} from "@prospect-ai/contracts";
import {
  MESSAGE_CHANNEL_LABELS,
  NICHES,
  SERVICE_LABELS,
  SIGNAL_CODES,
  SIGNAL_LABELS,
  STAGE_LABELS,
  WORK_TYPE_ORIGIN_LABELS,
  canReviewStatus,
  canWrite,
} from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Icon } from "@/components/icons/icon";
import { Card, IconChip, StatusPill } from "@/components/ui";
import { WorkTypeChip, WorkTypeList } from "@/components/work-type";
import { READING_LABELS, STATUS_LABELS, STATUS_STYLES, describeEvidence, describeReview, readingOf } from "@/lib/evidence";
import { ACTION_LABELS, CONFIDENCE_LABELS, CONFIDENCE_STYLES, FACTOR_LABELS, FACTOR_ORDER, formatFactor, scoreLabel } from "@/lib/radar";
import { STAGE_TONES, describeLeadEvent } from "@/lib/pipeline";
import { loadWorkspace } from "@/lib/workspace";
import { ReviewForm } from "../../evidences/review-form";
import { OptOutForm, PrepareMessageForm, ScheduleFollowUpForm } from "../../messages/message-forms";
import { GenerateDiagnosticForm, RevokeShareButton, ShareForm } from "../../diagnostics/diagnostic-forms";
import { AutoRefresh } from "../../jobs/[jobId]/job-live";
import { MoveStageForm, NoteForm } from "../../pipeline/stage-forms";
import { AuditLeadButton } from "../audit-buttons";
import { AcceptSuggestionForm, SuggestionPreview, WorkTypeForm } from "./work-type-form";

export const metadata: Metadata = { title: "Lead" };

const SOURCE_LABELS: Record<string, string> = { OSM: "OpenStreetMap", CSV: "CSV", MANUAL: "Manual" };
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const READING_STYLES = { ok: "text-success", issue: "text-danger", unknown: "text-muted" } as const;

export default async function LeadPage({ params }: { params: Promise<{ workspaceId: string; leadId: string }> }) {
  const { workspaceId, leadId } = await params;
  if (!z.uuid().safeParse(leadId).success) notFound();
  const { workspace, api, userId } = await loadWorkspace(workspaceId);
  const [result, historyResult, scoresResult, eventsResult, contactResult, templatesResult, diagnosticResult, workTypesResult] = await Promise.all([
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}`, leadDetailSchema),
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}/evidences`, leadEvidenceHistorySchema),
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}/scores`, leadScoresSchema),
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}/events?limit=50`, pageSchema(leadEventSchema)),
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}/contact-status`, leadContactStatusSchema),
    api.get(`/v1/workspaces/${workspace.id}/message-templates`, templateListSchema),
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}/diagnostic`, leadDiagnosticSchema),
    api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}/work-types`, leadWorkTypesSchema),
  ]);
  if (!result.ok) {
    if (result.status === 404) notFound();
    throw new Error(`Falha ao carregar lead (requestId ${result.error.requestId})`);
  }
  const lead = result.data;
  const bySignal = new Map(lead.evidences.map((e) => [e.signalCode, e]));
  const history = new Map<string, EvidenceWithReviews[]>();
  for (const item of historyResult.ok ? historyResult.data.items : []) {
    history.set(item.signalCode, [...(history.get(item.signalCode) ?? []), item]);
  }
  const address = [lead.street, lead.houseNumber, lead.district].filter(Boolean).join(", ");
  const writer = canWrite(workspace.role);
  const verified = lead.evidences.filter((e) => e.status === "HUMAN_VERIFIED");
  const diagnostic = diagnosticResult.ok ? diagnosticResult.data : null;
  const blocked = contactResult.ok && contactResult.data.suppressed;
  const workTypes = workTypesResult.ok ? workTypesResult.data : null;
  const currentWorkTypes = workTypes ? workTypes.items.map((w) => w.workType) : [];
  const pendingSuggestion = workTypes ? workTypes.suggestion.workTypes.filter((code) => !currentWorkTypes.includes(code)) : [];

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Link
        href={`/w/${workspace.id}/leads`}
        className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
      >
        <Icon name="arrowLeft" size={16} /> Leads
      </Link>
      <header className="flex flex-wrap items-center gap-4">
        <span
          aria-hidden
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-base font-semibold text-primary"
        >
          {lead.name
            .split(/\s+/)
            .filter((w) => w.length > 2)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() ?? "")
            .join("")}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{lead.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <StatusPill tone={STAGE_TONES[lead.stage]}>{STAGE_LABELS[lead.stage]}</StatusPill>
            {[lead.niche ? NICHES[lead.niche].label : null, lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </header>

      <Card>
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ["externalLink", "Site", lead.website],
              ["phone", "Telefone", lead.phone],
              ["email", "E-mail", lead.email],
              ["mapMarker", "Endereço", address || null],
              ["leads", "Nicho", lead.niche ? NICHES[lead.niche].label : null],
              [
                "list",
                "Fontes",
                lead.sources
                  .map((s) => `${SOURCE_LABELS[s.provider] ?? s.provider}${s.license ? ` (${s.license})` : ""}`)
                  .join(", ") || null,
              ],
            ] as const
          ).map(([icon, label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="flex items-center gap-2 text-xs text-muted">
                <IconChip name={icon} tone="neutral" size="sm" />
                {label}
              </dt>
              <dd className="mt-1 break-all pl-9">{value ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card>
        <section id="tipo-de-trabalho" aria-labelledby="tipo-de-trabalho-titulo" className="flex flex-col gap-4">
          <div>
            <h2 id="tipo-de-trabalho-titulo" className="text-base font-semibold tracking-tight">
              Tipo de trabalho
            </h2>
            <p className="mt-1 text-sm text-muted">
              O que você está oferecendo a esta empresa. O sistema sugere; você marca, troca ou remove.
            </p>
          </div>
          {!workTypes ? (
            <p role="alert" className="text-sm text-danger">
              Não foi possível carregar o tipo de trabalho.
            </p>
          ) : (
            <>
              {workTypes.items.length > 0 ? (
                <ul aria-label="Tipos de trabalho marcados" className="flex flex-col gap-2 text-sm">
                  {workTypes.items.map((item) => (
                    <li key={item.workType} className="flex flex-wrap items-center gap-2">
                      <WorkTypeChip code={item.workType} />
                      <span className="text-xs text-muted">
                        {WORK_TYPE_ORIGIN_LABELS[item.origin]} · {item.setBy === userId ? "por você" : "por outro membro"} ·{" "}
                        {dateTime.format(new Date(item.createdAt))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <WorkTypeList workTypes={[]} emptyText="Nenhum tipo de trabalho marcado." />
              )}
              {pendingSuggestion.length > 0 ? (
                <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border-strong p-3">
                  <p className="text-sm">
                    <span className="font-medium">Sugestão do sistema</span>{" "}
                    <span className="text-muted">
                      {workTypes.suggestion.basis === "RADAR"
                        ? "(melhor serviço no radar mais recente)"
                        : "(serviços dos seus perfis comerciais para este nicho)"}
                    </span>
                  </p>
                  <SuggestionPreview suggestion={pendingSuggestion} />
                  {writer ? (
                    <AcceptSuggestionForm
                      key={`accept-${currentWorkTypes.join(",")}`}
                      workspaceId={workspace.id}
                      leadId={lead.id}
                      current={currentWorkTypes}
                      suggestion={pendingSuggestion}
                    />
                  ) : null}
                </div>
              ) : null}
              {writer ? (
                <details className="rounded-xl border border-border p-3" open={workTypes.items.length === 0 && pendingSuggestion.length === 0}>
                  <summary className="cursor-pointer text-sm font-medium">
                    {workTypes.items.length > 0 ? "Trocar ou remover" : "Escolher manualmente"}
                  </summary>
                  <div className="mt-3">
                    <WorkTypeForm
                      key={`form-${currentWorkTypes.join(",")}`}
                      workspaceId={workspace.id}
                      leadId={lead.id}
                      current={currentWorkTypes}
                    />
                  </div>
                </details>
              ) : null}
            </>
          )}
        </section>
      </Card>

      <Card>
        <div id="diagnostico" className="flex flex-col gap-4">
          <AutoRefresh active={Boolean(diagnostic?.versions.some((v) => v.status === "PENDING"))} />
          <div>
            <h2 className="text-base font-semibold tracking-tight">Diagnóstico em PDF</h2>
            <p className="mt-1 text-sm text-muted">
              Só entram evidências aprovadas e dentro da validade, com fonte e data. Cada versão é imutável; para corrigir, gere outra.
            </p>
          </div>
          {writer ? (
            verified.length > 0 ? (
              <GenerateDiagnosticForm
                workspaceId={workspace.id}
                leadId={lead.id}
                idempotencyKey={randomUUID()}
                evidences={SIGNAL_CODES.flatMap((code) => {
                  const ev = verified.find((e) => e.signalCode === code);
                  return ev
                    ? [{ id: ev.id, label: SIGNAL_LABELS[code], detail: describeEvidence(ev), issue: readingOf(ev) === "issue" }]
                    : [];
                })}
              />
            ) : (
              <p className="text-sm text-muted">Aprove evidências da auditoria (abaixo ou em Revisão de evidências) para gerar o diagnóstico.</p>
            )
          ) : null}
          {diagnostic && diagnostic.versions.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {diagnostic.versions.map((v) => (
                <li key={v.id} className="rounded-md border border-border p-4 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium">
                      Versão {v.version}{" "}
                      <span className="font-normal text-muted">
                        · {dateTime.format(new Date(v.createdAt))} · {v.evidenceCount} evidências
                        {v.issues !== null ? ` · ${v.issues} pontos de atenção` : ""}
                      </span>
                    </p>
                    {v.status === "READY" ? (
                      <a href={`/w/${workspace.id}/diagnostics/${v.id}/pdf`} className="text-primary underline">
                        Baixar PDF
                      </a>
                    ) : (
                      <span className={v.status === "FAILED" ? "text-danger" : "text-muted"}>
                        {v.status === "FAILED" ? "Falhou (veja o job)" : "Em preparação…"}
                      </span>
                    )}
                  </div>
                  {v.status === "READY" && writer && diagnostic.id ? (
                    <div className="mt-3">
                      {blocked ? (
                        <p className="text-danger">Contato bloqueado (opt-out): não é possível criar link.</p>
                      ) : (
                        <ShareForm workspaceId={workspace.id} diagnosticId={diagnostic.id} versionId={v.id} leadId={lead.id} />
                      )}
                    </div>
                  ) : null}
                  {v.shares.length > 0 ? (
                    <ul className="mt-3 flex flex-col gap-2">
                      {v.shares.map((s) => (
                        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                          <span>
                            Link criado em {dateTime.format(new Date(s.createdAt))} ·{" "}
                            {s.status === "ACTIVE"
                              ? `vale até ${dateTime.format(new Date(s.expiresAt))}`
                              : s.status === "REVOKED"
                                ? "revogado"
                                : "expirado"}{" "}
                            · aberto {s.accessCount} {s.accessCount === 1 ? "vez" : "vezes"}
                          </span>
                          {s.status === "ACTIVE" && writer ? (
                            <RevokeShareButton workspaceId={workspace.id} shareId={s.id} leadId={lead.id} />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Card>

      <Card>
        <h2 className="text-base font-semibold tracking-tight">Contato</h2>
        {contactResult.ok && contactResult.data.suppressed ? (
          <p role="status" className="mt-2 rounded-md border border-danger p-3 text-sm text-danger">
            Contato bloqueado: este lead pediu para não ser contatado (opt-out). Não é possível preparar mensagens nem agendar
            follow-ups.
          </p>
        ) : writer ? (
          <div className="mt-3 grid gap-6 md:grid-cols-2">
            {templatesResult.ok && templatesResult.data.items.length > 0 ? (
              <PrepareMessageForm
                workspaceId={workspace.id}
                leadId={lead.id}
                templates={templatesResult.data.items.map((t) => ({
                  value: `${t.id}:${t.version}`,
                  label: `${t.name} (${MESSAGE_CHANNEL_LABELS[t.channel]}, v${t.version})`,
                }))}
              />
            ) : (
              <p className="text-sm text-muted">
                Nenhum template ainda.{" "}
                <Link href={`/w/${workspace.id}/messages/templates`} className="text-primary underline">
                  Criar template
                </Link>
              </p>
            )}
            <ScheduleFollowUpForm workspaceId={workspace.id} leadId={lead.id} />
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">Leitores não preparam mensagens.</p>
        )}
        {writer && contactResult.ok && !contactResult.data.suppressed && (lead.email || lead.phone) ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-danger">Registrar opt-out (pediu para não ser contatado)</summary>
            <div className="mt-3 max-w-sm">
              <OptOutForm workspaceId={workspace.id} leadId={lead.id} />
            </div>
          </details>
        ) : null}
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Pipeline</h2>
            <p className="mt-1 text-sm">
              Etapa atual: <strong>{STAGE_LABELS[lead.stage]}</strong>
            </p>
            <Link href={`/w/${workspace.id}/pipeline`} className="mt-1 inline-block text-sm text-primary underline">
              Ver pipeline
            </Link>
          </div>
          {writer ? (
            <div className="flex w-full max-w-xs flex-col gap-4">
              <MoveStageForm
                key={`${lead.stage}-${lead.version}`}
                workspaceId={workspace.id}
                leadId={lead.id} stage={lead.stage} version={lead.version} leadName={lead.name} />
            </div>
          ) : null}
        </div>
        {writer ? (
          <div className="mt-4 max-w-xl">
            <NoteForm workspaceId={workspace.id} leadId={lead.id} />
          </div>
        ) : null}
        <h3 className="mt-6 font-medium">Histórico</h3>
        {eventsResult.ok && eventsResult.data.items.length > 0 ? (
          <ol className="mt-2 flex flex-col gap-3 border-l border-border pl-4 text-sm">
            {eventsResult.data.items.map((event) => {
              const text = describeLeadEvent(event, userId);
              return (
                <li key={event.id}>
                  <p>
                    <span className="text-muted">{dateTime.format(new Date(event.createdAt))}</span> · {text.title}
                  </p>
                  {text.detail ? <p className="mt-0.5 whitespace-pre-line text-muted">“{text.detail}”</p> : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-muted">Nenhuma interação registrada ainda.</p>
        )}
      </Card>

      {scoresResult.ok && scoresResult.data.profiles.length > 0 ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Score atual por serviço</h2>
          <p className="mt-1 text-sm text-muted">
            Recalculado agora com as evidências aprovadas e vigentes ({scoresResult.data.methodologyVersion}, pesos ainda não
            calibrados). Indica necessidade e aderência observáveis, não interesse de compra.
          </p>
          {scoresResult.data.profiles.map((p) => (
            <div key={p.profileId} tabIndex={0} className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="pb-2 text-left font-medium">Perfil: {p.profileName}</caption>
                <thead className="text-muted">
                  <tr>
                    <th scope="col" className="py-2 pr-4 font-medium">Serviço</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Score</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Confiança</th>
                    <th scope="col" className="py-2 font-medium">Ação sugerida</th>
                  </tr>
                </thead>
                <tbody>
                  {p.scores.map((s) => (
                    <tr key={s.service} className="border-t border-border align-top">
                      <th scope="row" className="py-2 pr-4 font-normal">{SERVICE_LABELS[s.service]}</th>
                      <td className="py-2 pr-4">
                        {scoreLabel(s)}
                        <details>
                          <summary className="cursor-pointer text-xs text-primary">Fatores</summary>
                          <ul className="mt-1 text-xs">
                            {FACTOR_ORDER.map((f) => (
                              <li key={f}>
                                {FACTOR_LABELS[f]}: {formatFactor(s.factors[f])}
                              </li>
                            ))}
                            <li className="text-muted">{s.evidenceIds.length} evidências aprovadas usadas</li>
                          </ul>
                        </details>
                      </td>
                      <td className={`py-2 pr-4 ${CONFIDENCE_STYLES[s.confidence]}`}>{CONFIDENCE_LABELS[s.confidence]}</td>
                      <td className="py-2">{ACTION_LABELS[s.action]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Auditoria do site</h2>
            <p className="mt-1 text-sm text-muted">
              {lead.lastAuditAt ? `Última auditoria: ${dateTime.format(new Date(lead.lastAuditAt))}` : "Ainda não auditado."} Verifica só a
              página inicial e o robots.txt; sinais técnicos não indicam interesse de compra. Só evidências aprovadas e dentro da
              validade contam para o score.
            </p>
          </div>
          {lead.website && writer ? (
            <AuditLeadButton workspaceId={workspace.id} leadId={lead.id} idempotencyKey={randomUUID()} />
          ) : null}
        </div>
        {!lead.website ? <p className="mt-4 text-sm">Este lead não tem site cadastrado.</p> : null}
        {lead.evidences.length > 0 ? (
          <div tabIndex={0} className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Evidências mais recentes por sinal</caption>
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Sinal</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Observado</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Estado</th>
                  {writer ? <th scope="col" className="py-2 font-medium">Revisão</th> : null}
                </tr>
              </thead>
              <tbody>
                {SIGNAL_CODES.map((code) => {
                  const ev = bySignal.get(code);
                  if (!ev) return null;
                  const reading = readingOf(ev);
                  const decided = ev.status === "HUMAN_VERIFIED" || ev.status === "REJECTED";
                  const form = (
                    <ReviewForm workspaceId={workspace.id} evidenceId={ev.id} status={ev.status} signalLabel={SIGNAL_LABELS[code]} />
                  );
                  return (
                    <tr key={code} className="border-t border-border align-top">
                      <th scope="row" className="py-3 pr-4 font-normal">
                        {SIGNAL_LABELS[code]}
                      </th>
                      <td className="py-3 pr-4">
                        <span className={READING_STYLES[reading]}>{READING_LABELS[reading]}</span>
                        <p className="mt-1 break-words">{describeEvidence(ev)}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={STATUS_STYLES[ev.status]}>{STATUS_LABELS[ev.status]}</span>
                        <p className="mt-1 text-xs text-muted">
                          {dateTime.format(new Date(ev.observedAt))} · {ev.methodologyVersion}
                          {ev.expiresAt ? ` · vale até ${dateTime.format(new Date(ev.expiresAt))}` : ""}
                        </p>
                      </td>
                      {writer ? (
                        <td className="py-3">
                          {!canReviewStatus(ev.status) ? (
                            <span className="text-xs text-muted">Audite de novo para revisar</span>
                          ) : decided ? (
                            <details>
                              <summary className="cursor-pointer text-sm text-primary">Rever decisão</summary>
                              <div className="mt-2">{form}</div>
                            </details>
                          ) : (
                            form
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      {history.size > 0 ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Histórico de evidências</h2>
          <p className="mt-1 text-sm text-muted">
            Todas as observações e decisões ficam registradas; nada é apagado ou editado.
          </p>
          <ul className="mt-4 flex flex-col gap-2">
            {SIGNAL_CODES.filter((code) => history.has(code)).map((code) => {
              const items = history.get(code) ?? [];
              return (
                <li key={code}>
                  <details>
                    <summary className="cursor-pointer text-sm">
                      {SIGNAL_LABELS[code]} <span className="text-muted">({items.length} {items.length === 1 ? "observação" : "observações"})</span>
                    </summary>
                    <ol className="mt-2 flex flex-col gap-3 border-l border-border pl-4 text-sm">
                      {items.map((item) => (
                        <li key={item.id}>
                          <p>
                            <span className="text-muted">{dateTime.format(new Date(item.observedAt))}</span> · {describeEvidence(item)} ·{" "}
                            <span className={STATUS_STYLES[item.status]}>{STATUS_LABELS[item.status]}</span>
                          </p>
                          {item.reviews.length > 0 ? (
                            <ul className="mt-1 flex flex-col gap-1 text-xs text-muted">
                              {item.reviews.map((r) => (
                                <li key={r.id}>
                                  {dateTime.format(new Date(r.createdAt))} · {describeReview(r, userId)}
                                  {r.reason === "HUMAN" && r.note ? ` — “${r.note}”` : ""}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </details>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
