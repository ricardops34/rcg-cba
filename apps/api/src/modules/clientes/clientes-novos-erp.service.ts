import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { ConsultaCnpjResultado } from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { SugestaoCompraService } from '../sugestao-compra/sugestao-compra.service';
import { ClientesReceitaLoteService } from './clientes-receita-lote.service';
import { EnriquecimentoService } from './enriquecimento.service';

/** De quanto em quanto tempo a fila do preparo é olhada. */
const INTERVALO_MS = 5 * 60_000;
/** Quantos clientes uma passagem prepara, por empresa. */
const LOTE = 50;
/** Cortesia com o serviço da Receita entre uma consulta e outra. */
const PAUSA_MS = 1000;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const digitos = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

type Pendente = {
  id: string;
  cnpjCpf: string | null;
  ativo: boolean;
  deletedAt: Date | null;
  createdBy: string | null;
  updatedBy: string | null;
};

/**
 * Preparo do cliente novo que chega do ERP (pedido do usuário, 2026-11-27):
 * **CNAE pela Receita** e **cálculo da sugestão de compra**, sem ninguém
 * precisar apertar os botões "Atualizar pela Receita" e "Calcular".
 *
 * A integração só marca o cliente (`preparoErpPendente`) — a consulta externa
 * não cabe dentro da carga do ERP, que pode trazer centenas de clientes de
 * uma vez. Esta varredura faz o resto, no mesmo molde das demais
 * (`setInterval` dentro da API, sem fila): a marca fica no banco, então um
 * reinício no meio não perde ninguém.
 *
 * - **CNAE:** só o ramo. Os demais campos da Receita ficam de fora — a origem
 *   do cadastro é o ERP. Cliente sem CNAE recebe os da Receita direto (é
 *   preenchimento, como no lote); CNAE travado na configuração da empresa vai
 *   para a fila de aprovação, como sempre.
 * - **Sugestão:** o mesmo cálculo do "Calcular" da tela. Cliente sem compra
 *   recebe o que o ramo compra.
 * - Receita fora do ar: o cliente continua marcado e volta na próxima
 *   passagem. CNPJ que a Receita não conhece não é falha: segue sem CNAE e
 *   sai da fila.
 */
@Injectable()
export class ClientesNovosErpService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ClientesNovosErpService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly enriquecimento: EnriquecimentoService,
    private readonly receita: ClientesReceitaLoteService,
    private readonly sugestao: SugestaoCompraService,
  ) {}

  onModuleInit() {
    void this.varrer();
    // `unref` para o timer não segurar o processo no encerramento.
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer() {
    // Uma passagem longa (Receita lenta) não pode ser atropelada pela próxima.
    if (this.rodando) return;
    this.rodando = true;
    try {
      // Empresa por empresa porque `clientes` tem RLS: sem `withTenant` a
      // consulta volta vazia.
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        await this.prepararEmpresa(id);
      }
    } catch (erro) {
      this.logger.error(`Falha no preparo de clientes novos do ERP: ${erro}`);
    } finally {
      this.rodando = false;
    }
  }

  private async prepararEmpresa(empresaId: string) {
    const pendentes: Pendente[] = await this.prisma.withTenant(
      empresaId,
      (tx) =>
        tx.cliente.findMany({
          where: { empresaId, preparoErpPendente: true },
          orderBy: { createdAt: 'asc' },
          take: LOTE,
          select: {
            id: true,
            cnpjCpf: true,
            ativo: true,
            deletedAt: true,
            createdBy: true,
            updatedBy: true,
          },
        }),
    );
    for (const cliente of pendentes) {
      const desfecho = await this.preparar(empresaId, cliente);
      // A Receita não respondeu: os próximos também não teriam resposta.
      if (desfecho === 'receita_indisponivel') return;
    }
  }

  private async preparar(
    empresaId: string,
    cliente: Pendente,
  ): Promise<'feito' | 'receita_indisponivel'> {
    if (cliente.ativo && !cliente.deletedAt) {
      const cnpj = digitos(cliente.cnpjCpf);
      const semCnae =
        cnpj.length === 14 &&
        (await this.prisma.withTenant(empresaId, (tx) =>
          tx.clienteCnae.count({
            where: { empresaId, clienteId: cliente.id, deletedAt: null },
          }),
        )) === 0;

      if (semCnae) {
        let consulta: ConsultaCnpjResultado | null = null;
        try {
          consulta = await this.enriquecimento.consultarCnpj(cnpj);
        } catch (err) {
          if (!(err instanceof NotFoundException)) {
            this.logger.warn(
              `Preparo do cliente ${cliente.id}: Receita indisponível, ` +
                `tenta de novo na próxima passagem — ${mensagem(err)}`,
            );
            return 'receita_indisponivel';
          }
        }
        if (consulta) {
          await this.receita.aplicarReceita(
            empresaId,
            // Quem trouxe o cliente: o marcador da chave de integração.
            cliente.createdBy ?? cliente.updatedBy ?? 'integracao',
            cliente.id,
            consulta,
            {
              registrarNaAgenda: false,
              contexto: 'Cliente novo do ERP',
              somenteCnae: true,
            },
          );
        }
        await dormir(PAUSA_MS);
      }

      // Sem CNAE (CPF, CNPJ fora da Receita) o cálculo não grava nada e só
      // devolve o motivo; bloqueado volta erro. Nenhum dos dois prende o
      // cliente na fila: os botões da tela continuam valendo.
      try {
        await this.sugestao.gerarParaClienteSistema(empresaId, cliente.id);
      } catch (err) {
        this.logger.warn(
          `Preparo do cliente ${cliente.id}: sugestão não calculada — ${mensagem(err)}`,
        );
      }
    }

    await this.prisma.withTenant(empresaId, (tx) =>
      tx.cliente.updateMany({
        where: { id: cliente.id, empresaId },
        data: { preparoErpPendente: false },
      }),
    );
    return 'feito';
  }
}

const mensagem = (err: unknown) =>
  err instanceof Error ? err.message : String(err);
