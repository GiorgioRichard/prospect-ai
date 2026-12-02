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
| GET /invitations | — (OWNER/ADMIN) | convites pendentes/vencidos, sem token |
| POST /invitations | email, role (OWNER; ADMIN só MEMBER/VIEWER) | 201 invitation + token (uma vez; 7 dias); 409 se já há pendente |
| DELETE /invitations/:id | — | 204 (revoga na hora) |
Fora do workspace: POST /v1/invitations/accept {token} aceita o convite com o usuário logado (e-mail confirmado no Supabase e igual ao do convite; 403 com `details.reason` EMAIL_NOT_CONFIRMED ou EMAIL_MISMATCH; 404 neutro para inválido, vencido, revogado ou usado).

**2FA (ADR-014):** o JWT traz `aal`. Escritas (POST/PUT/PATCH/DELETE) em `/v1/workspaces/{workspaceId}/*` por OWNER/ADMIN sem `aal2` recebem 403 `FORBIDDEN` com `details.reason = MFA_REQUIRED`; leituras, criar workspace e aceitar convite não exigem `aal2`.

Rotas públicas separadas GET /public/reports/:token, GET /public/invitations/:token (prévia do convite) e POST /webhooks/billing. Token não aparece em logs. Idempotency-Key obrigatório em criação de jobs e confirmações; mesma chave com payload diferente retorna 409. OpenAPI completo será produzido antes da implementação de cada épico.
