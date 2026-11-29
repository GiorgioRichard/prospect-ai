"use client";

import {
  MESSAGE_CHANNEL_LABELS,
  SUPPRESSION_REASONS,
  SUPPRESSION_REASON_LABELS,
  type MessageChannel,
} from "@prospect-ai/domain";
import { useActionState, useEffect, useId, useState } from "react";
import { Button, FormMessage, IDLE, inputStyles, type FormStatus } from "@/components/ui";
import {
  addSuppression,
  closeFollowUp,
  confirmMessage,
  createTemplate,
  discardMessage,
  optOutLead,
  prepareMessage,
  scheduleFollowUp,
  updateTemplate,
} from "./actions";

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localDateTime = (d: Date) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Fuso do navegador, para o servidor converter as datas do formulário. */
function TzInput() {
  const [tz, setTz] = useState("0");
  useEffect(() => setTz(String(new Date().getTimezoneOffset())), []);
  return <input type="hidden" name="tz" value={tz} />;
}

export function PrepareMessageForm({
  workspaceId,
  leadId,
  templates,
}: {
  workspaceId: string;
  leadId: string;
  templates: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(prepareMessage.bind(null, workspaceId, leadId), IDLE);
  const id = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        Template
      </label>
      <select id={id} name="template" required defaultValue="" className={inputStyles}>
        <option value="" disabled>
          Escolha o template
        </option>
        {templates.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Preparando…" : "Preparar mensagem"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopied(true));
      }}
    >
      {copied ? "Copiado" : "Copiar texto"}
    </Button>
  );
}

export function ConfirmSendForm({
  workspaceId,
  messageId,
  channel,
  idempotencyKey,
  followUpDays,
}: {
  workspaceId: string;
  messageId: string;
  channel: MessageChannel;
  idempotencyKey: string;
  followUpDays: number;
}) {
  const [state, action, pending] = useActionState(confirmMessage.bind(null, workspaceId, messageId, idempotencyKey), IDLE);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const sentId = useId();
  const fuId = useId();
  const dateId = useId();
  if (!now) return null;
  const followUp = new Date(now.getTime() + followUpDays * 86_400_000);
  return (
    <form action={action} className="flex flex-col gap-2 rounded-md border border-border p-3">
      <p className="text-sm font-medium">Já enviou pelo {MESSAGE_CHANNEL_LABELS[channel]}? Confirme aqui.</p>
      <input type="hidden" name="channel" value={channel} />
      <TzInput />
      <label htmlFor={sentId} className="text-xs text-muted">
        Enviada em
      </label>
      <input id={sentId} type="datetime-local" name="sentAt" required defaultValue={localDateTime(now)} max={localDateTime(now)} className={inputStyles} />
      <label className="flex items-center gap-2 text-sm" htmlFor={fuId}>
        <input id={fuId} type="checkbox" name="followUp" defaultChecked />
        Agendar follow-up
      </label>
      <label htmlFor={dateId} className="text-xs text-muted">
        Data do follow-up (às 9h)
      </label>
      <input id={dateId} type="date" name="followUpDate" defaultValue={localDate(followUp)} min={localDate(now)} className={inputStyles} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Registrando…" : "Confirmar envio"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function SmallAction({
  action,
  label,
  variant = "secondary",
  name,
  value,
}: {
  action: (prev: FormStatus, formData: FormData) => Promise<FormStatus>;
  label: string;
  variant?: "secondary" | "danger" | "primary";
  name?: string;
  value?: string;
}) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-1">
      <div>
        <Button type="submit" variant={variant} disabled={pending} name={name} value={value}>
          {label}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DiscardButton({ workspaceId, messageId }: { workspaceId: string; messageId: string }) {
  const bound = discardMessage.bind(null, workspaceId, messageId);
  return <SmallAction action={(prev) => bound(prev)} label="Descartar" variant="danger" />;
}

export function FollowUpActions({ workspaceId, followUpId }: { workspaceId: string; followUpId: string }) {
  const bound = closeFollowUp.bind(null, workspaceId, followUpId);
  return (
    <div className="flex flex-wrap gap-2">
      <SmallAction action={bound} label="Concluir" name="status" value="DONE" />
      <SmallAction action={bound} label="Cancelar" variant="danger" name="status" value="CANCELED" />
    </div>
  );
}

export function ScheduleFollowUpForm({ workspaceId, leadId }: { workspaceId: string; leadId: string }) {
  const [state, action, pending] = useActionState(scheduleFollowUp.bind(null, workspaceId, leadId), IDLE);
  const [min, setMin] = useState("");
  useEffect(() => setMin(localDate(new Date(Date.now() + 86_400_000))), []);
  const dateId = useId();
  const noteId = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <TzInput />
      <label htmlFor={dateId} className="text-sm font-medium">
        Agendar follow-up (às 9h)
      </label>
      <input id={dateId} type="date" name="date" required min={min} className={inputStyles} />
      <label htmlFor={noteId} className="text-xs text-muted">
        Nota (opcional)
      </label>
      <input id={noteId} name="note" maxLength={500} className={inputStyles} />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Agendar
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function OptOutForm({ workspaceId, leadId }: { workspaceId: string; leadId: string }) {
  const [state, action, pending] = useActionState(optOutLead.bind(null, workspaceId, leadId), IDLE);
  const reasonId = useId();
  const confirmId = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor={reasonId} className="text-sm font-medium">
        Motivo
      </label>
      <select id={reasonId} name="reason" defaultValue="OPT_OUT_REQUEST" className={inputStyles}>
        {SUPPRESSION_REASONS.map((r) => (
          <option key={r} value={r}>
            {SUPPRESSION_REASON_LABELS[r]}
          </option>
        ))}
      </select>
      <label htmlFor={confirmId} className="flex items-center gap-2 text-sm">
        <input id={confirmId} type="checkbox" name="confirm" required />
        Entendo que não dá para desfazer nesta versão
      </label>
      <div>
        <Button type="submit" variant="danger" disabled={pending}>
          Registrar opt-out
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function AddSuppressionForm({ workspaceId }: { workspaceId: string }) {
  const [state, action, pending] = useActionState(addSuppression.bind(null, workspaceId), IDLE);
  const chId = useId();
  const contactId = useId();
  const reasonId = useId();
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[10rem_1fr_14rem_auto] sm:items-end">
      <div className="flex flex-col gap-1">
        <label htmlFor={chId} className="text-sm font-medium">
          Canal
        </label>
        <select id={chId} name="channel" className={inputStyles} defaultValue="EMAIL">
          <option value="EMAIL">E-mail</option>
          <option value="PHONE">Telefone/WhatsApp</option>
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={contactId} className="text-sm font-medium">
          Contato
        </label>
        <input id={contactId} name="contact" required maxLength={254} autoComplete="off" className={inputStyles} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={reasonId} className="text-sm font-medium">
          Motivo
        </label>
        <select id={reasonId} name="reason" className={inputStyles} defaultValue="OPT_OUT_REQUEST">
          {SUPPRESSION_REASONS.map((r) => (
            <option key={r} value={r}>
              {SUPPRESSION_REASON_LABELS[r]}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" variant="danger" disabled={pending}>
        Suprimir
      </Button>
      <div className="sm:col-span-4">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function TemplateForm({
  workspaceId,
  template,
}: {
  workspaceId: string;
  template?: { id: string; name: string; channel: MessageChannel; version: number; subject: string | null; body: string };
}) {
  const bound = template ? updateTemplate.bind(null, workspaceId, template.id, template.version) : createTemplate.bind(null, workspaceId);
  const [state, action, pending] = useActionState(bound, IDLE);
  const [channel, setChannel] = useState<MessageChannel>(template?.channel ?? "EMAIL");
  const base = useId();
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-name`} className="text-sm font-medium">
            Nome
          </label>
          <input id={`${base}-name`} name="name" required maxLength={100} defaultValue={template?.name} className={inputStyles} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-channel`} className="text-sm font-medium">
            Canal
          </label>
          <select
            id={`${base}-channel`}
            name="channel"
            disabled={Boolean(template)}
            value={channel}
            onChange={(e) => setChannel(e.target.value as MessageChannel)}
            className={inputStyles}
          >
            <option value="EMAIL">E-mail</option>
            <option value="WHATSAPP">WhatsApp</option>
          </select>
        </div>
      </div>
      {channel === "EMAIL" ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-subject`} className="text-sm font-medium">
            Assunto
          </label>
          <input id={`${base}-subject`} name="subject" maxLength={200} defaultValue={template?.subject ?? ""} className={inputStyles} />
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-body`} className="text-sm font-medium">
          Texto
        </label>
        <textarea
          id={`${base}-body`}
          name="body"
          required
          rows={8}
          maxLength={4000}
          defaultValue={template?.body}
          className={`${inputStyles} py-2 font-mono text-xs`}
        />
      </div>
      {template ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archive" />
          Arquivar este template
        </label>
      ) : null}
      <div>
        <Button type="submit" disabled={pending}>
          {template ? "Salvar nova versão" : "Criar template"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
