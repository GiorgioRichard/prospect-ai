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

Estresse informativo com **5.000 leads** (5 s por rota), antes do E11c: acima da meta — Leads (25) p97,5 635 ms (p50 271 ms), resumo da revisão 904 ms, métricas do piloto 2.259 ms; pipeline 419 ms; demais abaixo de 60 ms. Causas e correção na seção seguinte.

## Desempenho com muitos leads (E11c)
`LOAD_KEEP=1` mantém os dados semeados no fim do `npm run test:load` (imprime organização e usuário) para rodar `EXPLAIN ANALYZE` como `app_user`; o próximo teste apaga de novo.

Diagnóstico (EXPLAIN ANALYZE, 5.000 leads): a listagem padrão fazia seq scan das 5.000 linhas e chamava `app.is_member` em cada uma (função SECURITY DEFINER, não embutida): ~200 ms por consulta só de policy, e sem índice para `ORDER BY createdAt DESC, id DESC`. O mesmo custo por linha aparecia no resumo da revisão (NOT EXISTS correlacionado sobre todas as evidências), no pipeline e no piloto; o piloto ainda trazia para a aplicação todos os eventos, revisões, evidências e diagnósticos dos leads do escopo, passando 5.000 ids como parâmetro.

Correção ([ADR-011](adr/ADR-011-rls-per-statement.md)): policies comparam `organizationId` com a lista de workspaces do usuário calculada uma vez por consulta (InitPlan); índice `Lead (organizationId, createdAt DESC, id DESC)`; métricas do piloto agregadas no banco (resumo por lead + contagem de revisões), com o cálculo ainda no domínio. Resultado no EXPLAIN: listagem de 25 de 201 ms para 2,4 ms (index only scan); `count(*)` de 196 ms para 1 ms; consulta do piloto ~30 ms no banco. O resumo da revisão não precisou de mudança de SQL: sem a chamada por linha ficou em ~50 ms.

Resultado local (29/11/2026; mesma máquina e configuração do E11b). **300 leads, 10 s por rota**:

| Rota | req/s | p50 (ms) | p90 (ms) | p97,5 (ms) |
|---|---|---|---|---|
| Leads (25) | 445 | 20 | 25 | 32 |
| Leads (100) | 302 | 33 | 35 | 43 |
| Leads filtro etapa | 500 | 19 | 22 | 24 |
| Detalhe do lead | 536 | 18 | 20 | 22 |
| Score atual do lead | 501 | 19 | 22 | 23 |
| Fila de revisão | 662 | 14 | 17 | 19 |
| Resumo da revisão | 666 | 14 | 16 | 18 |
| Itens do radar | 345 | 28 | 31 | 33 |
| Pipeline | 141 | 69 | 73 | 86 |
| Piloto (métricas) | 209 | 47 | 50 | 55 |

**5.000 leads, 5 s por rota** (antes → depois, p97,5): todas as listagens abaixo de 500 ms.

| Rota | req/s | p50 (ms) | p90 (ms) | p97,5 (ms) | p97,5 antes (ms) |
|---|---|---|---|---|---|
| Leads (25) | 370 | 24 | 30 | 41 | 635–880 |
| Leads (100) | 287 | 34 | 37 | 48 | 366 |
| Leads filtro etapa | 479 | 19 | 23 | 28 | 39 |
| Detalhe do lead | 533 | 18 | 20 | 22 | 25 |
| Score atual do lead | 489 | 19 | 22 | 26 | 35 |
| Fila de revisão | 638 | 15 | 18 | 19 | 27 |
| Resumo da revisão | 216 | 46 | 51 | 53 | 870–904 |
| Itens do radar | 312 | 30 | 37 | 43 | 52 |
| Pipeline | 136 | 72 | 78 | 87 | 384–419 |
| Piloto (métricas) | 26 | 420 | 454 | 552 | 2.210–2.259 |

O que falta: as métricas do piloto com 5.000 leads **no escopo do piloto** ainda passam um pouco da meta no p97,5 (552 ms; p50 420 ms). O banco responde em ~30 ms; o resto é a API montando e calculando 5.000 resumos por requisição, e com 10 conexões simultâneas elas se enfileiram no mesmo processo Node. O PRD prevê 300 empresas por piloto (55 ms nesse cenário), então não bloqueia o piloto. Se um piloto passar de alguns milhares de empresas, a próxima etapa é guardar as métricas calculadas (por exemplo, por alguns minutos ou até a próxima mudança no workspace) ou mover as contagens do funil para o SQL.

## Backup (E17)
Domínio: checksum canônico, ordem da deduplicação (fonte, CNPJ, domínio na cidade, telefone, nome + cidade), repetição dentro do arquivo, modos KEEP/FILL/REPLACE e RBAC. API (PostgreSQL real, dois workspaces): exportação válida e sem dados do outro workspace nem segredos; prévia não grava; arquivo adulterado (checksum), contagem trocada, campo desconhecido, versão não suportada, JSON quebrado, acima de 10 MB, acima de 5.000 leads e cidade fora do IBGE recusados com 422; MEMBER/VIEWER 403, fora do workspace 404; restauração exige confirmação, modo e Idempotency-Key e o job só aparece no workspace de destino. Worker: restauração completa (perfis, buscas, leads, fontes, notas e etapas com data original, supressão recriada) e repetição sem duplicar; FILL só completa vazios, REPLACE troca campos e etapa com evento; candidata a duplicata por nome + cidade; falha no meio desfaz tudo (transação única); falha fechada se quem pediu perdeu o papel. E2E: exportar, arquivo adulterado recusado na tela, prévia sem gravar e restauração em outro workspace com nota e evento no histórico; Configurações › Backup no axe e em 375 px.

Resultado local (01/12/2026, `E2E_PORT_OFFSET=10`, banco `prospect_ai_e17_test`): `npm run check` verde com 516 testes (domínio 116, banco 54, contratos 7, provedores 95, API 126, web 84, worker 34); e2e 24 aprovados e 4 capturas sob demanda puladas (~1,6 min).
