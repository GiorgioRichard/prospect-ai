# Arquitetura
Monólito modular TypeScript com Next.js (React), Express, Prisma/PostgreSQL Supabase, PostGIS, Supabase Auth/Storage, Redis/BullMQ e workers Playwright/Lighthouse isolados. Zod nos limites. MapLibre, Tailwind, shadcn/ui, Phosphor, Recharts e dnd-kit na interface.
```mermaid
flowchart TD
 UI[Next.js] --> API[Express API]
 API --> DB[(PostgreSQL)]
 API --> Q[Redis BullMQ]
 Q --> W[Workers]
 W --> SRC[Fontes autorizadas]
 W --> AUD[Auditoria isolada]
 W --> AI[OpenAI ou Claude opcional]
 W --> DB
 API --> ST[Storage privado]
```
## Estrutura alvo
`apps/web`, `apps/api`, `apps/worker`, `packages/domain`, `packages/contracts`, `packages/db`, `packages/providers`, `packages/ui`. Domínio sem dependência de HTTP ou SDK. Adaptadores implementam interfaces. Transações curtas; outbox transacional para eventos e reconciliação de jobs. Chave de idempotência por tenant/tipo/entrada; retries exponenciais com jitter e DLQ; cancelar jobs e controlar concorrência por tenant.
## ADRs
ADR-001 PostgreSQL em vez de MySQL: RLS/PostGIS. ADR-002 monólito antes de microsserviços: menor complexidade. ADR-003 IA opcional: previsibilidade e fallback. ADR-004 fontes independentes com política por campo. ADR-005 implementação original: não copiar código LOBAE sem autorização/licença. Todas propostas para ratificação. ADR-006 contexto de tenant via RLS com role sem bypass: aceito, ver [adr/ADR-006-tenant-context-rls.md](adr/ADR-006-tenant-context-rls.md). ADR-007 fila de jobs no PostgreSQL em vez de Redis/BullMQ no piloto: aceito, ver [adr/ADR-007-postgres-job-queue.md](adr/ADR-007-postgres-job-queue.md). ADR-008 isolamento da auditoria de sites (SSRF na aplicação; rede isolada obrigatória em produção): aceito, ver [adr/ADR-008-site-audit-isolation.md](adr/ADR-008-site-audit-isolation.md). ADR-009 supressão de contato por HMAC com chave protegida: aceito, ver [adr/ADR-009-suppression-hmac.md](adr/ADR-009-suppression-hmac.md). ADR-010 diagnóstico em PDF (pdfkit, Postgres) e link público revogável: aceito, ver [adr/ADR-010-diagnostic-pdf-share.md](adr/ADR-010-diagnostic-pdf-share.md). ADR-011 policies RLS avaliadas uma vez por consulta (lista de workspaces do usuário em InitPlan, complementa o ADR-006): proposto, ver [adr/ADR-011-rls-per-statement.md](adr/ADR-011-rls-per-statement.md). ADR-012 tema e aparência por workspace: proposto, ver [adr/ADR-012-theme-workspace-appearance.md](adr/ADR-012-theme-workspace-appearance.md). ADR-013 guardrails de IA contra prompt injection (pré-requisito para ligar IA): proposto, ver [adr/ADR-013-ai-guardrails-prompt-injection.md](adr/ADR-013-ai-guardrails-prompt-injection.md). ADR-014 backup por exportação e restauração (JSON versionado com checksum, restauração em transação única no worker, opt-out sem hash): proposto, ver [adr/ADR-014-backup-export-restore.md](adr/ADR-014-backup-export-restore.md).
## Implantação
Ambientes local/staging/produção separados, segredos no gerenciador, migração revisada, backups e restauração testada, CI com lint/typecheck/test/build, deploy com aprovação e rollback compatível.
