import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { safeNextPath } from "@/lib/safe-redirect";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

const ERROR_MESSAGES: Record<string, string> = {
  link: "O link é inválido, já foi usado ou expirou. Solicite um novo e abra-o neste mesmo navegador.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params["next"] === "string" ? params["next"] : undefined);
  const errorKey = typeof params["error"] === "string" ? params["error"] : undefined;
  const errorMessage = errorKey ? ERROR_MESSAGES[errorKey] : undefined;

  return (
    <main id="conteudo" className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Entrar no Prospect AI</h1>
        <p className="text-muted">Use seu e-mail para receber um link de acesso.</p>
      </header>
      {errorMessage ? (
        <p role="alert" className="rounded-md border border-danger px-4 py-3 text-sm text-danger">
          {errorMessage}
        </p>
      ) : null}
      <Card>
        <LoginForm next={next} />
      </Card>
    </main>
  );
}
