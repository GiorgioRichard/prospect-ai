import { templateListSchema, type Template } from "@prospect-ai/contracts";
import {
  canManageMembers,
  renderTemplate,
  type MessageChannel,
  type TemplateValues,
} from "@prospect-ai/domain";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ThemePreferenceField } from "@/components/theme-toggle";
import { Card, FormSection, PageHeader } from "@/components/ui";
import { loadAppearance } from "@/lib/appearance";
import { THEME_COOKIE, parseThemePreference } from "@/lib/theme";
import { loadWorkspace } from "@/lib/workspace";
import { AppearanceForm, type PreviewMessage } from "./appearance-form";

export const metadata: Metadata = { title: "Aparência" };

/** Dados de exemplo da prévia (rotulados na tela; nada vem de lead real). */
const SAMPLE_VALUES: TemplateValues = {
  empresa: "Clínica Exemplo",
  cidade: "Campinas",
  nicho: "clínicas médicas",
  site: "clinicaexemplo.com.br",
  pontos_de_atencao: "- o site não abre com HTTPS\n- o celular mostra a página cortada",
};

const SAMPLES: Readonly<Record<MessageChannel, PreviewMessage>> = {
  WHATSAPP: {
    name: "Exemplo",
    subject: "",
    body: "Olá, *Clínica Exemplo*! Tudo bem?\n\nVi o site _clinicaexemplo.com.br_ e notei dois pontos:\n- o site não abre com HTTPS\n- o celular mostra a página cortada\n\nPosso te mandar um diagnóstico gratuito?",
    sample: true,
  },
  EMAIL: {
    name: "Exemplo",
    subject: "Dois ajustes rápidos no site da Clínica Exemplo",
    body: "Olá, equipe da Clínica Exemplo.\n\nAnalisei o site clinicaexemplo.com.br e encontrei dois pontos de atenção:\n- o site não abre com HTTPS\n- o celular mostra a página cortada\n\nSe fizer sentido, preparo um diagnóstico gratuito com as evidências.",
    sample: true,
  },
};

function previewFor(templates: readonly Template[], channel: MessageChannel): PreviewMessage {
  const template = templates.find((t) => t.channel === channel && !t.archived);
  if (!template) return SAMPLES[channel];
  const body = renderTemplate(template.body, SAMPLE_VALUES);
  const subject = template.subject ? renderTemplate(template.subject, SAMPLE_VALUES) : null;
  return {
    name: template.name,
    subject: subject?.ok ? subject.text : SAMPLES[channel].subject,
    body: body.ok ? body.text : template.body,
    sample: false,
  };
}

export default async function AppearancePage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const [appearance, templates, cookieStore] = await Promise.all([
    loadAppearance(workspace.id),
    api.get(`/v1/workspaces/${workspace.id}/message-templates`, templateListSchema),
    cookies(),
  ]);
  const items = templates.ok ? templates.data.items : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Aparência"
        description="Tema da interface e cores do workspace. Toda cor passa pela verificação de contraste WCAG AA antes de salvar."
      />

      <Card className="py-0 sm:py-0">
        <FormSection
          id="tema"
          title="Tema da interface"
          description="Claro, escuro ou o mesmo do seu sistema. Também dá para trocar pelo sol e lua no rodapé do menu."
        >
          <ThemePreferenceField
            initial={parseThemePreference(cookieStore.get(THEME_COOKIE)?.value)}
          />
        </FormSection>
      </Card>

      <AppearanceForm
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        initial={appearance.colors}
        canEdit={canManageMembers(workspace.role)}
        whatsapp={previewFor(items, "WHATSAPP")}
        email={previewFor(items, "EMAIL")}
      />
    </div>
  );
}
