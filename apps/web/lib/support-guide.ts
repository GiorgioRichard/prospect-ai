import type { IconName } from "@/components/icons/icon";

/**
 * Passo a passo do menu Suporte: do zero ao primeiro cliente. Os nomes de botões e telas
 * citados aqui são os da interface (conferidos no e2e de suporte); ao renomear um botão,
 * atualize o guia junto.
 */
export interface GuideStep {
  readonly id: string;
  readonly title: string;
  readonly icon: IconName;
  /** O que fazer, em ordem. Nomes de botões entre aspas. */
  readonly actions: readonly string[];
  /** Por que importa ou cuidado a tomar. */
  readonly tip?: string;
  /** Caminho dentro do workspace (sem /w/:id) e rótulo do atalho. */
  readonly link?: { readonly path: string; readonly label: string };
}

export interface GuidePhase {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly steps: readonly GuideStep[];
}

export const SUPPORT_GUIDE: readonly GuidePhase[] = [
  {
    id: "preparar",
    title: "Preparar",
    summary: "Workspace, equipe e o que você vende.",
    steps: [
      {
        id: "entrar",
        title: "Entre e crie o workspace",
        icon: "workspace",
        actions: [
          "Na tela de entrada, informe seu e-mail e use \"Enviar link de acesso\". Abra o link que chega no e-mail.",
          "No primeiro acesso, dê um nome ao workspace (sua empresa ou agência) e use \"Criar workspace\".",
          "Cada workspace tem dados separados. Para atender outra empresa, crie outro em \"Novo workspace\" no cartão do topo do menu.",
        ],
      },
      {
        id: "equipe",
        title: "Convide a equipe",
        icon: "members",
        actions: [
          "Peça à pessoa que entre uma vez e copie o \"Seu ID de usuário\" no cartão \"Seu acesso\" da Visão geral.",
          "Em Configurações › Membros, cole o ID, escolha o papel e use \"Adicionar membro\".",
          "Proprietário e Administrador gerenciam membros, perfis, importações e aparência; Membro trabalha leads, mensagens e pipeline; Leitor só consulta.",
        ],
        link: { path: "/settings/members", label: "Abrir Membros" },
      },
      {
        id: "perfil",
        title: "Crie o perfil comercial",
        icon: "profiles",
        actions: [
          "Em Configurações › Perfis comerciais, use \"Criar perfil\" (Proprietário ou Administrador).",
          "Marque os serviços que você vende (por exemplo, site institucional), os nichos que atende e as cidades.",
          "A busca de empresas, a auditoria e o radar partem desse perfil. Você pode ter vários.",
        ],
        tip: "Comece com um nicho e poucas cidades: a lista fica menor e mais fácil de revisar.",
        link: { path: "/settings/profiles", label: "Abrir Perfis comerciais" },
      },
      {
        id: "templates",
        title: "Escreva seus templates de mensagem",
        icon: "messages",
        actions: [
          "Em Mensagens › Templates, crie um texto para WhatsApp e outro para e-mail com \"Criar template\".",
          "Personalize com os campos {{empresa}}, {{cidade}}, {{nicho}}, {{site}} e {{pontos_de_atencao}} (os problemas das evidências aprovadas).",
          "Em Configurações › Aparência você ajusta as cores do app e vê a prévia da mensagem em WhatsApp e em e-mail HTML.",
        ],
        tip: "Mensagens curtas, com um achado concreto e uma pergunta, costumam ter mais resposta.",
        link: { path: "/messages/templates", label: "Abrir Templates" },
      },
    ],
  },
  {
    id: "encontrar",
    title: "Encontrar empresas",
    summary: "Monte a lista de leads.",
    steps: [
      {
        id: "buscar",
        title: "Busque empresas",
        icon: "search",
        actions: [
          "Em Buscar empresas, escolha o perfil, defina o \"Máximo de empresas\" e use \"Buscar empresas\".",
          "A busca roda em segundo plano; acompanhe em \"Buscas, importações e auditorias recentes\".",
          "Os resultados viram leads com nome, cidade, site e telefone públicos (fonte OpenStreetMap).",
        ],
        tip: "Dados públicos não indicam interesse de compra: são só o ponto de partida.",
        link: { path: "/search", label: "Abrir Buscar empresas" },
      },
      {
        id: "importar",
        title: "Ou importe a sua lista",
        icon: "upload",
        actions: [
          "Em Leads, use \"Importar CSV\" (Proprietário ou Administrador) e siga o formato mostrado na tela; há um modelo para baixar.",
          "Linhas com problema aparecem no resultado da importação para você corrigir.",
        ],
        link: { path: "/leads/import", label: "Abrir importação" },
      },
      {
        id: "duplicatas",
        title: "Limpe duplicados",
        icon: "leads",
        actions: [
          "Em Leads › Possíveis duplicatas, junte os registros da mesma empresa ou descarte o alerta.",
          "Assim ninguém recebe duas abordagens.",
        ],
        link: { path: "/leads/duplicates", label: "Abrir duplicatas" },
      },
    ],
  },
  {
    id: "qualificar",
    title: "Qualificar",
    summary: "Descubra quem tem um problema que você resolve.",
    steps: [
      {
        id: "auditar",
        title: "Audite os sites",
        icon: "review",
        actions: [
          "Em Leads, use \"Auditar leads com site\" para auditar de uma vez (até 200 por rodada), ou \"Auditar site\" dentro de um lead.",
          "A auditoria verifica sinais como site fora do ar, HTTPS inválido, falta de preparo para celular e título ou descrição ausentes.",
        ],
        link: { path: "/leads", label: "Abrir Leads" },
      },
      {
        id: "revisar",
        title: "Revise as evidências",
        icon: "check",
        actions: [
          "Em Revisão de evidências, confira cada achado e use \"Aprovar\" ou \"Rejeitar\" (rejeitar pede uma nota).",
          "Só evidências aprovadas entram no diagnóstico. Isso evita afirmar algo errado ao cliente.",
        ],
        tip: "Revise pelo menos as evidências dos leads que você vai abordar nesta semana.",
        link: { path: "/evidences", label: "Abrir Revisão de evidências" },
      },
      {
        id: "radar",
        title: "Priorize com o Radar",
        icon: "radar",
        actions: [
          "No Radar, use \"Gerar radar desta semana\".",
          "Cada empresa vem com score, confiança, evidências e a ação sugerida. Comece pelas de score alto e confiança alta.",
          "Dê retorno nos itens do radar: isso melhora as próximas listas.",
        ],
        link: { path: "/radar", label: "Abrir Radar" },
      },
      {
        id: "tipo-trabalho",
        title: "Marque o tipo de trabalho",
        icon: "workSite",
        actions: [
          "No detalhe do lead, a seção Tipo de trabalho mostra a sugestão do sistema (pelo Radar ou pelos seus perfis comerciais). Use \"Aceitar sugestão\" se fizer sentido.",
          "Para trocar ou remover, abra \"Escolher manualmente\" ou \"Trocar ou remover\", marque os tipos (site, redes sociais, impresso, outro…) e use \"Salvar tipos de trabalho\".",
          "Na tela Leads, filtre por \"Tipo de trabalho\"; os ícones também aparecem no Pipeline e no Radar.",
        ],
        tip: "Sugestão não vale como escolha: o filtro só considera os tipos que alguém marcou. O histórico do lead mostra quem mudou e quando.",
        link: { path: "/leads", label: "Abrir Leads" },
      },
    ],
  },
  {
    id: "abordar",
    title: "Abordar",
    summary: "Mostre o problema e ofereça a solução.",
    steps: [
      {
        id: "diagnostico",
        title: "Gere o diagnóstico em PDF",
        icon: "report",
        actions: [
          "Abra o lead e, em \"Diagnóstico em PDF\", escolha as evidências e use \"Gerar nova versão do diagnóstico\".",
          "Use \"Criar link para enviar\", escolha a validade do link e copie. O cliente abre o relatório sem precisar de conta.",
        ],
        tip: "Cada versão é imutável. Para corrigir algo, gere outra versão.",
        link: { path: "/diagnostics", label: "Abrir Diagnósticos" },
      },
      {
        id: "mensagem",
        title: "Prepare e envie a mensagem",
        icon: "send",
        actions: [
          "No lead, em Contato, escolha o template e use \"Preparar mensagem\". O rascunho vai para Mensagens.",
          "Em Mensagens, use \"Copiar texto\" ou \"Abrir no WhatsApp\" / \"Abrir no E-mail\" e envie você mesmo, pelo seu número ou e-mail.",
          "Depois de enviar, volte e use \"Confirmar envio\". O envio entra no histórico e, se o lead estava em Novo, ele passa para Contatado.",
        ],
        tip: "O Prospect AI nunca dispara mensagens sozinho: todo envio é manual e registrado por você.",
        link: { path: "/messages", label: "Abrir Mensagens" },
      },
      {
        id: "followup",
        title: "Agende o retorno",
        icon: "calendar",
        actions: [
          "No lead, em \"Agendar follow-up\", escolha a data, deixe uma nota e use \"Agendar\".",
          "Os retornos aparecem em Próximos retornos, na Visão geral, e em Mensagens. Marque \"Concluir\" quando fizer.",
          "Se o lead responder, virar cliente ou pedir para não ser contatado, os retornos pendentes são cancelados sozinhos.",
        ],
      },
    ],
  },
  {
    id: "fechar",
    title: "Acompanhar e fechar",
    summary: "Leve a conversa até o contrato.",
    steps: [
      {
        id: "pipeline",
        title: "Mova o lead no Pipeline",
        icon: "pipeline",
        actions: [
          "Em Pipeline, use \"Mover para…\" no cartão: Respondeu, Interessado, Prévia enviada, Em negociação e Cliente.",
          "Perdido pede o motivo (sem resposta, sem orçamento, escolheu concorrente…). Isso mostra onde ajustar a abordagem.",
          "Cada mudança fica no histórico do lead, com autor e data.",
        ],
        link: { path: "/pipeline", label: "Abrir Pipeline" },
      },
      {
        id: "optout",
        title: "Respeite quem não quer contato",
        icon: "suppression",
        actions: [
          "Se alguém pedir para não ser contatado, use \"Registrar opt-out\" no lead.",
          "Para bloquear um e-mail ou telefone de antemão, use Configurações › Supressão.",
          "Para contatos suprimidos o sistema não deixa preparar nem confirmar mensagens.",
        ],
        link: { path: "/settings/suppression", label: "Abrir Supressão" },
      },
      {
        id: "medir",
        title: "Acompanhe os resultados",
        icon: "gauge",
        actions: [
          "A Visão geral mostra leads, em contato, respostas, clientes e o funil por etapa.",
          "No Piloto você define metas, registra custos e vê precisão, taxa de resposta e custo por oportunidade.",
          "Repita o ciclo toda semana: buscar, auditar, revisar, priorizar, abordar e acompanhar.",
        ],
        link: { path: "/pilot", label: "Abrir Piloto" },
      },
    ],
  },
];

export const SUPPORT_FAQ: ReadonlyArray<{ readonly q: string; readonly a: string }> = [
  {
    q: "O sistema envia mensagens por mim?",
    a: "Não. Ele prepara o texto; você envia pelo seu WhatsApp ou e-mail e confirma o envio. Nada é disparado automaticamente.",
  },
  {
    q: "De onde vêm os dados das empresas?",
    a: "Da busca no OpenStreetMap (dados públicos, licença ODbL), das suas importações em CSV e dos cadastros manuais. A auditoria só olha o que está publicado no site.",
  },
  {
    q: "Por que uma evidência precisa de revisão?",
    a: "Verificações automáticas podem errar. Só o que você aprova entra no diagnóstico enviado ao cliente.",
  },
  {
    q: "Quem do time pode fazer o quê?",
    a: "Proprietário e Administrador gerenciam membros, perfis, importações e aparência. Membro trabalha leads, mensagens e pipeline. Leitor só consulta.",
  },
  {
    q: "O que fazer se alguém pedir para não ser contatado?",
    a: "Registre o opt-out no lead na hora. O contato fica suprimido e os retornos pendentes são cancelados.",
  },
];

/** Total de passos (usado no cabeçalho). */
export const SUPPORT_STEP_COUNT = SUPPORT_GUIDE.reduce((n, p) => n + p.steps.length, 0);
