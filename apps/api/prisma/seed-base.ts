/**
 * Seed base — limpa os dados e popula uma base mínima:
 *   - 1 empresa: BJSoftware
 *   - referências públicas do IBGE: países, UFs, municípios e CNAEs
 *   - 1 usuário Admin com acesso (perfil Administrador) a ela
 *
 * Idempotente: pode rodar várias vezes. LIMPA os dados de negócio/tenant antes
 * de popular (empresas, perfis, usuários, vínculos, produtos, refresh
 * tokens). A estrutura de menu/módulos/rotinas é reconstruída via upsert (as
 * permissões do Admin dependem das rotinas existirem).
 *
 * Rodar (a partir da raiz do repo):
 *   pnpm --filter @plataforma/api exec ts-node prisma/seed-base.ts
 *
 * ATENÇÃO: apaga todos os dados de negócio do banco apontado por DATABASE_URL.
 * Use apenas em desenvolvimento ou numa base que pode ser recriada.
 */
import { Acao, PrismaClient } from '@prisma/client';
import {
  ADMINISTRATIVO_PERMISSOES,
  GERENTE_PERMISSOES,
  MODULO,
  SUPERVISAO_PERMISSOES,
  ROTINAS_FORA_DO_DIRETOR,
  sincronizarEstrutura,
  VENDEDOR_PERMISSOES,
} from './catalogo-sistema';
import * as bcrypt from 'bcryptjs';
import { sincronizarReferenciasIbge } from './sync-ibge';

const prisma = new PrismaClient();

const SENHA_ADMIN = 'Admin@123';

const ADMIN = {
  nome: 'Administrador',
  email: 'admin@bjsoft.com.br',
};

interface EmpresaSeed {
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  alias: string;
  ePlataforma: boolean;
}

// CNPJs são placeholders — troque pelos reais quando tiver.
const EMPRESAS: EmpresaSeed[] = [
  {
    razaoSocial: 'BJSoftware LTDA',
    nomeFantasia: 'BJSoftware',
    cnpj: '11222333000181',
    alias: 'bjs',
    ePlataforma: true,
  },
];

const ACOES: Acao[] = [
  'visualizar',
  'cadastrar',
  'editar',
  'excluir',
  'importar',
  'exportar',
  'aprovar',
  'cancelar',
  'bloquear',
];

/**
 * Parâmetros que toda empresa nasce tendo (Administração > Parâmetros). Os
 * mesmos da migration 20260923162000_parametros_padrao_backfill — quem lê cada um
 * está no service correspondente (ex.: ORCAMENTO_DIAS_VALIDADE em
 * OrcamentoConfigService). O admin pode criar outros pela tela.
 */
const PARAMETROS_PADRAO = [
  // Central de Notas, fase 3b: coleta na SEFAZ. Espelha a migration
  // 20261212150000_central_notas_sefaz_coleta — nasce desligada.
  {
    parametro: 'SEFAZ_DFE_AMBIENTE',
    tipo: 'texto' as const,
    tamanho: 15,
    conteudo: '',
    descricao:
      'Central de Notas: busca na SEFAZ as NF-e e CT-e emitidos contra a empresa e manifesta Ciência da Operação — producao, homologacao ou vazio (desligado). Usa o certificado A1 de Administração > Empresas',
  },
  // 20261213100000_central_notas_data_inicial — vazio = sem limite.
  {
    parametro: 'SEFAZ_DFE_DATA_INICIAL',
    tipo: 'data' as const,
    tamanho: 10,
    conteudo: '',
    descricao:
      'Central de Notas: data de emissão a partir da qual a busca na SEFAZ traz NF-e e CT-e e manifesta Ciência da Operação. O que for emitido antes fica de fora. Vazio = sem limite',
  },
  // 20261216100000_central_notas_nfse — nasce desligada.
  {
    parametro: 'SEFAZ_DFE_NFSE',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Central de Notas: busca no portal nacional as NFS-e de serviços tomados pela empresa (true/false). Usa o ambiente de SEFAZ_DFE_AMBIENTE, que precisa estar ligado, a data inicial e o certificado A1',
  },
  // 20261213140000_central_notas_envio_automatico — um por tipo, desligados.
  {
    parametro: 'ERP_ENVIO_AUTO_NFE',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Central de Notas: envia a NF-e ao ERP sozinha quando o XML completo chega (true/false). Entra a nota autorizada, não lançada, não ignorada e com o emitente cadastrado. A que o ERP recusar fica com o motivo, para reenviar pela tela',
  },
  {
    parametro: 'ERP_ENVIO_AUTO_CTE',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Central de Notas: envia o CT-e ao ERP sozinho quando o XML chega (true/false). Só o frete de venda; o de compra é lançado pelo conhecimento de frete, vinculado à nota de entrada',
  },
  {
    parametro: 'ERP_ENVIO_AUTO_NFSE',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Central de Notas: envia a NFS-e ao ERP sozinha (true/false). Ainda sem efeito: a NFS-e já chega à Central, mas é lançada direto no ERP',
  },
  {
    parametro: 'ERP_ENVIO_AUTO_DESDE',
    tipo: 'data' as const,
    tamanho: 10,
    conteudo: '',
    descricao:
      'Central de Notas: data de emissão a partir da qual o envio automático ao ERP vale. Vazio = documentos emitidos nos últimos 30 dias',
  },
  // Entregas (docs/planos/2026-12-13-rastreio-transportadora.md). Espelha a
  // migration 20261213160000_rastreio_transportadora.
  {
    parametro: 'RASTREIO_ENTREGA_ATIVO',
    tipo: 'booleano' as const,
    conteudo: 'false',
    descricao:
      'Entregas: consulta sozinha o andamento das notas de venda e de compra que vão por transportadora (true/false). Envia a chave da NF-e ao serviço de rastreio SSW, usado pelas transportadoras',
  },
  {
    parametro: 'RASTREIO_ENTREGA_DIAS',
    tipo: 'numero' as const,
    conteudo: '30',
    descricao:
      'Entregas: por quantos dias, a partir da emissão, a nota ainda não entregue continua sendo consultada',
  },
  {
    parametro: 'ENTREGA_PROPRIA_NOMES',
    tipo: 'texto' as const,
    tamanho: 500,
    conteudo: 'NOSSO CARRO;VEICULO PROPRIO;CARRO PROPRIO',
    descricao:
      'Entregas: nomes de transportadora que significam entrega própria, separados por ponto e vírgula. Transportadora com o CNPJ de uma empresa do grupo já conta como entrega própria',
  },
  // Espelham a migration 20261213170000_rastreio_fl_tragetta.
  {
    parametro: 'RASTREIO_FL_CNPJ',
    tipo: 'texto' as const,
    tamanho: 20,
    conteudo: '',
    descricao:
      'Entregas: CNPJ de acesso ao rastreio da transportadora FL / Tragetta. Vazio = não consulta essa transportadora',
  },
  {
    parametro: 'RASTREIO_FL_SENHA',
    tipo: 'senha' as const,
    tamanho: 200,
    conteudo: '',
    descricao:
      'Entregas: senha de acesso ao rastreio da transportadora FL / Tragetta',
  },
  // CNPJ e senha do site do SSW (pagador): traz o comprovante de entrega.
  // Espelham a migration 20261218140000_rastreio_ssw_senha.
  {
    parametro: 'RASTREIO_SSW_CNPJ',
    tipo: 'texto' as const,
    tamanho: 20,
    conteudo: '',
    descricao:
      'Entregas: CNPJ de acesso ao rastreio com senha do SSW. Vazio = o CNPJ da empresa',
  },
  {
    parametro: 'RASTREIO_SSW_SENHA',
    tipo: 'senha' as const,
    tamanho: 200,
    conteudo: '',
    descricao:
      'Entregas: senha do rastreio do SSW (a do site ssw.inf.br). Com ela vem o comprovante de entrega. Vazio = só o rastreio aberto',
  },
  // Caixa das faturas das transportadoras (canhoto pelo e-mail do SSW).
  // Espelham a migration 20261218130000_frete_email_caixa.
  {
    parametro: 'FRETE_EMAIL_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Entregas: ler a caixa que recebe as faturas das transportadoras e anexar a foto do canhoto às notas',
  },
  {
    parametro: 'FRETE_EMAIL_HOST',
    tipo: 'texto' as const,
    tamanho: 120,
    conteudo: '',
    descricao:
      'Entregas: servidor de leitura (IMAP) da caixa das faturas das transportadoras',
  },
  {
    parametro: 'FRETE_EMAIL_PORTA',
    tipo: 'numero' as const,
    tamanho: 5,
    conteudo: '993',
    descricao: 'Entregas: porta do servidor de leitura da caixa das faturas',
  },
  {
    parametro: 'FRETE_EMAIL_USUARIO',
    tipo: 'texto' as const,
    tamanho: 120,
    conteudo: '',
    descricao:
      'Entregas: usuário (e-mail) da caixa das faturas das transportadoras',
  },
  {
    parametro: 'FRETE_EMAIL_SENHA',
    tipo: 'senha' as const,
    tamanho: 200,
    conteudo: '',
    descricao: 'Entregas: senha da caixa das faturas das transportadoras',
  },
  // Resumo comercial por e-mail (docs/planos/2026-12-03-resumo-por-email.md).
  // Espelha a migration 20261204100000_resumo_email.
  {
    parametro: 'RESUMO_EMAIL_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Envia o resumo comercial por e-mail (Administração > E-mail, Envios automáticos)',
  },
  {
    parametro: 'RESUMO_VENDEDOR_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Resumo por e-mail: envia ao vendedor o resumo da carteira dele',
  },
  {
    parametro: 'RESUMO_SUPERVISOR_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Resumo por e-mail: envia ao supervisor o resumo da equipe',
  },
  {
    parametro: 'RESUMO_GERENTE_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Resumo por e-mail: envia ao gerente o resumo da equipe',
  },
  {
    parametro: 'RESUMO_DIRETORIA_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Resumo por e-mail: envia o resumo da empresa a quem tem carteira completa e não é vendedor (diretoria)',
  },
  {
    parametro: 'RESUMO_VENDEDOR_PERIODICIDADE',
    tipo: 'texto' as const,
    tamanho: 10,
    conteudo: 'semanal',
    descricao: 'Resumo por e-mail do vendedor: diaria, semanal ou mensal',
  },
  {
    parametro: 'RESUMO_VENDEDOR_DIA',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '1',
    descricao:
      'Resumo por e-mail do vendedor: dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)',
  },
  {
    parametro: 'RESUMO_SUPERVISOR_PERIODICIDADE',
    tipo: 'texto' as const,
    tamanho: 10,
    conteudo: 'semanal',
    descricao:
      'Resumo por e-mail do supervisor: diaria, semanal ou mensal',
  },
  {
    parametro: 'RESUMO_GERENTE_PERIODICIDADE',
    tipo: 'texto' as const,
    tamanho: 10,
    conteudo: 'semanal',
    descricao:
      'Resumo por e-mail do gerente: diaria, semanal ou mensal',
  },
  {
    parametro: 'RESUMO_DIRETORIA_PERIODICIDADE',
    tipo: 'texto' as const,
    tamanho: 10,
    conteudo: 'semanal',
    descricao:
      'Resumo por e-mail da diretoria: diaria, semanal ou mensal',
  },
  {
    parametro: 'RESUMO_SUPERVISOR_DIA',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '1',
    descricao:
      'Resumo por e-mail do supervisor: dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)',
  },
  {
    parametro: 'RESUMO_GERENTE_DIA',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '1',
    descricao:
      'Resumo por e-mail do gerente: dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)',
  },
  {
    parametro: 'RESUMO_DIRETORIA_DIA',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '1',
    descricao:
      'Resumo por e-mail da diretoria: dia da semana (1 = segunda ... 5 = sexta) ou do mês (1 a 28)',
  },
  {
    parametro: 'RESUMO_HORA',
    tipo: 'texto' as const,
    tamanho: 5,
    conteudo: '08:00',
    descricao: 'Resumo por e-mail: hora do envio (HH:MM)',
  },
  {
    parametro: 'RESUMO_VENDEDOR_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo:
      'metas,evolucao,cobertura,oportunidades,risco,comodato,leads,orcamentos,agenda',
    descricao:
      'Resumo por e-mail do vendedor: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  {
    parametro: 'RESUMO_SUPERVISOR_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo:
      'metas,evolucao,cobertura,oportunidades,risco,comodato,leads,orcamentos,atendimento',
    descricao:
      'Resumo por e-mail do supervisor: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  {
    parametro: 'RESUMO_GERENTE_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo:
      'metas,evolucao,cobertura,oportunidades,risco,comodato,leads,orcamentos,atendimento',
    descricao:
      'Resumo por e-mail do gerente: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  {
    parametro: 'RESUMO_DIRETORIA_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo:
      'metas,evolucao,cobertura,oportunidades,risco,comodato,leads,orcamentos,atendimento',
    descricao:
      'Resumo por e-mail da diretoria: itens (metas, evolucao, cobertura, oportunidades, risco, comodato, leads, orcamentos, atendimento, agenda)',
  },
  {
    parametro: 'RESUMO_COBERTURA_DIAS',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '30',
    descricao: 'Resumo por e-mail: janela da cobertura de carteira, em dias',
  },
  // Aniversário e metas (docs/planos/2026-12-04-emails-aniversario-metas.md).
  // Espelha a migration 20261204210000_emails_aniversario_metas.
  {
    parametro: 'RESUMO_ANIV_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'E-mail de feliz aniversário a vendedor, supervisor e gerente (data do cadastro de Vendedores)',
  },
  {
    parametro: 'RESUMO_ANIV_HORA',
    tipo: 'texto' as const,
    tamanho: 5,
    conteudo: '08:00',
    descricao: 'E-mail de aniversário: hora do envio no dia (HH:MM)',
  },
  {
    parametro: 'RESUMO_ANIV_MENSAGEM',
    tipo: 'texto' as const,
    tamanho: 1000,
    conteudo: '',
    descricao: 'E-mail de aniversário: mensagem (vazio usa a padrão)',
  },
  {
    parametro: 'RESUMO_METAS_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'E-mail de acompanhamento das metas: vendedor (a dele) e supervisão (a equipe)',
  },
  {
    parametro: 'RESUMO_METAS_HORA',
    tipo: 'texto' as const,
    tamanho: 5,
    conteudo: '08:00',
    descricao: 'E-mail de acompanhamento das metas: hora do envio (HH:MM)',
  },
  {
    parametro: 'RESUMO_METAS_DIA_MEIO',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '15',
    descricao:
      'E-mail de acompanhamento das metas: dia do envio do meio do mês (vai no dia útil seguinte se cair em fim de semana ou feriado)',
  },
  {
    parametro: 'RESUMO_METAS_DIAS_FINAIS',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '5',
    descricao:
      'E-mail de acompanhamento das metas: envio diário nos N últimos dias úteis do mês',
  },
  {
    parametro: 'RESUMO_METAS_VENDEDOR_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'E-mail de acompanhamento das metas: envia do vendedor',
  },
  {
    parametro: 'RESUMO_METAS_VENDEDOR_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo: 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana',
    descricao:
      'E-mail de acompanhamento das metas do vendedor: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)',
  },
  {
    parametro: 'RESUMO_METAS_SUPERVISOR_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'E-mail de acompanhamento das metas: envia do supervisor',
  },
  {
    parametro: 'RESUMO_METAS_SUPERVISOR_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo: 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana',
    descricao:
      'E-mail de acompanhamento das metas do supervisor: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)',
  },
  {
    parametro: 'RESUMO_METAS_GERENTE_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'E-mail de acompanhamento das metas: envia do gerente',
  },
  {
    parametro: 'RESUMO_METAS_GERENTE_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo: 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana',
    descricao:
      'E-mail de acompanhamento das metas do gerente: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)',
  },
  {
    parametro: 'RESUMO_METAS_DIRETORIA_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao: 'E-mail de acompanhamento das metas: envia da diretoria',
  },
  {
    parametro: 'RESUMO_METAS_DIRETORIA_ITENS',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo: 'meta,falta,semana,projecao,grafico,semanas,vendedores,vendedorSemana',
    descricao:
      'E-mail de acompanhamento das metas da diretoria: itens (meta, falta, semana, projecao, grafico, semanas, vendedores, vendedorSemana)',
  },
  // Espelha a migration 20261215180000_resumo_email_central.
  {
    parametro: 'RESUMO_CENTRAL_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'E-mail da Central de Notas: NF-e e CT-e enviados ao ERP no dia anterior, com DANFE/DACTE e XML',
  },
  {
    parametro: 'RESUMO_CENTRAL_HORA',
    tipo: 'texto' as const,
    tamanho: 5,
    conteudo: '08:00',
    descricao: 'E-mail da Central de Notas: hora do envio (HH:MM)',
  },
  {
    parametro: 'RESUMO_CENTRAL_USUARIOS',
    tipo: 'texto' as const,
    tamanho: null,
    conteudo: '',
    descricao:
      'E-mail da Central de Notas: quem recebe (escolha em Administração > E-mail, Envios automáticos)',
  },
  // Espelha a migration 20261215200000_transportadoras_entregas.
  {
    parametro: 'RESUMO_CENTRAL_MENSAL_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'E-mail da Central de Notas: no primeiro dia útil do mês, os documentos do mês anterior sem lançamento no ERP',
  },
  // Espelha a migration 20261217230000_documento_cancelado_aviso.
  {
    parametro: 'RESUMO_CENTRAL_CANCELADAS_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao:
      'Central de Notas: avisa no sino e por e-mail o documento cancelado na SEFAZ que já foi ao ERP, e repete por dia útil enquanto estiver classificado',
  },
  {
    parametro: 'RESUMO_CENTRAL_USUARIOS_CANCELADAS',
    tipo: 'texto' as const,
    tamanho: null,
    conteudo: '',
    descricao:
      'Central de Notas: quem é avisado do documento cancelado já enviado ao ERP (escolha em Administração > E-mail, Envios automáticos)',
  },
  // Espelha a migration 20261215240000_resumo_email_fretes.
  {
    parametro: 'RESUMO_HISTORICO_MESES',
    tipo: 'numero' as const,
    tamanho: 2,
    conteudo: '6',
    descricao:
      'Resumo por e-mail: meses de histórico de envios guardados (1 a 60); o mais antigo é apagado',
  },
  {
    parametro: 'EMAIL_ABERTURA_EQUIPE',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Registra data e hora de abertura dos e-mails da equipe, por uma imagem no e-mail (true/false)',
  },
  {
    parametro: 'RESUMO_FRETES_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'E-mail de fretes: notas em atraso ou com ocorrência na transportadora',
  },
  {
    parametro: 'RESUMO_FRETES_HORA',
    tipo: 'texto' as const,
    tamanho: 5,
    conteudo: '08:00',
    descricao: 'E-mail de fretes: hora do envio (HH:MM)',
  },
  {
    parametro: 'RESUMO_FRETES_USUARIOS',
    tipo: 'texto' as const,
    tamanho: null,
    conteudo: '',
    descricao:
      'E-mail de fretes: quem recebe (escolha em Administração > E-mail, Envios automáticos)',
  },
  // Avisos de leads no sino (docs/planos/2026-12-03-trabalhar-o-lead.md, Fase 3).
  // Espelha a migration 20261203220000_lead_cadencias_avisos.
  {
    parametro: 'LEAD_AVISOS_LIGADOS',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao:
      'Avisos de leads no sino: próximo passo vencido, lead entregue e não assumido, lead sem contato e o resumo da semana',
  },
  {
    parametro: 'LEAD_AVISO_NAO_ASSUMIDO_HORAS',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '24',
    descricao:
      'Horas depois da entrega sem o vendedor assumir o lead para avisar o vendedor e o superior dele',
  },
  {
    parametro: 'LEAD_AVISO_PARADO_DIAS',
    tipo: 'numero' as const,
    tamanho: null,
    conteudo: '7',
    descricao:
      'Dias sem contato registrado para avisar o vendedor de que o lead está parado',
  },
  {
    parametro: 'ARMAZEM_PADRAO',
    tipo: 'texto' as const,
    tamanho: 30,
    conteudo: null,
    descricao:
      'Chave de integração ou código ERP do armazém usado quando armazemChave vier vazio',
  },
  {
    parametro: 'TABELA_PRECO_PADRAO',
    tipo: 'texto' as const,
    tamanho: 30,
    conteudo: null,
    descricao:
      'Chave de integração ou código ERP da tabela de preço padrão da empresa',
  },
  {
    parametro: 'TABELA_PRECO_CAPITAL',
    tipo: 'texto' as const,
    tamanho: 30,
    conteudo: null,
    descricao:
      'Chave de integração ou código ERP da tabela de preço usada para clientes da Capital',
  },
  {
    parametro: 'TABELA_PRECO_INTERIOR',
    tipo: 'texto' as const,
    tamanho: 30,
    conteudo: null,
    descricao:
      'Chave de integração ou código ERP da tabela de preço usada para clientes do Interior',
  },
  {
    parametro: 'ORCAMENTO_DIAS_VALIDADE',
    tipo: 'numero' as const,
    tamanho: 3,
    conteudo: '30',
    descricao: 'Dias somados à emissão para sugerir a validade do orçamento',
  },
  {
    parametro: 'ORCAMENTO_EXIBIR_FOTOS_PRODUTOS',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Exibe a foto principal dos produtos nas propostas de orçamento',
  },
  {
    parametro: 'ORCAMENTO_ALTERA_TABELA_PRECO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Permite ao vendedor trocar a tabela de preços no orçamento; falso usa sempre a do cadastro do cliente',
  },
  {
    parametro: 'ORCAMENTO_LINK_URL_BASE',
    tipo: 'texto' as const,
    tamanho: 200,
    conteudo: null,
    descricao:
      'Endereço base do link do orçamento enviado ao cliente (ex.: https://plataforma.empresa.com.br); vazio usa o endereço do sistema',
  },
  {
    parametro: 'CLIENTE_CAMPOS_OBRIGATORIOS_ERP',
    tipo: 'texto' as const,
    tamanho: 500,
    conteudo: 'razaoSocial,nomeFantasia,cnpjCpf,endereco,municipio,uf',
    descricao:
      'Campos que a inclusão do cliente no ERP exige (separados por vírgula); conferidos ao efetivar orçamento de cliente que ainda não está no ERP. Aceita: razaoSocial, nomeFantasia, cnpjCpf, inscricaoEstadual, inscricaoMunicipal, endereco, complemento, bairro, municipio, uf, cep, contato, email, telefone, celular, vendedorId, tabelaPrecoId, condicaoPagamentoId',
  },
  {
    parametro: 'DESCONTO_ACIMA_LIMITE_BLOQUEIA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Recusa a gravação do orçamento com desconto acima do limite da regra; falso apenas avisa na tela',
  },
  {
    parametro: 'CONSULTA_VENDAS_BASE_VENDEDOR',
    tipo: 'texto' as const,
    tamanho: 10,
    conteudo: 'nota',
    descricao:
      'Vendedor considerado nas Consultas de venda: nota (quem vendeu) ou cliente (titular da carteira)',
  },
  {
    parametro: 'DASHBOARD_GERENCIAL_HIERARQUIA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao:
      'Agrupa o Dashboard Gerencial pela hierarquia comercial (gerente, supervisor e seus vendedores); falso mostra a lista plana',
  },
  {
    parametro: 'RELATORIO_VENDAS_QUEBRA_VENDEDOR',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao:
      'Agrupa a grade de Vendas por vendedor (mensal) por vendedor, com subtotal; falso mostra só o cliente, somado entre vendedores',
  },
  {
    parametro: 'VENDAS_SERIES_NOTA',
    tipo: 'texto' as const,
    tamanho: 30,
    conteudo: null,
    descricao:
      'Séries de nota de saída que contam como venda nos Dashboards e Consultas, separadas por vírgula (ex.: 1 ou 1,3); vazio considera todas',
  },
  {
    parametro: 'COMISSAO_OCULTA_PARA_TODOS',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Esconde os valores de comissão de todos os perfis, ignorando a permissão comissao.visualizar',
  },
  {
    parametro: 'SMTP_HOST',
    tipo: 'texto' as const,
    tamanho: 120,
    conteudo: null,
    descricao: 'Servidor de e-mail; vazio usa a configuração do servidor',
  },
  {
    parametro: 'SMTP_PORTA',
    tipo: 'numero' as const,
    tamanho: 5,
    conteudo: null,
    descricao: 'Porta do servidor de e-mail (ex.: 587)',
  },
  {
    parametro: 'SMTP_SEGURO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao: 'Conexão SSL/TLS direta com o servidor de e-mail',
  },
  {
    parametro: 'SMTP_USUARIO',
    tipo: 'texto' as const,
    tamanho: 120,
    conteudo: null,
    descricao: 'Usuário de autenticação no servidor de e-mail',
  },
  {
    parametro: 'SMTP_SENHA',
    tipo: 'senha' as const,
    tamanho: 120,
    conteudo: null,
    descricao: 'Senha de autenticação no servidor de e-mail',
  },
  {
    parametro: 'SMTP_REMETENTE',
    tipo: 'texto' as const,
    tamanho: 150,
    conteudo: null,
    descricao: 'Endereço exibido como remetente dos e-mails',
  },
  // Limite da sessão, em horas desde o login (0 não desconecta). Celular sem
  // limite: os avisos do aparelho param quando a sessão encerra.
  {
    parametro: 'SESSAO_HORAS_COMPUTADOR',
    tipo: 'numero' as const,
    tamanho: 4,
    conteudo: '12',
    descricao:
      'Horas, desde o login, até o sistema desconectar no computador (0 não desconecta)',
  },
  {
    parametro: 'SESSAO_HORAS_CELULAR',
    tipo: 'numero' as const,
    tamanho: 4,
    conteudo: '0',
    descricao:
      'Horas, desde o login, até o sistema desconectar no celular (0 não desconecta)',
  },
  // Política de senha, por empresa. Era uma tabela singleton **global** com
  // tela própria; virou parâmetro em 2026-08-26, por decisão do usuário. Quem
  // lê é o PoliticaSenhaService, e para um usuário em mais de uma empresa vale
  // a combinação **mais restritiva** das políticas dele — a conta é uma só.
  //
  // Zero quer dizer "sem limite" em tamanho máximo, expiração e histórico: a
  // tela de Parâmetros não tem campo vazio, só número.
  {
    parametro: 'SENHA_TAMANHO_MINIMO',
    tipo: 'numero' as const,
    tamanho: 2,
    conteudo: '8',
    descricao: 'Mínimo de caracteres da senha',
  },
  {
    parametro: 'SENHA_TAMANHO_MAXIMO',
    tipo: 'numero' as const,
    tamanho: 3,
    conteudo: '0',
    descricao: 'Máximo de caracteres da senha; 0 = sem limite',
  },
  {
    parametro: 'SENHA_EXIGIR_MAIUSCULA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Exige ao menos uma letra maiúscula na senha',
  },
  {
    parametro: 'SENHA_EXIGIR_MINUSCULA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao: 'Exige ao menos uma letra minúscula na senha',
  },
  {
    parametro: 'SENHA_EXIGIR_NUMERO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Exige ao menos um número na senha',
  },
  {
    parametro: 'SENHA_EXIGIR_ESPECIAL',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao: 'Exige ao menos um caractere especial na senha',
  },
  {
    parametro: 'SENHA_DIAS_PARA_EXPIRAR',
    tipo: 'numero' as const,
    tamanho: 4,
    conteudo: '0',
    descricao: 'Dias até a senha expirar e exigir troca; 0 = nunca expira',
  },
  {
    parametro: 'SENHA_HISTORICO_QUANTIDADE',
    tipo: 'numero' as const,
    tamanho: 2,
    conteudo: '0',
    descricao:
      'Quantas senhas anteriores não podem ser reutilizadas; 0 = não valida',
  },
  {
    parametro: 'SENHA_TENTATIVAS_ANTES_BLOQUEIO',
    tipo: 'numero' as const,
    tamanho: 2,
    conteudo: '5',
    descricao: 'Tentativas de login sem sucesso antes de bloquear a conta',
  },
  {
    parametro: 'SENHA_MINUTOS_BLOQUEIO',
    tipo: 'numero' as const,
    tamanho: 4,
    conteudo: '15',
    descricao: 'Minutos que a conta fica bloqueada após exceder as tentativas',
  },
  {
    // Gravado pela integração (POST /integracao/comunicacao) no fim de cada
    // execução de envio e retorno do ERP; ISO 8601, hora do servidor.
    parametro: 'ULTIMA_COMUNICACAO_ERP',
    tipo: 'data' as const,
    tamanho: null,
    conteudo: null,
    descricao:
      'Data e hora da última comunicação do ERP com a plataforma (gravada pela integração)',
  },
  // SMS pela iAgente (docs/planos/2026-10-01-sms-iagente.md). O aviso
  // automático nasce desligado: manda SMS a cliente sem ninguém clicar.
  {
    parametro: 'EMAIL_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Habilita o envio de e-mail nesta empresa',
  },
  {
    parametro: 'EMAIL_DOCUMENTOS',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Permite enviar DANFE e XML por e-mail ao cliente',
  },
  {
    parametro: 'EMAIL_BOLETO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Permite enviar boleto por e-mail ao cliente',
  },
  {
    parametro: 'EMAIL_COBRANCA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Permite enviar cobrança de títulos vencidos por e-mail',
  },
  {
    parametro: 'EMAIL_SENHA_PROVISORIA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Envia a senha provisória do vendedor por e-mail',
  },
  {
    parametro: 'SMS_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao: 'Habilita o envio de SMS pela iAgente nesta empresa',
  },
  {
    parametro: 'SMS_BOLETO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao:
      'Permite enviar boleto por SMS (valor, vencimento e linha digitável)',
  },
  {
    parametro: 'SMS_COBRANCA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Permite enviar cobrança de títulos vencidos por SMS',
  },
  {
    parametro: 'SMS_MENSAGEM_LIVRE',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Permite enviar mensagem livre por SMS ao cliente',
  },
  {
    parametro: 'SMS_SENHA_PROVISORIA',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'true',
    descricao: 'Envia a senha provisória do vendedor também por SMS',
  },
  {
    parametro: 'SMS_TOKEN',
    tipo: 'senha' as const,
    tamanho: 200,
    conteudo: null,
    descricao:
      'Token da API de SMS da iAgente (sk_live_...), gerado no painel da iAgente',
  },
  {
    parametro: 'SMS_AVISO_VENCIMENTO_ATIVO',
    tipo: 'booleano' as const,
    tamanho: null,
    conteudo: 'false',
    descricao:
      'Envia SMS automático ao cliente antes e depois do vencimento do título (das 8h às 18h)',
  },
  {
    parametro: 'SMS_AVISO_DIAS_ANTES',
    tipo: 'numero' as const,
    tamanho: 2,
    conteudo: '2',
    descricao: 'Dias antes do vencimento para o aviso por SMS; 0 = não avisa',
  },
  {
    parametro: 'SMS_AVISO_DIAS_DEPOIS',
    tipo: 'numero' as const,
    tamanho: 2,
    conteudo: '3',
    descricao:
      'Dias depois do vencimento para o aviso de atraso por SMS; 0 = não avisa',
  },
];

/**
 * Rotinas que o Diretor **não** recebe.
 *
 * O Diretor tem acesso irrestrito ao dado comercial, mas não à administração
 * do sistema. Isso era uma lista de códigos escrita à mão, e o problema dela
 * não era o conteúdo: era a direção. Toda rotina de Administração criada
 * depois nascia **liberada** para o Diretor até alguém lembrar de vir aqui —
 * e quatro já haviam escapado (`agente-config`, que guarda a chave da API de
 * IA; `whatsapp-config`; `contas-bancarias`; `comunicados`).
 *
 * Agora a regra se deduz do lugar da rotina: **está sob o módulo
 * Administração, o Diretor não tem**. Rotina nova de administração nasce
 * fechada, sem depender de memória.
 *
 * Esta lista ficou só para o que é sensível **fora** daquele módulo, onde a
 * dedução não alcança.
 */

async function limparDados() {
  // Ordem respeita as FKs. usuarioEmpresa e vendedor têm auto-referência
  // (superiorId): zera antes de apagar para não
  // violar a constraint.
  // Filhas de Cliente e resultados derivados: apagadas antes de `cliente` e de
  // `produto`, que elas referenciam.
  await prisma.sugestaoCompraGerada.deleteMany();
  await prisma.clienteHistorico.deleteMany();
  await prisma.clienteAlteracao.deleteMany();
  await prisma.clienteCnae.deleteMany();
  // Conversas do agente, ferramentas e a configuração dele (referenciam empresa).
  await prisma.$executeRawUnsafe('DELETE FROM "agente_ferramenta_auditoria"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_ferramenta_perfis"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_ferramentas"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_credenciais"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_anexos"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_mensagens"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_conversas"');
  await prisma.$executeRawUnsafe('DELETE FROM "agente_config"');
  await prisma.notaSaidaItem.deleteMany();
  await prisma.notaSaida.deleteMany();
  await prisma.tituloReceber.deleteMany();
  await prisma.estoque.deleteMany();
  await prisma.tabelaPrecoItem.deleteMany();
  await prisma.tabelaPreco.deleteMany();
  await prisma.objetivoVendedorCategoria.deleteMany();
  await prisma.objetivoVendedorMes.deleteMany();
  await prisma.atividade.deleteMany();
  await prisma.orcamentoItem.deleteMany();
  await prisma.orcamento.deleteMany();
  await prisma.oportunidade.deleteMany();
  await prisma.cliente.deleteMany();
  await prisma.whatsappReacao.deleteMany();
  await prisma.whatsappMensagemAgendada.deleteMany();
  await prisma.whatsappMensagem.deleteMany();
  await prisma.whatsappConversa.deleteMany();
  await prisma.whatsappSessao.deleteMany();
  await prisma.vendedor.updateMany({
    data: { superiorId: null },
  });
  await prisma.aniversariante.deleteMany();
  await prisma.vendedor.deleteMany();
  await prisma.produto.deleteMany();
  // Depois de produtos e itens, que apontam para a regra.
  await prisma.regraDescontoFaixa.deleteMany();
  await prisma.regraDesconto.deleteMany();
  // Auxiliares por empresa (categoria tem auto-referência categoriaPaiId).
  // Os auxiliares globais (estados, municípios, ceps, países, cnaes) não são
  // limpos: não referenciam empresa e sobrevivem ao re-seed, como menus.
  await prisma.categoria.updateMany({ data: { categoriaPaiId: null } });
  await prisma.categoria.deleteMany();
  await prisma.condicaoPagamento.deleteMany();
  await prisma.armazem.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.senhaHistorico.deleteMany();
  // Auditoria de acesso e horário de trabalho referenciam `usuarios` — sem
  // limpar aqui, o `usuario.deleteMany()` lá embaixo viola
  // `sessoes_usuarioId_fkey` e o seed morre no MEIO da limpeza, deixando a
  // base sem perfis, sem vínculos e sem dado de negócio.
  await prisma.refreshToken.deleteMany({ where: { sessaoId: { not: null } } });
  await prisma.sessao.deleteMany();
  await prisma.acessoLog.deleteMany();
  await prisma.usuarioHorario.deleteMany();
  await prisma.notificacao.deleteMany();
  await prisma.tourExecucao.deleteMany();
  // O documento publicado é catálogo global e permanece; somente as
  // evidências dos usuários recriados por este seed precisam ser removidas.
  await prisma.termoAceite.deleteMany();
  await prisma.usuario.updateMany({ data: { superiorId: null } });
  await prisma.usuarioEmpresa.deleteMany();
  // Limpeza pontual: "Itens de NF de Saída" foi unificado dentro do
  // mestre-detalhe de Notas de Saída — remove a rotina/menu órfãos de bases
  // já seedadas (bootstrapMenu só faz upsert, não apaga o que saiu da lista).
  await prisma.rotina.deleteMany({ where: { codigo: 'itens-nota-saida' } });
  await prisma.menu.deleteMany({ where: { id: 'seed-menu-itens-nota-saida' } });
  await prisma.usuario.deleteMany();
  await prisma.clienteCampoConfig.deleteMany();
  await prisma.orcamentoConfig.deleteMany();
  await prisma.parametroEmpresa.deleteMany();
  // Chaves da API de integração e configurações do portal/whatsapp também apontam para empresa.
  await prisma.integracaoApiKey.deleteMany();
  await prisma.portalClienteConfig.deleteMany();
  await prisma.portalClienteHabilitacao.deleteMany();
  await prisma.portalClientePerfilPermissao.deleteMany();
  await prisma.portalClientePerfil.deleteMany();
  await prisma.whatsappConfig.deleteMany();
  await prisma.comunicadoPerfil.deleteMany();
  await prisma.comunicado.deleteMany();
  // Perfil depois de usuário e de comunicado_perfis, que apontam para ele
  // (`usuarios.perfilId`). Na ordem inversa a limpeza morria em
  // `usuarios_perfilId_fkey` sempre que a base já tinha um usuário — em
  // 2026-10-09, o de um seed anterior que caiu no meio.
  await prisma.perfilPermissao.deleteMany();
  await prisma.perfil.deleteMany();
  await prisma.contaBancaria.deleteMany();
  await prisma.produtoFoto.deleteMany();
  await prisma.produtoCampoValor.deleteMany();
  await prisma.produtoCampo.deleteMany();
  await prisma.produtoRelacionado.deleteMany();
  await prisma.produtoFichaImportacao.deleteMany();
  await prisma.produtoFichaTrecho.deleteMany();
  await prisma.produtoFicha.deleteMany();
  await prisma.clienteContato.deleteMany();
  await prisma.emailEnviado.deleteMany();
  await prisma.resumoEmailEnvio.deleteMany();
  await prisma.empresaHorarioAtendimento.deleteMany();
  await prisma.feriado.deleteMany();
  await prisma.notaEntrada.deleteMany();
  await prisma.fornecedor.deleteMany();
  await prisma.whatsappContato.deleteMany();
  await prisma.whatsappTemplate.deleteMany();
  await prisma.whatsappRecadoDestinatario.deleteMany();
  await prisma.whatsappRecadoInterno.deleteMany();
  await prisma.whatsappVinculoFuncionario.deleteMany();
  await prisma.lead.deleteMany();
  await prisma.empresa.deleteMany();
  // Depois das empresas e dos usuários, que apontam para o grupo.
  await prisma.grupoEconomico.deleteMany();
}

/**
 * Módulos, menus e rotinas saem de `catalogo-sistema.ts`, que é a definição
 * única — o mesmo arquivo que o `sincronizar-catalogo.ts` aplica numa base já
 * existente. Este seed **não repete a lista**: repetir foi o que fez as duas
 * versões divergirem, e é o que a auditoria de 2026-08-25 encontrou três vezes.
 */
async function bootstrapMenu() {
  await sincronizarEstrutura(prisma);

  // O módulo do menu vem junto: é dele que se deduz o que o Diretor não recebe
  // (ver bootstrapPerfilDiretor).
  return prisma.rotina.findMany({
    where: { deletedAt: null },
    include: { menu: { select: { moduloId: true } } },
  });
}

// Perfil é global (ver migration perfil_global) — Administrador e Vendedor
// são criados uma única vez, compartilhados por todas as empresas.
async function bootstrapPerfis(rotinas: { id: string; codigo: string }[]) {
  // Administrador da Plataforma: acesso total (mesmas permissões do
  // Administrador Empresa) + administraPlataforma, que libera o
  // PlatformAdminGuard e a área /plataforma (empresas de qualquer tenant,
  // catálogo global, promover outros admins). Veio do antigo
  // Usuario.administradorPlataforma — ver o comentário da coluna no schema.
  const perfilAdminPlataforma = await prisma.perfil.create({
    data: {
      nome: 'Administrador da Plataforma',
      tipo: 'plataforma',
      descricao:
        'Acesso total ao sistema e à administração da plataforma (todas as empresas)',
      sistemaBase: true,
      administraPlataforma: true,
    },
  });
  await prisma.perfilPermissao.createMany({
    data: rotinas.flatMap((rotina) =>
      ACOES.map((acao) => ({
        perfilId: perfilAdminPlataforma.id,
        rotinaId: rotina.id,
        acao,
        permitido: true,
      })),
    ),
    skipDuplicates: true,
  });

  // Administrador Empresa: acesso total (todas as ações em todas as rotinas)
  // dentro da própria empresa. sistemaBase = perfil protegido/base do
  // sistema; não tem administraPlataforma — não alcança outras empresas nem
  // o catálogo global (ver PlatformAdminGuard).
  const perfilAdmin = await prisma.perfil.create({
    data: {
      nome: 'Administrador Empresa',
      tipo: 'administrador',
      descricao:
        'Perfil com acesso total ao sistema, dentro da própria empresa',
      sistemaBase: true,
    },
  });
  await prisma.perfilPermissao.createMany({
    data: rotinas.flatMap((rotina) =>
      ACOES.map((acao) => ({
        perfilId: perfilAdmin.id,
        rotinaId: rotina.id,
        acao,
        permitido: true,
      })),
    ),
    skipDuplicates: true,
  });

  // Administrativo: retaguarda comercial — cadastros, financeiro, consultas
  // gerenciais e aprovação de alterações de cliente (ver
  // ADMINISTRATIVO_PERMISSOES). Sem cadastro de Vendedor, então
  // resolverEscopoVendedores devolve "sem restrição" para ele.
  const perfilAdministrativo = await prisma.perfil.create({
    data: {
      nome: 'Administrativo',
      tipo: 'administrativo',
      descricao:
        'Cadastros, financeiro e consultas gerenciais, sem administração do sistema',
      sistemaBase: false,
      // Sem a marca, quem não tem Vendedor ligado não vê cliente nenhum.
      carteiraCompleta: true,
    },
  });
  await prisma.perfilPermissao.createMany({
    data: rotinas
      .filter((rotina) => rotina.codigo in ADMINISTRATIVO_PERMISSOES)
      .flatMap((rotina) =>
        ADMINISTRATIVO_PERMISSOES[rotina.codigo].map((acao) => ({
          perfilId: perfilAdministrativo.id,
          rotinaId: rotina.id,
          acao,
          permitido: true,
        })),
      ),
    skipDuplicates: true,
  });

  // Vendedor: acesso à carteira de clientes + consultas comerciais (ver
  // VENDEDOR_PERMISSOES).
  const perfilVendedor = await prisma.perfil.create({
    data: {
      nome: 'Vendedor',
      tipo: 'vendedor',
      descricao: 'Acesso à carteira de clientes e consultas comerciais',
      sistemaBase: false,
    },
  });
  await prisma.perfilPermissao.createMany({
    data: rotinas
      .filter((rotina) => rotina.codigo in VENDEDOR_PERMISSOES)
      .flatMap((rotina) =>
        VENDEDOR_PERMISSOES[rotina.codigo].map((acao) => ({
          perfilId: perfilVendedor.id,
          rotinaId: rotina.id,
          acao,
          permitido: true,
        })),
      ),
    skipDuplicates: true,
  });

  // Supervisor e Gerente: as telas do Vendedor mais a leitura do atendimento
  // da equipe (SUPERVISAO_PERMISSOES).
  //
  // O que muda entre eles não é o RBAC, e sim o alcance da carteira, que vem
  // do cadastro de Vendedor (`tipo` + a cadeia `superiorId`) e é resolvido por
  // resolverEscopoVendedores — por isso os dois
  // compartilham a mesma lista. A única diferença para o Vendedor é
  // `whatsapp-equipe`, que a hierarquia sozinha não concede: ler conversa
  // alheia exige a permissão **e** o vendedor estar no time
  // (ver escopoLeituraWhatsapp).
  for (const [nome, tipo, descricao] of [
    [
      'Supervisor',
      'supervisor',
      'Mesmas telas do Vendedor; a carteira alcançada vem da hierarquia do cadastro de Vendedores',
    ],
    [
      'Gerente',
      'gerente',
      'Mesmas telas do Vendedor; a carteira alcançada vem da hierarquia do cadastro de Vendedores',
    ],
  ] as const) {
    const perfil = await prisma.perfil.create({
      data: { nome, tipo, descricao, sistemaBase: false },
    });
    // O Gerente também tem os Relatórios, o módulo Administrativo e a
    // aprovação de cadastro; o Supervisor não.
    const permissoes: Record<string, Acao[]> =
      tipo === 'gerente' ? GERENTE_PERMISSOES : SUPERVISAO_PERMISSOES;
    await prisma.perfilPermissao.createMany({
      data: rotinas
        .filter((rotina) => rotina.codigo in permissoes)
        .flatMap((rotina) =>
          permissoes[rotina.codigo].map((acao) => ({
            perfilId: perfil.id,
            rotinaId: rotina.id,
            acao,
            permitido: true,
          })),
        ),
      skipDuplicates: true,
    });
  }

  return { perfilAdminPlataforma, perfilAdmin, perfilVendedor };
}

/**
 * Diretor: acesso irrestrito aos dados comerciais, mas sem as telas de
 * administração do sistema (Usuários/Perfis/Empresas/Política de Senha/
 * Estrutura de Menu). Importante: NÃO usa sistemaBase=true — isso ligaria
 * `isAdmin` no JWT, e `PermissionsGuard` bypassa toda checagem de permissão
 * pra isAdmin=true (inclusive as rotinas de administração). Em vez disso,
 * Diretor recebe permissão explícita em tudo que **não** é do módulo
 * Administração (ver ROTINAS_FORA_DO_DIRETOR); o acesso irrestrito aos *dados*
 * (escopo de vendedor) vem de resolverEscopoVendedores retornar null quando o
 * usuário não tem nenhum Vendedor vinculado — por isso um usuário Diretor
 * nunca deve ganhar um registro de Vendedor.
 */
async function bootstrapPerfilDiretor(
  rotinas: { id: string; codigo: string; menu: { moduloId: string } }[],
) {
  const perfilDiretor = await prisma.perfil.create({
    data: {
      nome: 'Diretor',
      tipo: 'diretor',
      descricao:
        'Acesso irrestrito aos dados comerciais, sem administração do sistema',
      sistemaBase: false,
    },
  });
  await prisma.perfilPermissao.createMany({
    data: rotinas
      .filter(
        (rotina) =>
          rotina.menu.moduloId !== MODULO.administracao &&
          !ROTINAS_FORA_DO_DIRETOR.has(rotina.codigo),
      )
      .flatMap((rotina) =>
        ACOES.map((acao) => ({
          perfilId: perfilDiretor.id,
          rotinaId: rotina.id,
          acao,
          permitido: true,
        })),
      ),
    skipDuplicates: true,
  });
  return perfilDiretor;
}

async function main() {
  console.log('Limpando dados existentes...');
  await limparDados();

  console.log('Reconstruindo estrutura de menu/rotinas...');
  const rotinas = await bootstrapMenu();
  const { perfilAdminPlataforma } = await bootstrapPerfis(rotinas);
  await bootstrapPerfilDiretor(rotinas);

  const senhaHash = await bcrypt.hash(SENHA_ADMIN, 12);

  // Um único usuário Admin, Administrador da Plataforma (o perfil é da conta),
  // com acesso a cada empresa do seed — em dev não há "empresa matriz". O grupo
  // dele é o da empresa da plataforma, gravado no laço abaixo.
  const admin = await prisma.usuario.create({
    data: {
      nome: ADMIN.nome,
      email: ADMIN.email,
      senhaHash,
      ativo: true,
      perfilId: perfilAdminPlataforma.id,
      senhaAlteradaEm: new Date(),
    },
  });

  const termoVigente = await prisma.termoDocumento.findFirst({
    where: { obrigatorio: true },
    orderBy: { vigenteEm: 'desc' },
  });
  if (termoVigente) {
    await prisma.termoAceite.create({
      data: {
        termoId: termoVigente.id,
        usuarioId: admin.id,
        declaracao: 'Li e concordo com os Termos de Uso.',
        conteudoHash: termoVigente.conteudoHash,
        ip: '127.0.0.1',
        userAgent: 'Seed Automático',
      },
    });
  }

  for (const cfg of EMPRESAS) {
    const empresa = await prisma.empresa.create({
      data: {
        razaoSocial: cfg.razaoSocial,
        nomeFantasia: cfg.nomeFantasia,
        cnpj: cfg.cnpj,
        alias: cfg.alias,
        ePlataforma: cfg.ePlataforma,
        // Toda empresa tem grupo econômico: nasce um com o nome dela.
        grupoEconomico: { create: { descricao: cfg.nomeFantasia } },
      },
    });

    await prisma.usuarioEmpresa.create({
      data: { usuarioId: admin.id, empresaId: empresa.id, ativo: true },
    });
    if (cfg.ePlataforma) {
      await prisma.usuario.update({
        where: { id: admin.id },
        data: { grupoEconomicoId: empresa.grupoEconomicoId },
      });
    }

    await prisma.parametroEmpresa.createMany({
      data: PARAMETROS_PADRAO.map((p) => ({ ...p, empresaId: empresa.id })),
      skipDuplicates: true,
    });

    console.log(`— ${cfg.nomeFantasia}  (alias: ${cfg.alias})`);
  }

  // Referências públicas (países, UFs, municípios, CNAEs). Entram no seed
  // porque uma base nova sem elas não cadastra um cliente: endereço e CNAE não
  // têm em que se apoiar. Vinham do import do MySQL até ele ser aposentado.
  //
  // É upsert por chave natural, então reexecutar não duplica — e roda depois
  // do resto para que uma falha de rede não impeça o admin e a empresa de
  // serem criados. Sem internet, o console avisa e o `sync:ibge` completa
  // depois.
  console.log('\nCarregando referências públicas do IBGE...');
  try {
    await sincronizarReferenciasIbge();
  } catch (erro) {
    console.warn(
      `\n[aviso] Referências do IBGE não carregadas: ${
        erro instanceof Error ? erro.message : String(erro)
      }`,
    );
    console.warn(
      '[aviso] Rode `pnpm --filter @plataforma/api sync:ibge` quando houver rede.',
    );
  }

  console.log('\nSeed base concluído.');
  console.log(`Admin: ${ADMIN.email}`);
  console.log(`Senha: ${SENHA_ADMIN}`);
  console.log(`Empresas: ${EMPRESAS.map((e) => e.alias).join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
