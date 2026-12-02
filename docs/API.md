# Contratos REST v1
Prefixo `/v1/workspaces/{workspaceId}`; JWT Supabase, membership verificada no servidor. JSON, datas ISO 8601 UTC, IDs UUID, cursor opaco, limite padrão 25 máximo 100. Erro `{code,message,requestId,details?}`. 401 sem autenticação, 403 sem papel, 404 para objeto fora do tenant, 409 conflito, 422 entrada inválida, 429 quota ou limite de requisições (`QUOTA_EXCEEDED`, com `Retry-After` e `RateLimit-*`: por usuário 600 leituras e 120 escritas por minuto; `/public` 20 por minuto por link), 503 provedor indisponível.
| Método e rota | Entrada | Saída |
|---|---|---|
| POST /search-jobs | provider, city, categories, limit | 202 jobId |
| GET /jobs/:id | — | status, progress, errors |
| POST /imports | arquivo CSV autorizado | 202 jobId |
| GET /leads | cursor, stage, service | items, nextCursor |
| POST /leads | name, source | 201 lead |
| POST /leads/:id/audits | url | 202 jobId |
| POST /evidences/:id/reviews | decision, note | evidence |
| POST /radar-runs | profileId | 202 jobId |
| PATCH /leads/:id/stage | stage, expectedVersion | lead |
| POST /leads/:id/messages | templateVersion | draft |
| POST /messages/:id/confirm | sentAt, channel | event |
| POST /suppression | channel, contact | 201 |
| POST /leads/:id/diagnostics | evidenceIds | 202 jobId |
| POST /diagnostics/:id/shares | expiresAt | shareUrl |
| DELETE /shares/:id | — | 204 |
| GET /appearance | — | colors, isDefault, updatedAt |
| PUT /appearance | 6 cores #RRGGBB (OWNER/ADMIN; 422 se contraste < 4,5:1) | aparência |
| GET /activity?weeks=8 | weeks 2–26 | semanas: start, newLeads, contacted, replied, won (leads distintos por etapa de destino) |
| GET /backup | — (OWNER/ADMIN) | arquivo JSON `prospect-ai.backup` v1 (anexo); 409 acima dos limites |
| POST /backup/preview | multipart `file` (OWNER/ADMIN) | prévia: perfis, leads, jobs novos e já existentes, eventos, opt-outs, exemplos de duplicados; nada é gravado |
| POST /backup/restore | multipart `file`, `conflictMode` KEEP/FILL/REPLACE, `confirm=true`, Idempotency-Key (OWNER/ADMIN) | 202 job BACKUP_RESTORE |
Rotas públicas separadas GET /public/reports/:token e POST /webhooks/billing. Token não aparece em logs. Idempotency-Key obrigatório em criação de jobs e confirmações; mesma chave com payload diferente retorna 409. OpenAPI completo será produzido antes da implementação de cada épico.

## Backup (E17, ADR-014)
Arquivo JSON com `format`, `schemaVersion` (1), `exportedAt`, `workspace.name`, `counts` e `checksum` (SHA-256 de `data` em JSON canônico). `data` traz perfis comerciais, jobs OSM_SEARCH/CSV_IMPORT concluídos (parâmetros e resultado), leads com fontes, etapa, notas, histórico de etapas e canais com opt-out. Não traz segredos, tokens, PDFs, evidências, mensagens nem hashes de supressão. Limites: 10 MB, 100 perfis, 2.000 jobs (os mais recentes), 5.000 leads, 20 fontes e 500 eventos por lead, 50.000 eventos. Prévia e restauração recusam com 422 arquivo que não é JSON, fora do schema (campo desconhecido, contagem errada, IDs repetidos, versão não suportada), com checksum diferente, acima dos limites ou com cidade fora do IBGE. A restauração grava num job do worker, numa transação única em nome de quem pediu; deduplica leads como a importação CSV; KEEP só acrescenta, FILL completa vazios e histórico, REPLACE troca campos e etapa (com evento); opt-out é recriado em qualquer modo.
