# ADR-014 — Backup das buscas comerciais por exportação e restauração

Status: proposto, aguardando ratificação do responsável (PR do E17). Escopo decidido pelo responsável no plano aprovado em 01/12/2026.

## Contexto
O responsável quer guardar e levar entre workspaces o trabalho comercial: perfis, histórico de buscas e importações, leads com etapa, notas e histórico de etapas. Quatro restrições do código definem a forma:
- Tenant isolation por RLS (ADR-006/ADR-011) e `app_user` sem bypass: toda gravação passa pelas policies, em nome de quem está logado. A policy de `LeadEvent` exige `actorId` = usuário corrente.
- Supressão guarda só HMAC do contato (ADR-009): o hash não pode sair do sistema.
- A fila é a tabela `Job` (ADR-007), com um job ativo por workspace e idempotência por `(organizationId, type, idempotencyKey)`.
- A deduplicação de leads já tem regras (DATA-SOURCES.md) usadas na busca OSM e na importação CSV.

## Decisão
1. **Arquivo JSON versionado**, com `format: "prospect-ai.backup"`, `schemaVersion: 1`, `exportedAt`, nome do workspace, `counts` e `checksum`. O checksum é o SHA-256 do bloco `data` em JSON canônico (chaves ordenadas). O schema Zod (`packages/contracts/src/backup.ts`) é estrito (campo desconhecido = arquivo inválido) e valida limites, contagens e IDs únicos. A própria exportação passa pela mesma validação antes de ser entregue.
2. **Conteúdo.** Entram perfis comerciais (serviços, nichos e códigos IBGE); os jobs `OSM_SEARCH` e `CSV_IMPORT` concluídos (parâmetros, resultado, erros e datas; as linhas do CSV e o relatório de rejeitadas ficam de fora); os leads, com campos, etapa e fontes (provedor, ID externo, licença e atributos); e os eventos `NOTE` e `STAGE_CHANGED`. **Não entram:** segredos, tokens e links de compartilhamento, PDFs e diagnósticos, evidências, mensagens, templates nem hashes de supressão.
3. **Opt-out sem hash.** Cada lead leva só os canais com opt-out (`optOut: ["EMAIL", "PHONE"]`), calculados na exportação. A restauração recria a supressão com a chave HMAC do ambiente de destino, **em qualquer modo de conflito**, e cancela follow-ups pendentes desses leads. Sem isso, restaurar devolveria ao funil quem pediu para não ser contatado.
4. **Dois passos.** `POST /backup/preview` valida o arquivo (Zod, checksum, cidades IBGE) e calcula a mesma deduplicação do worker sem gravar nada. `POST /backup/restore` exige `confirm=true`, `conflictMode` e `Idempotency-Key`, e enfileira um job `BACKUP_RESTORE`. O conteúdo validado vai para `Job.input`, como na importação CSV, e nunca é devolvido pela API.
5. **Transação única no worker.** O job grava tudo numa única transação em nome de quem pediu, com timeout de 5 minutos e heartbeat do lock enquanto roda. Ou entra tudo, ou nada. Se quem pediu deixou de ser OWNER/ADMIN, o job falha fechado. O cancelamento só vale antes do início.
6. **Deduplicação igual à da importação**, por uma função pura no domínio (`LeadDedupIndex`), usada na prévia e no worker:
   - mesma fonte e ID externo; depois CNPJ, domínio na mesma cidade ou telefone: o lead é considerado o mesmo;
   - mesmo nome e cidade sem outro vínculo: o lead é criado e fica como candidata a duplicata para revisão humana;
   - repetições dentro do próprio arquivo também são deduplicadas.
7. **Nada é sobrescrito sem escolha explícita.** Há três modos de conflito:
   - **KEEP** (padrão): só entra o que é novo;
   - **FILL**: completa só campos vazios e acrescenta notas e histórico ausentes; perfis recebem a união de serviços, nichos e cidades;
   - **REPLACE**: troca campos e etapa pelo valor do arquivo, com versão incrementada e evento `STAGE_CHANGED` com a nota "Restaurado do backup"; valores vazios do arquivo nunca apagam dados.
8. **Autoria.** Por exigência do RLS, o autor de todo registro é quem restaurou. Notas e etapas mantêm a data original e guardam `restored: { originalActorId, jobId }` no payload. Cada lead criado ou atualizado ganha um evento novo `BACKUP_RESTORED` (origem, data da exportação e job).
9. **Histórico de buscas** volta como jobs já concluídos, com a data original e `idempotencyKey = restore-<id original>`. Por isso, restaurar o mesmo arquivo de novo não duplica nada.
10. **Limites:** arquivo de até 10 MB, 100 perfis, 2.000 jobs (na exportação, os mais recentes), 5.000 leads, 20 fontes e 500 eventos por lead e 50.000 eventos no total. Exportar um workspace acima disso é recusado com 409. A migração só amplia as listas fechadas `Job_type_valid` e `LeadEvent_type_valid`.

## Alternativas descartadas
- **Gravar na própria requisição da API**: 5.000 leads segurariam uma conexão HTTP e uma transação longa no processo da API. O worker já tem lock, retomada e acompanhamento na tela de jobs.
- **Lotes em várias transações** (como a importação CSV): uma falha no meio deixaria uma restauração parcial, difícil de entender e de desfazer.
- **Assinar o arquivo com HMAC do servidor**: impediria restaurar em outro ambiente e exigiria gerenciar e rotacionar mais uma chave. O checksum detecta corrupção e edição acidental. A proteção contra edição maliciosa vem da validação estrita, do RBAC e do RLS, já que quem restaura só grava no próprio workspace, com as mesmas regras de entrada.
- **Exportar os hashes de supressão**: violaria o ADR-009 e não serviria em ambiente com outra chave.
- **Tabela nova de histórico de buscas restauradas**: duplicaria `Job` e a tela de jobs.

## Consequências
- O arquivo contém contatos comerciais (e-mail e telefone de empresas). A tela orienta a guardá-lo em local seguro, e a exportação é restrita a OWNER/ADMIN.
- `Job.input` guarda o conteúdo do backup restaurado, como já acontece com as linhas do CSV. A limpeza desse campo depois da conclusão fica para a política de retenção.
- Notas restauradas aparecem como "Nota restaurada do backup". O autor original só é identificável pelo ID no payload, que a interface não exibe.
- Formato novo exige `schemaVersion` novo e leitura compatível do anterior. Hoje só a versão 1 é aceita.
