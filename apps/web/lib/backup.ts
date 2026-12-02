import type { BackupPreview } from "@prospect-ai/contracts";

/** Por que um lead do arquivo foi considerado o mesmo de um lead existente (regras da importação CSV). */
export const DUPLICATE_REASON_LABELS: Readonly<Record<BackupPreview["duplicateSamples"][number]["reason"], string>> = {
  SOURCE: "mesma origem",
  CNPJ: "mesmo CNPJ",
  DOMAIN: "mesmo site na cidade",
  PHONE: "mesmo telefone",
  NAME_AND_CITY: "mesmo nome e cidade",
};

/** Data e hora da exportação no horário de Brasília. */
export function formatBackupDate(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
}

/** Mensagem do erro de exportação (código curto vindo da rota de download). */
export function exportErrorMessage(code: string | undefined): string | null {
  if (code === "too-large") return "Este workspace passa do limite do backup (5.000 leads ou 50.000 registros de histórico).";
  if (code === "forbidden") return "Apenas proprietários e administradores fazem backup.";
  if (code === "failed") return "Não foi possível gerar o backup agora. Tente de novo em instantes.";
  return null;
}
