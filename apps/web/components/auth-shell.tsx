import type { ReactNode } from "react";
import { Icon } from "@/components/icons/icon";

/**
 * Moldura das telas de conta fora do workspace (entrar, recuperar senha, 2FA, convite, Minha conta):
 * marca, título, texto de apoio e conteúdo em coluna única, legível a 375 px.
 */
export function AuthShell({
  title,
  description,
  children,
  wide = false,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
  readonly wide?: boolean;
}) {
  return (
    <main
      id="conteudo"
      className={`mx-auto flex min-h-screen w-full flex-col justify-center gap-6 px-4 py-12 ${wide ? "max-w-2xl" : "max-w-md"}`}
    >
      <header className="flex flex-col gap-3">
        <span className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="inline-flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary-hover text-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_4px_12px_-2px_var(--color-primary-ring)]"
          >
            <Icon name="radar" size={18} />
          </span>
          <span className="text-[0.95rem] font-semibold tracking-tight">Prospect AI</span>
        </span>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
        {description ? <p className="text-muted">{description}</p> : null}
      </header>
      {children}
    </main>
  );
}

/** Aviso em destaque (erro de link, bloqueio por 2FA etc.). */
export function Notice({ tone = "danger", children }: { readonly tone?: "danger" | "info"; readonly children: ReactNode }) {
  const styles = tone === "danger" ? "border-danger text-danger" : "border-border bg-surface-2 text-text";
  return (
    <p role={tone === "danger" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 text-sm ${styles}`}>
      {children}
    </p>
  );
}
