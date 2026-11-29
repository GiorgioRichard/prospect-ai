import { randomUUID } from "node:crypto";
import { followUpSchema, messageSchema, pageSchema } from "@prospect-ai/contracts";
import { FOLLOW_UP_DEFAULT_DAYS, MESSAGE_CHANNEL_LABELS, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Card, IconChip, buttonStyles } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { ConfirmSendForm, CopyButton, DiscardButton, FollowUpActions } from "./message-forms";

export const metadata: Metadata = { title: "Mensagens" };

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default async function MessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  const highlight = typeof sp["draft"] === "string" ? sp["draft"] : "";
  const { workspace, api } = await loadWorkspace(workspaceId);
  const base = `/w/${workspace.id}`;
  const writer = canWrite(workspace.role);

  const [followUps, drafts, sent] = await Promise.all([
    api.get(`/v1/workspaces/${workspace.id}/follow-ups?status=PENDING`, z.object({ items: z.array(followUpSchema) })),
    api.get(`/v1/workspaces/${workspace.id}/messages?status=DRAFT&limit=50`, pageSchema(messageSchema)),
    api.get(`/v1/workspaces/${workspace.id}/messages?status=SENT&limit=10`, pageSchema(messageSchema)),
  ]);

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Mensagens</h1>
          <p className="mt-1 text-sm text-muted">
            O sistema só prepara o texto. Você envia pelo seu e-mail ou WhatsApp e confirma aqui; nada é disparado automaticamente.
          </p>
        </div>
        <Link href={`${base}/messages/templates`} className={buttonStyles.secondary}>
          Templates
        </Link>
      </div>

      <Card>
        <h2 className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
          <IconChip name="calendar" size="sm" />
          Follow-ups pendentes
        </h2>
        {!followUps.ok ? (
          <p role="alert" className="mt-2 text-danger">
            {followUps.error.message}
          </p>
        ) : followUps.data.items.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nenhum follow-up pendente.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {followUps.data.items.map((f) => (
              <li key={f.id} className="flex flex-wrap items-start justify-between gap-3 border-t border-border pt-3 text-sm">
                <div>
                  <Link href={`${base}/leads/${f.leadId}`} className="font-medium hover:text-primary hover:underline">
                    {f.leadName}
                  </Link>
                  <p className={f.overdue ? "text-danger" : "text-muted"}>
                    {f.overdue ? "Atrasado: " : ""}
                    {dateTime.format(new Date(f.dueAt))}
                  </p>
                  {f.note ? <p className="text-muted">“{f.note}”</p> : null}
                </div>
                {writer ? <FollowUpActions workspaceId={workspace.id} followUpId={f.id} /> : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted">
          Follow-ups são cancelados automaticamente quando o lead responde, vira cliente, é perdido ou pede para não ser contatado.
        </p>
      </Card>

      <section className="flex flex-col gap-4" aria-labelledby="drafts-title">
        <h2 id="drafts-title" className="text-base font-semibold tracking-tight">
          Rascunhos
        </h2>
        {!drafts.ok ? (
          <p role="alert" className="text-danger">
            {drafts.error.message}
          </p>
        ) : drafts.data.items.length === 0 ? (
          <Card>
            <p className="text-sm text-muted">
              Nenhum rascunho. Abra um lead e use “Preparar mensagem”.
            </p>
          </Card>
        ) : (
          drafts.data.items.map((m) => (
            <Card key={m.id} className={m.id === highlight ? "border-primary" : ""}>
              <div id={`draft-${m.id}`} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p>
                    <Link href={`${base}/leads/${m.leadId}`} className="font-medium text-primary underline">
                      {m.leadName}
                    </Link>{" "}
                    <span className="text-sm text-muted">
                      · {MESSAGE_CHANNEL_LABELS[m.channel]} para {m.recipient} · {m.templateName} v{m.templateVersion}
                    </span>
                  </p>
                  <span className="text-xs text-muted">{dateTime.format(new Date(m.createdAt))}</span>
                </div>
                {m.subject ? (
                  <p className="text-sm">
                    <span className="text-muted">Assunto:</span> {m.subject}
                  </p>
                ) : null}
                <pre className="whitespace-pre-wrap rounded-md border border-border bg-bg p-3 font-sans text-sm">{m.body}</pre>
                {writer ? (
                  <div className="grid gap-4 md:grid-cols-[1fr_20rem]">
                    <div className="flex flex-wrap items-start gap-2">
                      <CopyButton text={m.subject ? `${m.subject}\n\n${m.body}` : m.body} />
                      <a href={m.composeUrl} target="_blank" rel="noopener noreferrer" className={buttonStyles.secondary}>
                        Abrir no {MESSAGE_CHANNEL_LABELS[m.channel]}
                      </a>
                      <DiscardButton workspaceId={workspace.id} messageId={m.id} />
                    </div>
                    <ConfirmSendForm
                      workspaceId={workspace.id}
                      messageId={m.id}
                      channel={m.channel}
                      idempotencyKey={randomUUID()}
                      followUpDays={FOLLOW_UP_DEFAULT_DAYS}
                    />
                  </div>
                ) : null}
              </div>
            </Card>
          ))
        )}
      </section>

      <Card>
        <h2 className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
          <IconChip name="send" size="sm" />
          Enviadas recentemente
        </h2>
        {sent.ok && sent.data.items.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {sent.data.items.map((m) => (
              <li key={m.id}>
                <Link href={`${base}/leads/${m.leadId}`} className="text-primary underline">
                  {m.leadName}
                </Link>{" "}
                <span className="text-muted">
                  · {MESSAGE_CHANNEL_LABELS[m.channel]} · {m.sentAt ? dateTime.format(new Date(m.sentAt)) : "—"} · {m.templateName}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">Nenhum envio confirmado ainda.</p>
        )}
      </Card>
    </div>
  );
}
