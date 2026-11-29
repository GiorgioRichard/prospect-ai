# ADR-010 — Diagnóstico em PDF e link público revogável

Status: aceito para o piloto (aprovado pelo responsável em 2026-11-28, no plano do E10).

## Contexto
SRS RF11/RF12 e EVIDENCE.md: o diagnóstico usa só evidências HUMAN_VERIFIED vigentes, com fonte e data; versões são imutáveis e correções geram nova versão; o link padrão vale 30 dias, é revogável, não é indexado e não expõe URL permanente de storage. SECURITY.md: XSS em relatórios, tokens aleatórios com hash e revogação no servidor; API.md: o token não aparece em logs. PRD: publicação automática de diagnósticos está fora do escopo.

## Decisão
1. **Geração**: job `DIAGNOSTIC` no worker (fila do ADR-007) monta o PDF com `pdfkit` (MIT, sem navegador e sem HTML), a partir de um snapshot do conteúdo. Como não há HTML, não há superfície de XSS no relatório; textos vindos de terceiros (título de site, URLs) entram como texto puro e com limite de tamanho.
2. **Armazenamento**: o PDF fica em `DiagnosticVersion.pdf` (bytea) no Postgres, com SHA-256; nada de storage público nem URL assinada permanente. Versões são só de acréscimo (sem UPDATE/DELETE para app_user); a geração preenche o PDF uma única vez.
3. **Compartilhamento**: criado por uma pessoa (nunca automático). Token de 32 bytes aleatórios (base64url) devolvido **uma vez**; no banco fica só `sha256(token)`. Validade padrão 30 dias, máximo 90; revogação grava `revokedAt` e vale na hora. Lead com opt-out (ADR-009) não recebe link.
4. **Acesso público**: o web atende `/r/<token>` e chama `GET /public/reports/:token` na API, que resolve o hash por uma função SECURITY DEFINER (`app.resolve_report_share`) — sem contexto de usuário, ela só devolve o PDF de um link válido, não expirado e não revogado, e conta o acesso. Respostas com `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer` e `Content-Disposition: inline`. Link inválido, expirado ou revogado dá a mesma resposta 404 neutra. A API não registra o caminho das requisições.

## Consequências
- PDFs no Postgres aumentam o banco (alguns KB a centenas de KB por versão); revisar antes de produção (Supabase Storage privado com acesso só pelo servidor é a alternativa).
- O token no caminho pode aparecer em logs de proxy/CDN de terceiros: mitigado por expiração, revogação e `no-referrer`; configurar o proxy de produção para não registrar `/r/*` é pré-requisito de produção.
- Sem logo/white label (E13) e sem capturas de tela (dependem do navegador isolado do E05b).
