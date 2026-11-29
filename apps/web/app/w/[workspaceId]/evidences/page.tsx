import { evidenceSummarySchema, pageSchema, reviewQueueItemSchema } from "@prospect-ai/contracts";
import { SIGNAL_CODES, SIGNAL_LABELS, canWrite, type SignalCode } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Button, Card, IconChip, inputStyles } from "@/components/ui";
import { READING_LABELS, STATUS_LABELS, STATUS_STYLES, describeEvidence, readingOf } from "@/lib/evidence";
import { loadWorkspace } from "@/lib/workspace";
import { ReviewForm } from "./review-form";

export const metadata: Metadata = { title: "Revisão de evidências" };

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const pct = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const READING_STYLES = { ok: "text-success", issue: "text-danger", unknown: "text-muted" } as const;

export default async function EvidencesPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const base = `/w/${workspace.id}/evidences`;

  const rawSignal = typeof sp["signalCode"] === "string" ? sp["signalCode"] : "";
  const signal = (SIGNAL_CODES as readonly string[]).includes(rawSignal) ? (rawSignal as SignalCode) : "";
  const cursor = typeof sp["cursor"] === "string" ? sp["cursor"] : "";
  const query = new URLSearchParams({ limit: "25" });
  if (signal) query.set("signalCode", signal);
  if (cursor) query.set("cursor", cursor);

  const [summary, queue] = await Promise.all([
    api.get(`/v1/workspaces/${workspace.id}/evidences/summary`, evidenceSummarySchema),
    api.get(`/v1/workspaces/${workspace.id}/evidences?${query.toString()}`, pageSchema(reviewQueueItemSchema)),
  ]);
  const nextHref = (next: string) => {
    const p = new URLSearchParams({ cursor: next });
    if (signal) p.set("signalCode", signal);
    return `${base}?${p.toString()}`;
  };
  const writer = canWrite(workspace.role);

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Revisão de evidências</h1>
        <p className="mt-1 text-sm text-muted">
          Só evidências aprovadas por uma pessoa e dentro da validade entram no score e no diagnóstico. Aqui aparece a observação mais
          recente de cada sinal que ainda espera decisão.
        </p>
      </div>

      {summary.ok ? (
        <Card>
          <h2 className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
            <IconChip name="review" size="sm" />
            Resumo
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
            <div>
              <dt className="text-muted">Pendentes</dt>
              <dd className="text-lg font-semibold tracking-tight">{summary.data.pending}</dd>
            </div>
            <div>
              <dt className="text-muted">Em conflito</dt>
              <dd className="text-lg font-semibold tracking-tight">{summary.data.conflicts}</dd>
            </div>
            <div>
              <dt className="text-muted">Aprovadas</dt>
              <dd className="text-lg font-semibold tracking-tight">{summary.data.approved}</dd>
            </div>
            <div>
              <dt className="text-muted">Rejeitadas</dt>
              <dd className="text-lg font-semibold tracking-tight">{summary.data.rejected}</dd>
            </div>
            <div>
              <dt className="text-muted">Precisão dos sinais</dt>
              <dd className="text-lg font-semibold tracking-tight">{summary.data.precision === null ? "—" : pct.format(summary.data.precision)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-muted">
            Meta inicial: {pct.format(summary.data.target.precision)} de acerto em {summary.data.target.sample} verificações
            humanas ({summary.data.approved + summary.data.rejected} de {summary.data.target.sample} feitas). A precisão é a parte das
            evidências revisadas que foi aprovada.
          </p>
        </Card>
      ) : null}

      <form method="get" action={base} className="flex flex-wrap items-end gap-4" role="search">
        <div className="flex flex-col gap-1">
          <label htmlFor="evidence-signal" className="text-sm font-medium">
            Sinal
          </label>
          <select id="evidence-signal" name="signalCode" defaultValue={signal} className={`${inputStyles} w-72`}>
            <option value="">Todos</option>
            {SIGNAL_CODES.map((code) => (
              <option key={code} value={code}>
                {SIGNAL_LABELS[code]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>

      {!queue.ok ? (
        <p role="alert" className="text-danger">
          Não foi possível carregar a fila (requestId {queue.error.requestId}).
        </p>
      ) : queue.data.items.length === 0 ? (
        <Card>
          <p>Nada pendente{signal ? " para este sinal" : ""}. Novas auditorias aparecem aqui para revisão.</p>
        </Card>
      ) : (
        <div tabIndex={0} className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Evidências aguardando revisão</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Lead</th>
                <th scope="col" className="px-4 py-2 font-medium">Sinal</th>
                <th scope="col" className="px-4 py-2 font-medium">Observado</th>
                <th scope="col" className="px-4 py-2 font-medium">Estado</th>
                {writer ? <th scope="col" className="px-4 py-2 font-medium">Decisão</th> : null}
              </tr>
            </thead>
            <tbody>
              {queue.data.items.map((item) => {
                const reading = readingOf(item);
                return (
                  <tr key={item.id} className="border-t border-border align-top">
                    <td className="px-4 py-3">
                      <Link href={`/w/${workspace.id}/leads/${item.lead.id}`} className="text-primary underline">
                        {item.lead.name}
                      </Link>
                      {item.sourceUrl ? <p className="mt-1 break-all text-xs text-muted">{item.sourceUrl}</p> : null}
                    </td>
                    <th scope="row" className="px-4 py-3 font-normal">
                      {SIGNAL_LABELS[item.signalCode]}
                    </th>
                    <td className="px-4 py-3">
                      <span className={READING_STYLES[reading]}>{READING_LABELS[reading]}</span>
                      <p className="mt-1 break-words">{describeEvidence(item)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={STATUS_STYLES[item.status]}>{STATUS_LABELS[item.status]}</span>
                      <p className="mt-1 text-xs text-muted">
                        {dateTime.format(new Date(item.observedAt))} · {item.methodologyVersion}
                      </p>
                    </td>
                    {writer ? (
                      <td className="px-4 py-3">
                        <ReviewForm
                          workspaceId={workspace.id}
                          evidenceId={item.id}
                          status={item.status}
                          signalLabel={`${SIGNAL_LABELS[item.signalCode]} de ${item.lead.name}`}
                        />
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {queue.ok && queue.data.nextCursor ? (
        <Link href={nextHref(queue.data.nextCursor)} className="text-primary underline">
          Próxima página
        </Link>
      ) : null}
    </div>
  );
}
