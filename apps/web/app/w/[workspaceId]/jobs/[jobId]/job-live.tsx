"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { Button, FormMessage, IDLE } from "@/components/ui";
import { cancelJob } from "../../search/actions";

/** Enquanto o job estiver ativo, recarrega os dados do servidor a cada poucos segundos. */
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}

export function CancelJobForm({ workspaceId, jobId }: { workspaceId: string; jobId: string }) {
  const [state, action, pending] = useActionState(cancelJob.bind(null, workspaceId, jobId), IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      <div>
        <Button type="submit" variant="danger" disabled={pending}>
          Cancelar busca
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
