import type { ButtonHTMLAttributes, ReactNode } from "react";

const BUTTON_BASE =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export const buttonStyles = {
  primary: `${BUTTON_BASE} bg-primary text-primary-text hover:bg-primary-hover`,
  secondary: `${BUTTON_BASE} border border-border bg-surface text-text hover:bg-bg`,
  danger: `${BUTTON_BASE} border border-border bg-surface text-danger hover:bg-bg`,
} as const;

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonStyles }) {
  return <button className={`${buttonStyles[variant]} ${className}`} {...props} />;
}

export const inputStyles =
  "min-h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text placeholder:text-muted";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-border bg-surface p-6 ${className}`}>{children}</section>;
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
