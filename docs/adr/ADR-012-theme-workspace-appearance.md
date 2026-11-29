# ADR-012 — Tema claro/escuro e aparência por workspace

Status: proposto, aguardando aprovação do responsável (PR do E16).

## Contexto
O E16 pede tema claro/escuro com alternador sol/lua, cores escolhidas por workspace (fundo, botões/destaque e cores do e-mail HTML) e prévia das mensagens em WhatsApp e e-mail, mantendo WCAG 2.2 AA. Três restrições do código decidem a forma:
- A CSP de produção é `style-src 'self' 'nonce-…'` (lib/csp.ts): atributo `style=""` vindo do servidor é bloqueado, e `<iframe srcdoc>` herda a mesma CSP.
- `connect-src 'self'`: o navegador não fala com serviços externos (Iconify API, CDN).
- Tenant isolation por RLS (ADR-006/ADR-011): dado novo por workspace precisa de policy e teste com dois workspaces.

## Decisão
1. **Tokens CSS são o contrato visual** (`apps/web/app/globals.css`): `--color-bg`, `--color-surface`, `--color-surface-2`, `--color-border`, `--color-text`, `--color-muted`, `--color-primary`, `--color-primary-hover`, `--color-primary-text`, `--color-primary-soft` e `--color-primary-ring` (derivados por `color-mix`, seguem a cor do workspace sem nova coluna), `--color-focus`, estados (`danger`, `success`, `warning`, `info` e os fundos `*-bg`). Componentes usam só tokens (classes Tailwind `bg-surface`, `text-muted`…), nunca cor fixa.
2. **Tema por cookie, resolvido no servidor.** Preferência `light | dark | system` no cookie `pa-theme` (SameSite=Lax, um ano, não é segredo). O root layout lê o cookie e põe `data-theme` no `<html>`; sem cookie não há atributo e vale `prefers-color-scheme`. Não há script inline (sem flash e sem relaxar a CSP). O alternador muda o atributo e o cookie no cliente na hora. "Por usuário" = por navegador; sincronizar entre dispositivos fica para quando houver tabela de preferências do usuário.
3. **Cores por workspace numa tabela com RLS.** `WorkspaceAppearance` (PK `organizationId`, FK com cascata, seis colunas de cor, `updatedBy`, `updatedAt`). Policies no formato do ADR-011: membros leem; OWNER/ADMIN inserem e atualizam com `updatedBy` = usuário corrente; ninguém apaga pela aplicação (restaurar padrão = gravar o padrão). `CHECK` no banco aceita só `^#[0-9a-f]{6}$`.
4. **Contraste validado no domínio e imposto na API.** `packages/domain/src/appearance.ts` calcula a razão WCAG e lista 13 pares obrigatórios (texto e texto secundário sobre o fundo nos dois temas; texto do botão sobre a primária, escolhido automaticamente entre branco e quase-preto; primária como link sobre fundo e cartão; cabeçalho e botão do e-mail; link do e-mail sobre branco), todos ≥ 4,5:1. A web avisa campo a campo e desabilita "Salvar"; a API recusa com 422 e `details` (campo, par, razão). O hover da primária é derivado afastando-a do texto do botão, então o contraste nunca diminui.
5. **Injeção sem CSS livre.** O layout do workspace gera as variáveis com `appearanceStylesheet()` (só valores `#rrggbb` normalizados; qualquer outra coisa lança erro) e as coloca num `<style nonce>` com os mesmos seletores do globals.css. A prévia ao vivo aplica variáveis com `element.style.setProperty` (CSSOM, permitido pela CSP), não com atributo `style`. A prévia do e-mail é um componente React; o HTML do e-mail (tabelas e estilos inline, texto escapado) só é gerado para o botão "Copiar HTML", nunca renderizado na página.
6. **Ícones line-md empacotados.** Material Design Line (Iconify `line-md`, MIT) entra por `@iconify-json/line-md` (dev) e um gerador (`apps/web/scripts/generate-icons.mjs`) que grava só os ícones usados em `components/icons/line-md-data.ts`, versionado. As animações SMIL são congeladas no estado final (respeita `prefers-reduced-motion`) e ícones com `id` (máscaras) são recusados para não repetir ids na página. Sem CDN, sem `fetch`.

## Alternativas descartadas
- **Script inline para aplicar o tema antes da pintura**: exigiria nonce em todo HTML estático ou `'unsafe-inline'`; o cookie lido no servidor resolve sem script.
- **`localStorage` para o tema**: o servidor não enxerga, gerando flash do tema errado a cada carregamento.
- **Coluna JSON em `Organization`**: misturaria escrita de OWNER/ADMIN com a policy de `Organization` e perderia o `CHECK` por campo.
- **CSS livre ou cor em qualquer formato**: abriria injeção de CSS no `<style>` do workspace.
- **`@iconify/react` em modo online**: busca ícones na API do Iconify, bloqueado por `connect-src 'self'` e dependente de terceiro em runtime.
- **Prévia do e-mail em `<iframe srcdoc>`**: herda a CSP e os estilos inline do e-mail seriam bloqueados.

## Consequências
- Mudar paleta é mudar tokens; telas não precisam mudar.
- Nova cor configurável = coluna + `CHECK` + par de contraste no domínio + campo no contrato.
- O tema escuro passa pelo axe em e2e (claro e escuro), e cores custom só entram se a API aceitou o contraste.
- Paleta padrão revista em 29/11/2026 (índigo `#4f46e5`/`#818cf8`, Inter): workspaces sem cores salvas mudam junto; os que salvaram cores continuam com elas.
