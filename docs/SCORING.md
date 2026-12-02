# Score e Radar
Pontuação por serviço, não probabilidade de compra. Versão inicial proposta: necessidade técnica 30, aderência ao serviço 25, sinais comerciais observáveis 20, capacidade comercial estimada com evidência 15, qualidade/atualidade 10. Cada fator normalizado 0–1; soma ponderada arredondada. Dados desconhecidos não pontuam e reduzem cobertura; nunca inventar orçamento. Confiança separada: cobertura ponderada de evidências válidas, com qualidade calibrada no piloto. Classes A >=80, B >=60, C abaixo; confiança baixa exige revisão antes de priorizar. Exibir fatores, evidências e versão. Excluir contatos suprimidos. Desempate por confiança, atualidade e ID. Recalcular após revisão/expiração; manter snapshots.
Exemplo: fatores 1, .8, .5, 0, .8 => 68 pontos. Interesse real só após interação registrada. Feedback relevante/não relevante não altera pesos automaticamente; calibrar com conjunto revisado e versionar mudanças.
## Versão implementada: score-v1-proposed (E07)
Ainda não calibrada; mudanças de pesos ou mapeamentos geram nova versão. Só entram evidências HUMAN_VERIFIED dentro da validade.

| Fator (peso) | Cálculo v1 | Desconhecido quando |
|---|---|---|
| Necessidade técnica (30) | fração de leituras "ponto de atenção" entre os sinais relevantes do serviço (observação mais recente de cada sinal) | serviço sem sinais mapeados ou sem evidência válida |
| Aderência (25) | nicho e cidade no perfil = 1; só um = 0,5; nenhum = 0 | nicho do lead desconhecido |
| Sinais comerciais (20) | canais públicos de contato presentes (site, telefone, e-mail) ÷ 3 | nenhum canal (campo vazio não prova ausência) |
| Capacidade comercial (15) | sempre desconhecida na v1 (sem fonte com evidência; nunca inventar orçamento) | sempre |
| Qualidade/atualidade (10) | sinais relevantes com evidência válida ÷ sinais relevantes | serviço sem sinais mapeados |

Catálogo services-v2 (E18): PRINT (impresso) e OTHER (outro) entram no catálogo e podem ser escolhidos no perfil; como BRANDING, ainda não têm sinais auditáveis, então necessidade técnica e qualidade ficam desconhecidas e a confiança tende a baixa. Pesos e mapeamentos dos serviços existentes não mudaram, por isso a versão do score continua score-v1-proposed. O melhor serviço do radar também serve de sugestão de tipo de trabalho do lead (docs/API.md).

Sinais por serviço: WEBSITE = acessível, HTTPS, HTTP→HTTPS, viewport, título; LANDING_PAGE = acessível, HTTPS, viewport, título, meta description; SEO = título, meta description, canonical, noindex, robots.txt. Demais serviços ainda sem sinais auditáveis. Sem capacidade comercial, o máximo é 85.

Confiança = cobertura de pesos conhecidos: alta >= 75%, média >= 50%, baixa abaixo (ação sugerida: revisar antes de priorizar). Radar: execução semanal por perfil (segunda-feira, horário de São Paulo; agendada às 6h e sob demanda, idempotente por semana), leads do nicho e das cidades do perfil, melhor serviço por lead, desempate por pontos, cobertura, atualidade da evidência e ID, até 200 itens em snapshot imutável com fatores, evidências e versão. Intenção fica "sem interação registrada" até o CRM.
