import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ParametrosService } from '../parametros/parametros.service';
import { DocumentoErpService } from './documento-erp.service';
import { lerDataInicial } from './sefaz/sefaz-coleta.service';

/**
 * Um parâmetro por tipo de documento (decisão do usuário, 2026-12-13). O da
 * NFS-e (ERP_ENVIO_AUTO_NFSE) já existe no cadastro e ainda não é lido: a
 * NFS-e chega à Central (fase 6), mas é lançada direto no ERP.
 */
export const PARAMETRO_NFE = 'ERP_ENVIO_AUTO_NFE';
export const PARAMETRO_CTE = 'ERP_ENVIO_AUTO_CTE';
const PARAMETRO_DESDE = 'ERP_ENVIO_AUTO_DESDE';

const INTERVALO_MS = 5 * 60_000;
/** Sem data no parâmetro, ligar o envio não pode despejar o histórico no ERP. */
const DIAS_SEM_DATA = 30;

/**
 * Envio automático ao ERP. É varredura, e não gatilho na chegada do XML, para
 * pegar também o que só fica pronto depois: o fornecedor cadastrado mais
 * tarde, ou o parâmetro ligado com documentos já na Central.
 */
@Injectable()
export class EnvioErpAutomaticoService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(EnvioErpAutomaticoService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly documentos: DocumentoErpService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        try {
          await this.enviarEmpresa(id);
        } catch (e) {
          this.logger.error(
            `Envio automático ao ERP da empresa ${id} falhou: ${e instanceof Error ? e.message : e}`,
          );
        }
      }
    } catch (e) {
      this.logger.error(`Falha na varredura do envio ao ERP: ${e}`);
    } finally {
      this.rodando = false;
    }
  }

  async enviarEmpresa(empresaId: string) {
    const nfe = await this.parametros.obterBoolean(
      empresaId,
      PARAMETRO_NFE,
      false,
    );
    const cte = await this.parametros.obterBoolean(
      empresaId,
      PARAMETRO_CTE,
      false,
    );
    if (!nfe && !cte) return;
    const data = lerDataInicial(
      await this.parametros.obterTexto(empresaId, PARAMETRO_DESDE),
    );
    const desde = data
      ? new Date(`${data}T00:00:00Z`)
      : new Date(Date.now() - DIAS_SEM_DATA * 86_400_000);
    const r = await this.documentos.enfileirarAutomatico(
      empresaId,
      { nfe, cte },
      desde,
    );
    if (r.enviados || r.recusados) {
      this.logger.log(
        `Envio automático ao ERP, empresa ${empresaId}: ${r.enviados} na fila, ${r.recusados} sem condição de ir.`,
      );
    }
  }
}
