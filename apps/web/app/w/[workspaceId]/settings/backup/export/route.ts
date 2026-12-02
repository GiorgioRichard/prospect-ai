import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/session";

const paramsSchema = z.object({ workspaceId: z.uuid() });

/**
 * Repassa o arquivo de backup da API (o navegador não fala com a API diretamente).
 * Em erro, volta para a tela com um código curto (nada do conteúdo vai para a URL).
 */
export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return new NextResponse("Não encontrado", { status: 404 });
  const { workspaceId } = parsed.data;

  const { api } = await requireSession();
  const res = await api.raw(`/v1/workspaces/${workspaceId}/backup`);
  if (res.status === 404) return new NextResponse("Não encontrado", { status: 404 });
  if (!res.ok) {
    const reason = res.status === 403 ? "forbidden" : res.status === 409 ? "too-large" : "failed";
    return NextResponse.redirect(new URL(`/w/${workspaceId}/settings/backup?export=${reason}`, request.url), 303);
  }
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="prospect-ai-backup.json"',
      "Cache-Control": "no-store",
    },
  });
}
