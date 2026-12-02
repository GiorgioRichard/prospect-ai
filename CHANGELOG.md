# Changelog

## Não lançado — E17 backup das buscas comerciais
- ADR-014 (proposto): backup em JSON versionado (`prospect-ai.backup`, `schemaVersion` 1, contagens e checksum SHA-256 do conteúdo canônico) com perfis comerciais, histórico de buscas e importações, leads com fontes, etapa, notas, histórico de etapas e canais com opt-out. Sem segredos, tokens de compartilhamento, PDFs, mensagens nem hashes de supressão (ADR-009).
- API (OWNER/ADMIN): `GET /backup` (download), `POST /backup/preview` (valida e mostra o que é novo e o que já existe, sem gravar) e `POST /backup/restore` (confirmação explícita, modo de conflito KEEP/FILL/REPLACE e Idempotency-Key; enfileira job `BACKUP_RESTORE`). Limites: 10 MB, 5.000 leads, 100 perfis, 2.000 jobs, 50.000 eventos. OpenAPI 0.15.0.
- Worker: restauração em transação única em nome de quem pediu; deduplicação igual à importação CSV (fonte, CNPJ, domínio na cidade, telefone; nome + cidade vira candidata a duplicata); opt-out recriado em qualquer modo e follow-ups pendentes cancelados; histórico de buscas volta como jobs concluídos e restaurar de novo não duplica nada. Evento novo `BACKUP_RESTORED` no histórico do lead.
- Migração: `Job_type_valid` + `BACKUP_RESTORE`, `LeadEvent_type_valid` + `BACKUP_RESTORED`. `withUserContext` aceita `timeoutMs`.
- Web: Configurações › Backup (Exportar e Restaurar com prévia, escolha do modo e confirmação; aviso para quem não é OWNER/ADMIN), acompanhamento do job de restauração, notas e etapas restauradas identificadas no histórico do lead, passo "Guarde um backup" no Suporte. Limite de upload das server actions de 6 para 11 MB.
- Testes: domínio +6 (checksum, deduplicação, modos), API +11 (RBAC, isolamento entre dois workspaces, arquivo adulterado, contagens, campo desconhecido, versão, acima de 10 MB e de 5.000 leads, cidade fora do IBGE, confirmação, idempotência), worker +5 (criação completa e repetição sem duplicar, FILL/REPLACE/KEEP, candidata a duplicata, rollback total, falha fechada por papel); e2e: exportar, arquivo adulterado recusado, prévia e restauração em outro workspace; Backup no axe e em 375 px.

## Não lançado — E16 UI responsiva, tema claro/escuro e aparência por workspace
- ADR-012 (aguardando aprovação): tokens CSS como contrato; tema `light | dark | system` no cookie `pa-theme` lido no servidor (`data-theme` no `<html>`, sem script inline); cores por workspace em `WorkspaceAppearance` com RLS no formato do ADR-011 e `CHECK #rrggbb`; contraste WCAG AA conferido no domínio e imposto na API; variáveis injetadas num `<style nonce>` gerado só de cores validadas.
- Shell novo: barra lateral fixa a partir de 1024 px e gaveta `<dialog>` com botão de menu abaixo disso; menu em grupos (Prospecção, Contato, Qualidade); Configurações num item fixo no rodapé, com abas (Perfis comerciais, Membros, Supressão, Aparência); barra superior com busca de leads, alternador sol/lua e menu da conta (e-mail, Sair); na gaveta do celular o alternador fica no rodapé.
- Configurações › Aparência: tema (claro, escuro, seguir o sistema); fundo e destaque de cada tema e cores do e-mail HTML com 13 pares de contraste checados ao digitar (Salvar bloqueado e par/razão no campo); prévia dos dois temas e da mensagem em WhatsApp (formatação) e e-mail HTML com o template do workspace e dados de exemplo; "Copiar HTML do e-mail" para o envio manual. Nada é enviado pelo sistema.
- API: `GET/PUT /v1/workspaces/:id/appearance` (PUT só OWNER/ADMIN; 422 com campo, par e razão quando o contraste falha). OpenAPI 0.13.0.
- Visual reformulado a pedido do responsável (referências de SaaS moderno, sem copiar código ou arte): acento índigo AA nos dois temas (#4f46e5 claro, #818cf8 escuro) como padrão de Aparência, fonte Inter (OFL, servida pelo app), cartões `rounded-2xl` com sombra leve, tokens `surface-2`, `border-strong`, `primary-soft`, `primary-ring` e de estado; primitivos `PageHeader`, `CardHeader`, `IconChip`, `StatTile`, `EmptyState`, `FormSection`, `StatusPill` (com ponto e tom por etapa), `TableScroll`, `TabNav` sublinhada; tabelas com cabeçalho em caixa alta e hover; alvos de 44 px no celular; tabelas roláveis no próprio contêiner focável.
- **Segurança (auditoria de 29/11/2026)**: limite de requisições na API (por usuário: 600 leituras e 120 escritas por minuto; por link público: 20/min; 429 `QUOTA_EXCEEDED` com `Retry-After`), cabeçalhos de segurança na API (`nosniff`, `X-Frame-Options`, CORP, `no-store` e CSP `default-src 'none'` em /v1) e na web (HSTS em produção, COOP `same-origin`, `X-Frame-Options`). ADR-013 (proposto) com os guardrails obrigatórios contra prompt injection antes de ligar IA. Resultado da verificação em docs/SECURITY.md. `npm audit`: 0 vulnerabilidades.
- **Acabamento premium com microinterações** (CSS + React, sem dependência nova): barra lateral flutuante que recolhe para ícones (cookie `pa-sidebar`, dicas no hover), paleta de comandos Ctrl/⌘ K ou "/" com telas, ações e busca de leads, atalho `d` para o tema, entrada animada a cada navegação, esqueleto de carregamento, números que sobem, minigráficos e linhas que se desenham, barras que crescem, cartões com brilho que segue o cursor, botão primário com gradiente e brilho, aurora no cabeçalho. Tudo respeita `prefers-reduced-motion`. Inspirado no bloco Efferd `dashboard-4` (licenciado pelo responsável), reescrito para a CSP.
- **Atividade semanal** (`GET /v1/workspaces/:id/activity?weeks=8`, OpenAPI 0.14.0): leads criados e leads distintos que entraram em Contatado, Respondeu e Cliente por semana (UTC). Visão geral com gráfico de área interativo (ponteiro, setas, indicador escolhido, tabela para leitor de tela) e KPIs com minigráfico e contagem desta semana vs anterior.
- Menu **Suporte**: passo a passo de uso do zero ao primeiro cliente (preparar, encontrar empresas, qualificar, abordar, acompanhar e fechar), com os nomes reais dos botões, atalho para cada tela, regras de ouro (envio manual, revisão humana, opt-out) e perguntas frequentes. Teste unitário garante que os botões citados existem; e2e cobre o menu, o índice e os atalhos.
- Visão geral nova: indicadores (leads, em contato, responderam, clientes) e funil por etapa a partir das contagens reais do pipeline, próximos retornos (follow-ups pendentes), revisão de evidências, piloto e acesso. Leads com barra de filtros, iniciais e etiqueta de etapa; pipeline em colunas com cartões; detalhe do lead com cabeçalho e dados em grade com ícones.
- Ícones: Material Design Line (Iconify `line-md` 1.2.16, MIT) gerados em SVG inline por `npm run icons -w @prospect-ai/web`, animações congeladas, sem CDN; `@phosphor-icons/react` removido. Nova dependência de desenvolvimento: `@iconify-json/line-md` 1.2.16 (MIT).
- Testes: 479 no total (domínio 106, banco 54, contratos 7, provedores 95, API 107, web 81, worker 29); e2e 19 (tema e persistência, sistema escuro, axe no tema escuro, contraste bloqueando e cor aplicada pela CSP de produção, prévias WhatsApp/e-mail, gaveta em 375 px, mais telas em 375 px e no axe). Capturas sob demanda com `E2E_SCREENSHOTS=1` em `docs/screenshots/e16`.

## Não lançado — E11c desempenho com muitos leads
- ADR-011 (complementa o ADR-006, aguardando aprovação): as 78 policies RLS comparam `organizationId` com a lista de workspaces do usuário calculada uma vez por consulta (`app.member_org_ids()` / `app.role_org_ids(papéis)`, SECURITY DEFINER, falha fechada), em vez de chamar `app.is_member`/`app.has_role` em cada linha. Mesmas regras; teste de regressão impede policy nova com chamada por linha.
- Índice `Lead (organizationId, createdAt DESC, id DESC)` para a listagem padrão.
- Métricas do piloto agregadas no banco (resumo por lead e contagem de revisões) em vez de carregar todos os eventos; cálculo continua no domínio (`computePilotMetricsFromSummary`), e `computePilotMetrics` virou adaptador. Contratos da API inalterados.
- Carga com 5.000 leads (p97,5): leads (25) de 635–880 ms para 41 ms, resumo da revisão de ~900 para 53 ms, pipeline de ~400 para 87 ms, piloto de ~2.250 para 552 ms (o que falta está em TESTING.md). Com 300 leads, tudo abaixo de 90 ms.
- `LOAD_KEEP=1` no teste de carga mantém os dados para EXPLAIN ANALYZE.
- Testes: 418 no total (domínio 93, banco 48, contratos 7, provedores 95, API 101, web 45, worker 29); e2e 12.

## Não lançado — E11b testes de ponta a ponta, acessibilidade e carga
- Playwright (Chromium, desktop e mobile 375 px) com web, API e worker reais sobre o banco de teste e serviços falsos só de teste: Supabase Auth (JWKS e sessões ES256; validação pelo mesmo caminho de produção, sem atalho de login no produto) e Overpass.
- 12 testes: onboarding; busca OSM pelo worker; radar com feedback; revisão de evidências; pipeline pelo teclado com motivo de perda e conflito; mensagem manual, follow-up e opt-out bloqueando contato; diagnóstico em PDF, link público sem login e revogação; axe-core WCAG A/AA sem violações sérias ou críticas em 14 telas; XSS; foco visível; telas em 375 px sem rolagem horizontal.
- Carga (`npm run test:load`, autocannon): cenário do piloto (300 leads) com todas as listagens abaixo de 500 ms (p97,5 de 26 a 236 ms); estresse com 5.000 leads mostra gargalos em listagem sem filtro, resumo da revisão e métricas do piloto (registrado no TESTING.md com a recomendação).
- CI: Chromium e testes de ponta a ponta depois do build; relatório e traces como artefato em caso de falha.
- Novas dependências de desenvolvimento: @playwright/test 1.65.1 (Apache-2.0), @axe-core/playwright 4.14.0 (MPL-2.0), autocannon 9.0.0 (MIT), @types/autocannon 7.12.7 (MIT).

## Não lançado — E11 piloto, métricas e decisão go/no-go
- Plano do piloto (um ativo por workspace): segmentos, cidades, período e metas (300 empresas; precisão 90% em 100 revisões), gerenciado por OWNER/ADMIN.
- Métricas do PRD calculadas na leitura, no escopo do piloto: empresas por segmento e fonte, cobertura de campos, precisão de sinais (última decisão humana), tempo até diagnóstico (mediana e p90), funil (contatadas, responderam, interessadas, clientes, perdidas e motivos), taxa de resposta e custo por oportunidade (custos lançados em centavos ÷ leads em Interessado ou depois). Sem dados, nada é inventado (—).
- Gates do ROADMAP: G3 e G4 automáticos; G1, G2, backup da chave HMAC, logs do proxy, restore drill, pentest e revisão jurídica manuais com nota de evidência.
- Decisão go/no-go (GO exige todos os gates aprovados) congela métricas e gates num snapshot imutável e encerra o piloto; exportação CSV.
- Correção: supressões, templates de mensagem e pilotos agora são apagados junto com o workspace (antes ficavam órfãos); mensagens referenciam a versão do template com NO ACTION para a cascata passar.
- Web: página Piloto (métricas, funil, cobertura, custos, gates, decisão, CSV), resumo na Visão geral e Visão geral atualizada.
- Testes: 413 no total (domínio 91, banco 46, contratos 7, provedores 95, API 100, web 45, worker 29).
- Fora do escopo (E11b): testes de ponta a ponta com Playwright e teste de carga (p95).

## Não lançado — E10 diagnóstico em PDF e link revogável
- ADR-010: PDF gerado no worker com pdfkit (MIT, sem navegador nem HTML), guardado no Postgres com SHA-256; link público por token aleatório (32 bytes) mostrado uma vez, só o hash no banco; acesso público por função SECURITY DEFINER; sem URL de storage.
- Diagnóstico só com evidências aprovadas e vigentes do lead, uma por sinal, revalidadas na geração (RF11). Conteúdo: capa com workspace, resumo, o que foi observado, fonte, datas de observação e de conferência, método, sugestão para cada ponto de atenção e aviso de limites. Sem score.
- Versões imutáveis (trigger; só saem de PENDING uma vez); correção gera nova versão; idempotência por Idempotency-Key.
- Compartilhamento manual (RF12): validade padrão 30 dias (1 hora a 90 dias), revogação imediata, contador de aberturas; link inválido, expirado ou revogado mostra a mesma página neutra; cabeçalhos no-store, noindex e no-referrer; lead com opt-out não recebe link.
- API: diagnostics, leads/:id/diagnostic(s), diagnostic-versions/:id/pdf, diagnostics/:id/shares, shares/:id e rota pública /public/reports/:token. OpenAPI 0.11.0.
- Web: página Diagnósticos, seção no lead (escolher evidências, gerar, baixar, criar link com cópia única, revogar) e /r/<token> público sem sessão.
- Testes: 398 no total (domínio 85, banco 45, contratos 7, provedores 95, API 94, web 43, worker 29).

## Não lançado — E09 supressão, mensagens e follow-ups
- ADR-009: supressão por HMAC-SHA256 do contato normalizado (e-mail; telefone E.164 cobre ligação e WhatsApp) com chave SUPPRESSION_HMAC_KEY (API e worker não sobem sem ela). O contato em claro não é guardado; sem remoção no piloto.
- Opt-out bloqueia contato (aceite): rascunho, confirmação de envio e follow-up recusados (409); radares novos excluem o lead; radares antigos e o lead mostram "contato bloqueado"; follow-ups pendentes cancelados. Vale para leads de qualquer fonte, inclusive criados depois.
- Templates versionados (OWNER/ADMIN; e-mail e WhatsApp): campos {{empresa}}, {{cidade}}, {{nicho}}, {{site}} e {{pontos_de_atencao}} (só evidências aprovadas e vigentes); trechos [[ ]] somem se faltar dado; campo obrigatório ausente impede o rascunho (RF09).
- Envio sempre manual: rascunho com copiar texto e "abrir no e-mail/WhatsApp" (mailto:/wa.me); confirmação idempotente (Idempotency-Key) registra MESSAGE_SENT, move Novo para Contatado e agenda follow-up sugerido em 3 dias. Texto preparado imutável (trigger).
- Follow-ups: lista de pendentes/atrasados, concluir/cancelar; cancelamento automático quando o lead responde, fecha ou é suprimido.
- API: suppression, suppressions, opt-out, contact-status, message-templates, messages (rascunho, lista, confirmar, descartar), follow-ups. OpenAPI 0.10.0.
- Web: Mensagens (follow-ups, rascunhos, enviadas), Templates, cartão Contato no lead (preparar, agendar, opt-out), Configurações · Supressão, aviso no radar.
- Testes: 382 no total (domínio 80, banco 42, contratos 7, provedores 95, API 89, web 43, worker 26).

## Não lançado — E08 pipeline comercial
- Etapas Novo, Contatado, Respondeu, Interessado, Prévia enviada, Em negociação, Cliente e Perdido (CHECK no banco). Movimento livre (pular, voltar, reabrir); Perdido exige motivo (sem resposta, sem interesse, sem orçamento, outro fornecedor, momento inadequado, outro com nota).
- Mudança de etapa atômica com concorrência otimista: PATCH /leads/:id/stage com expectedVersion; versão desatualizada recebe 409 e duas mudanças simultâneas não se sobrescrevem (testado). Cada mudança registra autor, data, de/para, motivo e nota (RF08).
- Histórico do lead só de acréscimo (LeadEvent sem UPDATE/DELETE para app_user, tipos válidos, evento sempre em nome de quem está logado); anotações livres.
- Intenção no radar passa a refletir a etapa atual (sem interação, contatado, respondeu, interesse registrado, cliente, perdido); score continua sem inferir intenção.
- API: PATCH /leads/:id/stage, POST /leads/:id/notes, GET /leads/:id/events, GET /pipeline; lead ganha version e stage tipado; filtro por etapa em GET /leads. OpenAPI 0.9.0.
- Web: página Pipeline (colunas com contagem, tempo na etapa e "Mover para…" por teclado, sem arrastar), etapa/mover/anotação/linha do tempo no detalhe do lead, coluna e filtro de etapa em Leads.
- Testes: 360 no total (domínio 70, banco 38, contratos 7, provedores 95, API 82, web 43, worker 25).

## Não lançado — E07 score e radar semanal
- Score v1 por serviço (score-v1-proposed, não calibrado) com fatores explicáveis: necessidade técnica pelos sinais relevantes do serviço, aderência ao perfil, canais públicos de contato, capacidade comercial sempre desconhecida (nunca inventada) e qualidade dos dados. Só evidências aprovadas e vigentes. Confiança separada (alta/média/baixa) e ação sugerida. Detalhes em docs/SCORING.md.
- Radar semanal por perfil: job RADAR, leads do nicho e das cidades do perfil, melhor serviço por lead, desempate por pontos, confiança, atualidade e ID; snapshot imutável (RadarItem) com fatores, evidências usadas, versão do score e do perfil, até 200 itens. Recalcular a partir do snapshot reproduz o score.
- Idempotência: uma execução por perfil e semana (segunda-feira, São Paulo). Agendamento no worker (app.enqueue_weekly_radars, a cada 15 min a partir de segunda 6h; RADAR_SCHEDULE_INTERVAL_MS) em nome de quem editou o perfil, se ainda tiver papel de escrita; o botão manual devolve a execução da semana se já existir.
- Feedback relevante/não relevante por pessoa (substituível), sem alterar pesos. Intenção fica "sem interação registrada" até o CRM.
- API: POST/GET /radar-runs, GET /radar-runs/:id, GET /radar-runs/:id/items (filtros classe, confiança, serviço, cidade), POST /radar-items/:id/feedback, GET /leads/:id/scores. OpenAPI 0.8.0.
- Web: página Radar (perfil, semanas, filtros, fatores e evidências, ação sugerida, feedback) e score atual por serviço no detalhe do lead.
- Testes: 344 no total (domínio 65, banco 35, contratos 7, provedores 95, API 76, web 41, worker 25).

## Não lançado — E06 revisão de evidências
- Revisão humana: aprovar (HUMAN_VERIFIED) ou rejeitar (REJECTED, com nota obrigatória) por OWNER/ADMIN/MEMBER; decisão pode ser revista. Concorrência otimista (`expectedStatus`, 409) e só a observação mais recente de cada sinal é revisável. Inconclusivas e expiradas não são revisáveis: audite de novo.
- Histórico só de acréscimo (`EvidenceReview`): quem, quando, de/para, motivo (HUMAN, TTL, CONFLICT) e nota. RLS permite apenas SELECT/INSERT; revisão humana sempre em nome de quem está logado.
- Imutabilidade: trigger impede alterar o que foi observado (valor, URL, método, datas, job); evidência expirada não volta a valer.
- Expiração: `app.expire_evidences()` (SECURITY DEFINER) chamada pelo worker a cada 10 min (`EVIDENCE_EXPIRY_INTERVAL_MS`); leituras da API já tratam evidência vencida como EXPIRED. REJECTED não expira.
- Conflitos: nova auditoria que contradiz a última evidência verificada vigente do mesmo sinal entra como PENDING_REVIEW, com registro CONFLICT; resultado do job ganha `conflicts`.
- API: `POST /evidences/:id/reviews`, `GET /evidences` (fila), `GET /evidences/summary` (pendentes, conflitos, aprovadas, rejeitadas e precisão contra a meta do PRD de 90% em 100 verificações), `GET /leads/:id/evidences` (histórico). OpenAPI 0.7.0.
- Web: página "Revisão de evidências" (resumo, filtro por sinal, aprovar/rejeitar com nota) e, no detalhe do lead, estado de cada sinal, revisão, "rever decisão" e histórico por sinal.
- Testes: 319 no total (domínio 53, banco 31, contratos 7, provedores 95, API 72, web 39, worker 22).

## Não lançado — E05 auditoria isolada de sites
- ADR-008: isolamento da auditoria. Cliente HTTP resistente a SSRF (`safeFetch`): só HTTP(S) nas portas 80/443, sem credenciais na URL, todos os IPs do nome validados e conexão fixada no IP validado (sem DNS rebinding), redirecionamentos manuais revalidados (máx. 5), bloqueio de faixas não públicas IPv4/IPv6 (inclui metadados, CGNAT, IPv4 mapeado, NAT64, 6to4, Teredo), 15 s, 2 MB, só HTML/texto. Isolamento de rede do worker vira pré-requisito de produção.
- Sinais (método `audit-http-v1`, página inicial + robots.txt): site acessível, HTTPS válido, HTTP→HTTPS, viewport, título, meta description, canonical, noindex (meta/header) e robots.txt bloqueando tudo. Falhas de rede/DNS/bloqueio geram INCONCLUSIVE, nunca "ausência".
- Evidências gravadas como DETECTED (revisão humana no E06), validade de 30 dias, com URL, valor observado, método, data e job; histórico preservado.
- Job `AUDIT` na fila do ADR-007: individual (detalhe do lead) ou em lote (até 200 leads com site não auditados nos últimos 7 dias); um site por vez com intervalo; User-Agent identificável.
- Web: página de detalhe do lead (dados, fontes, evidências por sinal com leitura "sem problema / ponto de atenção / inconclusivo"), botão de auditoria em lote em Leads e resumo da auditoria na página do job.
- Teste real (autorizado) em example.com: 9 sinais em 285 ms (HTTPS válido, sem redirecionamento HTTP→HTTPS, sem meta description e canonical).
- Testes: 290 no total (domínio 43, banco 24, contratos 7, provedores 95, API 63, web 38, worker 20).
- Fora do escopo (E05b): Lighthouse/performance e teste visual de layout com navegador em ambiente isolado.

## Não lançado — E04b importação de CSV e revisão de duplicatas
- Importação de CSV (OWNER/ADMIN): até 5 MB e 10.000 linhas, UTF-8 ou Windows-1252, separador ; ou , detectado; colunas do modelo (nome obrigatória) e demais ignoradas e não guardadas; declaração de origem e autorização obrigatória; validação de CNPJ, site, telefone, e-mail, CEP, UF e cidade contra o IBGE.
- Proteção contra CSV injection: células com fórmula são rejeitadas; o relatório de rejeitadas neutraliza valores perigosos ao abrir no Excel.
- O arquivo bruto não é guardado: ficam hash, declaração, linhas válidas normalizadas (para o worker) e relatório de rejeitadas para download.
- Job `CSV_IMPORT` na fila do ADR-007, em lotes com progresso e cancelamento; reimportar o mesmo dado atualiza em vez de duplicar.
- Deduplicação ganha CNPJ válido como vínculo mais forte (todas as fontes).
- Revisão de possíveis duplicatas (OWNER/ADMIN/MEMBER): juntar via função `app.merge_leads` (atômica; mantém o mais antigo, preenche vazios, move fontes/eventos/evidências, reaponta outras candidatas, registra `LEAD_MERGED`) ou descartar.
- Web: Importar CSV (com modelo para baixar), resumo da importação na página do job, download das rejeitadas e tela de duplicatas lado a lado.
- Correção: rotas internas do Next (`/_next/`, incluindo HMR) não passam mais pelo proxy de sessão.
- Testes: 211 no total (domínio 43, banco 24, contratos 7, provedores 29, API 57, web 35, worker 16).

## Não lançado — E04a busca OSM, jobs e leads
- ADR-007: fila de jobs no PostgreSQL (tabela `Job`) com funções `SECURITY DEFINER` mínimas para o worker; retries com backoff exponencial e jitter; FAILED ao esgotar tentativas (papel de DLQ); cancelamento; 1 job ativo por workspace (índice único parcial); idempotência por `Idempotency-Key` + hash do payload. pg-boss avaliado e descartado por exigir DDL em runtime (conflito com ADR-006).
- Worker grava leads com `app.user_id` do criador do job (RLS aplicado; falha fechada se ele perder acesso).
- `packages/providers`: cliente Overpass (município pelo código IBGE, tags do catálogo de nichos), uma consulta por vez, cache de 24h, timeout e classificação de erros transitórios; User-Agent identificável.
- Deduplicação: mesma fonte+ID atualiza; mesmo domínio na cidade ou mesmo telefone junta (só preenche campos vazios); mesmo nome+cidade gera candidata a duplicata para revisão (E04b).
- Leads ganham site/domínio, telefone E.164, e-mail comercial, endereço, município, coordenadas e CNPJ validado; fontes guardam licença (ODbL-1.0), job e tags permitidas (sem `operator`/`contact:mobile`).
- Cobertura de campos por cidade e nicho em cada job (gate G2). Amostra real: 20 dentistas em Campinas — 25% com site, 55% com telefone, 70% com endereço, 0% com CNPJ; consulta levou ~80 s.
- API: `POST /search-jobs`, `GET /jobs`, `GET /jobs/:id`, `POST /jobs/:id/cancel`, `GET/POST /leads`, `GET /municipalities/lookup`.
- Web: Buscar empresas (por perfil), acompanhamento do job com atualização automática e cancelamento, Leads com filtros, paginação e atribuição do OpenStreetMap.
- Bancos locais em UTC (bootstrap atualizado), alinhados ao Supabase e ao SRS.
- Testes: 175 no total (domínio 43, banco 19, contratos 7, provedores 12, API 48, web 35, worker 11).

## Não lançado — E03 perfil comercial
- Perfis comerciais por workspace (vários por workspace): nome, serviços, nichos e cidades; concorrência otimista com `expectedVersion` (409 em conflito).
- Catálogos versionados no domínio: `services-v1` (9 serviços) e `niches-v1` (15 nichos com mapeamento para tags OSM; cobertura a validar no E04).
- Municípios do IBGE (5.571, API de Localidades v1) em migração de seed; busca sem acento por prefixo e início de palavra (`GET /v1/municipalities`).
- RLS: membros leem perfis; somente OWNER/ADMIN escrevem; municípios são referência pública somente leitura.
- Web: Configurações → Perfis comerciais (lista, criação, edição, exclusão), campo de cidades com autocompletar acessível (combobox ARIA, teclado) e convite na visão geral.
- Sem limite de quantidade de cidades/nichos por perfil (decisão do E03); o corpo da requisição continua limitado a 100 KB.
- Testes: 14 de RLS no banco, 36 na API (10 novos), 7 de contratos, 23 de domínio, 33 no web; CRUD verificado manualmente na tela.

## Não lançado — E02b login na web
- Login por magic link (Supabase Auth) no Next.js 16; sessão em cookies httpOnly renovada no `proxy.ts`; o navegador não fala com Supabase nem com a API diretamente.
- Telas: login, onboarding (primeiro workspace), visão geral do workspace, Configurações · Membros (adicionar por ID, alterar papel, remover/sair) com ações conforme o papel.
- Segurança: CSP com nonce por request (estrita em produção), redirect pós-login só para caminhos internos (cookie httpOnly, não query string), logout por Server Action, `nosniff`/`Referrer-Policy`/`Permissions-Policy`.
- Rotas `/auth/callback` (PKCE, ativa) e `/auth/confirm` (token_hash, pronta para quando houver SMTP próprio e template customizado).
- Testes: 31 unitários no web (redirect seguro, CSP, cliente da API, permissões na interface, parâmetros de confirmação). Fluxo real verificado manualmente: login, onboarding, criação de workspace, membros e 404 para workspace alheio.
- Limitações: link do e-mail precisa ser aberto no mesmo navegador (template padrão do Supabase usa PKCE); limite de ~2 e-mails/hora no SMTP embutido; sem E2E automatizado (exige projeto Supabase de teste); convites por e-mail ainda não existem.

## Não lançado — E02 auth/workspace/RBAC
- ADR-006 (aceito): role de runtime `app_user` sem bypass de RLS; `app.user_id` por transação; funções `SECURITY DEFINER` para membership.
- Migração inicial `init_workspaces_rbac`: enum `Role`, timestamps, índices, FKs com cascade, RLS em todas as tabelas e grants explícitos por tabela.
- API: validação de JWT do Supabase (ES256/RS256 via JWKS; issuer, audience, exp; `sub` UUID); rotas `/v1/workspaces` e membros com paginação por cursor.
- Domínio: regras de RBAC (ADMIN só gerencia MEMBER/VIEWER; último OWNER protegido; qualquer membro pode sair).
- Testes: RLS direto em SQL (9), auth/API/RBAC/isolamento via Supertest (26), RBAC unitário; CI com PostgreSQL 17.
- `docs/openapi.yaml` com as rotas do E02.
- Fora do escopo: convites por e-mail, login na web (E02b), verificação de existência do `userId` no Supabase ao adicionar membro.

## Não lançado — E01 monorepo/CI
- Monorepo npm workspaces + Turborepo: `apps/api` (Express 5), `apps/worker`, `apps/web` (Next.js 16), `packages/domain`, `packages/contracts`, `packages/db`.
- TypeScript 6 strict, ESLint 10 + typescript-eslint, Prettier, Vitest e Supertest.
- API: `GET /health`, request ID gerado no servidor, envelope de erro `{code,message,requestId,details?}`, config validada com Zod.
- Domínio: `computeServiceScore` conforme SCORING.md (pesos propostos, não calibrados).
- Schema Prisma movido para `packages/db/prisma/schema.prisma`; validado com `prisma validate`, sem migração.
- CI GitHub Actions: audit, lint, typecheck, test, build.
- `packages/providers` e `packages/ui` ainda não criados (entram nos épicos que os usam).

## 1.0.0 — 2026-11-26
Baseline documental proposta; schema parcial; sem aplicação ou testes executados.
