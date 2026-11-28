"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { uploadCsv } from "./actions";

export function ImportForm({ workspaceId, idempotencyKey }: { workspaceId: string; idempotencyKey: string }) {
  const [state, action, pending] = useActionState(uploadCsv.bind(null, workspaceId, idempotencyKey), IDLE);

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor="csv-file" className="text-sm font-medium">
          Arquivo CSV
        </label>
        <input
          id="csv-file"
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          className="text-sm"
          aria-describedby="csv-file-help"
        />
        <p id="csv-file-help" className="text-sm text-muted">
          Até 5 MB e 10.000 linhas. UTF-8 ou o padrão do Excel; separador ponto e vírgula ou vírgula.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="csv-origin" className="text-sm font-medium">
          De onde vieram estes dados?
        </label>
        <textarea
          id="csv-origin"
          name="origin"
          required
          minLength={10}
          maxLength={500}
          rows={3}
          className={`${inputStyles} py-2`}
          aria-describedby="csv-origin-help"
        />
        <p id="csv-origin-help" className="text-sm text-muted">
          Ex.: “clientes antigos da agência”, “lista comprada do fornecedor X com autorização de uso”.
        </p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="authorized" required className="mt-1 h-4 w-4" />
        <span>
          Declaro que tenho autorização e base legal (LGPD) para usar estes dados em prospecção, e que eles se referem
          a empresas.
        </span>
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Enviando…" : "Importar"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
