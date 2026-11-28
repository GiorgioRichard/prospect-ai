# ADR-007 — Fila de jobs no PostgreSQL (sem Redis no piloto)

Status: aceito (fila no Postgres aprovada pelo responsável em 2026-11-28 no plano do E04; implementação própria em vez de pg-boss justificada abaixo).

## Contexto
ARCHITECTURE.md previa Redis/BullMQ. O ambiente não tem Docker nem Redis, o Supabase já é PostgreSQL e o piloto prevê ~300 empresas. A arquitetura exige idempotência por tenant/tipo/entrada, retries com backoff e jitter, DLQ, cancelamento, concorrência por tenant e outbox transacional.

O plano aprovado indicou pg-boss. Na análise do pg-boss 12.40 verificamos que ele instala e migra o próprio schema e executa manutenção com partições em runtime, o que exigiria privilégios de DDL para a role de runtime — em conflito com o ADR-006 (`app_user` só DML, sem bypass de RLS).

## Decisão
- Fila própria na tabela `Job` (tenant, com RLS). O estado da fila é parte do dado de negócio, então criar o job na mesma transação dispensa outbox separado.
- O worker usa a role `app_user`. Transições de estado da fila passam por funções `SECURITY DEFINER` mínimas (`app.claim_job`, `app.heartbeat_job`, `app.complete_job`, `app.retry_or_fail_job`), com `FOR UPDATE SKIP LOCKED` e lock com expiração (jobs de worker morto são retomados).
- Gravações de dados (leads, fontes) rodam com `app.user_id` do criador do job: o RLS continua valendo; se o criador perder acesso, as gravações falham (falha fechada).
- Retries: backoff exponencial com jitter; esgotadas as tentativas, `FAILED` (retido para análise — papel de DLQ).
- Concorrência: no máximo 1 job ativo por workspace (índice único parcial); idempotência por `(organizationId, type, idempotencyKey)` com hash do payload.

## Consequências
- Sem dependência nova de infraestrutura; vazão menor que Redis, suficiente para o piloto. Reavaliar (pg-boss com role dedicada, ou Redis) se houver gargalo medido.
- Código de fila próprio precisa de testes de concorrência, retry, cancelamento e retomada (incluídos no E04a).
