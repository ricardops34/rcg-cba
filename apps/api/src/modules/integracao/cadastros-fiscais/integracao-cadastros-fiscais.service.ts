import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import type {
  IntegracaoCentroCustoCreate,
  IntegracaoNaturezaCreate,
  IntegracaoTesCreate,
  IntegracaoTransportadoraCreate,
} from '@plataforma/contracts';
import { EspelhoCadastroService } from './espelho-cadastro.service';

/** TES (SF4) — docs/planos/2026-12-10-central-de-notas.md. */
@Injectable()
export class IntegracaoTesService extends EspelhoCadastroService<IntegracaoTesCreate> {
  constructor(prisma: PrismaService) {
    super(prisma, {
      naoEncontrado: 'TES não encontrada',
      delegate: (tx) => tx.tes,
      dados: (i) => ({
        codigoErp: i.codigoErp ?? null,
        tipo: i.tipo,
        descricao: i.descricao,
        cfop: i.cfop ?? null,
        finalidade: i.finalidade ?? null,
        calculaIcms: i.calculaIcms ?? null,
        calculaIpi: i.calculaIpi ?? null,
        creditaIcms: i.creditaIcms ?? null,
        creditaIpi: i.creditaIpi ?? null,
        geraDuplicata: i.geraDuplicata ?? null,
        atualizaEstoque: i.atualizaEstoque ?? null,
        poderTerceiros: i.poderTerceiros ?? null,
        ativo: i.ativo,
      }),
      leitura: (r) => ({
        codigoErp: r.codigoErp,
        tipo: r.tipo,
        descricao: r.descricao,
        cfop: r.cfop,
        finalidade: r.finalidade,
        calculaIcms: r.calculaIcms,
        calculaIpi: r.calculaIpi,
        creditaIcms: r.creditaIcms,
        creditaIpi: r.creditaIpi,
        geraDuplicata: r.geraDuplicata,
        atualizaEstoque: r.atualizaEstoque,
        poderTerceiros: r.poderTerceiros,
        ativo: r.ativo,
      }),
    });
  }
}

/** Natureza financeira (SED). */
@Injectable()
export class IntegracaoNaturezasService extends EspelhoCadastroService<IntegracaoNaturezaCreate> {
  constructor(prisma: PrismaService) {
    super(prisma, {
      naoEncontrado: 'Natureza não encontrada',
      delegate: (tx) => tx.natureza,
      dados: (i) => ({
        codigoErp: i.codigoErp ?? null,
        descricao: i.descricao,
        tipo: i.tipo ?? null,
        ativo: i.ativo,
      }),
      leitura: (r) => ({
        codigoErp: r.codigoErp,
        descricao: r.descricao,
        tipo: r.tipo,
        ativo: r.ativo,
      }),
    });
  }
}

/**
 * Transportadora (SA4). Texto vazio do ERP vira nulo e o CNPJ fica só com os
 * dígitos: é por ele que se liga ao fornecedor e às notas. O prazo de entrega é
 * da plataforma e não passa por aqui.
 */
@Injectable()
export class IntegracaoTransportadorasService extends EspelhoCadastroService<IntegracaoTransportadoraCreate> {
  constructor(prisma: PrismaService) {
    super(prisma, {
      campoNome: 'nome',
      naoEncontrado: 'Transportadora não encontrada',
      delegate: (tx) => tx.transportadora,
      dados: (i) => ({
        codigoErp: i.codigoErp ?? null,
        nome: i.nome,
        cnpjCpf: i.cnpjCpf?.replace(/\D/g, '') || null,
        nomeFantasia: i.nomeFantasia || null,
        inscricaoEstadual: i.inscricaoEstadual || null,
        contato: i.contato || null,
        email: i.email || null,
        telefone: i.telefone || null,
        endereco: i.endereco || null,
        bairro: i.bairro || null,
        municipio: i.municipio || null,
        uf: i.uf || null,
        cep: i.cep || null,
        ativo: i.ativo,
      }),
      leitura: (r) => ({
        codigoErp: r.codigoErp,
        nome: r.nome,
        cnpjCpf: r.cnpjCpf,
        nomeFantasia: r.nomeFantasia,
        inscricaoEstadual: r.inscricaoEstadual,
        contato: r.contato,
        email: r.email,
        telefone: r.telefone,
        endereco: r.endereco,
        bairro: r.bairro,
        municipio: r.municipio,
        uf: r.uf,
        cep: r.cep,
        ativo: r.ativo,
      }),
    });
  }
}

/** Centro de custo (CTT). */
@Injectable()
export class IntegracaoCentrosCustoService extends EspelhoCadastroService<IntegracaoCentroCustoCreate> {
  constructor(prisma: PrismaService) {
    super(prisma, {
      naoEncontrado: 'Centro de custo não encontrado',
      delegate: (tx) => tx.centroCusto,
      dados: (i) => ({
        codigoErp: i.codigoErp ?? null,
        descricao: i.descricao,
        classe: i.classe ?? null,
        ativo: i.ativo,
      }),
      leitura: (r) => ({
        codigoErp: r.codigoErp,
        descricao: r.descricao,
        classe: r.classe,
        ativo: r.ativo,
      }),
    });
  }
}
