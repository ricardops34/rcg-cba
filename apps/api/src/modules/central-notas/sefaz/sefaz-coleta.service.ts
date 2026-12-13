import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { SefazColetaSituacao } from '@plataforma/contracts';
import { whereEmpresaAcessivel } from '../../../common/empresa/situacao-empresa';
import { PrismaService } from '../../../common/prisma/prisma.service';
import type { CertificadoLido } from '../../empresas/certificado-a1';
import { EmpresaCertificadoService } from '../../empresas/empresa-certificado.service';
import { ParametrosService } from '../../parametros/parametros.service';
import { AUTOR_SEFAZ, CentralNotasService } from '../central-notas.service';
import { lerDocumentoFiscal } from '../documento-xml';
import {
  CSTAT_CONSUMO_INDEVIDO,
  CSTAT_DOCUMENTOS,
  EVENTO_CANCELAMENTO,
  lerDistribuicao,
  lerEvento,
  lerResumoNfe,
  montarDistribuicao,
  nsu15,
  type DocumentoDfe,
  type RetornoDistribuicao,
  type ServicoDfe,
} from './distribuicao-dfe';
import {
  EVENTOS_POR_LOTE,
  lerRetornoCiencia,
  montarCiencia,
} from './evento-ciencia';
import {
  AMBIENTES_SEFAZ,
  SefazComunicacaoError,
  chamarSefaz,
  codigoUf,
  tpAmb,
  type AmbienteSefaz,
} from './sefaz-cliente';

/** Parâmetro por empresa: producao, homologacao ou vazio (desligado). */
export const PARAMETRO_SEFAZ_AMBIENTE = 'SEFAZ_DFE_AMBIENTE';

/** De quanto em quanto tempo a varredura olha quem pode consultar. */
const INTERVALO_MS = 5 * 60_000;
/** Espera da SEFAZ quando não há documento novo (137) ou houve consumo indevido (656). */
const ESPERA_SEFAZ_MS = 60 * 60_000;
/** Depois de falha de comunicação, tenta de novo em 15 minutos. */
const ESPERA_FALHA_MS = 15 * 60_000;
/** Trava da passagem em andamento (vale se o processo cair no meio). */
const TRAVA_MS = 15 * 60_000;
/** Páginas (até 50 documentos cada) por passagem; o resto fica para a próxima. */
const PAGINAS_POR_PASSAGEM = 20;
/** Lotes de Ciência por passagem (20 eventos cada). */
const LOTES_CIENCIA_POR_PASSAGEM = 5;

const SERVICOS: ServicoDfe[] = ['nfe', 'cte'];

type EmpresaColeta = { id: string; cnpj: string; uf: string | null };

/**
 * Coleta na SEFAZ — Central de Notas, fase 3b.
 *
 * Por empresa com o parâmetro ligado: Distribuição DF-e da NF-e e do CT-e por
 * NSU, com o certificado A1 dela (ou da matriz), e Ciência da Operação nas
 * NF-e que chegaram como resumo. O XML completo vem numa consulta seguinte e
 * completa o documento pelo mesmo `CentralNotasService.gravar` do upload.
 *
 * As regras de uso da SEFAZ mandam no ritmo: sem documento novo, só se
 * consulta de novo depois de 1 hora — quem insiste é bloqueado (656).
 */
@Injectable()
export class SefazColetaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SefazColetaService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly certificados: EmpresaCertificadoService,
    private readonly central: CentralNotasService,
  ) {}

  onModuleInit() {
    // Um minuto depois do boot, para não disputar a subida da API.
    setTimeout(() => void this.varrer(), 60_000).unref();
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async ambienteDe(empresaId: string): Promise<AmbienteSefaz | null> {
    const valor = (
      await this.parametros.obterTexto(empresaId, PARAMETRO_SEFAZ_AMBIENTE)
    )
      ?.trim()
      .toLowerCase() as AmbienteSefaz | undefined;
    return valor && AMBIENTES_SEFAZ.includes(valor) ? valor : null;
  }

  private async varrer() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true, cnpj: true, uf: true },
      });
      for (const empresa of empresas) {
        const ambiente = await this.ambienteDe(empresa.id);
        if (!ambiente) continue;
        try {
          await this.coletarEmpresa(empresa, ambiente);
        } catch (e) {
          this.logger.error(
            `Coleta SEFAZ da empresa ${empresa.id} falhou: ${e instanceof Error ? e.message : e}`,
          );
        }
      }
    } catch (e) {
      this.logger.error(`Falha na varredura da SEFAZ: ${e}`);
    } finally {
      this.rodando = false;
    }
  }

  private async coletarEmpresa(e: EmpresaColeta, ambiente: AmbienteSefaz) {
    const cnpj = e.cnpj.replace(/\D/g, '');
    const cUF = codigoUf(e.uf);
    for (const servico of SERVICOS)
      await this.garantirControle(e.id, servico, cnpj);

    const livres = await this.travar(e.id);
    if (!livres.length) return;

    const falhaGeral = async (erro: string, esperaMs: number) => {
      for (const servico of livres) {
        await this.atualizarControle(e.id, servico, {
          erro,
          proximaConsultaEm: new Date(Date.now() + esperaMs),
        });
      }
    };
    if (cnpj.length !== 14) {
      return falhaGeral(
        'A empresa não tem CNPJ válido no cadastro.',
        ESPERA_SEFAZ_MS,
      );
    }
    if (!cUF) {
      return falhaGeral('A empresa não tem UF no cadastro.', ESPERA_SEFAZ_MS);
    }

    let certificado: CertificadoLido | null;
    try {
      certificado = await this.certificados.abrirParaEmpresa(e.id);
    } catch (erro) {
      return falhaGeral(
        `Não foi possível abrir o certificado: ${erro instanceof Error ? erro.message : erro}`,
        ESPERA_SEFAZ_MS,
      );
    }
    if (!certificado) {
      return falhaGeral(
        'Sem certificado A1: envie em Administração > Empresas > Certificado.',
        ESPERA_SEFAZ_MS,
      );
    }
    if (certificado.validoAte < new Date()) {
      return falhaGeral('O certificado A1 está vencido.', ESPERA_SEFAZ_MS);
    }

    for (const servico of livres) {
      await this.coletarServico(
        e.id,
        cnpj,
        cUF,
        servico,
        ambiente,
        certificado,
      );
    }
    await this.manifestarCiencia(e.id, cnpj, ambiente, certificado);
  }

  private garantirControle(
    empresaId: string,
    servico: ServicoDfe,
    cnpj: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const c = await tx.sefazDfeControle.upsert({
        where: { empresaId_servico: { empresaId, servico } },
        create: { empresaId, servico, cnpj },
        update: {},
      });
      // CNPJ trocado no cadastro: o NSU é por CNPJ, então recomeça do zero.
      if (c.cnpj !== cnpj) {
        await tx.sefazDfeControle.update({
          where: { id: c.id },
          data: { cnpj, ultNsu: '000000000000000', maxNsu: null },
        });
      }
    });
  }

  /**
   * Pega os serviços cujo horário chegou e empurra o horário deles antes de
   * consultar — duas passagens (ou duas réplicas da API) não consultam o
   * mesmo CNPJ ao mesmo tempo, o que a SEFAZ trataria como consumo indevido.
   */
  private travar(empresaId: string): Promise<ServicoDfe[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const agora = new Date();
      const livres: ServicoDfe[] = [];
      for (const servico of SERVICOS) {
        const { count } = await tx.sefazDfeControle.updateMany({
          where: { empresaId, servico, proximaConsultaEm: { lte: agora } },
          data: { proximaConsultaEm: new Date(agora.getTime() + TRAVA_MS) },
        });
        if (count) livres.push(servico);
      }
      return livres;
    });
  }

  private atualizarControle(
    empresaId: string,
    servico: ServicoDfe,
    data: {
      ultNsu?: string;
      maxNsu?: string | null;
      proximaConsultaEm?: Date;
      ultimaConsultaEm?: Date;
      ultimoCStat?: string;
      ultimoMotivo?: string;
      erro?: string | null;
    },
  ) {
    return this.prisma.withTenant(empresaId, (tx) =>
      tx.sefazDfeControle.update({
        where: { empresaId_servico: { empresaId, servico } },
        data,
      }),
    );
  }

  private async coletarServico(
    empresaId: string,
    cnpj: string,
    cUF: string,
    servico: ServicoDfe,
    ambiente: AmbienteSefaz,
    certificado: CertificadoLido,
  ) {
    const controle = await this.prisma.withTenant(empresaId, (tx) =>
      tx.sefazDfeControle.findUnique({
        where: { empresaId_servico: { empresaId, servico } },
      }),
    );
    let ultNsu = controle?.ultNsu ?? '0';
    const contagem = { documentos: 0, gravados: 0 };

    for (let pagina = 0; pagina < PAGINAS_POR_PASSAGEM; pagina++) {
      let ret: RetornoDistribuicao;
      try {
        const resposta = await chamarSefaz(
          ambiente,
          servico === 'nfe' ? 'nfeDistribuicao' : 'cteDistribuicao',
          montarDistribuicao({
            servico,
            tpAmb: tpAmb(ambiente),
            cUFAutor: cUF,
            cnpj,
            ultNsu,
          }),
          certificado,
        );
        ret = lerDistribuicao(resposta);
      } catch (erro) {
        await this.atualizarControle(empresaId, servico, {
          erro:
            erro instanceof SefazComunicacaoError
              ? erro.message
              : `Falha na consulta: ${erro instanceof Error ? erro.message : erro}`,
          proximaConsultaEm: new Date(Date.now() + ESPERA_FALHA_MS),
        });
        return;
      }

      for (const doc of ret.documentos) {
        contagem.documentos++;
        if (await this.processarDocumento(empresaId, cnpj, doc))
          contagem.gravados++;
      }

      // Na 656 a SEFAZ também devolve o ultNSU a usar.
      if (ret.ultNsu && Number(ret.ultNsu) > 0) ultNsu = nsu15(ret.ultNsu);
      const temMais =
        ret.cStat === CSTAT_DOCUMENTOS &&
        !!ret.maxNsu &&
        Number(ultNsu) < Number(ret.maxNsu);
      const recusa =
        ret.cStat !== CSTAT_DOCUMENTOS && ret.cStat !== '137'
          ? `${ret.cStat} - ${ret.xMotivo}`
          : null;

      await this.atualizarControle(empresaId, servico, {
        ultNsu,
        maxNsu: ret.maxNsu ? nsu15(ret.maxNsu) : null,
        ultimaConsultaEm: new Date(),
        ultimoCStat: ret.cStat,
        ultimoMotivo: ret.xMotivo,
        // 656 é aviso de ritmo, não erro de configuração.
        erro: ret.cStat === CSTAT_CONSUMO_INDEVIDO ? null : recusa,
        proximaConsultaEm: temMais
          ? new Date()
          : new Date(Date.now() + ESPERA_SEFAZ_MS),
      });
      if (!temMais) break;
    }

    if (contagem.documentos) {
      this.logger.log(
        `SEFAZ ${servico} empresa ${empresaId}: ${contagem.documentos} documento(s), ${contagem.gravados} gravado(s).`,
      );
    }
  }

  /**
   * Um documento da Distribuição. Erro num documento não para o lote: o NSU
   * anda e o resto vale (o documento perdido ainda pode vir pelo ERP ou
   * upload). Devolve se algo foi gravado.
   */
  private async processarDocumento(
    empresaId: string,
    cnpj: string,
    doc: DocumentoDfe,
  ): Promise<boolean> {
    try {
      if (doc.schema.startsWith('resNFe')) {
        const resumo = lerResumoNfe(doc.xml);
        if (!resumo) return false;
        return (
          (await this.central.gravarResumoSefaz(empresaId, cnpj, resumo)) !==
          'ja_existia'
        );
      }
      if (
        doc.schema.startsWith('procNFe') ||
        doc.schema.startsWith('procCTe')
      ) {
        const lido = lerDocumentoFiscal(doc.xml);
        const r = await this.central.gravar(
          empresaId,
          lido,
          doc.xml,
          'sefaz',
          AUTOR_SEFAZ,
        );
        return r.situacao === 'incluido' || r.situacao === 'completado';
      }
      if (
        doc.schema.startsWith('resEvento') ||
        doc.schema.startsWith('procEvento')
      ) {
        const evento = lerEvento(doc.xml);
        if (evento?.tpEvento === EVENTO_CANCELAMENTO) {
          return this.central.marcarCanceladoSefaz(empresaId, evento.chave);
        }
      }
      return false;
    } catch (erro) {
      this.logger.warn(
        `SEFAZ: documento NSU ${doc.nsu} (${doc.schema}) da empresa ${empresaId} não foi gravado: ${erro instanceof Error ? erro.message : erro}`,
      );
      return false;
    }
  }

  /** Ciência da Operação das NF-e na fila, em lotes de 20. */
  private async manifestarCiencia(
    empresaId: string,
    cnpj: string,
    ambiente: AmbienteSefaz,
    certificado: CertificadoLido,
  ) {
    const chaves = await this.central.pendentesCiencia(
      empresaId,
      EVENTOS_POR_LOTE * LOTES_CIENCIA_POR_PASSAGEM,
    );
    for (let i = 0; i < chaves.length; i += EVENTOS_POR_LOTE) {
      const lote = chaves.slice(i, i + EVENTOS_POR_LOTE);
      try {
        const resposta = await chamarSefaz(
          ambiente,
          'nfeEvento',
          montarCiencia({
            chaves: lote,
            cnpj,
            tpAmb: tpAmb(ambiente),
            certificado,
          }),
          certificado,
        );
        await this.central.registrarCiencia(
          empresaId,
          lerRetornoCiencia(resposta, lote),
        );
      } catch (erro) {
        // Falha de comunicação: o lote continua pendente para a próxima passagem.
        this.logger.warn(
          `SEFAZ: Ciência da Operação da empresa ${empresaId} não foi enviada: ${erro instanceof Error ? erro.message : erro}`,
        );
        return;
      }
    }
  }

  /** Painel da tela: ambiente, certificado, controles e a fila da Ciência. */
  async situacao(empresaId: string): Promise<SefazColetaSituacao> {
    const [ambiente, achado, controles, ciencia] = await Promise.all([
      this.ambienteDe(empresaId),
      this.certificados.localizarParaEmpresa(empresaId),
      this.prisma.withTenant(empresaId, (tx) =>
        tx.sefazDfeControle.findMany({
          where: { empresaId },
          orderBy: { servico: 'desc' },
        }),
      ),
      this.central.contagemCiencia(empresaId),
    ]);
    return {
      ambiente,
      certificado: achado
        ? {
            titular: achado.registro.titular,
            validoAte: achado.registro.validoAte.toISOString(),
            daMatriz: achado.daMatriz,
          }
        : null,
      servicos: controles.map((c) => ({
        servico: c.servico as ServicoDfe,
        ultimaConsultaEm: c.ultimaConsultaEm?.toISOString() ?? null,
        proximaConsultaEm: c.proximaConsultaEm.toISOString(),
        ultimoCStat: c.ultimoCStat,
        ultimoMotivo: c.ultimoMotivo,
        erro: c.erro,
      })),
      ciencia,
    };
  }
}
