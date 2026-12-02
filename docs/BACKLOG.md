# Backlog executável
| ID | Prioridade | Entrega | Dependência | Aceitação |
|---|---|---|---|---|
| E01 | P0 | monorepo/CI | — | build e testes verdes |
| E02 | P0 | Auth/workspace/RBAC | E01 | testes cross-tenant negativos |
| E03 | P0 | perfil comercial | E02 | serviços e regiões persistidos |
| E04 | P0 | OSM/CSV/jobs | E03 | erros parciais e dedup |
| E05 | P0 | auditoria isolada | E04 | SSRF bloqueado |
| E06 | P0 | revisão evidências | E05 | expiração e histórico |
| E07 | P0 | score/radar semanal | E06 | score reproduzível |
| E08 | P0 | pipeline | E04 | histórico e concorrência |
| E09 | P0 | supressão/mensagens/followups | E08 | opt-out bloqueia contato |
| E10 | P0 | PDF/share | E06 | versão e revogação |
| E11 | P0 | piloto | E07–E10 | métricas e decisão go/no-go |
| E12 | P1 | IA opcional | E11 | fallback e budget |
| E13 | P1 | white label/analytics | E10 | valores e origem corretos |
| E14 | P2 | billing | E02 | webhook duplicado seguro |
| E15 | P2 | propostas/agentes | E12 | aprovação humana |
| E16 | P1 | UI responsiva, tema claro/escuro e aparência | E02 | 375 px sem rolagem, axe nos dois temas, contraste AA bloqueado na API |
| E19 | P1 | Convites por e-mail, senha com verificação de e-mail e 2FA (TOTP) | E02, E16 | Convite de uso único com hash e RLS; aceite só com o mesmo e-mail confirmado; login por senha ou link; recuperação; TOTP obrigatório para OWNER/ADMIN no web e na API; e2e com Supabase falso; ADR-014 |
Definition of done: requisitos rastreados, testes, revisão, migração segura, documentação, acessibilidade e observabilidade; nenhum segredo ou dado real em fixtures.
