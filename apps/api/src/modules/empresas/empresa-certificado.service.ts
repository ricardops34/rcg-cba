import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { EmpresaCertificado } from '@plataforma/contracts';
import { criarCofre } from '../../common/cripto/segredo-cifrado';
import { PrismaService } from '../../common/prisma/prisma.service';
import { VARIAVEL_CHAVE_PARAMETROS } from '../parametros/parametros-cripto';
import {
  CertificadoInvalidoError,
  diasParaVencer,
  lerCertificadoA1,
  raizCnpj,
  type CertificadoLido,
} from './certificado-a1';
import { EmpresasService, type AtorEmpresa } from './empresas.service';

/**
 * Mesma chave mestra das senhas de SMTP/SMS (decisão de 2026-12-10): é um
 * segredo da empresa que a API precisa usar, do mesmo tipo. Trocar a chave
 * obriga a reenviar o certificado.
 */
const cofre = criarCofre(
  VARIAVEL_CHAVE_PARAMETROS,
  'Envie o certificado de novo em Administração > Empresas > Certificado digital.',
);

/** Um A1 tem poucos KB; 1 MB já é folga larga. */
export const CERTIFICADO_TAMANHO_MAXIMO = 1024 * 1024;

@Injectable()
export class EmpresaCertificadoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly empresas: EmpresasService,
  ) {}

  /** Dados do certificado em uso, ou null se a empresa não tem. */
  async consultar(
    empresaId: string,
    user: AtorEmpresa,
  ): Promise<EmpresaCertificado | null> {
    await this.empresas.garantirEscopo(user, empresaId);
    const reg = await this.prisma.withTenant(empresaId, (tx) =>
      tx.empresaCertificado.findUnique({ where: { empresaId } }),
    );
    return reg ? this.paraTela(reg) : null;
  }

  /**
   * Grava (ou troca) o certificado. Só aceita o que abre com a senha, tem a
   * chave privada, está no prazo e é da mesma raiz de CNPJ da empresa — um
   * certificado de outra empresa faria a SEFAZ devolver as notas dela.
   */
  async enviar(
    empresaId: string,
    arquivo: Buffer,
    senha: string,
    user: AtorEmpresa,
  ): Promise<EmpresaCertificado> {
    await this.empresas.garantirEscopo(user, empresaId);
    const empresa = await this.empresas.findOne(empresaId);
    if (!senha)
      throw new BadRequestException('Informe a senha do certificado.');

    let lido: CertificadoLido;
    try {
      lido = lerCertificadoA1(arquivo, senha);
    } catch (e) {
      if (e instanceof CertificadoInvalidoError) {
        throw new BadRequestException(e.message);
      }
      throw e;
    }

    const agora = new Date();
    if (lido.validoAte < agora) {
      throw new BadRequestException(
        `Certificado vencido em ${lido.validoAte.toLocaleDateString('pt-BR')}.`,
      );
    }
    if (lido.validoDe > agora) {
      throw new BadRequestException(
        `Certificado só vale a partir de ${lido.validoDe.toLocaleDateString('pt-BR')}.`,
      );
    }
    if (!lido.cnpj) {
      throw new BadRequestException(
        'O certificado não traz CNPJ — envie um e-CNPJ (A1 de pessoa jurídica).',
      );
    }
    if (raizCnpj(lido.cnpj) !== raizCnpj(empresa.cnpj)) {
      throw new BadRequestException(
        `O certificado é do CNPJ ${lido.cnpj}, de outra empresa. ` +
          'Envie o certificado desta empresa ou da matriz dela.',
      );
    }

    const dados = {
      arquivoCifrado: cofre.cifrar(arquivo.toString('base64')),
      senhaCifrada: cofre.cifrar(senha),
      titular: lido.titular,
      cnpj: lido.cnpj,
      emissor: lido.emissor,
      numeroSerie: lido.numeroSerie,
      validoDe: lido.validoDe,
      validoAte: lido.validoAte,
      enviadoPor: user.id,
      enviadoEm: agora,
    };
    const reg = await this.prisma.withTenant(empresaId, (tx) =>
      tx.empresaCertificado.upsert({
        where: { empresaId },
        create: { empresaId, ...dados },
        update: dados,
      }),
    );
    return this.paraTela(reg);
  }

  async remover(empresaId: string, user: AtorEmpresa) {
    await this.empresas.garantirEscopo(user, empresaId);
    const { count } = await this.prisma.withTenant(empresaId, (tx) =>
      tx.empresaCertificado.deleteMany({ where: { empresaId } }),
    );
    if (!count) throw new NotFoundException('A empresa não tem certificado.');
    return { success: true };
  }

  /**
   * Para uso interno (coletor da SEFAZ, fase 3b): o certificado aberto, ou
   * null se a empresa não tem. Nunca exponha o retorno numa rota.
   */
  async abrir(empresaId: string): Promise<CertificadoLido | null> {
    const reg = await this.prisma.withTenant(empresaId, (tx) =>
      tx.empresaCertificado.findUnique({ where: { empresaId } }),
    );
    if (!reg) return null;
    return lerCertificadoA1(
      Buffer.from(cofre.decifrar(reg.arquivoCifrado), 'base64'),
      cofre.decifrar(reg.senhaCifrada),
    );
  }

  /**
   * O certificado que vale para a empresa: o dela ou, sem ele, o de outra
   * empresa do mesmo grupo com a mesma raiz de CNPJ — o da matriz serve às
   * filiais (decisão do usuário, 2026-12-10). Só os dados de exibição; para
   * usar, `abrirParaEmpresa`.
   */
  async localizarParaEmpresa(empresaId: string) {
    const proprio = await this.registro(empresaId);
    if (proprio) return { registro: proprio, daMatriz: false };

    const empresa = await this.prisma.empresa.findUnique({
      where: { id: empresaId },
      select: { cnpj: true, grupoEconomicoId: true },
    });
    const raiz = raizCnpj(empresa?.cnpj ?? '');
    if (!empresa || raiz.length !== 8) return null;
    const irmas = await this.prisma.empresa.findMany({
      where: {
        grupoEconomicoId: empresa.grupoEconomicoId,
        id: { not: empresaId },
        deletedAt: null,
        cnpj: { startsWith: raiz },
      },
      select: { id: true },
      orderBy: { cnpj: 'asc' },
    });
    for (const { id } of irmas) {
      const reg = await this.registro(id);
      if (reg) return { registro: reg, daMatriz: true };
    }
    return null;
  }

  /** O certificado aberto que vale para a empresa (ver `localizarParaEmpresa`). */
  async abrirParaEmpresa(empresaId: string): Promise<CertificadoLido | null> {
    const achado = await this.localizarParaEmpresa(empresaId);
    if (!achado) return null;
    return lerCertificadoA1(
      Buffer.from(cofre.decifrar(achado.registro.arquivoCifrado), 'base64'),
      cofre.decifrar(achado.registro.senhaCifrada),
    );
  }

  private registro(empresaId: string) {
    return this.prisma.withTenant(empresaId, (tx) =>
      tx.empresaCertificado.findUnique({ where: { empresaId } }),
    );
  }

  private async paraTela(reg: {
    titular: string;
    cnpj: string;
    emissor: string;
    numeroSerie: string;
    validoDe: Date;
    validoAte: Date;
    enviadoPor: string | null;
    enviadoEm: Date;
  }): Promise<EmpresaCertificado> {
    const autor = reg.enviadoPor
      ? await this.prisma.usuario.findUnique({
          where: { id: reg.enviadoPor },
          select: { nome: true },
        })
      : null;
    return {
      titular: reg.titular,
      cnpj: reg.cnpj,
      emissor: reg.emissor,
      numeroSerie: reg.numeroSerie,
      validoDe: reg.validoDe.toISOString(),
      validoAte: reg.validoAte.toISOString(),
      diasParaVencer: diasParaVencer(reg.validoAte),
      enviadoPor: autor?.nome ?? null,
      enviadoEm: reg.enviadoEm.toISOString(),
    };
  }
}
