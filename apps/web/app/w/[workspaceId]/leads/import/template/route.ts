import { buildCsvTemplate } from "@prospect-ai/providers";

/** Modelo de CSV (só cabeçalho e uma linha fictícia); não depende de dados do workspace. */
export function GET() {
  return new Response(buildCsvTemplate(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="modelo-importacao-prospect-ai.csv"',
    },
  });
}
