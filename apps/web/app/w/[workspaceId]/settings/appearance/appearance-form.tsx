"use client";

import {
  APPEARANCE_FIELD_LABELS,
  DEFAULT_APPEARANCE,
  THEME_FIXED,
  checkAppearanceContrast,
  formatRatio,
  isHexColor,
  parseWhatsAppFormatting,
  readableTextOn,
  renderEmailPreviewHtml,
  type AppearanceColors,
  type AppearanceField,
  type ContrastCheck,
} from "@prospect-ai/domain";
import { useActionState, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/icon";
import { Button, FormMessage, FormSection, IDLE, inputStyles } from "@/components/ui";
import { saveAppearance } from "./actions";

export interface PreviewMessage {
  readonly name: string;
  readonly subject: string;
  readonly body: string;
  /** true quando o texto é o exemplo embutido (o workspace não tem template do canal). */
  readonly sample: boolean;
}

const GROUPS: ReadonlyArray<{
  id: string;
  title: string;
  description: string;
  fields: readonly AppearanceField[];
}> = [
  {
    id: "tema-claro",
    title: "Tema claro",
    description: "Fundo da página e cor dos botões, links e foco quando o tema claro está ativo.",
    fields: ["lightBackground", "lightPrimary"],
  },
  {
    id: "tema-escuro",
    title: "Tema escuro",
    description: "As mesmas cores para o tema escuro. Use um fundo bem escuro e um destaque claro.",
    fields: ["darkBackground", "darkPrimary"],
  },
  {
    id: "email",
    title: "Mensagens por e-mail",
    description:
      "Cabeçalho e botão do modelo HTML. O WhatsApp não aceita cores: lá vale só a formatação do texto.",
    fields: ["emailHeader", "emailAccent"],
  },
];

/**
 * Aplica as cores como variáveis CSS via CSSOM. Atributo `style` no HTML é bloqueado pela CSP
 * (style-src com nonce), mas `element.style.setProperty` não é.
 */
function usePreviewVariables(colors: AppearanceColors) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const valid = (v: string, fallback: string) => (isHexColor(v) ? v : fallback);
    const c = Object.fromEntries(
      (Object.keys(DEFAULT_APPEARANCE) as AppearanceField[]).map((f) => [
        f,
        valid(colors[f], DEFAULT_APPEARANCE[f]),
      ]),
    ) as Record<AppearanceField, string>;
    const vars: Record<string, string> = {
      "--pv-light-bg": c.lightBackground,
      "--pv-light-primary": c.lightPrimary,
      "--pv-light-on-primary": readableTextOn(c.lightPrimary),
      "--pv-light-surface": THEME_FIXED.light.surface,
      "--pv-light-text": THEME_FIXED.light.text,
      "--pv-light-muted": THEME_FIXED.light.muted,
      "--pv-dark-bg": c.darkBackground,
      "--pv-dark-primary": c.darkPrimary,
      "--pv-dark-on-primary": readableTextOn(c.darkPrimary),
      "--pv-dark-surface": THEME_FIXED.dark.surface,
      "--pv-dark-text": THEME_FIXED.dark.text,
      "--pv-dark-muted": THEME_FIXED.dark.muted,
      "--pv-email-header": c.emailHeader,
      "--pv-email-on-header": readableTextOn(c.emailHeader),
      "--pv-email-accent": c.emailAccent,
      "--pv-email-on-accent": readableTextOn(c.emailAccent),
    };
    for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  }, [colors]);
  return ref;
}

function ColorField({
  field,
  value,
  onChange,
  failures,
  disabled,
}: {
  readonly field: AppearanceField;
  readonly value: string;
  readonly onChange: (v: string) => void;
  readonly failures: readonly ContrastCheck[];
  readonly disabled: boolean;
}) {
  const id = useId();
  const errorId = `${id}-erro`;
  const valid = isHexColor(value);
  const invalid = !valid || failures.length > 0;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {APPEARANCE_FIELD_LABELS[field]}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`Escolher cor: ${APPEARANCE_FIELD_LABELS[field]}`}
          value={valid ? value.toLowerCase() : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-border bg-surface p-1 sm:h-10"
        />
        <input
          id={id}
          name={field}
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          disabled={disabled}
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={7}
          pattern="#[0-9a-fA-F]{6}"
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          className={`${inputStyles} font-mono uppercase`}
        />
      </div>
      {invalid ? (
        <ul id={errorId} className="flex flex-col gap-0.5 text-sm text-danger">
          {!valid ? (
            <li>Use o formato #RRGGBB.</li>
          ) : (
            failures.map((f) => (
              <li key={f.pair} className="flex gap-1">
                <Icon name="alert" size={16} className="mt-0.5" />
                <span>
                  Contraste baixo em {f.pair}: {formatRatio(f.ratio)} (mínimo 4,5:1).
                </span>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

function WhatsAppPreview({ message }: { readonly message: PreviewMessage }) {
  const segments = useMemo(() => parseWhatsAppFormatting(message.body), [message.body]);
  const render = (s: (typeof segments)[number], i: number): ReactNode => {
    switch (s.kind) {
      case "break":
        return <br key={i} />;
      case "bold":
        return <strong key={i}>{s.text}</strong>;
      case "italic":
        return <em key={i}>{s.text}</em>;
      case "strike":
        return <s key={i}>{s.text}</s>;
      case "mono":
        return (
          <code key={i} className="font-mono text-[0.95em]">
            {s.text}
          </code>
        );
      default:
        return <span key={i}>{s.text}</span>;
    }
  };
  // Cores neutras e próprias (não reproduzem a marca do WhatsApp); a mensagem não tem cor do workspace.
  return (
    <div className="rounded-xl bg-[#e9e6df] p-3 text-[#15171c] sm:p-4">
      <div className="ml-auto max-w-[85%] rounded-xl rounded-tr-sm bg-[#d8f3d0] px-3 py-2 text-sm leading-relaxed shadow-sm break-words">
        {segments.map(render)}
        <p className="mt-1 text-right text-xs text-[#3f4a3c]">10:42</p>
      </div>
    </div>
  );
}

function EmailPreview({
  message,
  workspaceName,
}: {
  readonly message: PreviewMessage;
  readonly workspaceName: string;
}) {
  const paragraphs = message.body
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <div className="rounded-xl bg-[#eef0f3] p-3 text-[#15171c] sm:p-4">
      <div className="mx-auto max-w-[560px] overflow-hidden rounded-xl bg-white">
        <p className="border-b border-[#e2e4e8] px-4 py-2 text-xs text-[#4a505c]">
          Assunto: <span className="font-medium text-[#15171c]">{message.subject}</span>
        </p>
        <p className="bg-[var(--pv-email-header,#1e1b4b)] px-5 py-4 text-lg font-bold text-[var(--pv-email-on-header,#fff)]">
          {workspaceName}
        </p>
        <div className="flex flex-col gap-3 px-5 py-5 text-[15px] leading-relaxed">
          {paragraphs.map((p, i) => (
            <p key={i} className="whitespace-pre-line break-words">
              {p}
            </p>
          ))}
          <p className="mt-2">
            <span className="inline-block rounded-lg bg-[var(--pv-email-accent,#4f46e5)] px-5 py-3 font-bold text-[var(--pv-email-on-accent,#fff)]">
              Responder
            </span>
          </p>
          <p className="mt-2 text-xs text-[#4a505c]">
            Prefere não receber?{" "}
            <span className="text-[var(--pv-email-accent,#4f46e5)] underline">
              Cancelar recebimento
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

/** Classes literais (o Tailwind não enxerga classes montadas por interpolação). */
const THEME_PREVIEW_CLASSES = {
  light: {
    root: "bg-[var(--pv-light-bg)] text-[var(--pv-light-text)]",
    muted: "text-[var(--pv-light-muted)]",
    surface: "bg-[var(--pv-light-surface)]",
    button: "bg-[var(--pv-light-primary)] text-[var(--pv-light-on-primary)]",
    link: "text-[var(--pv-light-primary)]",
  },
  dark: {
    root: "bg-[var(--pv-dark-bg)] text-[var(--pv-dark-text)]",
    muted: "text-[var(--pv-dark-muted)]",
    surface: "bg-[var(--pv-dark-surface)]",
    button: "bg-[var(--pv-dark-primary)] text-[var(--pv-dark-on-primary)]",
    link: "text-[var(--pv-dark-primary)]",
  },
} as const;

function ThemePreview({ mode }: { readonly mode: "light" | "dark" }) {
  const c = THEME_PREVIEW_CLASSES[mode];
  return (
    <div className={`rounded-2xl border border-border p-3 ${c.root}`}>
      <p className={`mb-2 text-xs font-medium uppercase ${c.muted}`}>
        {mode === "light" ? "Tema claro" : "Tema escuro"}
      </p>
      <div className={`flex flex-col gap-2 rounded-lg p-3 ${c.surface}`}>
        <p className="text-sm font-medium">Clínica Exemplo</p>
        <p className={`text-xs ${c.muted}`}>Score 82 · confiança alta</p>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium ${c.button}`}
          >
            Preparar mensagem
          </span>
          <span className={`text-sm underline ${c.link}`}>Ver evidências</span>
        </div>
      </div>
    </div>
  );
}

export function AppearanceForm({
  workspaceId,
  workspaceName,
  initial,
  canEdit,
  whatsapp,
  email,
}: {
  readonly workspaceId: string;
  readonly workspaceName: string;
  readonly initial: AppearanceColors;
  readonly canEdit: boolean;
  readonly whatsapp: PreviewMessage;
  readonly email: PreviewMessage;
}) {
  const [colors, setColors] = useState<AppearanceColors>(initial);
  const [channel, setChannel] = useState<"WHATSAPP" | "EMAIL">("WHATSAPP");
  const [copied, setCopied] = useState(false);
  const [state, action, pending] = useActionState(saveAppearance.bind(null, workspaceId), IDLE);
  const previewRef = usePreviewVariables(colors);

  const allValid = (Object.keys(colors) as AppearanceField[]).every((f) => isHexColor(colors[f]));
  const failures = useMemo(
    () => (allValid ? checkAppearanceContrast(colors).filter((c) => !c.ok) : []),
    [colors, allValid],
  );
  const blocked = !allValid || failures.length > 0;
  const set = (field: AppearanceField) => (value: string) => {
    setColors((prev) => ({ ...prev, [field]: value }));
    setCopied(false);
  };

  const copyHtml = () => {
    const html = renderEmailPreviewHtml({
      colors,
      workspaceName,
      subject: email.subject,
      body: email.body,
    });
    void navigator.clipboard.writeText(html).then(() => setCopied(true));
  };

  return (
    <div ref={previewRef} className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <form
        action={action}
        className="min-w-0 rounded-2xl border border-border bg-surface px-4 sm:px-6"
      >
        <fieldset disabled={!canEdit || pending} className="min-w-0">
          <legend className="sr-only">Cores do workspace</legend>
          {GROUPS.map((g) => (
            <FormSection key={g.id} id={g.id} title={g.title} description={g.description}>
              <div className="grid gap-4 sm:grid-cols-2">
                {g.fields.map((f) => (
                  <ColorField
                    key={f}
                    field={f}
                    value={colors[f]}
                    onChange={set(f)}
                    failures={failures.filter((x) => x.field === f)}
                    disabled={!canEdit}
                  />
                ))}
              </div>
            </FormSection>
          ))}
        </fieldset>
        <div className="flex flex-col gap-3 border-t border-border py-5">
          <p
            role="status"
            aria-live="polite"
            className={`text-sm ${blocked ? "text-danger" : "text-success"}`}
          >
            {!allValid
              ? "Há cor fora do formato #RRGGBB."
              : failures.length > 0
                ? `${failures.length} ${failures.length === 1 ? "par não atinge" : "pares não atingem"} o contraste mínimo (WCAG AA). Ajuste antes de salvar.`
                : "Todas as combinações atingem o contraste mínimo (WCAG AA)."}
          </p>
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={blocked || pending}>
                {pending ? "Salvando…" : "Salvar cores"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => setColors({ ...DEFAULT_APPEARANCE })}
              >
                Restaurar padrão
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted">Só proprietários e administradores mudam as cores.</p>
          )}
          <FormMessage state={state} />
        </div>
      </form>

      <section aria-labelledby="previa-titulo" className="flex min-w-0 flex-col gap-4">
        <h2 id="previa-titulo" className="text-base font-semibold tracking-tight">
          Prévia
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          <ThemePreview mode="light" />
          <ThemePreview mode="dark" />
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">Mensagem</h3>
            <div
              role="group"
              aria-label="Formato da prévia"
              className="inline-flex rounded-lg border border-border bg-surface-2 p-1"
            >
              {(
                [
                  ["WHATSAPP", "WhatsApp"],
                  ["EMAIL", "E-mail HTML"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={channel === value}
                  onClick={() => setChannel(value)}
                  className={`min-h-10 rounded-md px-3 text-sm ${
                    channel === value
                      ? "bg-surface font-medium text-text shadow-sm ring-1 ring-border"
                      : "text-muted hover:text-text"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {(() => {
            const message = channel === "WHATSAPP" ? whatsapp : email;
            return (
              <>
                <p className="text-xs text-muted">
                  {message.sample ? "Texto de exemplo" : `Template “${message.name}”`} com dados de
                  exemplo (Clínica Exemplo, Campinas). Nada é enviado: o envio continua manual.
                </p>
                {channel === "WHATSAPP" ? (
                  <WhatsAppPreview message={message} />
                ) : (
                  <>
                    <EmailPreview message={message} workspaceName={workspaceName} />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={copyHtml}
                        disabled={blocked}
                      >
                        <Icon name="download" size={18} /> Copiar HTML do e-mail
                      </Button>
                      <span role="status" className="text-sm text-success">
                        {copied ? "HTML copiado." : ""}
                      </span>
                    </div>
                  </>
                )}
              </>
            );
          })()}
        </div>
      </section>
    </div>
  );
}
