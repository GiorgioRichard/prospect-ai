# Modelagem de dados
O schema inicial em `../packages/db/prisma/schema.prisma` cobre o núcleo P0. Toda entidade de negócio tem organizationId; relações entre entidades devem usar chaves compostas tenant/id. Membership vincula usuário autenticado a organização. Dados externos têm proveniência e política de retenção. Não persistir campos proibidos por provedor.
## Entidades futuras
Contratos, eventos financeiros, assinaturas, planos, quotas, aceites de termos, versões de templates, feedback de radar, conflitos de evidência, auditorias e consumo de IA. Introduzir por migração quando o épico correspondente iniciar.
## RLS
Aplicar políticas SELECT/INSERT/UPDATE/DELETE por membership e papel; usar WITH CHECK. Credenciais Prisma/worker privilegiadas podem ignorar RLS: exigir autorização explícita e filtros tenant em todos os acessos, além de testes negativos. Não expor service role ao navegador. Usar constraints compostas, índices tenant/status/data e exclusão/retention por política. Storage privado com autorização por objeto.
## Evidências (E06)
`Evidence` guarda a observação, que é imutável (trigger `app.evidence_guard_update`): só estado, revisor e data de revisão mudam; `leadId` muda apenas ao juntar duplicatas. `EvidenceReview` é o histórico só de acréscimo (app_user tem SELECT/INSERT; some por cascata com a evidência). `app.expire_evidences()` é SECURITY DEFINER e atravessa todos os workspaces: só muda o estado de evidências vencidas para EXPIRED e grava o registro TTL, devolvendo apenas a contagem; é chamada pelo worker sem contexto de usuário.
## Radar (E07)
RadarRun é única por perfil e semana; app_user só altera os contadores (profileSnapshot, candidates, itemCount, completedAt). RadarItem é o snapshot imutável (SELECT/INSERT). RadarFeedback é um por pessoa, sempre em nome de quem está logado. app.enqueue_weekly_radars(date) é SECURITY DEFINER: cria job e execução da semana para perfis sem radar, em nome de updatedBy se ainda tiver papel de escrita; workspaces com job ativo ficam para a próxima varredura. Juntar duplicatas remove o lead duplicado e, por cascata, seus itens de radar antigos.
## Pipeline (E08)
Lead.stage limitado às etapas do pipeline; Lead.version é a base da concorrência otimista (UPDATE condicionado à versão esperada, incremento na mesma transação do evento). LeadEvent é só de acréscimo: app_user tem SELECT/INSERT, tipos STAGE_CHANGED, NOTE e LEAD_MERGED, e eventos inseridos pela aplicação sempre têm actorId = usuário logado; a junção de duplicatas (SECURITY DEFINER) continua movendo eventos para o lead mantido.
## Migração
Gerar SQL em ambiente descartável, revisar constraints e políticas, testar dois tenants e rollback/restauração. Schema é proposta não validada pelo CLI.
