# ADR-008 — Isolamento da auditoria de sites

Status: aceito para o piloto (aprovado pelo responsável em 2026-11-28, no plano do E05); isolamento de rede é pré-requisito de produção.

## Contexto
A auditoria (E05) faz requisições a URLs vindas de terceiros (OSM, CSV, cadastro manual). SECURITY.md exige rede isolada, só HTTP(S), validação de IP público a cada redirect e conexão, bloqueio de loopback/privados/link-local/metadados em IPv4 e IPv6, limites de bytes/tempo/redirects e proteção contra DNS rebinding e downloads.

## Decisão
1. **Camada de aplicação (já no E05)** — `packages/providers/src/net/safe-fetch.ts`:
   - só `http:`/`https:` nas portas padrão; URLs com usuário/senha rejeitadas;
   - resolução DNS própria: **todos** os IPs do nome precisam ser públicos; a conexão usa o IP validado (fixado via `lookup`), o que impede DNS rebinding entre validação e conexão;
   - redirects manuais (máx. 5), cada salto revalidado;
   - bloqueio (via `net.BlockList`) de faixas não públicas IPv4/IPv6, incluindo metadados de nuvem (169.254.0.0/16), CGNAT, IPv4 mapeado em IPv6, NAT64, 6to4 e Teredo;
   - limites: 15 s, 2 MB descomprimidos, só `text/html` e `text/plain` (sem downloads).
2. **Processo separado**: a auditoria roda no worker, nunca na API ou no web.
3. **Camada de rede (pré-requisito de produção)**: o worker de auditoria roda em container/VM próprio, com egress restrito a 80/443 para a internet pública, sem rota para a rede interna, metadados da nuvem ou banco além da conexão necessária. Navegador (Playwright/Lighthouse, E05b) só nesse ambiente.

## Consequências
- No piloto local a proteção depende da aplicação; o teste de SSRF cobre as faixas e casos de borda.
- Antes de produção, validar o egress do worker de auditoria com teste de penetração (gate de segurança).
