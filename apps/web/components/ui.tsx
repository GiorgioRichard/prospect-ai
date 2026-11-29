import type { ButtonHTMLAttributes, ReactNode } from "react";

/*
 * Primitivos visuais (docs/DESIGN-SYSTEM.md). Alvos de toque de 44 px no celular e 40 px a
 * partir de sm (Fitts); uma ação primária por bloco; tudo por tokens, sem cor fixa.
 */
const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors sm:min-h-10 disabled:cursor-not-allowed disabled:opacity-60";

export const buttonStyles = {
  primary: `${BUTTON_BASE} bg-primary text-primary-text hover:bg-primary-hover`,
  secondary: `${BUTTON_BASE} border border-border bg-surface text-text hover:bg-surface-2`,
  danger: `${BUTTON_BASE} border border-border bg-surface text-danger hover:bg-danger-bg`,
  ghost: `${BUTTON_BASE} text-text hover:bg-surface-2`,
} as const;

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonStyles }) {
  return <button className={`${buttonStyles[variant]} ${className}`} {...props} />;
}

/** text-base no celular evita o zoom automático do iOS em campos com fonte < 16 px. */
export const inputStyles =
  "min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 text-base text-text placeholder:text-muted sm:min-h-10 sm:text-sm";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`min-w-0 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] sm:p-6 ${className}`}
    >
      {children}
    </section>
  );
}

/** Título grande + subtítulo + ações da página (hierarquia clara, uma ação primária). */
export function PageHeader({
  title,
  description,
  actions,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {description ? <p className="text-sm text-muted sm:text-base">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * Seção de formulário em duas colunas: rótulo e ajuda à esquerda, campos à direita
 * (proximidade e região comum). Empilha abaixo de md.
 */
export function FormSection({
  title,
  description,
  children,
  id,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
  readonly id?: string;
}) {
  const headingId = id ? `${id}-titulo` : undefined;
  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-4 border-b border-border py-6 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="font-medium">
          {title}
        </h2>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export type PillTone = "neutral" | "success" | "danger" | "warning" | "info" | "primary";

const PILL_TONES: Readonly<Record<PillTone, string>> = {
  neutral: "bg-surface-2 text-text",
  success: "bg-success-bg text-success",
  danger: "bg-danger-bg text-danger",
  warning: "bg-warning-bg text-warning",
  info: "bg-info-bg text-info",
  primary: "bg-primary text-primary-text",
};

/** Etiqueta de status; o texto carrega o significado (nunca só a cor). */
export function StatusPill({
  tone = "neutral",
  children,
}: {
  readonly tone?: PillTone;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${PILL_TONES[tone]}`}
    >
      {children}
    </span>
  );
}

/**
 * Tabela que rola dentro do próprio contêiner em telas estreitas (nunca a página).
 * Focável e rotulada para quem navega por teclado.
 */
export function TableScroll({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="max-w-full overflow-x-auto rounded-xl border border-border"
    >
      {children}
    </div>
  );
}

export type FormStatus = { status: "idle" } | { status: "success" | "error"; message: string };

export const IDLE: FormStatus = { status: "idle" };

/** Mensagem de formulário anunciada por leitores de tela. */
export function FormMessage({ state }: { state: FormStatus }) {
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      aria-live="polite"
      className={`min-h-5 text-sm ${state.status === "error" ? "text-danger" : "text-success"}`}
    >
      {state.status === "idle" ? "" : state.message}
    </p>
  );
}
