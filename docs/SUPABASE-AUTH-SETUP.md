# Configuração do Supabase Auth (E19, ADR-014)

O código do E19 não altera o projeto Supabase. Os itens abaixo precisam ser ligados **pelo responsável** no painel (Authentication) de cada ambiente antes de publicar. Valores entre `<>` dependem do ambiente.

## 1. Provedor de e-mail
- **Authentication › Sign In / Providers › Email**: habilitado.
- **Confirm email: LIGADO** (obrigatório). Sem isso o Supabase marca o e-mail como confirmado no cadastro e a verificação do aceite de convite perde o efeito.
- **Secure email change: ligado** (confirmação nos dois endereços).
- **Secure password change: ligado** (pede reautenticação se o login for antigo).
- **Allow new users to sign up: ligado** (o cadastro pelo convite e o link mágico criam o usuário).

## 2. Política de senha
- **Minimum password length: 12** (igual à política do app).
- **Password requirements**: pode ficar sem exigência de composição (NIST); o app já recusa senhas comuns e com o e-mail.
- **Leaked password protection (HaveIBeenPwned): LIGADO** — disponível no plano Pro. A tela já trata o erro `weak_password` com motivo `pwned`.

## 3. MFA
- **Authentication › Multi-Factor › TOTP (App Authenticator): Enabled** (padrão do Supabase). Telefone/WebAuthn não são usados.
- Máximo de fatores por usuário: manter o padrão (10).

## 4. URLs
- **Site URL**: `<APP_URL>` (ex.: `https://app.<domínio>`).
- **Redirect URLs** (lista de permitidos): `<APP_URL>/auth/confirm` e `<APP_URL>/auth/callback`. Nada de curinga em domínio de terceiros.

## 5. Templates de e-mail (Authentication › Emails)
Todos apontam para `/auth/confirm` com `token_hash` (funciona mesmo se o link for aberto em outro navegador; uso único). Texto em pt-BR, sem rastreadores.

| Template | Link |
|---|---|
| Confirm signup | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup` |
| Magic Link | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=magiclink` |
| Reset Password | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` |
| Change Email Address | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change` |

O template "Invite user" não é usado (o convite é do próprio app e o link é enviado por quem convida).

## 6. Rate limits e SMTP
- **Authentication › Rate Limits**: manter os padrões ou mais restritivos (e-mails por hora, verificações de OTP/MFA, tentativas de login por IP).
- **SMTP próprio** em produção (o SMTP embutido do Supabase tem limite baixo e é só para testes), com SPF/DKIM/DMARC do domínio remetente.

## 7. Variáveis de ambiente (já documentadas em `.env.example`)
- Web: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `APP_URL`.
- API: **nova** `SUPABASE_PUBLISHABLE_KEY` (mesma chave pública do web; usada só para consultar `/auth/v1/user` no aceite de convite), além de `SUPABASE_JWT_ISSUER` e `SUPABASE_JWKS_URL`.
- Nenhuma chave `service_role` é necessária.

## 8. Recuperação de acesso ao 2FA (procedimento)
1. A pessoa pede ajuda por um canal já conhecido (não por um e-mail novo).
2. O responsável confirma a identidade (ex.: chamada de vídeo ou confirmação de outro Proprietário do workspace) e registra data, quem pediu e quem confirmou.
3. No painel: **Authentication › Users › (usuário) › MFA factors › Delete** no fator perdido.
4. No próximo acesso a pessoa entra com senha ou link e, se for Proprietário/Admin, é levada a cadastrar um app novo.
5. Recomendar um segundo app autenticador como reserva.

## 9. Ordem sugerida de publicação
1. Ligar itens 1–5 no projeto.
2. Definir `SUPABASE_PUBLISHABLE_KEY` na API e publicar a migração `20261201190000_invitations`.
3. Publicar API e web juntos. Proprietários/Admins atuais serão levados a ativar o 2FA no primeiro acesso: avise antes.
