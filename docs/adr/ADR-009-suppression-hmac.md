# ADR-009 — Supressão de contato por HMAC

Status: aceito para o piloto (aprovado pelo responsável em 2026-11-28, no plano do E09).

## Contexto
SECURITY.md exige "supressão por HMAC de contato normalizado com chave protegida, respeitar opt-out em todas as fontes e canais". SRS RF10: o opt-out deve impedir novas sugestões e a preparação de contato. O mesmo contato pode chegar de novo por OSM, CSV ou cadastro manual, com formatação diferente. Guardar a lista de contatos em claro aumentaria o dano em caso de vazamento e contraria a minimização da LGPD.

## Decisão
1. **Identificadores**: e-mail (normalizado em minúsculas, como em `normalizeEmail`) e telefone (E.164, como em `normalizeBrazilianPhone`; vale para ligação e WhatsApp). Canais gravados: `EMAIL` e `PHONE`.
2. **Hash**: `HMAC-SHA256(chave, "<canal>:<identificador normalizado>")` em hexadecimal. Sem a chave, o hash não pode ser recalculado a partir de listas de e-mails/telefones (diferente de um SHA-256 simples).
3. **Chave**: `SUPPRESSION_HMAC_KEY` (mínimo 32 bytes aleatórios), só no ambiente da API e do worker; nunca em código, logs, respostas ou no navegador. Sem a chave configurada, API e worker não sobem.
4. **Escopo por workspace**: a tabela `Suppression` tem RLS por organização. Um opt-out registrado no lead suprime todos os contatos conhecidos dele (e-mail e telefone); contatos avulsos podem ser cadastrados antes de existirem como lead.
5. **Uso**: a verificação é feita na leitura (hash dos contatos atuais do lead comparado com a tabela), então vale para qualquer fonte, inclusive leads criados depois do opt-out. Bloqueia rascunho e confirmação de mensagem, entrada em radares novos e follow-ups pendentes (cancelados).
6. **Sem remoção** no piloto, para não reativar contato por engano.

## Consequências
- Perder a chave torna as supressões antigas inúteis (não batem mais): backup da chave em cofre é pré-requisito de produção.
- Rotação: exige recalcular os hashes a partir dos leads ainda existentes e manter a chave antiga até a migração; contatos avulsos sem lead não podem ser migrados. Planejada para antes de produção, fora do E09.
- A interface não mostra o contato suprimido (só canal, motivo, autor e data); para saber se um contato está suprimido, a pessoa informa o contato e o sistema compara.
