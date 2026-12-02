# Design system
Interface original, não copiar Avram nem as referências visuais (dois shots do Dribbble indicados pelo responsável em 29/11/2026 inspiram só o clima: SaaS claro, cartões arredondados, indicadores com ícone, acento índigo). Nenhum código ou arte foi copiado. Validar wireframes com usuários antes de construir telas novas.

## Navegação
Barra lateral (≥ 1024 px) e gaveta com botão de menu (< 1024 px, `<dialog>` modal nativo: foco preso, Esc fecha, fecha ao navegar). Grupos com no máximo 5 itens (Hick/Miller):
- **Prospecção**: Visão geral, Radar, Buscar empresas, Leads, Pipeline.
- **Contato**: Mensagens, Diagnósticos.
- **Qualidade**: Revisão de evidências, Piloto.
- **Configurações** (um item, abas na página): Perfis comerciais, Membros, Supressão, Aparência.
- **Suporte**: passo a passo do zero ao primeiro cliente (17 passos em 5 etapas, atalho para cada tela, regras de ouro e perguntas frequentes). Conteúdo em `apps/web/lib/support-guide.ts`; um teste confere que todo botão citado entre aspas existe na interface.

Topo da barra: marca Prospect AI e cartão do workspace (iniciais, nome, papel; abre "Trocar workspace"). Rodapé fixo (fora da rolagem): Suporte e Configurações; na gaveta do celular também o alternador sol/lua. Item ativo com `aria-current="page"`, fundo `primary-soft` e texto `primary`.

Barra lateral flutuante (cartão com respiro) que recolhe para uma trilha de ícones (botão na barra superior, desktop); o estado fica no cookie `pa-sidebar`, lido no servidor (sem salto). Recolhida, os rótulos ficam só para leitores de tela e aparecem como dica (`data-tip`) no hover/foco.

Barra superior fixa (translúcida): botão de menu (< 1024 px), recolher menu (≥ 1024 px), **paleta de comandos** (≥ 640 px; Ctrl/⌘ K ou "/": telas, ações rápidas e leads pelo nome via ação do servidor; combobox + listbox, setas e Enter), alternador sol/lua (≥ 1024 px) e menu da conta (e-mail, papel, passo a passo, Sair). Atalho `d` alterna o tema fora de campos de texto.

## Tokens (apps/web/app/globals.css; ADR-012)
| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-bg` | #f5f6fa | #0b0c12 | fundo da página (configurável por workspace) |
| `--color-surface` | #ffffff | #14161f | cartões, barra lateral, campos |
| `--color-surface-2` | #eef0f6 | #1d2030 | hover, item ativo, trilho de abas |
| `--color-border` | #e3e6ee | #262a3a | bordas |
| `--color-border-strong` | #cfd3df | #363b50 | hover de bordas, vazios tracejados |
| `--color-text` | #11131c | #eceef5 | texto |
| `--color-muted` | #555c6e | #a0a7ba | texto secundário (≥ 4,5:1 em bg, surface e surface-2) |
| `--color-primary` | #4f46e5 | #818cf8 | botão primário, links, foco (configurável) |
| `--color-primary-hover` | #4038c2 | #949ef9 | derivado: afasta a cor do texto do botão |
| `--color-primary-text` | #ffffff | #111318 | texto sobre a primária (branco ou quase-preto, o de maior contraste) |
| `--color-danger` / `-bg` | #b42318 / #fdecea | #ff8a80 / #3a1714 | erro, "Cancelado" |
| `--color-success` / `-bg` | #127036 / #e7f6ec | #6ee7a0 / #11301f | sucesso, "Concluído" |
| `--color-warning` / `-bg` | #92400e / #fff4e5 | #fbbf24 / #3a2a0c | atenção, "Pendente" |
| `--color-info` / `-bg` | #1d4ed8 / #e8effd | #93b4ff / #18233f | informação, contadores |

| `--color-primary-soft` | primária 10% | primária 16% | item ativo, chips de ícone, etiquetas (derivado por `color-mix`, segue a cor do workspace) |
| `--color-primary-ring` | primária 28% | primária 28% | anel de foco dos campos |
| `--shadow-card` / `--shadow-raised` | sombra leve / elevada | quase nenhuma / escura | cartões / menus, gaveta, hover de indicadores |

Regras: componentes só usam tokens (classes `bg-surface`, `text-muted`…). Primária como texto só sobre `bg` ou `surface` (sobre `surface-2` fica abaixo de 4,5:1 no claro). Status sempre com texto, nunca só cor (`StatusPill`).

## Tema
`data-theme="light|dark"` no `<html>`, vindo do cookie `pa-theme` lido no servidor; sem cookie, segue o sistema. Alternador sol/lua no rodapé do menu; Configurações › Aparência tem também "Seguir o sistema". Sem script inline.

## Aparência por workspace
Configurações › Aparência: fundo e primária do tema claro e do escuro, cabeçalho e botão do e-mail HTML. Cada par de contraste (13, todos ≥ 4,5:1) é conferido ao digitar; com falha, o campo mostra o par e a razão e "Salvar" fica desabilitado. A API recusa de novo (422). Prévia ao vivo dos dois temas e da mensagem em WhatsApp (só formatação `*negrito*`, `_itálico_`, `~riscado~`, quebras; WhatsApp não aceita cor) e e-mail HTML, com dados de exemplo rotulados. "Copiar HTML do e-mail" gera HTML com estilos inline para o envio manual. Nada é enviado pelo sistema.

## Tipografia, forma e espaço
Inter (SIL OFL 1.1, servida pelo app via `next/font`), com `cv11`/`ss01`. Títulos de página `text-2xl` → `sm:text-[1.75rem]`, semibold, tracking-tight; títulos de cartão `text-base` semibold; subtítulo em `muted`; números com `tabular-nums`. Grid de 8 px. Cantos: cartões `rounded-2xl`, controles `rounded-lg`, pílulas `rounded-full`. Cabeçalho de tabela em caixa alta pequena sobre `surface-2`, linhas com hover (estilo base em globals.css).

## Componentes (apps/web/components)
- `PageHeader`: sobretítulo opcional, título, subtítulo e ações (uma ação primária por tela).
- `StatTile`: indicador com rótulo, chip de ícone, número grande e explicação de origem. Só números reais; sem variação inventada.
- `CardHeader` / `IconChip`: título de cartão com ícone em `primary-soft` e ações à direita.
- `EmptyState`: ícone, título, uma frase e a próxima ação.
- `FunnelChart`: barras do funil em SVG por atributos (passa pela CSP); a etapa Novo hachurada; números em texto; lista horizontal no celular.
- `FormSection`: duas colunas (rótulo e ajuda à esquerda, campos à direita) a partir de `md`; empilha no celular (proximidade/região comum).
- `Card` (`flush` para tabelas de borda a borda), `Button` (primary, secondary, danger, ghost), `inputStyles` (anel de foco `primary-ring`), `StatusPill` (ponto + texto; tom por etapa em `STAGE_TONES`), `TableScroll`, `FormMessage`.
- `TabNav`: abas sublinhadas como links com `aria-current`; rolam no próprio contêiner no celular.
- `Icon`: Material Design Line (line-md, MIT), SVG inline gerado por `npm run icons -w @prospect-ai/web`; decorativo (`aria-hidden`) salvo quando é o único conteúdo (`label`). Animações congeladas no estado final.
- `WorkTypeChip` / `WorkTypeList` (E18, `components/work-type.tsx`): tipo de trabalho do lead com ícone do grupo e rótulo do serviço sempre visível (o ícone é decorativo, nunca aparece sozinho). Marcado = pílula `primary-soft`; sugerido = borda tracejada `border-strong`, texto `muted` e a palavra "Sugerido:" (a diferença não depende de cor). Usado em Leads, Pipeline, detalhe do lead e Radar.

### Ícones de tipo de trabalho (E18)
Um ícone line-md por grupo (`lib/work-types.ts`, mapa `WORK_TYPE_GROUP_ICONS`; grupos em `packages/domain/src/work-types.ts`). Só ícones sem `<mask>`/`id`: o mesmo ícone repete várias vezes na página e ids repetidos quebrariam o HTML (teste em `lib/work-types.test.ts`).

| Grupo | Serviços do catálogo | Nome no app | line-md |
|---|---|---|---|
| Site | Site institucional, Landing page, Loja virtual | `workSite` | `monitor` |
| Redes sociais | Gestão de redes sociais | `workSocial` | `hash` |
| Divulgação online | SEO, Tráfego pago | `workOnlineAds` | `volume-high` |
| Identidade visual | Identidade visual / branding | `workBranding` | `pencil` |
| Impresso | Impresso | `workPrint` | `file-document` |
| Sistemas e apps | Sistemas e automação, Aplicativo | `workSoftware` | `cellphone` |
| Outro | Outro | `workOther` | `clipboard` |

Contraste: o ícone usa `currentColor` sobre os mesmos tokens do texto (`primary` sobre `primary-soft`, `muted` sobre `surface`), já AA nos dois temas.

## Responsivo e toque
375 px sem rolagem horizontal em todas as telas (e2e). Tabelas largas rolam dentro do próprio contêiner focável (`tabIndex=0`), nunca a página. Alvos de toque de 44 px abaixo de `sm` e 40 px acima (Fitts). Campos com 16 px no celular (sem zoom do iOS).

## Movimento (microinterações)
Só CSS e React, sem biblioteca de animação (decisão do responsável em 29/11/2026). Tudo desliga com `prefers-reduced-motion` (linhas aparecem já desenhadas). Nada usa atributo `style` vindo do servidor; posições do cursor vão por CSSOM.
- **Entrada**: cada tela entra com `reveal` (fade + 8 px) a cada navegação; blocos com `stagger` (60 ms entre filhos). Esqueleto com brilho (`loading.tsx`) enquanto a tela carrega.
- **Números**: `CountUp` sobe de 0 ao valor (o HTML já traz o valor final; leitores de tela leem o número certo).
- **Gráficos**: linhas se desenham (`draw`, `pathLength=1`), barras crescem (`grow-y`/`grow-x`), áreas aparecem (`fade-in`). Gráfico de atividade com ponteiro e setas, dica que acompanha a semana e tabela sr-only.
- **Cartões**: `interactive` eleva 2 px e acende um brilho radial que segue o cursor (`--mx/--my`, um único ouvinte global `PointerEffects`).
- **Botões**: primário em gradiente com brilho que atravessa no hover (`shine`) e leve compressão ao clicar; setas avançam no hover (`nudge`).
- **Fundo**: brilho aurora lento atrás do cabeçalho da Visão geral (`hero-glow`) e grade de pontos (`dot-grid`).
- **Referência licenciada**: o bloco Efferd `dashboard-4` (licença do responsável) inspirou sidebar recolhível, cabeçalho com atalho e KPIs com variação; reescrito sem Radix nem Recharts, porque Recharts escreve `style=""` bloqueado pela CSP de produção.

## Leis de UX aplicadas
- **Jakob**: barra lateral com grupos, título grande e abas de configurações, padrões conhecidos de SaaS.
- **Hick / Miller**: grupos de até 5 itens; Configurações virou um item com abas; uma prévia de mensagem por vez (WhatsApp ou e-mail).
- **Fitts**: alvos ≥ 44 px no celular; botão de menu no canto; ações primárias largas.
- **Proximidade / região comum**: `FormSection`, cartões e grupos rotulados no menu.
- **Doherty**: tema muda sem ida ao servidor; contraste conferido a cada tecla; botões mostram estado pendente ("Salvando…"); esqueleto imediato ao navegar; paleta responde a cada tecla.
- **Estética-usabilidade**: tipografia com hierarquia, superfícies consistentes, ícones em chips e acento único.
- **Visão geral**: indicadores e funil vêm das contagens reais do pipeline; minigráficos e "nesta semana" vêm de `GET /activity` (leads criados e leads distintos que entraram em Contatado, Respondeu e Cliente por semana); próximos retornos dos follow-ups pendentes; revisão de evidências do resumo da API.

## Acessibilidade
WCAG 2.2 AA nos dois temas (axe no e2e claro e escuro), foco visível de 3 px na cor de foco, teclado em tudo (gaveta com Esc), "Pular para o conteúdo", estados vazio/loading/erro/parcial, `prefers-reduced-motion` desliga transições.

## Telas (conteúdo)
Radar: empresa, score, confiança, intenção separada, evidências e ação sugerida. Busca: filtros e lista/mapa. Lead: resumo, sinais, histórico, oportunidades, diagnóstico e contato. Pipeline: Novo, Contatado, Respondeu, Interessado, Prévia enviada, Em negociação, Cliente, Perdido; alternativa ao arrastar via menu. Dashboard: contratos, receita contratada/recebida distintas, recorrência, origem e motivos de perda. Landing: promessa, demonstração, processo, evidências, FAQ e CTA; dados demo rotulados.
