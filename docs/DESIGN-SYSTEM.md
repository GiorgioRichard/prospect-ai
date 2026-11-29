# Design system
Interface original, não copiar Avram nem as referências visuais (só inspiram hierarquia, densidade e o acento laranja sobre quase-preto/branco). Validar wireframes com usuários antes de construir telas novas.

## Navegação
Barra lateral (≥ 1024 px) e gaveta com botão de menu (< 1024 px, `<dialog>` modal nativo: foco preso, Esc fecha, fecha ao navegar). Grupos com no máximo 5 itens (Hick/Miller):
- **Prospecção**: Visão geral, Radar, Buscar empresas, Leads, Pipeline.
- **Contato**: Mensagens, Diagnósticos.
- **Qualidade**: Revisão de evidências, Piloto.
- **Configurações** (um item, abas na página): Perfis comerciais, Membros, Supressão, Aparência.

Topo da barra: iniciais e nome do workspace, papel, "Trocar workspace". Rodapé fixo (fora da rolagem): Configurações, e-mail, Sair e alternador sol/lua. Item ativo com `aria-current="page"`, fundo `surface-2` e barra de destaque.

## Tokens (apps/web/app/globals.css; ADR-012)
| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-bg` | #f6f6f4 | #0e0f12 | fundo da página (configurável por workspace) |
| `--color-surface` | #ffffff | #17191f | cartões, barra lateral, campos |
| `--color-surface-2` | #efefec | #22252d | hover, item ativo, trilho de abas |
| `--color-border` | #deded9 | #30343e | bordas |
| `--color-text` | #15171c | #eef0f4 | texto |
| `--color-muted` | #4a505c | #a8afbd | texto secundário (≥ 4,5:1 em bg, surface e surface-2) |
| `--color-primary` | #c2410c | #fb923c | botão primário, links, foco (configurável) |
| `--color-primary-hover` | #a5370a | #fca263 | derivado: afasta a cor do texto do botão |
| `--color-primary-text` | #ffffff | #111318 | texto sobre a primária (branco ou quase-preto, o de maior contraste) |
| `--color-danger` / `-bg` | #b42318 / #fdecea | #ff8a80 / #3a1714 | erro, "Cancelado" |
| `--color-success` / `-bg` | #15803d / #e7f6ec | #6ee7a0 / #11301f | sucesso, "Concluído" |
| `--color-warning` / `-bg` | #92400e / #fff4e5 | #fbbf24 / #3a2a0c | atenção, "Pendente" |
| `--color-info` / `-bg` | #1d4ed8 / #e8effd | #93b4ff / #18233f | informação, contadores |

Regras: componentes só usam tokens (classes `bg-surface`, `text-muted`…). Primária como texto só sobre `bg` ou `surface` (sobre `surface-2` fica abaixo de 4,5:1 no claro). Status sempre com texto, nunca só cor (`StatusPill`).

## Tema
`data-theme="light|dark"` no `<html>`, vindo do cookie `pa-theme` lido no servidor; sem cookie, segue o sistema. Alternador sol/lua no rodapé do menu; Configurações › Aparência tem também "Seguir o sistema". Sem script inline.

## Aparência por workspace
Configurações › Aparência: fundo e primária do tema claro e do escuro, cabeçalho e botão do e-mail HTML. Cada par de contraste (13, todos ≥ 4,5:1) é conferido ao digitar; com falha, o campo mostra o par e a razão e "Salvar" fica desabilitado. A API recusa de novo (422). Prévia ao vivo dos dois temas e da mensagem em WhatsApp (só formatação `*negrito*`, `_itálico_`, `~riscado~`, quebras; WhatsApp não aceita cor) e e-mail HTML, com dados de exemplo rotulados. "Copiar HTML do e-mail" gera HTML com estilos inline para o envio manual. Nada é enviado pelo sistema.

## Tipografia, forma e espaço
Roboto (400/500/700). Títulos de página `text-2xl` → `sm:text-3xl`, bold, tracking-tight; subtítulo em `muted`. Grid de 8 px (Tailwind 2/4/6/8). Cantos: cartões `rounded-xl`, controles `rounded-lg`, pílulas `rounded-full`. Sombra sutil só no claro.

## Componentes (apps/web/components)
- `PageHeader`: título, subtítulo e ações (uma ação primária por tela).
- `FormSection`: duas colunas (rótulo e ajuda à esquerda, campos à direita) a partir de `md`; empilha no celular (proximidade/região comum).
- `Card`, `Button` (primary, secondary, danger, ghost), `inputStyles`, `StatusPill`, `TableScroll`, `FormMessage`.
- `TabNav`: abas como links com `aria-current`; rolam no próprio contêiner no celular.
- `Icon`: Material Design Line (line-md, MIT), SVG inline gerado por `npm run icons -w @prospect-ai/web`; decorativo (`aria-hidden`) salvo quando é o único conteúdo (`label`). Animações congeladas no estado final.

## Responsivo e toque
375 px sem rolagem horizontal em todas as telas (e2e). Tabelas largas rolam dentro do próprio contêiner focável (`tabIndex=0`), nunca a página. Alvos de toque de 44 px abaixo de `sm` e 40 px acima (Fitts). Campos com 16 px no celular (sem zoom do iOS).

## Leis de UX aplicadas
- **Jakob**: barra lateral com grupos, título grande e abas de configurações, padrões conhecidos de SaaS.
- **Hick / Miller**: grupos de até 5 itens; Configurações virou um item com abas; uma prévia de mensagem por vez (WhatsApp ou e-mail).
- **Fitts**: alvos ≥ 44 px no celular; botão de menu no canto; ações primárias largas.
- **Proximidade / região comum**: `FormSection`, cartões e grupos rotulados no menu.
- **Doherty**: tema muda sem ida ao servidor; contraste conferido a cada tecla; botões mostram estado pendente ("Salvando…").
- **Estética-usabilidade**: tipografia com hierarquia, superfícies consistentes e acento único.

## Acessibilidade
WCAG 2.2 AA nos dois temas (axe no e2e claro e escuro), foco visível de 3 px na cor de foco, teclado em tudo (gaveta com Esc), "Pular para o conteúdo", estados vazio/loading/erro/parcial, `prefers-reduced-motion` desliga transições.

## Telas (conteúdo)
Radar: empresa, score, confiança, intenção separada, evidências e ação sugerida. Busca: filtros e lista/mapa. Lead: resumo, sinais, histórico, oportunidades, diagnóstico e contato. Pipeline: Novo, Contatado, Respondeu, Interessado, Prévia enviada, Em negociação, Cliente, Perdido; alternativa ao arrastar via menu. Dashboard: contratos, receita contratada/recebida distintas, recorrência, origem e motivos de perda. Landing: promessa, demonstração, processo, evidências, FAQ e CTA; dados demo rotulados.
