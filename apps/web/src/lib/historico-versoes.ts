/**
 * Histórico de versões: o que cada publicação trouxe, em linguagem de usuário.
 *
 * Como manter:
 * - Cada entrega acrescenta notas no bloco `versao: "a-publicar"` do topo
 *   (crie o bloco se não houver). Texto para quem usa a tela, não para quem
 *   programa — e sem nome de cliente, ERP ou marca: a imagem é a mesma para
 *   todos os clientes.
 * - O publish.ps1 troca `versao: "a-publicar"` pela tag da imagem
 *   (`yyyy.MM.dd-HHmm`) antes do build e faz o commit das notas. Não edite a
 *   linha do marcador à mão: o script procura exatamente esse texto.
 * - Mais recente primeiro.
 */

export type TipoNota = "novidade" | "melhoria" | "correcao";

export interface NotaVersao {
  tipo: TipoNota;
  /** Área do sistema, como aparece no menu (Orçamentos, Dashboard...). */
  modulo: string;
  texto: string;
}

export interface VersaoPublicada {
  versao: string;
  notas: NotaVersao[];
}

export const VERSAO_A_PUBLICAR = "a-publicar";

export const HISTORICO_VERSOES: VersaoPublicada[] = [
  {
    versao: "2026.12.18-0009",
    notas: [
      {
        tipo: "correcao",
        modulo: "Administração",
        texto:
          "Documentos Fiscais e Entregas e Fretes passam a aparecer no menu de Administração (grupo Integrações e IA) para quem já tem a tela Integração, já liberadas para o perfil de Administradores.",
      },
    ],
  },
  {
    versao: "2026.12.17-2342",
    notas: [
      {
        tipo: "melhoria",
        modulo: "E-mail",
        texto:
          "Acompanhamento de metas: cada perfil (vendedor, supervisor, gerente e diretoria) escolhe se recebe e quais partes do e-mail. A diretoria passa a poder receber, com a empresa inteira. Vendedor inativo ou desligado não aparece nas tabelas por vendedor (a venda dele segue no total).",
      },
    ],
  },
  {
    versao: "2026.12.17-2308",
    notas: [
      {
        tipo: "melhoria",
        modulo: "E-mail",
        texto:
          "Resumo por e-mail: supervisor, gerente e diretoria passam a ter cada um a sua periodicidade, dia e itens. Começam com a configuração que a equipe tinha.",
      },
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "Novo filtro Emitidas pela empresa: as NF-e de saída e as de entrada emitidas pela empresa (devolução de venda etc.) aparecem na Central, com DANFE, XML, impressão e download em lote, e o detalhe da nota. A entrada depende do ERP mandar o XML.",
      },
    ],
  },
  {
    versao: "2026.12.17-2119",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Entregas",
        texto:
          "O canhoto aparece direto na régua de entrega do orçamento, da Nota de Saída e do CT-e, sem abrir os detalhes. No CT-e, um link por nota transportada.",
      },
      {
        tipo: "novidade",
        modulo: "Entregas",
        texto:
          "A plataforma pode ler a caixa de e-mail que recebe as faturas das transportadoras e anexar sozinha a foto do canhoto de cada nota listada na fatura. Liga-se no botão Parâmetros da tela Entregas.",
      },
      {
        tipo: "novidade",
        modulo: "Entregas",
        texto:
          "Quando a transportadora informa o comprovante de entrega pelo SSW, a foto do canhoto é baixada sozinha e fica guardada na nota, mesmo depois que o link da transportadora expira.",
      },
      {
        tipo: "melhoria",
        modulo: "Notas de Saída",
        texto:
          "A entrega da nota com transportadora passou a mostrar a mesma régua do orçamento (Faturado, Em trânsito, Saiu para entrega, Entregue), com Ver detalhes para o andamento.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "No CT-e, a régua da entrega das notas que ele transporta, igual à do orçamento. Com várias notas, mostra a mais atrasada.",
      },
      {
        tipo: "melhoria",
        modulo: "Todas as telas",
        texto:
          "Toda tela mostra o nome na barra do topo, com o módulo e o grupo do menu logo abaixo. Antes, só algumas mostravam.",
      },
    ],
  },
  {
    versao: "2026.12.17-1746",
    notas: [
      {
        tipo: "novidade",
        modulo: "Acessos",
        texto:
          "O sistema desconecta sozinho depois de um tempo do login: 12 horas no computador. No celular não há limite. Os dois tempos são definidos por empresa no botão Parâmetros da tela de Acessos; 0 não desconecta.",
      },
      {
        tipo: "melhoria",
        modulo: "Administração",
        texto:
          "O menu ficou organizado em quatro grupos: Empresa e acessos, Comunicação, Integrações e IA, e Sistema. Com o menu aberto, cada grupo abre e fecha.",
      },
      {
        tipo: "melhoria",
        modulo: "E-mail",
        texto:
          "O Resumo por e-mail entrou na tela de E-mail, que agora tem duas abas: Configuração e Envios automáticos (resumo, aniversário, metas, documentos recebidos e fretes). O endereço antigo abre direto na aba certa.",
      },
      {
        tipo: "melhoria",
        modulo: "Empresas",
        texto:
          "O Grupo Econômico virou uma aba da tela de Empresas. O endereço antigo abre direto na aba.",
      },
      {
        tipo: "melhoria",
        modulo: "Agente IA",
        texto:
          "As telas de Agente IA e de Atendimento IA do WhatsApp agora têm um link entre elas e dizem o que cada uma configura.",
      },
      {
        tipo: "melhoria",
        modulo: "Campos do Cliente",
        texto:
          "A tela saiu de Administração e foi para Cadastros, junto de Campos do Produto. O administrador pode liberá-la para outros perfis, em Perfis.",
      },
    ],
  },
  {
    versao: "2026.12.17-1702",
    notas: [
      {
        tipo: "novidade",
        modulo: "Transportadoras",
        texto:
          "Cada transportadora ganhou o cartão Integração, com tudo desligado até ela liberar: receber ocorrências com a foto do canhoto, o XML do CT-e e as faturas de frete, rastrear com senha, cotar frete, pedir coleta e enviar as notas. A tela diz o que pedir a ela em cada caso.",
      },
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Botão Cotar frete, com valor e prazo de cada transportadora. Aparece quando alguma estiver com a cotação ligada.",
      },
      {
        tipo: "novidade",
        modulo: "Notas de Saída",
        texto:
          "Pedido de coleta e envio da nota à transportadora, de dentro da nota, quando a transportadora dela tiver o serviço ligado.",
      },
      {
        tipo: "novidade",
        modulo: "Plataforma",
        texto:
          "Tela Endereços dos serviços: os endereços da SEFAZ, da NFS-e e das transportadoras podem ser trocados ali e são conferidos todo dia com as páginas oficiais.",
      },
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "Documento cancelado na SEFAZ que já foi enviado ao ERP gera aviso no sino e por e-mail. Enquanto estiver classificado no ERP, o e-mail se repete a cada dia útil, até o estorno ou a exclusão. Quem recebe é escolhido em Administração > Resumo por e-mail, aba Central de Notas.",
      },
      {
        tipo: "correcao",
        modulo: "Orçamentos",
        texto:
          "A condição de pagamento passou a ser obrigatória para efetivar o orçamento ou enviá-lo ao cliente. Sem ela, o pedido era recusado pelo ERP. Salvar o rascunho sem condição continua liberado.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "Quando o ERP recusa o pedido por falta de um campo obrigatório, a mensagem diz qual campo faltou e o que fazer.",
      },
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Quando o ERP recusa o pedido, o vendedor e quem efetivou o orçamento recebem um aviso no sino, com o motivo. O aviso pode ser desligado em Meu perfil > Notificações.",
      },
      {
        tipo: "correcao",
        modulo: "Geral",
        texto:
          "A janela do botão Parâmetros e as da Central de Notas ganharam margem interna. No Resumo por e-mail, ela mostra também a cor do topo dos e-mails e os dias em que a entrega é consultada.",
      },
    ],
  },
  {
    versao: "2026.12.17-0000",
    notas: [
      {
        tipo: "novidade",
        modulo: "Produtos",
        texto:
          "O peso bruto vai ao ERP: o calculado pelo CT-e quando o produto estiver sem peso lá, e o digitado sempre. O cadastro mostra se está aguardando envio ou se foi recusado.",
      },
      {
        tipo: "correcao",
        modulo: "Geral",
        texto:
          "Quem tem perfil do tipo Vendedor não vê mais vendas, clientes e conversas de vendedores inativos ligados abaixo dele. Supervisor e gerente continuam vendo.",
      },
      {
        tipo: "correcao",
        modulo: "Acompanhamento",
        texto:
          "No Acompanhamento da Equipe, em Oportunidades da Carteira e nos e-mails de resumo e metas, quem tem perfil do tipo Vendedor vê só a própria carteira, mesmo com vendedores abaixo dele.",
      },
      {
        tipo: "correcao",
        modulo: "Resumo por e-mail",
        texto:
          "Quem tem perfil do tipo Vendedor recebe só os próprios números no resumo e nas metas, nunca o faturamento total da empresa.",
      },
      {
        tipo: "correcao",
        modulo: "Resumo por e-mail",
        texto:
          "No histórico, os envios do dia também podem ser marcados e excluídos, sem que o e-mail seja enviado de novo.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "O controle de leitura e o tempo de histórico agora ficam em Administração > Parâmetros e aparecem no botão Parâmetros da tela.",
      },
    ],
  },
  {
    versao: "2026.12.16-1913",
    notas: [
      {
        tipo: "novidade",
        modulo: "Produtos",
        texto:
          "O produto tem peso líquido e peso bruto. O bruto vazio é preenchido pelo CT-e quando as notas transportadas têm um produto só, e também pode ser digitado.",
      },
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto: "Filtros rápidos para ver só os CT-e de compras ou só os CT-e de vendas.",
      },
      {
        tipo: "novidade",
        modulo: "Fretes",
        texto:
          "Fretes e Dashboard de Fretes mostram também o frete das compras: escolha CT-e de vendas, CT-e de compras ou todos.",
      },
    ],
  },
  {
    versao: "2026.12.16-1856",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Relatórios e e-mails",
        texto:
          "O vendedor aparece pelo nome reduzido também nos e-mails do Resumo por e-mail e no histórico deles, na Posição de Clientes, nos mapas, nos leads, nas regiões, nas rotas de visita e no orçamento aberto pelo cliente.",
      },
    ],
  },
  {
    versao: "2026.12.16-1846",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "Histórico com busca, filtros por período, e-mail e situação, ordenação em todas as colunas e exclusão: os marcados ou todos do filtro (Limpar histórico). Os envios de hoje só podem ser excluídos a partir de amanhã, para o e-mail não sair de novo. Na mesma aba, o controle de leitura mostra quem abriu o e-mail e quando, e o histórico passa a ser guardado por 6 meses (o prazo pode ser mudado).",
      },
    ],
  },
  {
    versao: "2026.12.16-1823",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "Quem recebe o resumo comercial agora se marca no próprio cartão: Vendedor em um; Supervisor, Gerente e Diretoria no outro, cada um com a sua caixa e o número de pessoas.",
      },
    ],
  },
  {
    versao: "2026.12.16-1811",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "Central de Notas: um e-mail para cada tipo de documento recebido (NF-e, CT-e e NFS-e), cada um com os seus destinatários. Sai só em dia útil; o primeiro dia útil depois do fim de semana ou de um feriado traz tudo o que foi recebido desde o último dia útil. Quem já recebia segue com NF-e e CT-e; escolha quem recebe NFS-e.",
      },
      {
        tipo: "novidade",
        modulo: "Geral",
        texto:
          "Botão Parâmetros na barra do topo: nas telas que dependem de parâmetros, o administrador vê quais são e o valor em vigor de cada um. Os demais perfis não veem o botão.",
      },
      {
        tipo: "melhoria",
        modulo: "Acessos",
        texto:
          "A tela abre em Últimos acessos: uma linha por usuário, do acesso mais recente para o mais antigo, com quem está em uso agora, quem está há 30 dias sem entrar e quem nunca acessou. Períodos e filtros rápidos à vista, ordenação pelas colunas e busca por nome, e-mail ou IP. Clique no usuário para ver as sessões dele.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "Nenhum e-mail automático (resumo, metas, aniversário, Central de Notas e fretes) sai retroativo: só no horário previsto. Ligado ou alterado depois da hora do dia, ou com o sistema fora do ar nela, vale a partir do próximo envio.",
      },
    ],
  },
  {
    versao: "2026.12.16-1735",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "Etapas: a legenda separa o que é feito na plataforma (XML, Ciência e envio ao ERP) do que acontece só no ERP (pré-nota e nota classificada ou lançada), e a dica do ícone diz quando o ERP ainda não informou o lançamento. Documento com pré-nota ou já lançado aparece como Enviada ao ERP, mesmo que não tenha saído pela Central.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "No e-mail dos documentos enviados ao ERP, cada DANFE e DACTE vai num PDF próprio, com o número e o fornecedor no nome do arquivo (NF - 000001236 - Fornecedor), todos juntos num arquivo ZIP.",
      },
      {
        tipo: "correcao",
        modulo: "Administrativo",
        texto:
          "Ver, imprimir e baixar DANFE, DACTE, DANFSe e XML não depende mais da permissão Exportar: basta ter acesso à nota. A permissão continua valendo para o Excel de Fretes e Entregas.",
      },
      {
        tipo: "novidade",
        modulo: "Notas de compra",
        texto:
          "A nota de compra que vem por transportadora mostra a mesma régua de entrega do orçamento, com o botão Ver detalhes: nota emitida, em trânsito, saiu para entrega, entregue e entrada no ERP. Aparece no detalhe da NF-e na Central de Notas e em Notas de Entrada, com o rastreio de entregas ligado.",
      },
      {
        tipo: "novidade",
        modulo: "Perfis",
        texto:
          "Cada perfil ganhou um Tipo (Diretor, Gerente, Supervisor, Administrativo, Vendedor ou Outro). O sistema passa a usar o tipo, e não o nome, nas regras automáticas, como quem recebe o resumo por e-mail. Os perfis existentes já vêm classificados; confira em Administração > Perfis.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "O perfil Administrativo não recebe mais o resumo de vendas nem o acompanhamento de metas. Aniversário, Central de Notas e fretes pendentes continuam iguais.",
      },
    ],
  },
  {
    versao: "2026.12.16-1607",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Administrativo",
        texto:
          "Excel e PDF em Fretes, Entregas e Central de Notas só aparecem para quem tem a permissão Exportar da rotina no perfil. Na Central, vale também para baixar e copiar o XML. Confira os perfis em Administração > Perfis.",
      },
      {
        tipo: "melhoria",
        modulo: "Fretes",
        texto: "A relação CT-e × NF-e ganhou a coluna Frete %: o frete da nota sobre o valor dela.",
      },
    ],
  },
  {
    versao: "2026.12.16-1543",
    notas: [
      {
        tipo: "correcao",
        modulo: "Fretes",
        texto:
          "O percentual do frete, no Dashboard de Fretes e na consulta, passa a ser calculado só sobre o valor das notas transportadas, e não mais sobre o faturamento total. A consulta por mês ganhou as colunas Vl. Notas e Frete %.",
      },
      {
        tipo: "novidade",
        modulo: "Fretes",
        texto:
          "Clique no total das notas (no resumo, no indicador do dashboard ou na coluna Vl. Notas) para abrir as notas transportadas que o compõem, com CT-e, cliente, valor, frete e percentual.",
      },
      {
        tipo: "novidade",
        modulo: "Dashboard de Fretes",
        texto:
          "Clique em um destino ou em um cliente nos gráficos para ver os detalhes: os clientes atendidos e as notas transportadas.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "A busca de NFS-e tenta de novo quando o portal nacional derruba a conexão, e a mensagem de erro diz em que etapa ela caiu.",
      },
    ],
  },
  {
    versao: "2026.12.16-1458",
    notas: [
      {
        tipo: "novidade",
        modulo: "Objetivos",
        texto:
          "No dia 1 de cada mês, à 01:00, o vendedor que ainda não tem objetivo no mês recebe automaticamente o do mês anterior, sem reajuste.",
      },
      {
        tipo: "novidade",
        modulo: "Objetivos",
        texto:
          "A lista mostra a origem de cada objetivo (digitado, cópia, calculado ou automático), quem criou e quando. Ao abrir o registro aparecem os parâmetros do cálculo: período de origem, percentual, valor de partida e meta calculada.",
      },
      {
        tipo: "novidade",
        modulo: "Objetivos",
        texto: "Exclusão em lote: marque as linhas e use Excluir selecionados para corrigir lançamentos errados.",
      },
      {
        tipo: "correcao",
        modulo: "Objetivos",
        texto:
          "Depois de excluir um objetivo, já é possível cadastrar, copiar ou calcular outro para o mesmo vendedor e mês.",
      },
    ],
  },
  {
    versao: "2026.12.16-1438",
    notas: [
      {
        tipo: "correcao",
        modulo: "Central de Notas",
        texto:
          "DANFSe conferido com o do portal nacional: a finalidade aparece também nas notas do leiaute 1.01, o endereço comprido sai inteiro, e telefone, CEP, país e ambiente seguem o formato oficial.",
      },
    ],
  },
  {
    versao: "2026.12.16-1344",
    notas: [
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "NFS-e dos serviços tomados pela empresa: busca no portal nacional com o certificado A1, ou envio do XML pela tela. O detalhe mostra o serviço, o ISS, as retenções e o valor líquido. A busca nasce desligada (parâmetro SEFAZ_DFE_NFSE) e só traz notas do padrão nacional.",
      },
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "Impressão da NFS-e (DANFSe) no modelo oficial, com QR Code: no detalhe, na linha e em lote, junto com DANFE e DACTE. Nota cancelada ou substituída sai identificada.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "A NFS-e lançada no ERP é reconhecida pelo fornecedor, número e data de emissão próxima, e passa a Lançada sozinha.",
      },
      {
        tipo: "melhoria",
        modulo: "Dashboard de Documentos",
        texto: "NFS-e também aparece no que falta lançar, com a idade, e o clique leva à Central de Notas.",
      },
    ],
  },
  {
    versao: "2026.12.16-0041",
    notas: [
      {
        tipo: "novidade",
        modulo: "Dashboard de Fretes",
        texto:
          "Item próprio no menu Administrativo: entregas em atraso e com ocorrência em destaque, com a lista do que cobrar de cada transportadora, e o custo do frete com comparativos.",
      },
      {
        tipo: "novidade",
        modulo: "Dashboard de Documentos",
        texto:
          "Item próprio no menu Administrativo: NF-e, CT-e, NFS-e e outros documentos recebidos e lançados, por mês e fornecedor.",
      },
      {
        tipo: "novidade",
        modulo: "Fretes",
        texto:
          "Aba CT-e × NF-e: uma linha por nota transportada, com o CT-e, a transportadora, o cliente e a parte do frete de cada nota.",
      },
      {
        tipo: "melhoria",
        modulo: "Entregas",
        texto:
          "A tela volta a abrir na lista, com os filtros Atrasadas e Com ocorrência à vista, e mostra o CT-e e o motivo da ocorrência.",
      },
    ],
  },
  {
    versao: "2026.12.16-0000",
    notas: [
      {
        tipo: "novidade",
        modulo: "Resumo por e-mail",
        texto:
          "O e-mail de acompanhamento de metas divide o mês em semanas: meta, realizado e projeção de cada uma, com gráfico, e a projeção de fechamento do mês. Supervisores e gerentes também veem cada vendedor semana a semana. Além do meio e do fim do mês, agora sai toda semana, no primeiro dia útil, a partir da segunda semana do mês.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "Os e-mails de resumo agora ocupam a largura da janela, com os quadros lado a lado, e se reorganizam no celular. Cores e gráficos foram refeitos para ficarem legíveis também em leitores com tema escuro.",
      },
      {
        tipo: "novidade",
        modulo: "Entregas",
        texto:
          "Nova aba Dashboard com as entregas no prazo, os dias até a coleta e até a entrega, a situação das notas e a comparação entre transportadoras, cidades e períodos.",
      },
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "Nova aba Dashboard com as NF-e, os CT-e e as NFS-e recebidos e lançados: valores, quanto falta lançar e há quanto tempo, dias da emissão ao lançamento e principais fornecedores, com comparação entre períodos.",
      },
    ],
  },
  {
    versao: "2026.12.15-1752",
    notas: [
      {
        tipo: "novidade",
        modulo: "Resumo por e-mail",
        texto:
          "Novo e-mail de fretes em atraso e com ocorrência, em dia útil, aos usuários escolhidos na aba Fretes. Mostra, por transportadora, o cliente, a data da coleta, o CT-e e as notas transportadas, com os dias de atraso e a última ocorrência. Cliente pessoa física aparece só pelo código. Começa desligado e precisa do rastreio de entregas ligado.",
      },
      {
        tipo: "novidade",
        modulo: "Administrativo",
        texto:
          "Novo módulo Administrativo no menu, com as rotinas da retaguarda: Alterações de Cliente, Central de Notas, Notas de Entrada, Pedidos de Compra, Fornecedores, Transportadoras, Entregas, Fretes, Amarração de Produtos, Aniversariantes, TES, Naturezas e Centros de Custo. Fica disponível para administradores, Diretor, Gerente e Administrativo. O Gerente passa a aprovar as alterações de cadastro dos clientes que atende, e o que ele mesmo altera grava na hora, com o registro no histórico do cliente. Entregas deixa de aparecer para Vendedor e Supervisor, que continuam vendo o andamento da entrega dentro do orçamento.",
      },
      {
        tipo: "correcao",
        modulo: "Central de Notas",
        texto:
          "A lista abre ordenada pela emissão, da mais antiga para a mais nova, com NF-e e CT-e juntos. Para ver um tipo só, use os botões NF-e e CT-e.",
      },
      {
        tipo: "correcao",
        modulo: "Central de Notas",
        texto:
          "Etapas: o CT-e não passa por pré-nota. Ela aparece como não aplicável, e a última etapa mostra se o frete já foi lançado no ERP. O filtro Pré-nota a classificar traz só NF-e.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "Envio ao ERP: documento que já estava lá aparece só como Enviado, com a data. O motivo continua aparecendo quando o ERP recusa.",
      },
      {
        tipo: "correcao",
        modulo: "Central de Notas",
        texto:
          "Lançado passa a ser só a nota classificada no ERP. A NF-e que está apenas como pré-nota fica em Não lançados, com a etiqueta Pré-nota, inclusive nas contagens e no e-mail mensal.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "E-mail mensal da Central de Notas: mostra também quantos documentos de meses anteriores continuam sem lançamento e o valor, mês a mês. Se o mês estiver todo lançado e ainda houver pendência antiga, o e-mail sai do mesmo jeito.",
      },
      {
        tipo: "novidade",
        modulo: "Fretes",
        texto:
          "Nova tela em Administrativo > Fretes: um dashboard com indicadores e gráficos, atalhos de período e comparação com o período anterior ou com o ano anterior, e as consultas do frete pago pelos CT-e por transportadora, cliente e mês, com peso, volumes, cubagem, valor por quilo e percentual sobre as notas e as vendas. Aponta CT-e repetido para a mesma nota e notas de transportadora que ainda não têm CT-e.",
      },
      {
        tipo: "novidade",
        modulo: "Aniversariantes",
        texto:
          "Novo cadastro em Administrativo > Aniversariantes, com dia e mês de quem trabalha na empresa, inclusive quem não usa o sistema. Aceita importação por planilha (Nome, Data e Setor). Todos aparecem no cartão da tela inicial; o e-mail de felicitação continua só para quem é usuário.",
      },
      {
        tipo: "melhoria",
        modulo: "Aniversariantes",
        texto:
          "A data de nascimento passa a ficar num lugar só: mudar no perfil, no cadastro do usuário ou no do vendedor vale em todos. A carga do ERP só completa a data de quem usa o sistema e ainda não a informou.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "E-mails da Central de Notas: cada documento mostra também o fornecedor, e o resumo só traz o quadro de NF-e ou de CT-e quando o envio ao ERP daquele tipo está ligado ou teve documento no período.",
      },
      {
        tipo: "melhoria",
        modulo: "Resumo por e-mail",
        texto:
          "Tela organizada em abas, uma por e-mail: Resumo comercial, Aniversário, Metas e Central de Notas. Um ponto verde na aba mostra quais estão ligados.",
      },
    ],
  },
  {
    versao: "2026.12.15-1639",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "Entrega do pedido: nota antiga, que o rastreio das transportadoras não consulta mais, mostra o aviso no lugar da trilha parada. E, quando o rastreio está desligado na empresa, a tela diz isso e onde ligar.",
      },
    ],
  },
  {
    versao: "2026.12.15-1627",
    notas: [
      {
        tipo: "novidade",
        modulo: "Entregas",
        texto:
          "Nova tela em Comercial > Entregas: as notas que vão por transportadora, da emissão à entrega, com filtros rápidos para sem coleta, em trânsito, com ocorrência, entregues e atrasadas. A aba Por transportadora mostra quantos dias cada uma leva para coletar e entregar, quanto chega no prazo e o frete sobre as notas (o frete aparece para quem acessa a Central de Notas). As duas abas saem em Excel.",
      },
      {
        tipo: "novidade",
        modulo: "Transportadoras",
        texto:
          "Novo cadastro em Cadastros > Transportadoras, recebido do ERP e ligado ao fornecedor de mesmo CNPJ e às notas. Nele se define o prazo de entrega em dias; sem prazo, vale o histórico de entregas da transportadora.",
      },
      {
        tipo: "novidade",
        modulo: "Resumo por e-mail",
        texto:
          "Central de Notas: no primeiro dia útil do mês, um e-mail com os documentos do mês anterior que ainda não foram lançados no ERP. Ligue em Administração > Resumo por e-mail; a hora e quem recebe são os mesmos do e-mail diário da Central.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "Cadastrar fornecedor consulta o CNPJ na Receita: completa nome fantasia, telefone, e-mail e CEP quando o XML não traz, e avisa quando o CNPJ não está ativo.",
      },
    ],
  },
  {
    versao: "2026.12.15-1551",
    notas: [
      {
        tipo: "novidade",
        modulo: "Resumo por e-mail",
        texto:
          "Resumo da Central de Notas: as NF-e e os CT-e enviados ao ERP no dia anterior, com número, série, valor e chave, e os DANFEs, DACTEs e XML anexados. Ligue e escolha quem recebe em Administração > Resumo por e-mail.",
      },
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "Mais espaço para a lista: a situação da SEFAZ e a legenda das etapas viraram botões ao lado dos filtros. A lista abre com as NF-e primeiro, da menor emissão para a maior. O documento que veio do ERP já aparece com a Ciência e o envio ao ERP feitos. Novo filtro rápido: Não enviados ao ERP.",
      },
      {
        tipo: "melhoria",
        modulo: "Consultas",
        texto:
          "Vendas por Cliente, Produto, Categoria e CNAE mostram a coluna Vendedor quando há mais de um vendedor no resultado, com uma linha para cada um. O Excel sai com uma planilha por vendedor no mesmo arquivo. Para ver o total consolidado, desligue a opção Separar por vendedor.",
      },
      {
        tipo: "novidade",
        modulo: "Posição de Cliente",
        texto:
          "O perfil Administrativo passa a acessar a Posição de Cliente de todos os clientes, com os orçamentos e o registro de histórico de atendimento.",
      },
    ],
  },
  {
    versao: "2026.12.14-1753",
    notas: [
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Data e hora da aprovação, do recebimento pelo ERP e de cada mudança de situação do pedido: na coluna Integração da listagem, na aba Aprovação e integração e no Histórico do orçamento. Nos pedidos antigos, o recebimento aparece como não registrado.",
      },
    ],
  },
  {
    versao: "2026.12.13-2227",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "Botão na linha para ver, imprimir e baixar o DANFE ou DACTE. As etapas seguem o caminho da nota: XML, Ciência, enviada ao ERP, pré-nota e nota classificada.",
      },
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "Aba No ERP no documento lançado: TES, natureza, condição, centro de custo, impostos, pedido, parcelas do contas a pagar com saldo e baixa, e o código do produto no fornecedor.",
      },
      {
        tipo: "melhoria",
        modulo: "Oportunidades da Carteira",
        texto:
          "Cliente que também é fornecedor não aparece mais na lista nem entra nas contagens do resumo por e-mail. A tela mostra o critério e por que os outros clientes da carteira ficaram de fora.",
      },
      {
        tipo: "correcao",
        modulo: "Oportunidades da Carteira",
        texto:
          "Comodato sem venda: ao filtrar por vendedor, a lista podia vir vazia ou incompleta em carteiras grandes.",
      },
    ],
  },
  {
    versao: "2026.12.13-2137",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "A tela segue o padrão das outras listagens: os cartões deram lugar a filtros rápidos com a contagem, e os Filtros abrem em cortina lateral, com Limpar e Aplicar. A idade dos não lançados virou filtro.",
      },
    ],
  },
  {
    versao: "2026.12.13-2131",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Central de Notas",
        texto:
          "As cinco etapas aparecem sempre. A que não começou ou não se aplica fica em cinza, com o motivo ao passar o mouse.",
      },
    ],
  },
  {
    versao: "2026.12.13-2120",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Aparência",
        texto:
          "Movimento mais suave em cortinas, janelas e menus. O botão responde ao clique, o campo com erro treme de leve, o sino toca quando chega aviso e a trilha da entrega se preenche até a etapa atual.",
      },
    ],
  },
  {
    versao: "2026.12.13-2103",
    notas: [
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "DACTE do CT-e para ver, baixar e imprimir. Na lista, Imprimir DANFE/DACTE junta notas e conhecimentos marcados num PDF só.",
      },
      {
        tipo: "correcao",
        modulo: "Central de Notas",
        texto: "O DANFE de nota cancelada na SEFAZ sai com o carimbo de cancelada.",
      },
    ],
  },
  {
    versao: "2026.12.13-1952",
    notas: [
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto:
          "CT-e mostra as notas que transporta, com cliente ou fornecedor, valor, situação da entrega e link para abrir, e quanto o frete representa do valor delas.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto: "A trilha da entrega mostra o número do CT-e ao lado da transportadora.",
      },
    ],
  },
  {
    versao: "2026.12.13-1937",
    notas: [
      {
        tipo: "novidade",
        modulo: "Central de Notas",
        texto: "Imprimir DANFEs: marque as notas na lista e imprima todas de uma vez, num PDF só.",
      },
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "O detalhe da entrega mostra o CT-e da transportadora, quando ele já chegou na Central de Notas. Também aparece em Notas de Saída.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto: "A trilha da entrega mostra também a hora em que o pedido foi faturado.",
      },
      {
        tipo: "correcao",
        modulo: "Orçamentos",
        texto:
          "Ver detalhes, na trilha da entrega, abre o andamento de cada nota logo abaixo da trilha.",
      },
    ],
  },
  {
    versao: "2026.12.13-1825",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "A trilha da entrega no topo do orçamento só aparece quando o rastreio está ligado em Administração > Parâmetros, a transportadora está informada e a entrega não é própria.",
      },
    ],
  },
  {
    versao: "2026.12.13-1528",
    notas: [
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Entrega pela FL / Tragetta também é acompanhada, com o comprovante, quando o CNPJ e a senha de acesso estão em Administração > Parâmetros.",
      },
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Trilha do pedido no topo do orçamento, para o vendedor acompanhar: Pedido realizado, Faturado, Em trânsito, Saiu para entrega e Pedido entregue.",
      },
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Coluna e filtro Entrega na lista: acha os pedidos faturados, inclusive os digitados no ERP, que estão com a transportadora e ainda não foram entregues.",
      },
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "Entrega do pedido na aba Aprovação e integração: mostra a transportadora antes de faturar e, em cada nota, se a entrega é própria, retirada pelo cliente ou por transportadora, com a linha do tempo até a entrega.",
      },
      {
        tipo: "novidade",
        modulo: "Comercial",
        texto:
          "Notas de Saída: coluna e filtro Entrega, para achar o que está com a transportadora e ainda não foi entregue. O acompanhamento automático é ligado em Administração > Parâmetros (RASTREIO_ENTREGA_ATIVO) e vem desligado.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: envio automático ao ERP, ligado em Administração > Parâmetros separadamente para NF-e e CT-e, com data inicial. Vem desligado. O documento recusado fica com o motivo e só volta pelo botão de reenviar.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: o CT-e de frete de venda também pode ser enviado ao ERP. O de compra continua sendo lançado no ERP, vinculado à nota de entrada.",
      },
    ],
  },
  {
    versao: "2026.12.13-1005",
    notas: [
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: filtro por mês e ano de emissão, que abre sempre no mês atual. Se ficou nota sem lançar de meses anteriores, um aviso mostra quantas são e abre a lista.",
      },
      {
        tipo: "melhoria",
        modulo: "Cadastros",
        texto:
          "Central de Notas: a coluna Etapas mostra só os ícones coloridos (verde feito, amarelo pendente, vermelho com erro), com uma legenda única acima da lista.",
      },
    ],
  },
  {
    versao: "2026.12.13-0952",
    notas: [
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: botão Enviar ao ERP, no detalhe da NF-e e nos documentos marcados da lista. O ERP recebe o XML com o cabeçalho e os itens, para gerar a pré-nota por lá, e a Central mostra se foi gravado ou por que foi recusado.",
      },
    ],
  },
  {
    versao: "2026.12.13-0931",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Cadastros",
        texto:
          "Central de Notas: a nota de entrada digitada no ERP sem a chave de acesso agora também tira o XML de \"Não lançados\" — casa pelo CNPJ do emitente, número e série.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: o detalhe do documento ganhou as abas DANFE (gerado do XML, para ver na tela, abrir em outra aba ou baixar) e XML (formatado, com copiar e baixar) — em qualquer situação, inclusive já lançado e classificado.",
      },
      {
        tipo: "melhoria",
        modulo: "Cadastros",
        texto:
          "Central de Notas: a busca acha o documento também pelo produto do XML (código, descrição, EAN, NCM) e pela natureza da operação; novos filtros de lançamento (pronto para lançar, falta amarrar item, emitente sem cadastro, cita pedido de compra), data de chegada, valor, UF do emitente, origem e com/sem XML.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: item do XML sem amarração ganhou o botão Amarrar — código e descrição do fornecedor já vêm do XML, é só escolher o nosso produto e a unidade. A amarração vai ao ERP como as de Cadastros > Amarração de Produtos. Quem pode enviar XML pode amarrar.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: emitente sem cadastro ganhou o botão Cadastrar fornecedor no detalhe do documento — os dados vêm do XML (só e-mail e telefone podem ser completados) e o cadastro vai ao ERP, que gera o código. Até a volta, o fornecedor aparece como Aguardando ERP; se o ERP recusar, o motivo aparece no documento com o botão Reenviar ao ERP. Os outros documentos do mesmo CNPJ já ficam ligados ao fornecedor. Quem pode enviar XML pode cadastrar.",
      },
    ],
  },
  {
    versao: "2026.12.12-2218",
    notas: [
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: o documento já lançado no ERP mostra se ficou como pré-nota (ainda sem TES) ou se já foi classificado.",
      },
      {
        tipo: "melhoria",
        modulo: "Cadastros",
        texto:
          "Central de Notas virou painel: cartões com os não lançados por idade (até 7 dias, 8 a 30, acima de 30), Ciência com erro, sem XML, cancelado e lançado e pré-nota a classificar — clicar no cartão filtra a lista. Abas NF-e e CT-e, as etapas de cada documento (XML, Ciência, Lançada, Classificada) e ações nos marcados: baixar os XML num zip, reenviar a Ciência e ignorar.",
      },
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "Parâmetro SEFAZ_DFE_DATA_INICIAL: a busca na SEFAZ só traz NF-e e CT-e emitidos a partir dessa data, e não manda Ciência da Operação para os anteriores — os que já estavam na fila com erro saem dela. A data aparece na linha da SEFAZ da Central de Notas.",
      },
    ],
  },
  {
    versao: "2026.12.12-2100",
    notas: [
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: a plataforma pode buscar na SEFAZ as NF-e e CT-e emitidos contra a empresa, com o certificado digital dela (ou da matriz). A NF-e chega primeiro como resumo; a plataforma registra a Ciência da Operação sozinha e o XML completo chega na consulta seguinte. Notas canceladas na SEFAZ são marcadas. A tela mostra quando foi a última consulta e quando será a próxima. Nasce desligada: ligue no parâmetro SEFAZ_DFE_AMBIENTE.",
      },
    ],
  },
  {
    versao: "2026.12.12-2008",
    notas: [
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "Empresas: nova aba Certificado para enviar o certificado digital A1 (.pfx) da empresa. A plataforma confere a senha, a validade e se o certificado é da empresa ou da matriz, e mostra titular, emissor e vencimento. O arquivo e a senha ficam guardados cifrados e não podem ser baixados. É com ele que a Central de Notas vai buscar os documentos na SEFAZ.",
      },
      {
        tipo: "novidade",
        modulo: "Notificações",
        texto:
          "Os administradores da empresa recebem aviso no sino quando o certificado digital está a 30 dias de vencer, e de novo quando vence. O aviso pode ser desligado em Meu perfil > Notificações.",
      },
    ],
  },
  {
    versao: "2026.12.11-1741",
    notas: [
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Central de Notas: os XML das NF-e e CT-e recebidos chegam do ERP, e também podem ser enviados na tela. Acompanhe o que ainda não foi lançado no ERP, o que já foi, o cancelado e o ignorado, com a idade de cada documento. O detalhe mostra os itens com o nosso produto pela amarração e permite baixar o XML.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Novas consultas de TES, Naturezas e Centros de Custo, trazidas do ERP. São a base da Central de Notas, que vai receber e lançar os documentos fiscais de entrada.",
      },
      {
        tipo: "melhoria",
        modulo: "Cadastros",
        texto:
          "Produtos: o detalhe mostra a 2ª unidade de medida e o fator de conversão, quando o produto tem.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Amarração de Produtos: o código que cada fornecedor (e cada cliente, na devolução) usa para os nossos produtos. Dá para incluir e alterar pela tela — a mudança vai para o ERP e a situação mostra quando foi gravada lá.",
      },
      {
        tipo: "novidade",
        modulo: "Cadastros",
        texto:
          "Pedidos de Compra: consulta dos pedidos trazidos do ERP, com a situação (em aberto, atendido parcialmente, atendido) e, ao clicar, os itens com o que já foi entregue e o saldo.",
      },
    ],
  },
  {
    versao: "2026.12.10-1444",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Comercial",
        texto:
          "Posição de Cliente: quem tem acesso à Posição pode informar o concorrente que atende o cliente e completar contatos vazios, sem precisar da permissão de editar clientes. Trocar um contato já preenchido continua pelo cadastro do cliente, com aprovação.",
      },
    ],
  },
  {
    versao: "2026.12.09-1748",
    notas: [
      {
        tipo: "melhoria",
        modulo: "CRM",
        texto:
          "Leads: a temperatura pode ser trocada direto na ficha, ao lado da etapa. O botão Orçamento aparece sempre; se o lead ainda não tem vendedor, o sistema avisa para escolher o vendedor primeiro.",
      },
      {
        tipo: "melhoria",
        modulo: "CRM",
        texto:
          "Leads: a escolha do vendedor (no cartão, na distribuição em lote e no novo lead) tem busca, mostra só vendedores ativos em ordem de nome e indica o nome completo quando dois têm o mesmo nome.",
      },
    ],
  },
  {
    versao: "2026.12.09-1728",
    notas: [
      {
        tipo: "correcao",
        modulo: "Administração",
        texto:
          "Resumo por e-mail: as vendas, as oportunidades, o risco, os leads e a agenda passam a considerar os mesmos vendedores das telas, inclusive os de uso interno, como Escritório e Peças. Assim o valor do mês bate com o Dashboard Gerencial.",
      },
      {
        tipo: "novidade",
        modulo: "Comercial",
        texto:
          "Posição de Cliente: na aba Histórico de atendimento, o botão Registrar atendimento grava uma observação do tipo Reclamação, Observação, Não atendimento ou Outros. Ela fica no histórico do cliente com data, hora e quem registrou.",
      },
      {
        tipo: "novidade",
        modulo: "Gerencial",
        texto:
          "Concorrentes: novo cadastro no Gerencial. No cliente, o campo Atendido por concorrente indica qual concorrente atende o cliente, e o vendedor pode cadastrar um concorrente novo na hora. Dá para alterar no cadastro do cliente e na Posição de Cliente, sem aprovação.",
      },
      {
        tipo: "melhoria",
        modulo: "Cadastros",
        texto:
          "Clientes: telefone, e-mail e os contatos que estiverem vazios podem ser preenchidos pelo vendedor sem aprovação, no cadastro e pelo botão Completar contatos da Posição de Cliente. Alterar o que já está preenchido continua passando pela aprovação.",
      },
      {
        tipo: "correcao",
        modulo: "Comercial",
        texto:
          "Posição de Cliente: a coluna Comodato mostra Sim só para quem ainda está com equipamento em comodato. Quem já devolveu ou teve todos os equipamentos baixados passa a aparecer como Não.",
      },
      {
        tipo: "correcao",
        modulo: "Comercial",
        texto:
          "Posição de Cliente: o número da aba Equipamentos passa a contar só os equipamentos diferentes que ainda estão no cliente. A lista da aba continua igual.",
      },
    ],
  },
  {
    versao: "2026.12.07-2106",
    notas: [
      {
        tipo: "melhoria",
        modulo: "CRM",
        texto:
          "Leads: o botão Dados agora permite ajustar empresa, nome do contato, telefones, e-mail, interesse e temperatura, além do CNPJ e do endereço. O histórico mostra o que foi completado e o que foi alterado.",
      },
      {
        tipo: "correcao",
        modulo: "CRM",
        texto:
          "Leads: ao aplicar uma cadência, o primeiro passo não aparece mais como atrasado, e o sistema pergunta antes de aplicar. Retirar a cadência tira também o passo que ela marcou. No cadastro de novo lead, o CNPJ pode ser digitado com pontos e barra.",
      },
    ],
  },
  {
    versao: "2026.12.07-1727",
    notas: [
      {
        tipo: "novidade",
        modulo: "Comercial",
        texto:
          "Posição de Cliente: a nova aba E-mails mostra os e-mails enviados ao cliente e a situação de cada um (enviado, aberto, lido, respondido ou devolvido), com data e hora. Ela substitui a tela E-mails Enviados, que saiu do menu; Meus Atendimentos continua mostrando a leitura.",
      },
    ],
  },
  {
    versao: "2026.12.07-1710",
    notas: [
      {
        tipo: "novidade",
        modulo: "CRM",
        texto:
          "Leads: a ficha mostra \"O que oferecer\", com os produtos que clientes das mesmas atividades (CNAE) do lead compram, o motivo e o preço de tabela. No orçamento feito para o lead, a aba Sugestão traz a mesma lista, pronta para adicionar.",
      },
    ],
  },
  {
    versao: "2026.12.07-1622",
    notas: [
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "E-mail: E-mails Enviados e Meus Atendimentos podem mostrar quando o e-mail foi aberto, com data e hora. Vem desligado; ligue em Administração > E-mail, separado para clientes e equipe.",
      },
    ],
  },
  {
    versao: "2026.12.07-1505",
    notas: [
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "E-mail: a plataforma pode ler a caixa da conta de envio e mostrar, em E-mails Enviados e Meus Atendimentos, o que foi lido, respondido ou devolvido. Quando um e-mail ao cliente volta, o vendedor é avisado no sino. Vem desligado; ligue em Administração > E-mail.",
      },
      {
        tipo: "novidade",
        modulo: "Comercial",
        texto:
          "E-mails Enviados: acompanhe o envio de DANFE, boleto e cobrança aos clientes e os e-mails de resumo e metas da equipe, com a situação de cada um. O vendedor vê os dele; supervisor e gerente, os da equipe. A situação aparece também em Meus Atendimentos.",
      },
      {
        tipo: "melhoria",
        modulo: "Comercial",
        texto:
          "Quando o cliente responde a um e-mail de DANFE, boleto ou cobrança, a resposta vai para o vendedor da carteira, para quem enviou e para a caixa da empresa.",
      },
      {
        tipo: "melhoria",
        modulo: "Administração",
        texto:
          "Resumo por e-mail e acompanhamento de metas só são enviados em dias úteis e no horário de atendimento da empresa. O resumo semanal ou mensal que cai em fim de semana ou feriado vai no dia útil seguinte. O diário passa a cobrir desde o último dia útil: na segunda, de sexta a domingo.",
      },
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "Horário de atendimento no cadastro da empresa, por dia da semana e com intervalo. Sem alteração, vale segunda a sexta, das 8h às 18h.",
      },
      {
        tipo: "melhoria",
        modulo: "Administração",
        texto:
          "Os e-mails de resumo e de metas chegam com [RESUMO] e [METAS] no assunto, para achar e filtrar na caixa de entrada. O de metas vai marcado como alta prioridade.",
      },
    ],
  },
  {
    versao: "2026.12.06-0942",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Administração",
        texto:
          "E-mail de aniversário para todos os usuários ativos que têm a data de nascimento informada, não só vendedores, supervisores e gerentes. O quadro Próximos aniversários mostra todos, cada pessoa uma vez.",
      },
    ],
  },
  {
    versao: "2026.12.05-0044",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Geral",
        texto:
          "Filtro de vendedor igual em todas as telas: dá para escolher vários vendedores de uma vez, com busca e a quantidade de clientes de cada um. Vale para Clientes, Posição de Clientes, Notas, Títulos, Agenda, Atividades, Oportunidades, Orçamentos, Objetivos, Sugestão de Compra, os Dashboards, os mapas, Leads e o Histórico do WhatsApp.",
      },
      {
        tipo: "correcao",
        modulo: "Gerencial",
        texto:
          "Rotas de visita: o filtro de vendedor passou a respeitar a equipe de quem consulta.",
      },
      {
        tipo: "melhoria",
        modulo: "Geral",
        texto:
          "Botões e avisos no mesmo padrão: Cancelar sempre ao lado esquerdo do Salvar, botões só com ícone com nome para leitores de tela, e mensagens de confirmação mais curtas.",
      },
    ],
  },
  {
    versao: "2026.12.04-2112",
    notas: [
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "E-mail de feliz aniversário: vendedores, supervisores e gerentes recebem na manhã do aniversário, pela data de nascimento do cadastro de Vendedores. Liga em Administração > Resumo por e-mail, com hora e mensagem próprias e a lista dos próximos aniversários.",
      },
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "E-mail de acompanhamento das metas: no dia 15 (ou no dia útil seguinte) e todo dia nos 5 últimos dias úteis do mês, às 08:00. O vendedor recebe a meta dele; supervisor e gerente, a da equipe com cada vendedor — realizado, quanto falta e quanto vender por dia útil. Liga em Administração > Resumo por e-mail.",
      },
    ],
  },
  {
    versao: "2026.12.04-2049",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Geral",
        texto:
          "Telas no mesmo padrão: as listas de Oportunidades da Carteira, Prospecção, SMS, WhatsApp, Alterações de clientes, Resumo por e-mail, Cargas da integração e administradores passaram a ordenar pelo cabeçalho, escolher colunas na engrenagem e paginar como as demais. Alterações de clientes deixou de mostrar só as 50 primeiras.",
      },
      {
        tipo: "melhoria",
        modulo: "Geral",
        texto:
          "As confirmações (excluir, remover, descartar) agora aparecem numa janela do próprio sistema, com o botão da ação em vermelho quando apaga algo, no lugar da caixa do navegador.",
      },
      {
        tipo: "melhoria",
        modulo: "Geral",
        texto:
          "O nome da rotina fica só na barra do topo: as telas deixaram de repeti-lo em letras grandes, sobrando mais espaço para o conteúdo.",
      },
    ],
  },
  {
    versao: "2026.12.04-2030",
    notas: [
      {
        tipo: "correcao",
        modulo: "Cadastros",
        texto:
          "A vigência das tabelas de preço e a emissão das notas na consulta de Vendas por CNAE apareciam com um dia a menos. Agora mostram a data certa.",
      },
    ],
  },
  {
    versao: "2026.12.04-1739",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Comercial",
        texto:
          "Clicar no cliente em Oportunidades da Carteira, ou no aviso de duplicado do lead, abre a Posição de Cliente em cortina, e não mais o cadastro para edição. A Posição de Cliente ganhou o botão Visualizar cliente, que mostra o cadastro só para leitura.",
      },
      {
        tipo: "melhoria",
        modulo: "Comercial",
        texto:
          "Oportunidades da Carteira: o filtro de Vendedor ficou igual ao das outras telas, com busca, vários vendedores de uma vez e a quantidade de clientes de cada um. Em todos os filtros de vendedor, a lista agora segue a ordem alfabética do nome mostrado.",
      },
      {
        tipo: "melhoria",
        modulo: "Comercial",
        texto:
          "Listagem de orçamentos e Oportunidades da Carteira mostram o cliente como na Posição de Cliente: colunas Código e Razão Social. O orçamento mantém o endereço embaixo do nome, e a aba Comodato sem venda ganhou o município.",
      },
    ],
  },
  {
    versao: "2026.12.04-1703",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Relatórios",
        texto:
          "A escolha de colunas dos relatórios agora fica na engrenagem do canto da tabela, como nas listagens. Vendas por vendedor também ganhou a escolha de colunas. As colunas escolhidas valem para a tela, o PDF e o Excel.",
      },
    ],
  },
  {
    versao: "2026.12.04-1646",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Relatórios",
        texto:
          "Filtro de cliente dos relatórios: cada cliente mostra também o nome fantasia, ao lado do CNPJ e da cidade. A busca já encontrava pelo nome fantasia, mas a lista só exibia a razão social.",
      },
      {
        tipo: "melhoria",
        modulo: "Relatórios",
        texto:
          "O filtro de fornecedor também mostra o nome fantasia. Os relatórios de Vendas, Vendas por vendedor e Compras ganharam a coluna Nome Fantasia ao lado da razão social, também na exportação.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "Aba Sugestão do orçamento: quando o cliente ainda não tem sugestão calculada, o botão \"Calcular agora\" calcula na hora (como na Posição de Cliente), e a aba diz o motivo quando não há o que sugerir — por exemplo, cliente sem CNAE.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "O carrinho fica sempre no topo da tela para quem pode criar orçamento: clicar nele começa um orçamento novo de qualquer tela. Com um orçamento aberto, ele minimiza e reabre a janela, como antes.",
      },
    ],
  },
  {
    versao: "2026.12.04-1549",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "A busca ao escolher um produto procura só no código e na descrição. Código de barras, marca e códigos do fabricante continuam na busca das telas de Produtos.",
      },
      {
        tipo: "melhoria",
        modulo: "Comercial",
        texto:
          "Produtos: a listagem mostra a miniatura da foto principal no início de cada linha. No celular, cada produto vira um cartão com a foto à esquerda.",
      },
      {
        tipo: "melhoria",
        modulo: "Produtos",
        texto:
          "Cada foto de produto ganha uma cópia pequena, criada automaticamente no envio. A listagem de produtos e o PDF do orçamento ficam bem mais leves. Em Importar fotos, o botão \"Recriar miniaturas\" cria as cópias das fotos enviadas antes.",
      },
    ],
  },
  {
    versao: "2026.12.04-1456",
    notas: [
      {
        tipo: "correcao",
        modulo: "Orçamentos",
        texto:
          "Na janela do orçamento, a lista de clientes e de produtos abre logo abaixo do campo, e não mais no canto da tela.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "Na busca de produto, quando o termo é encontrado só no código do fabricante, no código de barras ou na marca, a linha mostra onde ele foi encontrado (ex.: \"Cód. fabricante: PRD00366\"). Esses itens aparecem depois dos que têm o termo no código ou na descrição.",
      },
    ],
  },
  {
    versao: "2026.12.04-1347",
    notas: [
      {
        tipo: "novidade",
        modulo: "Orçamentos",
        texto:
          "O orçamento agora abre numa janela que pode ser minimizada no ícone de carrinho, no topo da tela e no canto. Dá para consultar outras telas (estoque, posição do cliente, títulos) no meio do orçamento e voltar com tudo do jeito que estava. O carrinho mostra quantos itens o orçamento tem e um ponto laranja quando há alteração não salva; fechar ou sair do sistema com alteração pendente pede confirmação.",
      },
    ],
  },
  {
    versao: "2026.12.04-1330",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Produtos",
        texto:
          "Fotos de produto agora são padronizadas no envio: todas saem num quadrado de 1200×1200, com a foto inteira centralizada e fundo branco. Foto grande de celular ou câmera fica leve, e as fotos aparecem alinhadas nas telas e no orçamento. Vale para a importação em lote e para o envio pelo cadastro do produto.",
      },
      {
        tipo: "correcao",
        modulo: "Produtos",
        texto:
          "Importar fotos de produtos voltou a aceitar envio acima de 2 MB, que era recusado com \"Corpo da requisição grande demais\". Muitas fotos de uma vez seguem em lotes. O mesmo valia para fichas técnicas em lote, mídia do WhatsApp e anexos do assistente.",
      },
    ],
  },
  {
    versao: "2026.12.03-2239",
    notas: [
      {
        tipo: "novidade",
        modulo: "Comercial",
        texto:
          "Oportunidades da Carteira: a lista dos clientes com chance de compra (compram com regularidade, passaram do intervalo habitual e não foram atendidos), em risco de perda e com comodato sem venda, com última compra, intervalo entre compras e valores. O vendedor vê a carteira dele; a supervisão, a equipe.",
      },
      {
        tipo: "melhoria",
        modulo: "Administração",
        texto:
          "Resumo comercial por e-mail em formato de resumo: logo e cor da empresa e um quadro por item com o número principal, a situação (em cor e texto) e uma linha de estatística, mais um gráfico das vendas dos últimos 6 meses. Cada quadro diz onde ver o detalhe no sistema. O e-mail não leva links nem dados de clientes (LGPD).",
      },
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "Itens novos no resumo por e-mail: vendas do mês com projeção, clientes com chance de compra pelo histórico, clientes em risco de perda e comodato sem venda; a cobertura passa a mostrar também quantos clientes foram atendidos.",
      },
      {
        tipo: "melhoria",
        modulo: "Leads",
        texto:
          "Conteúdo pronto para começar: três cadências (Prospecção de lead frio, Lead quente e Reativação de lead parado) e seis etiquetas (Indicação, Grande potencial, Compra de concorrente, Pediu amostra, Rede / várias lojas, Retomar mais tarde). São da empresa: dá para alterar, inativar ou excluir.",
      },
      {
        tipo: "melhoria",
        modulo: "Leads",
        texto:
          "Visões prontas no botão Visões: Para fazer hoje, Atrasados, Sem próximo passo, Funil no Kanban, Quentes em atendimento e Prospecção no Kanban; para a supervisão, também Fila sem vendedor e Entregues e não assumidos.",
      },
    ],
  },
  {
    versao: "2026.12.03-1602",
    notas: [
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "Resumo comercial por e-mail, enviado automaticamente: o vendedor recebe a carteira dele; supervisor, gerente e diretoria recebem a equipe, uma linha por vendedor. Itens à escolha: metas (meta × realizado e ritmo do mês), cobertura de carteira, leads, orçamentos, atendimento por WhatsApp e agenda.",
      },
      {
        tipo: "novidade",
        modulo: "Administração",
        texto:
          "Administração > Resumo por e-mail: liga e desliga o envio e cada público (vendedor, supervisor, gerente, diretoria), periodicidade (diária, semanal ou mensal), dia e hora, itens de cada e-mail, prévia por pessoa, envio de teste e histórico. Vai para o e-mail do cadastro de vendedor (ou do usuário). Começa desligado.",
      },
    ],
  },
  {
    versao: "2026.12.03-1448",
    notas: [
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Ficha do lead: clique no nome (ou em \"Ficha\") para abrir, ao lado da tela, a etapa, o próximo passo, a anotação fixada, um campo para anotar e a linha do tempo com filtros. Substitui o antigo \"Histórico\".",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Registrar contato: escolha por onde (ligação, WhatsApp, e-mail ou visita) e no que deu (falou com o responsável, não atendeu, caixa postal, número errado, pediu retorno…). Cada tentativa fica no histórico do lead, com quem fez e quando.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Etapas do lead (Novo, Tentando contato, Em conversa, Qualificado) e visão Kanban para arrastar o lead entre elas. A etapa também avança sozinha conforme os contatos, e o histórico mostra quanto tempo o lead ficou em cada uma.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Próximo passo do lead (opcional), com atalhos de data. Aparece no cartão e fica em vermelho quando atrasa. Novos filtros: etapa e próximo passo (atrasados, para hoje, sem próximo passo).",
      },
      {
        tipo: "melhoria",
        modulo: "Leads",
        texto:
          "A supervisão pode trabalhar o lead antes de entregá-lo a um vendedor: registrar contato, anotar, marcar o próximo passo e mudar a etapa.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Novo lead: cadastre um lead à mão. Com CNPJ, os dados vêm da Receita. O vendedor que cadastra fica com o lead; a supervisão escolhe o vendedor ou deixa na fila.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Etiquetas: a supervisão cria etiquetas com cor (Leads > Etiquetas) e quem trabalha o lead as aplica pela ficha. Aparecem no cartão e no Kanban, e há filtro por etiqueta.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Pessoas de contato na ficha do lead (nome, cargo, telefone, WhatsApp, e-mail). Quando o lead vira cliente, elas passam para os contatos do cliente.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Aviso de duplicado na ficha: outro lead ou cliente com o mesmo telefone ou CNPJ. Dois leads da mesma empresa podem ser mesclados; o histórico do duplicado vem junto e ele é encerrado, sem apagar nada.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Visões salvas: monte os filtros da tela de Leads e guarde com um nome (botão Visões) para voltar a eles com um clique.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Cadências: a supervisão monta sequências de passos (ex.: dia 0 WhatsApp, dia 2 ligar, dia 5 visita) e aplica no lead pela ficha ou em vários leads pela seleção da lista. A cada contato registrado o próximo passo é marcado sozinho; falar com o responsável encerra a cadência.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Distribuição em rodízio: na seleção de leads, escolha \"Rodízio entre vendedores\" e marque quem participa. Quem tem menos leads abertos recebe primeiro.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Avisos de leads no sino: próximo passo para hoje ou atrasado, lead entregue e ainda não assumido (avisa também o superior), lead sem contato há dias e, toda segunda-feira, o resumo da semana. Os prazos ficam em Administração > Parâmetros e cada pessoa pode desligar em Meu perfil > Notificações.",
      },
      {
        tipo: "novidade",
        modulo: "Leads",
        texto:
          "Relatórios de Leads (CRM), só para supervisores e gerentes: equipe (recebidos, tempo até assumir e até o primeiro contato, conversões, atrasados), funil por etapa, tempo médio em cada etapa, conversão por origem e por município, motivos de perda, velocidade do primeiro contato × conversão, últimos 12 meses e orçamentos gerados a partir dos leads.",
      },
    ],
  },
  {
    versao: "2026.12.02-1738",
    notas: [
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Administração > Agente de IA: ao trocar o endereço do provedor ou dos embeddings, é preciso informar a chave de novo. A chave guardada só é usada no endereço em que foi cadastrada.",
      },
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Nova rodada de atualização de segurança dos componentes do sistema, incluindo a biblioteca de validação dos formulários.",
      },
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Link de aprovação do orçamento: o código do link passa a ficar protegido no banco de dados. Os links já enviados aos clientes continuam funcionando.",
      },
      {
        tipo: "melhoria",
        modulo: "Sistema",
        texto:
          "Mensagens de validação dos formulários em português também nos casos em que antes apareciam em inglês.",
      },
      {
        tipo: "correcao",
        modulo: "CRM",
        texto:
          "Mapa de Leads > Gerar leads na base da Receita: o painel agora pode ser redimensionado e os campos se reorganizam conforme a largura, sem ficar cortados.",
      },
      {
        tipo: "melhoria",
        modulo: "Sistema",
        texto:
          "Os painéis de filtros dos relatórios e de conexão do WhatsApp também podem ser redimensionados, e o de conexão passou a rolar em telas baixas. Os detalhes de notas, títulos e estoque se ajustam à largura do painel.",
      },
    ],
  },
  {
    versao: "2026.12.02-1620",
    notas: [
      {
        tipo: "melhoria",
        modulo: "Administração",
        texto:
          "Feriados: os feriados nacionais do ano seguinte passam a ser gerados sozinhos a partir de novembro, para todas as empresas. Os estaduais e municipais continuam sendo cadastrados em Administração > Feriados.",
      },
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Atualização de segurança dos componentes do sistema, com correções publicadas pelos fornecedores das bibliotecas usadas.",
      },
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Administração > WhatsApp: ao trocar o endereço do gateway, ou ao testar um endereço diferente do salvo, é preciso informar a Chave de API de novo. A chave guardada só é usada no endereço em que foi cadastrada.",
      },
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Aviso no celular: o sistema só aceita assinaturas dos serviços de notificação dos próprios navegadores.",
      },
      {
        tipo: "correcao",
        modulo: "Segurança",
        texto:
          "Administração > Geolocalização: os endereços dos serviços de mapa e de rotas precisam ser https públicos, e trocar o endereço da busca de coordenadas exige informar a chave de novo.",
      },
    ],
  },
  {
    versao: "2026.12.02-1529",
    notas: [
      {
        tipo: "novidade",
        modulo: "Sistema",
        texto:
          "Histórico de versões: veja o que mudou em cada atualização em Ajuda > Histórico de versões. Um aviso no menu da conta indica quando há novidades.",
      },
      {
        tipo: "melhoria",
        modulo: "Sistema",
        texto:
          "A versão em uso aparece no menu da conta e na página Sobre o sistema, para facilitar o contato com o suporte.",
      },
      {
        tipo: "melhoria",
        modulo: "Orçamentos",
        texto:
          "Na listagem, o selo Aprovado fica vermelho quando o pedido foi recusado na integração, para destacar o que precisa de correção.",
      },
    ],
  },
];

/** Versões já publicadas (sem o bloco pendente), mais recente primeiro. */
export const VERSOES_PUBLICADAS = HISTORICO_VERSOES.filter(
  (v) => v.versao !== VERSAO_A_PUBLICAR,
);

/** Data legível a partir da tag `yyyy.MM.dd-HHmm`; null se não for uma tag. */
export function dataDaVersao(versao: string): string | null {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})-(\d{2})(\d{2})$/.exec(versao);
  if (!m) return null;
  const data = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return data.toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const CHAVE_VISTA = "plataforma:historico-versoes:vista";

/** Há versão publicada que o usuário ainda não abriu neste navegador? */
export function haNovidadeNaoVista(): boolean {
  const ultima = VERSOES_PUBLICADAS[0]?.versao;
  if (!ultima) return false;
  try {
    return localStorage.getItem(CHAVE_VISTA) !== ultima;
  } catch {
    return false;
  }
}

export const EVENTO_NOVIDADES_VISTAS = "historico-versoes:vistas";

export function marcarNovidadesVistas(): void {
  const ultima = VERSOES_PUBLICADAS[0]?.versao;
  if (!ultima) return;
  try {
    localStorage.setItem(CHAVE_VISTA, ultima);
    window.dispatchEvent(new Event(EVENTO_NOVIDADES_VISTAS));
  } catch {
    // Navegador sem armazenamento local: o selo apenas não some.
  }
}
