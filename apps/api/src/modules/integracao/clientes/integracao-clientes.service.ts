import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PrismaService,
  Prisma,
  type TenantTx,
} from '../../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import type {
  IntegracaoCliente,
  IntegracaoClienteCreate,
  IntegracaoClienteQuery,
  IntegracaoClienteUpdate,
  IntegracaoClienteUpdateResultado,
  IntegracaoClienteLoteItem,
  IntegracaoLoteResultado,
} from '@plataforma/contracts';
import { autorIntegracao } from '../common/autor-integracao';
import {
  camposDaDecisao,
  decidirUpsert,
  type DecisaoUpsert,
} from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';
import { normalizarChaveOpcional } from '../common/normalizar-chave-opcional';
import { resolverVendedor } from '../common/resolver-vendedor';
import { sincronizarContatosErp } from '../../clientes/sincronizar-contatos-erp';
import { ClienteAlteracoesService } from '../../clientes/cliente-alteracoes.service';
import { coordenadaVazia } from '../../geocodificacao/geocodificacao.service';
import { converterLeadsDoCliente } from '../../leads/converter-leads-do-cliente';

const INCLUDE = {
  vendedor: { select: { chave: true } },
  tabelaPreco: { select: { chave: true } },
  condicaoPagamento: { select: { chave: true } },
} satisfies Prisma.ClienteInclude;
type ClienteComRelacoes = Prisma.ClienteGetPayload<{ include: typeof INCLUDE }>;

const cnpj14 = (v: string | null | undefined) =>
  (v ?? '').replace(/\D/g, '').length === 14;

@Injectable()
export class IntegracaoClientesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alteracoes: ClienteAlteracoesService,
  ) {}

  private paraLeitura(row: ClienteComRelacoes): IntegracaoCliente {
    return {
      id: row.id,
      chave: row.chave ?? '',
      codigoErp: row.codigoErp,
      tipoPessoa: row.tipoPessoa,
      razaoSocial: row.razaoSocial,
      nomeFantasia: row.nomeFantasia,
      cnpjCpf: row.cnpjCpf,
      inscricaoEstadual: row.inscricaoEstadual,
      inscricaoMunicipal: row.inscricaoMunicipal,
      contribuinteIcms: row.contribuinteIcms,
      rg: row.rg,
      dataNascimento: row.dataNascimento,
      contato: row.contato,
      email: row.email,
      telefone: row.telefone,
      celular: row.celular,
      contato1Tipo: row.contato1Tipo as IntegracaoCliente['contato1Tipo'],
      contato1Nome: row.contato1Nome,
      contato1Telefone: row.contato1Telefone,
      contato1Whatsapp: row.contato1Whatsapp,
      contato1Email: row.contato1Email,
      contato2Tipo: row.contato2Tipo as IntegracaoCliente['contato2Tipo'],
      contato2Nome: row.contato2Nome,
      contato2Telefone: row.contato2Telefone,
      contato2Whatsapp: row.contato2Whatsapp,
      contato2Email: row.contato2Email,
      contato3Tipo: row.contato3Tipo as IntegracaoCliente['contato3Tipo'],
      contato3Nome: row.contato3Nome,
      contato3Telefone: row.contato3Telefone,
      contato3Whatsapp: row.contato3Whatsapp,
      contato3Email: row.contato3Email,
      contato4Tipo: row.contato4Tipo as IntegracaoCliente['contato4Tipo'],
      contato4Nome: row.contato4Nome,
      contato4Telefone: row.contato4Telefone,
      contato4Whatsapp: row.contato4Whatsapp,
      contato4Email: row.contato4Email,
      endereco: row.endereco,
      complemento: row.complemento,
      bairro: row.bairro,
      municipio: row.municipio,
      uf: row.uf,
      cep: row.cep,
      latitude: row.latitude,
      longitude: row.longitude,
      vendedorChave: row.vendedor?.chave ?? null,
      tabelaPrecoChave: row.tabelaPreco?.chave ?? null,
      condicaoPagamentoChave: row.condicaoPagamento?.chave ?? null,
      ativo: row.ativo,
      carteira: row.carteira,
      site: row.site,
      limiteCredito: row.limiteCredito,
      vencimentoLimite: row.vencimentoLimite,
      observacao: row.observacao,
      dataBloqueio: row.dataBloqueio,
      observacaoBloqueio: row.observacaoBloqueio,
      dataReativacao: row.dataReativacao,
      observacaoReativacao: row.observacaoReativacao,
      primeiraCompra: row.primeiraCompra,
      ultimaVisita: row.ultimaVisita,
      ultimaCompra: row.ultimaCompra,
      ultimoAtendimento: row.ultimoAtendimento,
      dataConsultaRfb: row.dataConsultaRfb,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  findAll(empresaId: string, query: IntegracaoClienteQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? {
              razaoSocial: {
                contains: query.search,
                mode: 'insensitive' as const,
              },
            }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.cliente.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { razaoSocial: 'asc' },
        }),
        tx.cliente.count({ where }),
      ]);
      return buildPaginatedResult(
        data.map((r) => this.paraLeitura(r)),
        total,
        query,
      );
    });
  }

  async findOne(empresaId: string, chave: string): Promise<IntegracaoCliente> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.cliente.findFirst({
        where: { empresaId, chave, deletedAt: null },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException('Cliente não encontrado');
      return this.paraLeitura(row);
    });
  }

  async create(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoClienteCreate,
  ): Promise<IntegracaoCliente> {
    const { registro } = await this.upsert(empresaId, apiKeyId, input);
    return registro;
  }

  /**
   * O mesmo upsert do `create`, devolvendo também **o que aconteceu**.
   *
   * Só o lote precisa dessa informação — é o que separa `criados` de
   * `atualizados` no relatório. O `create` continua devolvendo apenas o
   * registro, porque o REST individual responde a entidade e a decisão não
   * cabe no corpo dela.
   */
  async upsert(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoClienteCreate,
  ): Promise<{ registro: IntegracaoCliente; decisao: DecisaoUpsert }> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.cliente.findFirst({
        where: { empresaId, chave: input.chave },
      });
      const decisao = decidirUpsert(existente);

      const vendedorId = await this.resolverVendedor(
        tx,
        empresaId,
        input.vendedorChave,
      );
      const tabelaPrecoId = await this.resolverTabelaPreco(
        tx,
        empresaId,
        input.tabelaPrecoChave,
      );
      const condicaoPagamentoId = await this.resolverCondicaoPagamento(
        tx,
        empresaId,
        input.condicaoPagamentoChave,
      );

      // 0/0 do ERP é campo vazio: não apaga a coordenada que o cadastro já tem
      // (a do Google pode chegar aqui antes de voltar ao Protheus).
      const coordenadas =
        input.latitude === 0 && input.longitude === 0
          ? existente &&
            !coordenadaVazia(existente.latitude, existente.longitude)
            ? { latitude: existente.latitude, longitude: existente.longitude }
            : { latitude: null, longitude: null }
          : {
              latitude: input.latitude ?? null,
              longitude: input.longitude ?? null,
            };

      const dados = {
        chave: input.chave,
        codigoErp: input.codigoErp ?? null,
        tipoPessoa: input.tipoPessoa,
        razaoSocial: input.razaoSocial,
        nomeFantasia: input.nomeFantasia ?? null,
        cnpjCpf: input.cnpjCpf ?? null,
        inscricaoEstadual: input.inscricaoEstadual ?? null,
        inscricaoMunicipal: input.inscricaoMunicipal ?? null,
        contribuinteIcms: input.contribuinteIcms ?? null,
        rg: input.rg ?? null,
        dataNascimento: input.dataNascimento ?? null,
        contato: input.contato ?? null,
        email: input.email ?? null,
        telefone: input.telefone ?? null,
        celular: input.celular ?? null,
        contato1Tipo: input.contato1Tipo ?? null,
        contato1Nome: input.contato1Nome ?? null,
        contato1Telefone: input.contato1Telefone ?? null,
        contato1Whatsapp: input.contato1Whatsapp ?? null,
        contato1Email: input.contato1Email ?? null,
        contato2Tipo: input.contato2Tipo ?? null,
        contato2Nome: input.contato2Nome ?? null,
        contato2Telefone: input.contato2Telefone ?? null,
        contato2Whatsapp: input.contato2Whatsapp ?? null,
        contato2Email: input.contato2Email ?? null,
        contato3Tipo: input.contato3Tipo ?? null,
        contato3Nome: input.contato3Nome ?? null,
        contato3Telefone: input.contato3Telefone ?? null,
        contato3Whatsapp: input.contato3Whatsapp ?? null,
        contato3Email: input.contato3Email ?? null,
        contato4Tipo: input.contato4Tipo ?? null,
        contato4Nome: input.contato4Nome ?? null,
        contato4Telefone: input.contato4Telefone ?? null,
        contato4Whatsapp: input.contato4Whatsapp ?? null,
        contato4Email: input.contato4Email ?? null,
        endereco: input.endereco ?? null,
        complemento: input.complemento ?? null,
        bairro: input.bairro ?? null,
        municipio: input.municipio ?? null,
        uf: input.uf ?? null,
        cep: input.cep ?? null,
        ...coordenadas,
        vendedorId,
        tabelaPrecoId,
        condicaoPagamentoId,
        ativo: input.ativo,
        carteira: input.carteira ?? null,
        site: input.site ?? null,
        limiteCredito: input.limiteCredito ?? null,
        vencimentoLimite: input.vencimentoLimite ?? null,
        observacao: input.observacao ?? null,
        dataBloqueio: input.dataBloqueio ?? null,
        observacaoBloqueio: input.observacaoBloqueio ?? null,
        dataReativacao: input.dataReativacao ?? null,
        observacaoReativacao: input.observacaoReativacao ?? null,
        primeiraCompra: input.primeiraCompra ?? null,
        ultimaVisita: input.ultimaVisita ?? null,
        ultimaCompra: input.ultimaCompra ?? null,
        ultimoAtendimento: input.ultimoAtendimento ?? null,
        dataConsultaRfb: input.dataConsultaRfb ?? null,
        updatedBy: autor,
      };

      // Cliente novo do ERP — ou que só agora ganhou CNPJ (cadastro
      // completado no ERP) — entra na fila do preparo: CNAE pela Receita e
      // sugestão de compra, em segundo plano (ClientesNovosErpService). Aqui
      // só marca: a consulta externa não cabe dentro da carga do ERP.
      const cnpjNovo = cnpj14(input.cnpjCpf) && !cnpj14(existente?.cnpjCpf);
      const preparo = cnpjNovo ? { preparoErpPendente: true } : {};

      if (decisao !== 'criar') {
        const atualizadoUpsert = await tx.cliente.update({
          where: { id: existente!.id },
          data: { ...dados, ...camposDaDecisao(decisao), ...preparo },
          include: INCLUDE,
        });
        await sincronizarContatosErp(tx, empresaId, atualizadoUpsert, autor);
        // O CNPJ pode chegar numa atualização (cadastro completado no ERP).
        await converterLeadsDoCliente(tx, {
          empresaId,
          clienteId: atualizadoUpsert.id,
          cnpjCpf: atualizadoUpsert.cnpjCpf,
          usuarioId: null,
          origem: 'erp',
        });
        return { registro: this.paraLeitura(atualizadoUpsert), decisao };
      }

      const criado = await tx.cliente.create({
        data: { ...dados, empresaId, createdBy: autor, ...preparo },
        include: INCLUDE,
      });
      await sincronizarContatosErp(tx, empresaId, criado, autor);
      await converterLeadsDoCliente(tx, {
        empresaId,
        clienteId: criado.id,
        cnpjCpf: criado.cnpjCpf,
        usuarioId: null,
        origem: 'erp',
      });
      return { registro: this.paraLeitura(criado), decisao };
    });
  }

  /**
   * Aplica um lote. Ver `processarLote` para a ordem e o tratamento de erro;
   * aqui fica só o que é da entidade.
   *
   * A reativação conta como `atualizado`: a linha já existia e mantém o mesmo
   * uuid — quem lê o relatório está conferindo quantos registros novos
   * entraram, e um código que volta do soft delete não é um deles.
   */
  upsertLote(
    empresaId: string,
    apiKeyId: string,
    registros: IntegracaoClienteLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as IntegracaoClienteCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async update(
    empresaId: string,
    apiKeyId: string,
    chave: string,
    input: IntegracaoClienteUpdate,
  ): Promise<IntegracaoClienteUpdateResultado> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.cliente.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) throw new NotFoundException('Cliente não encontrado');

      const vendedorId =
        input.vendedorChave !== undefined
          ? await this.resolverVendedor(tx, empresaId, input.vendedorChave)
          : undefined;
      const tabelaPrecoId =
        input.tabelaPrecoChave !== undefined
          ? await this.resolverTabelaPreco(
              tx,
              empresaId,
              input.tabelaPrecoChave,
            )
          : undefined;
      const condicaoPagamentoId =
        input.condicaoPagamentoChave !== undefined
          ? await this.resolverCondicaoPagamento(
              tx,
              empresaId,
              input.condicaoPagamentoChave,
            )
          : undefined;

      const camposDiretos = [
        'tipoPessoa',
        'razaoSocial',
        'nomeFantasia',
        'cnpjCpf',
        'inscricaoEstadual',
        'inscricaoMunicipal',
        'contribuinteIcms',
        'rg',
        'dataNascimento',
        'contato',
        'email',
        'telefone',
        'celular',
        'contato1Tipo',
        'contato1Nome',
        'contato1Telefone',
        'contato1Whatsapp',
        'contato1Email',
        'contato2Tipo',
        'contato2Nome',
        'contato2Telefone',
        'contato2Whatsapp',
        'contato2Email',
        'contato3Tipo',
        'contato3Nome',
        'contato3Telefone',
        'contato3Whatsapp',
        'contato3Email',
        'contato4Tipo',
        'contato4Nome',
        'contato4Telefone',
        'contato4Whatsapp',
        'contato4Email',
        'endereco',
        'complemento',
        'bairro',
        'municipio',
        'uf',
        'cep',
        'latitude',
        'longitude',
        'ativo',
        'carteira',
        'site',
        'limiteCredito',
        'vencimentoLimite',
        'observacao',
        'dataBloqueio',
        'observacaoBloqueio',
        'dataReativacao',
        'observacaoReativacao',
        'primeiraCompra',
        'ultimaVisita',
        'ultimaCompra',
        'ultimoAtendimento',
        'dataConsultaRfb',
      ] as const;
      const data: Record<string, unknown> = { updatedBy: autor };
      for (const campo of camposDiretos) {
        if (input[campo] !== undefined) data[campo] = input[campo];
      }
      // 0/0 do ERP é campo vazio: não vira solicitação de troca de coordenada.
      if (data.latitude === 0 && data.longitude === 0) {
        delete data.latitude;
        delete data.longitude;
      }
      if (vendedorId !== undefined) data.vendedorId = vendedorId;
      if (tabelaPrecoId !== undefined) data.tabelaPrecoId = tabelaPrecoId;
      if (condicaoPagamentoId !== undefined)
        data.condicaoPagamentoId = condicaoPagamentoId;

      // O ERP não grava direto: a alteração entra na mesma fila de aprovação
      // das demais origens (decisão de 2026-08-14). O diff é calculado contra o
      // estado atual, então reenviar o mesmo cadastro — que é o que a
      // sincronização faz o tempo todo — não gera solicitação nenhuma.
      const registro = await this.alteracoes.registrar(tx, {
        empresaId,
        clienteId: existente.id,
        atual: existente,
        input: data,
        origem: 'integracao',
        autorId: autor,
        // Nunca aplica direto: não há usuário por trás para responder pela
        // mudança.
        aplicarDireto: false,
      });

      const atual = await tx.cliente.findUniqueOrThrow({
        where: { id: existente.id },
        include: INCLUDE,
      });
      return {
        cliente: this.paraLeitura(atual),
        pendente: registro.resultado === 'pendente',
        camposPendentes:
          registro.resultado === 'sem-mudanca'
            ? []
            : Object.keys(registro.diff),
      };
    });
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.cliente.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) return;
      await tx.cliente.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }

  private async resolverVendedor(
    tx: TenantTx,
    empresaId: string,
    codigo: string | null | undefined,
  ) {
    return resolverVendedor(tx, empresaId, codigo);
  }

  private async resolverTabelaPreco(
    tx: TenantTx,
    empresaId: string,
    codigo: string | null | undefined,
  ) {
    const chave = normalizarChaveOpcional(codigo);
    if (!chave) return null;
    const tabela = await tx.tabelaPreco.findFirst({
      where: { empresaId, chave, deletedAt: null },
      select: { id: true },
    });
    if (!tabela)
      throw new NotFoundException(
        `tabelaPrecoChave '${codigo}' não encontrado`,
      );
    return tabela.id;
  }

  private async resolverCondicaoPagamento(
    tx: TenantTx,
    empresaId: string,
    codigo: string | null | undefined,
  ) {
    const chave = normalizarChaveOpcional(codigo);
    if (!chave) return null;
    const condicao = await tx.condicaoPagamento.findFirst({
      where: { empresaId, chave, deletedAt: null },
      select: { id: true },
    });
    if (!condicao)
      throw new NotFoundException(
        `condicaoPagamentoChave '${codigo}' não encontrado`,
      );
    return condicao.id;
  }
}
