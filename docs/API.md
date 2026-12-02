# Contratos REST v1
Prefixo `/v1/workspaces/{workspaceId}`; JWT Supabase, membership verificada no servidor. JSON, datas ISO 8601 UTC, IDs UUID, cursor opaco, limite padrão 25 máximo 100. Erro `{code,message,requestId,details?}`. 401 sem autenticação, 403 sem papel, 404 para objeto fora do tenant, 409 conflito, 422 entrada inválida, 429 quota ou limite de requisições (`QUOTA_EXCEEDED`, com `Retry-After` e `RateLimit-*`: por usuário 600 leituras e 120 escritas por minuto; `/public` 20 por minuto por link), 503 provedor indisponível.
| Método e rota | Entrada | Saída |
|---|---|---|
| POST /search-jobs | provider, city, categories, limit | 202 jobId |
| GET /jobs/:id | — | status, progress, errors |
| POST /imports | arquivo CSV autorizado | 202 jobId |
| GET /leads | cursor, stage, niche, municipalityId, q, workType | items (com workTypes e suggestedWorkTypes), nextCursor |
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
| GET /leads/:id/work-types | — | items (workType, origin SUGGESTED/MANUAL, setBy, createdAt), suggestion (workTypes, basis RADAR/PROFILE/null) |
| PUT /leads/:id/work-types | workTypes (0–5, sem repetir), expected (conjunto que a pessoa viu), acceptSuggestion (VIEWER 403; 409 se mudou) | mesmo formato do GET; grava WORK_TYPES_CHANGED no histórico |
| GET /activity?weeks=8 | weeks 2–26 | semanas: start, newLeads, contacted, replied, won (leads distintos por etapa de destino) |
Rotas públicas separadas GET /public/reports/:token e POST /webhooks/billing. Token não aparece em logs. Idempotency-Key obrigatório em criação de jobs e confirmações; mesma chave com payload diferente retorna 409. OpenAPI completo será produzido antes da implementação de cada épico.

## Tipo de trabalho (E18)
O tipo de trabalho é um código do catálogo de serviços (`services-v2`, inclui `PRINT` e `OTHER`). A sugestão é calculada na leitura: melhor serviço do item mais recente do lead no radar; sem radar, serviços dos perfis comerciais do mesmo nicho (e da cidade do lead, quando o perfil tem cidades), até 3 na ordem do catálogo. Nada é gravado sem ação de alguém: `acceptSuggestion: true` grava como `SUGGESTED` os tipos novos que estão na sugestão atual; os demais ficam `MANUAL`. Tipos mantidos preservam origem e autor. `suggestedWorkTypes` vem preenchido em `GET /leads`, `GET /leads/:id`, `POST /leads` e no pipeline só quando o lead não tem tipo marcado; o filtro `workType` considera só os marcados.
