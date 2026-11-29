import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons/icon";
import { Card, IconChip, PageHeader, buttonStyles } from "@/components/ui";
import { SUPPORT_FAQ, SUPPORT_GUIDE, SUPPORT_STEP_COUNT } from "@/lib/support-guide";

export const metadata: Metadata = { title: "Suporte" };

const RULES = [
  { icon: "send", text: "Todo envio é manual: o sistema prepara, você envia e confirma." },
  { icon: "check", text: "Só evidências aprovadas por uma pessoa entram no diagnóstico." },
  { icon: "suppression", text: "Pedido de não contato vale na hora: registre o opt-out." },
  { icon: "alert", text: "Dados públicos não indicam interesse de compra." },
] as const;

export default async function SupportPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const base = `/w/${workspaceId}`;
  const offsets = SUPPORT_GUIDE.map((_, i) => SUPPORT_GUIDE.slice(0, i).reduce((n, p) => n + p.steps.length, 0));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Suporte"
        title="Do zero ao primeiro cliente"
        description={`Passo a passo de uso do Prospect AI em ${SUPPORT_STEP_COUNT} passos: preparar, encontrar empresas, qualificar, abordar e fechar.`}
      />

      <nav aria-label="Etapas do guia">
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {SUPPORT_GUIDE.map((phase, i) => (
            <li key={phase.id}>
              <a
                href={`#${phase.id}`}
                className="flex h-full min-h-11 flex-col gap-1 rounded-xl border border-border bg-surface p-3 shadow-[var(--shadow-card)] transition-colors hover:border-border-strong"
              >
                <span className="text-xs font-medium text-primary">Etapa {i + 1}</span>
                <span className="text-sm font-semibold">{phase.title}</span>
                <span className="text-xs text-muted">{phase.summary}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-8">
          {SUPPORT_GUIDE.map((phase, i) => (
            <section key={phase.id} id={phase.id} aria-labelledby={`${phase.id}-titulo`} className="scroll-mt-24">
              <h2 id={`${phase.id}-titulo`} className="mb-3 flex items-baseline gap-2 text-lg font-semibold tracking-tight">
                <span className="text-sm font-medium text-primary">Etapa {i + 1}</span>
                {phase.title}
              </h2>
              <ol className="flex flex-col gap-3">
                {phase.steps.map((step, j) => {
                  const counter = (offsets[i] ?? 0) + j + 1;
                  return (
                    <li key={step.id} id={step.id} className="scroll-mt-24">
                      <Card>
                        <div className="flex gap-4">
                          <span
                            aria-hidden
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-text"
                          >
                            {counter}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="flex items-center gap-2 font-semibold tracking-tight">
                              <span className="sr-only">Passo {counter}:</span>
                              {step.title}
                              <Icon name={step.icon} size={16} className="text-muted" />
                            </h3>
                            <ul className="mt-3 flex flex-col gap-2 text-sm">
                              {step.actions.map((action) => (
                                <li key={action} className="flex gap-2">
                                  <Icon name="chevronRight" size={16} className="mt-0.5 text-primary" />
                                  <span>{action}</span>
                                </li>
                              ))}
                            </ul>
                            {step.tip ? (
                              <p className="mt-3 rounded-lg bg-primary-soft px-3 py-2 text-sm">
                                <span className="font-medium text-primary">Dica: </span>
                                {step.tip}
                              </p>
                            ) : null}
                            {step.link ? (
                              <Link href={`${base}${step.link.path}`} className={`${buttonStyles.secondary} mt-4`}>
                                {step.link.label} <Icon name="arrowRight" size={16} />
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>

        <aside className="flex flex-col gap-4 xl:sticky xl:top-24">
          <Card>
            <h2 className="mb-3 flex items-center gap-2.5 text-base font-semibold tracking-tight">
              <IconChip name="alert" size="sm" />
              Regras de ouro
            </h2>
            <ul className="flex flex-col gap-3 text-sm">
              {RULES.map((rule) => (
                <li key={rule.text} className="flex gap-2.5">
                  <Icon name={rule.icon} size={16} className="mt-0.5 text-primary" />
                  <span>{rule.text}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="mb-2 flex items-center gap-2.5 text-base font-semibold tracking-tight">
              <IconChip name="help" size="sm" />
              Perguntas frequentes
            </h2>
            <div className="flex flex-col">
              {SUPPORT_FAQ.map((item) => (
                <details key={item.q} className="group border-b border-border py-2 last:border-b-0">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium">
                    {item.q}
                    <Icon name="chevronDown" size={16} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="pb-2 text-sm text-muted">{item.a}</p>
                </details>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
