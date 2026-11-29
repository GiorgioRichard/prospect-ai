"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE } from "@/components/ui";
import { auditLead, auditPendingLeads } from "./audit-actions";

export function AuditLeadButton({ workspaceId, leadId, idempotencyKey }: { workspaceId: string; leadId: string; idempotencyKey: string }) {
  const [state, action, pending] = useActionState(auditLead.bind(null, workspaceId, leadId, idempotencyKey), IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Iniciando…" : "Auditar site"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function AuditPendingButton({ workspaceId, idempotencyKey }: { workspaceId: string; idempotencyKey: string }) {
  const [state, action, pending] = useActionState(auditPendingLeads.bind(null, workspaceId, idempotencyKey), IDLE);
  return (
    <form action={action} className="relative">
      <Button type="submit" variant="secondary" disabled={pending} title="Até 200 leads com site não auditados nos últimos 7 dias">
        {pending ? "Iniciando…" : "Auditar leads com site"}
      </Button>
      {/* Mensagem fora do fluxo para não desalinhar os botões do cabeçalho. */}
      <div className="absolute top-full right-0 z-10 mt-1 w-72 text-right">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
