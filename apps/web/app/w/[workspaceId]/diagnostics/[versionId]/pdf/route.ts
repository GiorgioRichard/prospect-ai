import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/session";

const paramsSchema = z.object({ workspaceId: z.uuid(), versionId: z.uuid() });

/** Download autenticado do PDF de uma versão (repassa a API). */
export async function GET(_request: Request, { params }: { params: Promise<{ workspaceId: string; versionId: string }> }) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return new NextResponse("Não encontrado", { status: 404 });

  const { api } = await requireSession();
  const res = await api.raw(`/v1/workspaces/${parsed.data.workspaceId}/diagnostic-versions/${parsed.data.versionId}/pdf`);
  if (!res.ok) return new NextResponse("PDF indisponível", { status: res.status === 404 ? 404 : 409 });

  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="diagnostico.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
