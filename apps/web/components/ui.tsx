import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Delta, Sparkline } from "@/components/charts";
import { Icon, type IconName } from "@/components/icons/icon";
import { CountUp } from "@/components/motion/count-up";

/*
 * Primitivos visuais (docs/DESIGN-SYSTEM.md). Alvos de toque de 44 px no celular e 40 px a
 * partir de sm (Fitts); uma ação primária por bloco; tudo por tokens, sem cor fixa.
 */
const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.97] sm:min-h-9 disabled:pointer-events-none disabled:opacity-60";

export const buttonStyles = {
  primary: `${BUTTON_BASE} shine bg-gradient-to-b from-primary to-primary-hover text-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(16_24_40/0.12),0_4px_14px_-4px_var(--color-primary-ring)] hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_6px_20px_-4px_var(--color-primary-ring)]`,
  secondary: `${BUTTON_BASE} border border-border bg-surface text-text shadow-[var(--shadow-card)] hover:border-border-strong hover:bg-surface-2`,
  danger: `${BUTTON_BASE} border border-border bg-surface text-danger shadow-[var(--shadow-card)] hover:bg-danger-bg`,
  ghost: `${BUTTON_BASE} text-muted hover:bg-surface-2 hover:text-text`,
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
  "min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 text-base text-text shadow-[var(--shadow-card)] transition-[border-color,box-shadow] placeholder:text-muted hover:border-border-strong focus:border-primary focus:ring-4 focus:ring-primary-ring focus:outline-none sm:min-h-9 sm:text-sm";

/**
 * Cartão de conteúdo. `flush` tira o respiro interno (tabelas e listas de borda a borda);
 * `interactive` liga a elevação e o brilho que segue o ponteiro.
 */
export function Card({
  children,
  className = "",
  flush = false,
  interactive = false,
}: {
  children: ReactNode;
  className?: string;
  flush?: boolean;
  interactive?: boolean;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl border border-border bg-surface shadow-[var(--shadow-card)] ${flush ? "overflow-hidden" : "p-4 sm:p-5"} ${interactive ? "interactive" : ""} ${className}`}
    >
      {children}
    </section>
  );
}

/** Quadrado com ícone em tom suave da primária (marca visual dos cartões e indicadores). */
export function IconChip({
  name,
  tone = "primary",
  size = "md",
}: {
  readonly name: IconName;
  readonly tone?: "primary" | "neutral" | "success" | "warning" | "danger" | "info";
  readonly size?: "sm" | "md";
}) {
  const tones = {
    primary: "bg-gradient-to-br from-primary-soft to-surface text-primary ring-1 ring-primary/15",
    neutral: "bg-surface-2 text-muted",
    success: "bg-success-bg text-success",
    warning: "bg-warning-bg text-warning",
    danger: "bg-danger-bg text-danger",
    info: "bg-info-bg text-info",
  } as const;
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-lg ${tones[tone]} ${size === "sm" ? "size-7" : "size-9"}`}
    >
      <Icon name={name} size={size === "sm" ? 16 : 18} />
    </span>
  );
}

/** Cabeçalho de cartão: ícone, título, descrição curta e ações à direita (região comum). */
export function CardHeader({
  title,
  description,
  icon,
  actions,
  as: Heading = "h2",
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly icon?: IconName;
  readonly actions?: ReactNode;
  readonly as?: "h2" | "h3";
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon ? <IconChip name={icon} size="sm" /> : null}
        <div className="min-w-0">
          <Heading className="text-base font-semibold tracking-tight">{title}</Heading>
          {description ? <p className="text-sm text-muted">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Título + subtítulo + ações da página (hierarquia clara, uma ação primária). */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  readonly eyebrow?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow ? <p className="text-sm font-medium text-primary">{eyebrow}</p> : null}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
        {description ? <p className="text-sm text-muted sm:text-base">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * Indicador numérico: rótulo, chip de ícone, número que sobe ao aparecer, minigráfico e variação
 * da semana. Só números reais; `hint` explica de onde o número vem.
 */
export function StatTile({
  label,
  value,
  icon,
  hint,
  href,
  trend,
  delta,
}: {
  readonly label: string;
  readonly value: number;
  readonly icon: IconName;
  readonly hint?: ReactNode;
  readonly href?: string;
  /** Série semanal para o minigráfico (decorativo). */
  readonly trend?: { readonly id: string; readonly values: readonly number[] };
  /** Variação absoluta desta semana sobre a anterior e o texto que a acompanha. */
  readonly delta?: { readonly value: number; readonly suffix: string };
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted">{label}</p>
        <IconChip name={icon} size="sm" />
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-[1.9rem] leading-none font-semibold tracking-tight tabular-nums">
          <CountUp value={value} />
        </p>
        {trend && trend.values.some((v) => v > 0) ? (
          <div className="w-24 shrink-0 sm:w-28">
            <Sparkline id={trend.id} values={trend.values} />
          </div>
        ) : null}
      </div>
      <div className="mt-3 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
        {delta ? <Delta value={delta.value} suffix={delta.suffix} /> : null}
        {hint ? <p className="text-xs text-muted">{hint}</p> : null}
      </div>
    </>
  );
  const cls =
    "interactive group block min-w-0 overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5";
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Estado vazio: ícone, título, uma frase e a ação seguinte (convite, não desculpa).
 */
export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <IconChip name={icon} />
      <div className="flex max-w-md flex-col gap-1">
        <p className="font-semibold">{title}</p>
        {children ? <div className="text-sm text-muted">{children}</div> : null}
      </div>
      {action}
    </div>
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
        <h2 id={headingId} className="font-semibold tracking-tight">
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
  primary: "bg-primary-soft text-primary",
};

/** Etiqueta de status com ponto; o texto carrega o significado (nunca só a cor). */
export function StatusPill({
  tone = "neutral",
  children,
}: {
  readonly tone?: PillTone;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${PILL_TONES[tone]}`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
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
      className="max-w-full overflow-x-auto rounded-2xl border border-border bg-surface shadow-[var(--shadow-card)]"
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
