"use client";

import type { BackupPreview } from "@prospect-ai/contracts";
import { BACKUP_CONFLICT_MODE_LABELS, BACKUP_CONFLICT_MODES, type BackupConflictMode } from "@prospect-ai/domain";
import { startTransition, useActionState, useId, useState, type FormEvent, type ReactNode } from "react";
import { Button, FormMessage, IDLE, StatusPill, TableScroll } from "@/components/ui";
import { DUPLICATE_REASON_LABELS, formatBackupDate } from "@/lib/backup";
import { previewBackup, restoreBackup, type BackupFormState } from "./actions";

const MODE_HELP: Readonly<Record<BackupConflictMode, string>> = {
  KEEP: "Só entra o que é novo. Perfis e leads que já existem ficam como estão.",
  FILL: "Também completa campos vazios dos leads existentes e acrescenta notas e histórico que faltam. Nada é apagado.",
  REPLACE: "Troca campos e etapa dos leads existentes pelos do backup (fica registrado no histórico) e substitui perfis com o mesmo nome.",
};

/**
 * Restauração em dois passos: prévia (nada é gravado) e confirmação explícita. O arquivo fica no
 * estado do componente para não se perder entre os passos (o React limpa formulários após ações).
 */
export function RestoreForm({
  workspaceId,
  workspaceName,
  idempotencyKey,
}: {
  readonly workspaceId: string;
  readonly workspaceName: string;
  readonly idempotencyKey: string;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [previewed, setPreviewed] = useState<File | null>(null);
  const [preview, previewAction, previewPending] = useActionState<BackupFormState, FormData>(
    previewBackup.bind(null, workspaceId),
    { status: "idle" },
  );
  const [restoreState, restoreAction, restorePending] = useActionState(
    restoreBackup.bind(null, workspaceId, idempotencyKey),
    IDLE,
  );
  const fileHelpId = useId();
  const showPreview = preview.status === "preview" && file !== null && file === previewed;

  function onPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData();
    if (file) form.set("file", file, file.name);
    setPreviewed(file);
    startTransition(() => previewAction(form));
  }

  function onRestore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (file) form.set("file", file, file.name);
    startTransition(() => restoreAction(form));
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={onPreview} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="backup-file" className="text-sm font-medium">
            Arquivo de backup (.json)
          </label>
          <input
            id="backup-file"
            name="file"
            type="file"
            accept=".json,application/json"
            required
            className="max-w-full text-sm"
            aria-describedby={fileHelpId}
            onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
          />
          <p id={fileHelpId} className="text-sm text-muted">
            Até 10 MB e 5.000 leads. Use um arquivo exportado pelo Prospect AI: arquivos alterados à mão são recusados.
          </p>
        </div>
        <div>
          <Button type="submit" variant="secondary" disabled={previewPending || file === null}>
            {previewPending ? "Conferindo o arquivo…" : "Ver prévia"}
          </Button>
        </div>
        {preview.status === "error" ? (
          <p role="alert" className="text-sm text-danger">
            {preview.message}
          </p>
        ) : null}
      </form>

      {showPreview ? (
        <PreviewSection preview={preview.preview}>
          <form onSubmit={onRestore} className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm font-medium">O que fazer com o que já existe neste workspace?</legend>
              {BACKUP_CONFLICT_MODES.map((mode) => (
                <label key={mode} className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary">
                  <input type="radio" name="conflictMode" value={mode} defaultChecked={mode === "KEEP"} className="mt-1 h-4 w-4" />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{BACKUP_CONFLICT_MODE_LABELS[mode]}</span>
                    <span className="text-muted">{MODE_HELP[mode]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="confirm" required className="mt-1 h-4 w-4" />
              <span>
                Confirmo a restauração em <strong>{workspaceName}</strong>. Tudo é gravado de uma vez, com meu nome no
                histórico; desfazer exige remover os dados manualmente.
              </span>
            </label>
            <div>
              <Button type="submit" disabled={restorePending}>
                {restorePending ? "Enviando…" : "Restaurar backup"}
              </Button>
            </div>
            <FormMessage state={restoreState} />
          </form>
        </PreviewSection>
      ) : null}
    </div>
  );
}

function PreviewSection({ preview, children }: { readonly preview: BackupPreview; readonly children: ReactNode }) {
  const rows = [
    { label: "Perfis comerciais", total: preview.profiles.total, fresh: preview.profiles.new, existing: preview.profiles.existing },
    {
      label: "Leads",
      total: preview.leads.total,
      fresh: preview.leads.new + preview.leads.possibleDuplicates,
      existing: preview.leads.duplicates,
    },
    { label: "Buscas e importações", total: preview.jobs.total, fresh: preview.jobs.new, existing: preview.jobs.alreadyRestored },
  ];
  return (
    <section aria-labelledby="backup-preview-title" className="flex flex-col gap-4 border-t border-border pt-6">
      <div className="flex flex-col gap-1">
        <h3 id="backup-preview-title" className="font-semibold tracking-tight">
          Prévia da restauração
        </h3>
        <p className="text-sm text-muted">
          Backup de <strong className="text-text">{preview.source.workspaceName}</strong>, exportado em{" "}
          {formatBackupDate(preview.source.exportedAt)}. Nada foi gravado ainda.
        </p>
      </div>
      <TableScroll label="Prévia da restauração">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">
                Item
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                No arquivo
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Novos
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Já existem
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-border">
                <th scope="row" className="px-4 py-2 text-left font-medium">
                  {row.label}
                </th>
                <td className="px-4 py-2 text-right tabular-nums">{row.total}</td>
                <td className="px-4 py-2 text-right tabular-nums">{row.fresh}</td>
                <td className="px-4 py-2 text-right tabular-nums">{row.existing}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <ul className="flex flex-col gap-1 text-sm">
        <li>{preview.events} registros de histórico (notas e mudanças de etapa).</li>
        {preview.leads.possibleDuplicates > 0 ? (
          <li>
            {preview.leads.possibleDuplicates} com mesmo nome e cidade de um lead existente: entram como novos e vão para a
            revisão de duplicados.
          </li>
        ) : null}
        {preview.optOuts > 0 ? (
          <li>
            <StatusPill tone="warning">Opt-out</StatusPill> {preview.optOuts} leads pediram para não ser contatados: a
            supressão é recriada em qualquer opção.
          </li>
        ) : null}
        {preview.existingProfileNames.length > 0 ? (
          <li>Perfis com o mesmo nome: {preview.existingProfileNames.join(", ")}.</li>
        ) : null}
      </ul>
      {preview.duplicateSamples.length > 0 ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center font-medium text-primary sm:min-h-9">
            Ver exemplos de leads que já existem ({preview.duplicateSamples.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1 text-muted">
            {preview.duplicateSamples.map((sample, i) => (
              <li key={`${sample.name}-${i}`}>
                {sample.name} → {sample.existingName} ({DUPLICATE_REASON_LABELS[sample.reason]})
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {children}
    </section>
  );
}
