# ADR-011 — Policies RLS avaliadas uma vez por consulta (complementa o ADR-006)

Status: proposto, aguardando aprovação do responsável (PR do E11c). Não muda a decisão do ADR-006 (role `app_user` sem bypass, `app.user_id` por transação, falha fechada); muda só a forma de escrever as policies.

## Contexto
O teste de carga do E11b com 5.000 leads num workspace ficou acima da meta do SRS (p95 de listagem < 500 ms): `GET /leads?limit=25` p97,5 635–880 ms, resumo da revisão ~900 ms, métricas do piloto ~2,2 s, pipeline ~420 ms.

`EXPLAIN ANALYZE` no banco de teste (5.000 leads, como `app_user` com `app.user_id` definido) mostrou a causa principal:

```
Limit (actual time=199.429..199.432 rows=26)
  -> Sort  Sort Key: "createdAt" DESC, id DESC
     -> Seq Scan on "Lead" (actual time=2.173..197.021 rows=5000)
          Filter: (("organizationId" = '…'::uuid) AND app.is_member("organizationId"))
```

As policies chamavam `app.is_member(org)` / `app.has_role(org, roles)` em cada linha. São funções `SECURITY DEFINER` (necessárias para ler `Membership` sem recursão de policies), e o PostgreSQL não embute funções `SECURITY DEFINER` na consulta: cada linha paga uma chamada de função com subconsulta (~40 µs). Com 5.000 linhas são ~200 ms só de policy, mesmo para devolver 25 itens, e o filtro da policy também impede o uso de índice para a ordenação.

## Decisão
1. Duas funções novas, `STABLE SECURITY DEFINER SET search_path = ''`, executáveis só por `app_user`:
   - `app.member_org_ids()`: workspaces de que o usuário corrente (`app.current_user_id()`) é membro.
   - `app.role_org_ids(roles)`: workspaces em que ele tem um dos papéis informados.
   Sem `app.user_id` as duas devolvem lista vazia (falha fechada, como antes).
2. Todas as 78 policies passam de `app.is_member("organizationId")` para `"organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])`, e de `app.has_role("organizationId", '{…}')` para `"organizationId" = ANY ((SELECT app.role_org_ids('{…}'))::uuid[])`. O subselect escalar vira um InitPlan: o PostgreSQL o calcula uma vez por consulta, e a comparação com a lista vira condição de índice. `app.current_user_id()` nas policies também vai para um subselect. A regra de cada policy (comando, papéis, colunas de autoria) não muda; a migração foi gerada de `pg_policies` com substituição mecânica e conferida linha a linha.
3. `app.is_member` e `app.has_role` continuam existindo (usadas por funções SECURITY DEFINER como `merge_leads`).
4. Índice `Lead (organizationId, createdAt DESC, id DESC)` para a listagem padrão de leads.
5. As métricas do piloto passam a ser agregadas no banco (uma consulta com resumo por lead e uma de contagem das revisões), em vez de carregar todos os eventos, evidências e diagnósticos dos leads do piloto. O cálculo continua no domínio (`computePilotMetricsFromSummary`); `computePilotMetrics` sobre os dados brutos virou adaptador desse cálculo, então os testes antigos continuam valendo. Os contratos da API não mudam.

## Por que é seguro
- A consulta ainda roda como `app_user` sem bypass, e a lista é calculada da mesma tabela, com o mesmo usuário e os mesmos papéis. `STABLE` + mesma consulta = mesma visão do banco que a chamada por linha já tinha (funções STABLE veem o snapshot da consulta), então não surge janela nova entre checar e ler.
- Uma escrita que muda a associação (ex.: remover um membro) vale a partir da próxima consulta, como antes.
- Coluna nula continua sem passar (`NULL = ANY (…)` não é verdadeiro), e lista vazia não libera nada.
- Todos os testes de RLS com dois workspaces (`packages/db`, API) continuam passando sem alteração. Um teste novo falha se alguma policy voltar a chamar `app.is_member`/`app.has_role` por linha.

## Alternativas descartadas
- **Embutir `EXISTS (SELECT … FROM "Membership")` direto na policy**: recursão de policies sobre `Membership` (o motivo das funções do ADR-006).
- **Funções `SECURITY INVOKER` embutíveis**: exigiriam `app_user` ler `Membership` sem RLS ou com policy própria, abrindo mais superfície.
- **Contadores materializados para resumo e piloto**: precisariam de triggers ou jobs e de cuidado com consistência; com as policies corrigidas e a agregação no banco, as rotas já ficam abaixo da meta com 5.000 leads. Fica para quando houver dezenas de milhares de leads por workspace.

## Consequências
- Usuários com muitos workspaces carregam uma lista maior por consulta (desprezível para dezenas; revisar se um usuário puder ter milhares).
- Novas policies devem seguir o mesmo formato (ver o teste de regressão em `packages/db/src/rls.test.ts`).
- Medições antes e depois: docs/TESTING.md, seção "Desempenho com muitos leads (E11c)".
