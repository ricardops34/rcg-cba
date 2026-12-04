import type { Prisma, PrismaClient, TipoAtividade } from '@prisma/client';

/**
 * Cadências e etiquetas que toda empresa recebe pronta (pedido do usuário,
 * 03/12/2026: "algumas cadências, etiquetas e visões iniciais para ajudar o
 * uso e o entendimento"). Depois de criadas são da empresa: editar, inativar
 * ou excluir é com ela — nada aqui recria o que foi apagado.
 *
 * Entram por três caminhos, todos idempotentes (único por empresa + nome):
 * a migration 20261204120000_leads_conteudo_inicial (empresas existentes — o
 * SQL espelha estas listas), a criação de empresa e a subida da API
 * (`LeadsConteudoInicialService`, para a empresa criada pelo seed). A marca
 * `LEAD_CONTEUDO_INICIAL` diz que a empresa já recebeu: quem excluiu as
 * cadências não as recebe de volta.
 *
 * O seed não importa este arquivo de propósito: importar de `src/` muda o
 * layout do build dos scripts (ver prisma/tsconfig.scripts.json).
 *
 * As visões prontas não moram aqui: são da tela (iguais para todos).
 */

interface Passo {
  dia: number;
  tipo: TipoAtividade;
  descricao: string;
}

export const CADENCIAS_INICIAIS: {
  nome: string;
  descricao: string;
  passos: Passo[];
}[] = [
  {
    nome: 'Prospecção (lead frio)',
    descricao:
      'Empresa que ainda não conhece a gente, como as coletadas na Receita.',
    passos: [
      {
        dia: 0,
        tipo: 'retorno_whatsapp',
        descricao: 'Apresentar a empresa e o catálogo',
      },
      {
        dia: 2,
        tipo: 'ligacao',
        descricao: 'Confirmar o interesse e quem faz as compras',
      },
      { dia: 5, tipo: 'visita', descricao: 'Visita com catálogo ou amostra' },
      {
        dia: 10,
        tipo: 'retorno_whatsapp',
        descricao: 'Oferecer uma condição para o primeiro pedido',
      },
      {
        dia: 20,
        tipo: 'ligacao',
        descricao:
          'Última tentativa: se não houver interesse, descartar com o motivo',
      },
    ],
  },
  {
    nome: 'Lead quente (pediu contato)',
    descricao: 'Quem procurou a empresa, como os leads do WhatsApp.',
    passos: [
      {
        dia: 0,
        tipo: 'retorno_whatsapp',
        descricao: 'Responder e entender o que precisa',
      },
      { dia: 1, tipo: 'ligacao', descricao: 'Montar e enviar o orçamento' },
      {
        dia: 3,
        tipo: 'retorno_whatsapp',
        descricao: 'Acompanhar o orçamento e tirar dúvidas',
      },
      {
        dia: 7,
        tipo: 'ligacao',
        descricao: 'Fechar o pedido ou entender o motivo de não fechar',
      },
    ],
  },
  {
    nome: 'Reativação (lead parado)',
    descricao: 'Lead que esfriou: retomar com uma novidade antes de desistir.',
    passos: [
      {
        dia: 0,
        tipo: 'retorno_whatsapp',
        descricao: 'Retomar o contato com uma novidade ou promoção',
      },
      { dia: 4, tipo: 'ligacao', descricao: 'Perguntar se o momento mudou' },
      {
        dia: 10,
        tipo: 'retorno_whatsapp',
        descricao:
          'Última mensagem: deixar a porta aberta e descartar se não responder',
      },
    ],
  },
];

export const ETIQUETAS_INICIAIS: { nome: string; cor: string }[] = [
  { nome: 'Indicação', cor: 'emerald' },
  { nome: 'Grande potencial', cor: 'amber' },
  { nome: 'Compra de concorrente', cor: 'red' },
  { nome: 'Pediu amostra', cor: 'sky' },
  { nome: 'Rede / várias lojas', cor: 'violet' },
  { nome: 'Retomar mais tarde', cor: 'slate' },
];

type Cliente =
  | Pick<PrismaClient, 'leadCadencia' | 'leadEtiqueta' | 'parametroEmpresa'>
  | Prisma.TransactionClient;

/** Parâmetro-marca: a empresa já recebeu o conteúdo inicial (com a data). */
export const PARAM_CONTEUDO_INICIAL = 'LEAD_CONTEUDO_INICIAL';

/** Cria o que faltar (pelo nome); o que a empresa já tem fica como está. */
export async function criarConteudoInicialLeads(
  tx: Cliente,
  empresaId: string,
) {
  await tx.leadCadencia.createMany({
    data: CADENCIAS_INICIAIS.map((c) => ({
      empresaId,
      nome: c.nome,
      descricao: c.descricao,
      passos: c.passos as unknown as Prisma.InputJsonValue,
    })),
    skipDuplicates: true,
  });
  await tx.leadEtiqueta.createMany({
    data: ETIQUETAS_INICIAIS.map((e) => ({
      empresaId,
      nome: e.nome,
      cor: e.cor,
    })),
    skipDuplicates: true,
  });
  await tx.parametroEmpresa.upsert({
    where: {
      empresaId_parametro: { empresaId, parametro: PARAM_CONTEUDO_INICIAL },
    },
    create: {
      empresaId,
      parametro: PARAM_CONTEUDO_INICIAL,
      tipo: 'texto',
      tamanho: 30,
      conteudo: new Date().toISOString().slice(0, 10),
      descricao:
        'Leads: data em que a empresa recebeu as cadências e etiquetas iniciais (não recebe de novo)',
      ativo: true,
    },
    update: {},
  });
}
