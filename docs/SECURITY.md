# Segurança e privacidade
Modelo de ameaças: acesso entre tenants, SSRF, prompt injection, XSS em relatórios, abuso de mensagens, vazamento de tokens, CSV injection, fraude de webhook. JWT validado (issuer/audience/exp), RBAC owner/admin/member/viewer, autorização por recurso, rate limits, CSRF quando cookies, CSP, escape HTML, dependências auditadas. Auditoria web em rede isolada: apenas HTTP(S), resolver e validar IP público a cada redirect e conexão, bloquear loopback/privados/link-local/metadados IPv4/IPv6, limitar bytes/tempo/redirects, impedir DNS rebinding e downloads. Tokens de share aleatórios com hash, expiração/revogação server-side. Logs sem tokens. Supressão por HMAC de contato normalizado com chave protegida, respeitar opt-out em todas as fontes e canais. LGPD: mapear finalidade, base legal, minimização, retenção, direitos, operadores e transferências; legítimo interesse não é autorização automática. WhatsApp: respeitar opt-in e políticas do canal; não automatizar disparos. Incidentes: conter, preservar evidências, avaliar notificação e restaurar. Revisão jurídica e pentest antes de lançamento.

## Verificação de 29/11/2026 (E16)
Revisão do código inteiro contra este modelo de ameaças e o OWASP (Top 10 2021/ASVS e Top 10 for LLM Applications 2025).

| Área | Estado | Onde |
|---|---|---|
| Autenticação | JWT Supabase com ES256/RS256 apenas, issuer, audience, exp e `sub` UUID; `none`/HS256 recusados | apps/api/src/auth.ts |
| Isolamento entre tenants | RLS em todas as tabelas (ADR-006/011) + `requireActorRole` em todas as rotas; 404 para workspace alheio | packages/db, apps/api/src/tenant.ts |
| Autorização por papel | Escritas de leitor, templates, piloto, perfis, membros e aparência conferidos por rota | apps/api/src/*.ts |
| SSRF da auditoria | Só http(s) nas portas 80/443, todos os IPs do nome validados, conexão fixada no IP (sem DNS rebinding), redirect revalidado, limite de bytes após descompressão, sem download | packages/providers/src/net (ADR-008) |
| XSS | React escapa; único `innerHTML` é SVG constante dos ícones; e-mail HTML com escape; links externos só `mailto:`/`wa.me` montados no domínio | apps/web, packages/domain |
| CSP e cabeçalhos web | Nonce por request, `strict-dynamic`, sem `unsafe-inline` em produção, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`; **novo:** HSTS (produção), COOP `same-origin`, `X-Frame-Options`; e2e confere | apps/web/lib/csp.ts, next.config.ts |
| Cabeçalhos da API | **Novo:** `nosniff`, `X-Frame-Options: DENY`, CORP `same-site`, `no-store` e CSP `default-src 'none'` nas rotas /v1 | apps/api/src/app.ts |
| Limite de requisições | **Novo:** por usuário (600 leituras e 120 escritas por minuto) e por link público (20/min); 429 `QUOTA_EXCEEDED` com `Retry-After`. Em memória por processo: com várias réplicas, mover para o banco ou para o proxy | apps/api/src/rate-limit.ts |
| Sessão e CSRF | Cookies httpOnly, SameSite=Lax, Secure em produção; server actions do Next conferem a origem; redirect pós-login só para caminho interno | apps/web/lib/supabase, safe-redirect.ts |
| Links públicos | Token de 256 bits, guardado só o hash, expiração e revogação no servidor, `no-store`, `noindex`, `no-referrer` | ADR-010 |
| CSV injection | Exportação de linhas rejeitadas neutraliza `= + - @` e tab/CR; métricas do piloto só têm números e códigos de nicho | packages/providers/src/csv |
| Segredos e logs | Nada versionado além de `.env.example`; erros internos registram só tipo e requestId | apps/api/src/app.ts |
| Dependências | `npm audit`: 0 vulnerabilidades (produção e desenvolvimento) | package-lock.json |
| Backup (E17) | Só OWNER/ADMIN exportam e restauram; o arquivo não leva segredos, tokens, PDFs, mensagens nem hashes de supressão (opt-out vai só como canal marcado e é recriado com a chave do destino); restauração valida schema estrito, limites, checksum (detecta corrupção, não é assinatura) e cidades antes de gravar, grava só no workspace do usuário via RLS e falha fechada se o papel mudou | apps/api/src/backup.ts, apps/worker/src/backup-restore-job.ts (ADR-014) |
| Prompt injection | Sem IA no runtime hoje; texto externo nunca entra nas mensagens (frases fixas por sinal) e todo envio é manual. Guardrails obrigatórios antes de ligar IA no [ADR-013](adr/ADR-013-ai-guardrails-prompt-injection.md) | packages/domain/src/messaging.ts |

O arquivo de backup contém contatos comerciais de empresas: a tela orienta guardá-lo em local seguro.

Pendências fora do código: rede isolada da auditoria em produção (ADR-008), revisão jurídica/LGPD e pentest antes do lançamento, limite de requisições compartilhado quando houver mais de uma réplica.
