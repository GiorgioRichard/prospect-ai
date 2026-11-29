# Estratégia de testes
Vitest: score, normalização, TTL, templates, supressão, dinheiro. Supertest: JWT, RBAC, CRUD, paginação, idempotência, erros. PostgreSQL real descartável: constraints e RLS com dois tenants. Playwright: onboarding, busca, revisão, radar, pipeline, PDF e revogação, teclado/mobile. Worker: timeout, retries, DLQ, concorrência, cancelamento, quota e falha parcial. Segurança: SSRF redirects/DNS/IPv6, XSS, CSV injection, tokens expirados, webhook replay, acesso a storage. IA: fixtures adversariais, schema inválido, referências inexistentes, fallback. Carga: medir p95 e filas em cenário piloto; restore drill antes de lançamento. CI bloqueia merge se testes falharem. Resultados abaixo (E11b).

## Ponta a ponta (E11b)
`npm run build && npm run test:e2e` (Playwright, Chromium, desktop e mobile 375 px). Sobe web (`next start`), API e worker reais sobre o banco de teste, mais dois serviços falsos só de teste (`e2e/fake-services.mjs`): Supabase Auth (JWKS e sessões ES256 com chave gerada na hora; o web e a API validam pelo mesmo caminho de produção, sem atalho de login no produto) e Overpass (empresas de exemplo). Evidências de auditoria entram por seed, porque a proteção SSRF bloqueia sites locais de propósito.

Jornadas: onboarding (login, workspace, perfil), busca OSM pelo worker, radar com feedback, revisão de evidências, pipeline pelo teclado com motivo de perda e conflito de edição, mensagem manual com trecho opcional, confirmação, follow-up e opt-out bloqueando contato, diagnóstico em PDF com link público sem login e revogação. Qualidade: axe-core (WCAG 2.0/2.1/2.2 A e AA) sem violações sérias ou críticas em 14 telas, nome com HTML exibido como texto (sem XSS), pular para o conteúdo com foco visível, telas em 375 px sem rolagem horizontal. Resultado local (28/11/2026): 12 testes, 3 execuções seguidas sem falha (~40 s). No CI roda depois do build; falha guarda trace e capturas.

Limites: o formato do cookie do `@supabase/ssr` (0.12.7, fixado) não é público — se mudar, o teste quebra (não a produção). Só Chromium.

## Carga (E11b)
`npm run test:load` (autocannon; apaga o banco de teste). Semeia o cenário do piloto, sobe a API em processo e mede as listagens com 10 conexões. O autocannon não publica p95; reportamos p97,5 (mais conservador). Variáveis: `LOAD_LEADS`, `LOAD_CONNECTIONS`, `LOAD_SECONDS`. Roda manualmente (resultado varia demais para bloquear merge).

Resultado local (28/11/2026; Windows 11, Node 26, PostgreSQL 17 local, 10 s por rota) — **cenário do piloto, 300 leads (~1.500 evidências, radar de 200 itens): todas as rotas abaixo de 500 ms**:

| Rota | req/s | p50 (ms) | p90 (ms) | p97,5 (ms) |
|---|---|---|---|---|
| Leads (25) | 372 | 25 | 30 | 34 |
| Leads (100) | 216 | 45 | 56 | 66 |
| Leads filtro etapa | 478 | 20 | 23 | 27 |
| Detalhe do lead | 461 | 20 | 25 | 31 |
| Score atual do lead | 470 | 20 | 23 | 26 |
| Fila de revisão | 124 | 79 | 88 | 95 |
| Resumo da revisão | 155 | 60 | 74 | 100 |
| Itens do radar | 269 | 35 | 45 | 53 |
| Pipeline | 101 | 95 | 109 | 134 |
| Piloto (métricas) | 57 | 167 | 189 | 236 |

Estresse informativo com **5.000 leads** (5 s por rota): acima da meta — Leads (25) p97,5 635 ms (p50 271 ms), resumo da revisão 904 ms, métricas do piloto 2.259 ms; pipeline 419 ms; demais abaixo de 60 ms. Causas prováveis: a policy RLS chama `app.is_member` por linha (função SECURITY DEFINER não é embutida pelo planejador) nas listagens sem filtro seletivo; o resumo da revisão e as métricas do piloto agregam todos os registros do workspace a cada leitura. Recomendação antes de passar de alguns milhares de leads por workspace: avaliar policies com a lista de workspaces do usuário calculada uma vez por consulta e materializar contadores do resumo/piloto (exige revisão de segurança do ADR-006).

