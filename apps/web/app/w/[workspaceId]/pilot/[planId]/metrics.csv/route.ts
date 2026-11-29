import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/session";

const paramsSchema = z.object({ workspaceId: z.uuid(), planId: z.uuid() });

/** Exporta as métricas do piloto em CSV (repassa a API). */
export async function GET(_request: Request, { params }: { params: Promise<{ workspaceId: string; planId: string }> }) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return new NextResponse("Não encontrado", { status: 404 });
  const { api } = await requireSession();
  const res = await api.raw(`/v1/workspaces/${parsed.data.workspaceId}/pilot/${parsed.data.planId}/metrics.csv`);
  if (!res.ok) return new NextResponse("Não encontrado", { status: res.status === 404 ? 404 : 502 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="metricas-piloto.csv"',
      "Cache-Control": "no-store",
    },
  });
}
