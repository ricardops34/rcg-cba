import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  DocumentoEmitenteCadastro,
  DocumentoFornecedorCadastro,
} from '@plataforma/contracts';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { EnriquecimentoService } from '../clientes/enriquecimento.service';
import { NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import { lerEmitente, type EmitenteCadastro } from './documento-xml';

/**
 * Fornecedor sem cadastro, cadastrado pela Central de Notas a partir do XML
 * (decisões do usuário, 2026-12-12): nasce na plataforma sem código, fica
 * `pendente` até o ERP incluir na SA2 (o ERP gera o código) e devolver a
 * chave pela fila `GET /integracao/fornecedores/pendentes`. Pode cadastrar
 * quem pode enviar XML (`central-notas.cadastrar`).
 */
@Injectable()
export class FornecedorCentralService {
  private readonly logger = new Logger(FornecedorCentralService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly enriquecimento: EnriquecimentoService,
  ) {}

  /** Documento elegível: tem XML e o emitente ainda não tem cadastro. */
  private async documento(tx: TenantTx, empresaId: string, id: string) {
    const doc = await tx.documentoRecebido.findFirst({
      where: { id, empresaId, deletedAt: null },
      select: {
        id: true,
        fornecedorId: true,
        clienteId: true,
        emitenteDocumento: true,
        xml: { select: { conteudo: true } },
      },
    });
    if (!doc) throw new NotFoundException('Documento não encontrado');
    if (doc.fornecedorId || doc.clienteId) {
      throw new ConflictException(
        'O emitente deste documento já tem cadastro.',
      );
    }
    if (!doc.xml) {
      throw new BadRequestException(
        'Sem o XML completo não há os dados do emitente — envie o XML primeiro.',
      );
    }
    return { ...doc, xml: doc.xml };
  }

  private ler(conteudo: string): EmitenteCadastro {
    try {
      return lerEmitente(conteudo);
    } catch (erro) {
      if (erro instanceof NfeXmlInvalidoError) {
        throw new BadRequestException(erro.message);
      }
      throw erro;
    }
  }

  /** Os dados do emitente, para conferir na tela antes de cadastrar. */
  emitente(empresaId: string, id: string): Promise<DocumentoEmitenteCadastro> {
    return this.lerCompleto(empresaId, id);
  }

  /**
   * O emitente do XML, com o que ele não traz completado pela Receita. O XML
   * vence sempre: é o endereço e a IE de quem emitiu. Receita fora do ar ou CPF
   * não impede o cadastro. A consulta fica fora da transação.
   */
  private async lerCompleto(
    empresaId: string,
    id: string,
  ): Promise<DocumentoEmitenteCadastro> {
    const e = await this.prisma.withTenant(empresaId, async (tx) =>
      this.ler((await this.documento(tx, empresaId, id)).xml.conteudo),
    );
    if (e.cnpjCpf.length !== 14) return { ...e, receita: null };
    try {
      const r = await this.enriquecimento.consultarCnpj(e.cnpjCpf);
      const completados: string[] = [];
      const ou = (xml: string | null, receita: string | null, nome: string) => {
        if (xml || !receita) return xml;
        completados.push(nome);
        return receita;
      };
      return {
        ...e,
        nomeFantasia: ou(e.nomeFantasia, r.nomeFantasia, 'nome fantasia'),
        telefone: ou(e.telefone, r.telefone, 'telefone'),
        email: ou(e.email, r.email, 'e-mail'),
        cep: ou(e.cep, r.cep, 'CEP'),
        municipio: ou(e.municipio, r.municipio, 'município'),
        receita: { situacaoCadastral: r.situacaoCadastral, completados },
      };
    } catch (erro) {
      this.logger.warn(
        `Receita não consultada para o fornecedor: ${(erro as Error).message}`,
      );
      return { ...e, receita: null };
    }
  }

  /**
   * Cadastra e liga ao fornecedor novo todos os documentos sem cadastro do
   * mesmo CNPJ/CPF. Se alguém cadastrou o mesmo documento nesse meio tempo
   * (outra aba, ou a varredura do ERP), liga ao existente em vez de duplicar.
   */
  async cadastrar(
    empresaId: string,
    usuarioId: string,
    id: string,
    dto: DocumentoFornecedorCadastro,
  ): Promise<{ fornecedorId: string; documentosLigados: number }> {
    const e = await this.lerCompleto(empresaId, id);
    return this.prisma.withTenant(empresaId, async (tx) => {
      // De novo, dentro da transação: alguém pode ter cadastrado nesse tempo.
      await this.documento(tx, empresaId, id);

      const existente = await tx.fornecedor.findFirst({
        where: { empresaId, cnpjCpf: e.cnpjCpf, deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      const fornecedorId =
        existente?.id ??
        (
          await tx.fornecedor.create({
            data: {
              empresaId,
              tipoPessoa: e.tipoPessoa,
              razaoSocial: e.razaoSocial,
              nomeFantasia: e.nomeFantasia,
              cnpjCpf: e.cnpjCpf,
              inscricaoEstadual: e.inscricaoEstadual,
              endereco: e.endereco,
              complemento: e.complemento,
              bairro: e.bairro,
              codigoMunicipio: e.codigoMunicipio,
              municipio: e.municipio,
              uf: e.uf,
              cep: e.cep,
              telefone: dto.telefone || e.telefone,
              email: dto.email || e.email,
              origem: 'plataforma',
              situacaoErp: 'pendente',
              alteradoEm: new Date(),
              createdBy: usuarioId,
              updatedBy: usuarioId,
            },
            select: { id: true },
          })
        ).id;

      const { count } = await tx.documentoRecebido.updateMany({
        where: {
          empresaId,
          deletedAt: null,
          emitenteDocumento: e.cnpjCpf,
          fornecedorId: null,
          clienteId: null,
        },
        data: { fornecedorId, updatedBy: usuarioId },
      });
      return { fornecedorId, documentosLigados: count };
    });
  }

  /** Devolve à fila do ERP o fornecedor que o ERP recusou. */
  reenviar(
    empresaId: string,
    usuarioId: string,
    id: string,
  ): Promise<{ fornecedorId: string }> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const doc = await tx.documentoRecebido.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { fornecedor: { select: { id: true, situacaoErp: true } } },
      });
      if (!doc) throw new NotFoundException('Documento não encontrado');
      if (doc.fornecedor?.situacaoErp !== 'erro') {
        throw new BadRequestException(
          'Só o fornecedor que o ERP recusou pode ser reenviado.',
        );
      }
      await tx.fornecedor.update({
        where: { id: doc.fornecedor.id },
        data: {
          situacaoErp: 'pendente',
          erroErp: null,
          alteradoEm: new Date(),
          updatedBy: usuarioId,
        },
      });
      return { fornecedorId: doc.fornecedor.id };
    });
  }
}
