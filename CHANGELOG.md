# Changelog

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
