import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/session";

const paramsSchema = z.object({ workspaceId: z.uuid(), jobId: z.uuid() });

/** Repassa o relatório de linhas rejeitadas da API (o navegador não fala com a API diretamente). */
export async function GET(_request: Request, { params }: { params: Promise<{ workspaceId: string; jobId: string }> }) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return new NextResponse("Não encontrado", { status: 404 });

  const { api } = await requireSession();
  const res = await api.raw(`/v1/workspaces/${parsed.data.workspaceId}/jobs/${parsed.data.jobId}/rejected`);
  if (!res.ok) return new NextResponse("Não encontrado", { status: res.status === 404 ? 404 : 502 });

  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="linhas-rejeitadas.csv"',
      "Cache-Control": "no-store",
    },
  });
}
