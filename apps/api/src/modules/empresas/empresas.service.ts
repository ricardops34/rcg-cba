import { sanitizarTermos } from '../../common/html/sanitizar-termos';
import { existsSync, unlink } from 'node:fs';
import { garantirVagaDeEmpresa } from '../../common/empresa/limite-empresas';
import { criarConteudoInicialLeads } from '../leads/conteudo-inicial-leads';
import { validarDocumentoEmpresa } from '../../common/empresa/documento-empresa';
import { basename, join } from 'node:path';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { carregarHorarioEmpresa } from '../../common/horario/horario-empresa';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildPaginatedResult, paginationToSkipTake } from '../../common/pagination/paginate';
import {
  BANNERS_DIR,
  bannerPublicPath,
  LOGOS_DIR,
  logoPublicPath,
} from '../../common/uploads/uploads.config';
import type { EmpresaCreate, EmpresaHorarios, EmpresaQuery, EmpresaUpdate } from '@plataforma/contracts';

const SORT_FIELDS = new Set([
  'razaoSocial',
  'nomeFantasia',
  'cnpj',
  'situacao',
  'createdAt',
]);

/**
 * Campos que só a administração da plataforma governa. Um administrador de
 * empresa que os alcançasse se liberaria sozinho — estenderia o próprio teste,
 * sairia de suspenso, apagaria o teto de usuários. Por isso a lista é
 * removida do payload antes do `update`, em vez de apenas escondida da tela.
 */
const CAMPOS_DA_PLATAFORMA = [
  'ePlataforma',
  'situacao',
  'testeExpiraEm',
  'limiteUsuarios',
] as const;

/** Quem está executando a ação: id, empresa da sessão e se administra a plataforma. */
export type AtorEmpresa = {
  id: string;
  empresaAtivaId?: string;
  administradorPlataforma?: boolean;
  isAdmin?: boolean;
};

@Injectable()
export class EmpresasService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Recusa quem tenta alcançar empresa que não é a sua.
   *
   * O administrador da plataforma passa por qualquer uma; o administrador de
   * empresa, só pela empresa ativa da sessão dele. Antes disto, a permissão
   * `empresas.editar` — que o perfil Administrador tem — valia para **todas**
   * as empresas da base, porque o service nunca comparou o id recebido com o
   * da sessão.
   */
  private async garantirEscopo(
    user: AtorEmpresa,
    empresaId: string,
  ) {
    if (user.administradorPlataforma) return;
    if (user.isAdmin) {
      const ator = await this.prisma.usuario.findUnique({ where: { id: user.id }, select: { grupoEconomicoId: true } });
      if (ator?.grupoEconomicoId && await this.prisma.empresa.findFirst({ where: { id: empresaId, grupoEconomicoId: ator.grupoEconomicoId, deletedAt: null }, select: { id: true } })) return;
    }
    if (user.empresaAtivaId !== empresaId) {
      throw new ForbiddenException('Esta empresa não é a da sua sessão');
    }
  }

  /** Tira do payload o que só a plataforma pode mudar. */
  private semCamposDaPlataforma<T extends Record<string, unknown>>(
    input: T,
    administradorPlataforma: boolean,
  ) {
    if (administradorPlataforma) return input;
    const out = { ...input };
    for (const campo of CAMPOS_DA_PLATAFORMA) delete out[campo];
    return out;
  }

  /** Campo vazio do formulário vira null no banco (mesmo padrão dos demais cadastros). */
  private limpar<T extends Record<string, unknown>>(input: T) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      // O texto dos termos é HTML exibido a todos os usuários da empresa: limpo
      // aqui, ao gravar (SEC-10) — o navegador limpa de novo ao exibir.
      out[k] = k === 'termosUso' && typeof v === 'string' ? sanitizarTermos(v) : v === '' ? null : v;
    }
    return out;
  }

  async findAll(query: EmpresaQuery, user?: AtorEmpresa) {
    let idsEscopo: string[] | undefined = undefined;

    if (user && !user.administradorPlataforma) {
      const empresasDoUsuario = await this.prisma.withUsuario(user.id, (tx) => tx.usuarioEmpresa.findMany({
        where: { usuarioId: user.id, deletedAt: null, ativo: true },
        select: { empresaId: true },
      }));
      const ids = new Set(empresasDoUsuario.map((e) => e.empresaId));
      if (user.empresaAtivaId) ids.add(user.empresaAtivaId);
      idsEscopo = Array.from(ids);
      if (user.isAdmin) {
        const ator = await this.prisma.usuario.findUnique({ where: { id: user.id }, select: { grupoEconomicoId: true } });
        if (ator?.grupoEconomicoId) {
          const empresasGrupo = await this.prisma.empresa.findMany({ where: { grupoEconomicoId: ator.grupoEconomicoId, deletedAt: null }, select: { id: true } });
          idsEscopo = empresasGrupo.map((e) => e.id);
        }
      }
    }

    const where = {
      deletedAt: null,
      ...(idsEscopo !== undefined ? { id: { in: idsEscopo } } : {}),
      ...(query.situacao !== undefined ? { situacao: query.situacao } : {}),
      ...(query.search
        ? {
            OR: [
              { razaoSocial: { contains: query.search, mode: 'insensitive' as const } },
              { nomeFantasia: { contains: query.search, mode: 'insensitive' as const } },
              { cnpj: { contains: query.search } },
            ],
          }
        : {}),
    };
    const sortField = query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'razaoSocial';

    const [data, total] = await Promise.all([
      this.prisma.empresa.findMany({
        where,
        ...paginationToSkipTake(query),
        orderBy: { [sortField]: query.sortOrder },
      }),
      this.prisma.empresa.count({ where }),
    ]);

    return buildPaginatedResult(data, total, query);
  }

  async findOne(id: string) {
    const empresa = await this.prisma.empresa.findFirst({
      where: { id, deletedAt: null },
    });
    if (!empresa) throw new NotFoundException('Empresa não encontrada');
    return empresa;
  }

  /**
   * Detalhe de uma empresa, conferindo antes que ela seja alcançável por quem
   * pediu. É o que a rota `GET /empresas/:id` usa — a versão sem conferência
   * fica para uso interno, onde o id já veio da própria sessão.
   */
  async findOneDoAtor(id: string, user: AtorEmpresa) {
    await this.garantirEscopo(user, id);
    return this.findOne(id);
  }

  async create(input: EmpresaCreate, userId: string) {
    validarDocumentoEmpresa(input.tipoPessoa, input.cnpj);
    const existente = await this.prisma.empresa.findUnique({
      where: { cnpj: input.cnpj },
    });
    if (existente) throw new ConflictException('CNPJ já cadastrado');

    if (input.alias) await this.ensureAliasDisponivel(input.alias);

    // Toda empresa tem grupo econômico: entra no informado (tela do grupo,
    // "Adicionar empresa") ou nasce um com o nome dela.
    const { grupoEconomicoId, ...dados } = input;
    if (grupoEconomicoId) {
      const existe = await this.prisma.grupoEconomico.findFirst({
        where: { id: grupoEconomicoId, deletedAt: null },
        select: { id: true },
      });
      if (!existe) throw new NotFoundException('Grupo econômico não encontrado');
    }
    const empresa = await this.prisma.empresa.create({
      data: {
        ...(this.limpar(dados) as object),
        grupoEconomico: grupoEconomicoId
          ? { connect: { id: grupoEconomicoId } }
          : { create: { descricao: input.nomeFantasia, createdBy: userId, updatedBy: userId } },
        createdBy: userId,
        updatedBy: userId,
      } as never,
    });
    // Cadências e etiquetas de lead prontas (03/12/2026).
    await this.prisma.withTenant(empresa.id, (tx) => criarConteudoInicialLeads(tx, empresa.id));
    return empresa;
  }

  async createDoAtor(input: EmpresaCreate, user: AtorEmpresa) {
    if (user.administradorPlataforma) return this.create(input, user.id);
    if (!user.isAdmin) throw new ForbiddenException('Somente administradores podem criar empresas');
    const ator = await this.prisma.usuario.findUnique({ where: { id: user.id }, select: { grupoEconomicoId: true } });
    if (!ator?.grupoEconomicoId) throw new ForbiddenException('Sua empresa precisa fazer parte de um grupo econômico para criar outra empresa. O grupo é cadastrado pela administração da plataforma.');
    validarDocumentoEmpresa(input.tipoPessoa, input.cnpj);
    // Modo sistema: o CNPJ é único na base inteira, não só no grupo.
    if (await this.prisma.withSistema((tx) => tx.empresa.findUnique({ where: { cnpj: input.cnpj }, select: { id: true } }))) throw new ConflictException('CNPJ já cadastrado');
    if (input.alias) await this.ensureAliasDisponivel(input.alias);
    return this.prisma.$transaction(async (tx) => {
      const assinatura = await garantirVagaDeEmpresa(tx, ator.grupoEconomicoId!);
      const origem = user.empresaAtivaId ? await tx.empresa.findUnique({ where: { id: user.empresaAtivaId }, select: { testeExpiraEm: true } }) : null;
      const empresa = await tx.empresa.create({ data: {
        ...(this.limpar(input) as object),
        grupoEconomicoId: ator.grupoEconomicoId,
        // A nova empresa utiliza o contrato do grupo, sem gerar nova cobrança.
        ePlataforma: false, situacao: assinatura.situacao === 'teste' ? 'teste' : 'ativa',
        testeExpiraEm: assinatura.situacao === 'teste' ? origem?.testeExpiraEm ?? null : null,
        limiteUsuarios: assinatura.plano.limiteUsuarios,
        createdBy: user.id, updatedBy: user.id,
      } as never });
      await tx.$executeRaw`SELECT set_config('app.current_empresa_id', ${empresa.id}, true)`;
      // Só o acesso: o perfil é do usuário (quem cria já administra o grupo).
      await tx.usuarioEmpresa.create({ data: { empresaId: empresa.id, usuarioId: user.id, createdBy: user.id, updatedBy: user.id } });
      // Cadências e etiquetas de lead prontas (03/12/2026).
      await criarConteudoInicialLeads(tx, empresa.id);
      return empresa;
    });
  }

  async update(id: string, input: EmpresaUpdate, user: AtorEmpresa) {
    await this.garantirEscopo(user, id);
    const atual = await this.findOne(id);
    if (input.tipoPessoa !== undefined || input.cnpj !== undefined) {
      validarDocumentoEmpresa(input.tipoPessoa ?? atual.tipoPessoa, input.cnpj ?? atual.cnpj);
    }
    if (input.alias) await this.ensureAliasDisponivel(input.alias, id);
    const dados = this.semCamposDaPlataforma(
      this.limpar(input),
      user.administradorPlataforma === true,
    );
    return this.prisma.empresa.update({
      where: { id },
      data: { ...(dados as object), updatedBy: user.id } as never,
    });
  }

  /** Horário de atendimento da empresa (sem cadastro, o comercial padrão). */
  async horarios(id: string, user: AtorEmpresa): Promise<EmpresaHorarios> {
    await this.garantirEscopo(user, id);
    return this.prisma.withTenant(id, async (tx) => ({
      horarios: await carregarHorarioEmpresa(tx, id),
    }));
  }

  /** Substitui todas as faixas do horário de atendimento. */
  async salvarHorarios(id: string, input: EmpresaHorarios, user: AtorEmpresa): Promise<EmpresaHorarios> {
    await this.garantirEscopo(user, id);
    await this.findOne(id);
    return this.prisma.withTenant(id, async (tx) => {
      await tx.empresaHorarioAtendimento.deleteMany({ where: { empresaId: id } });
      await tx.empresaHorarioAtendimento.createMany({
        data: input.horarios.map((h) => ({ ...h, empresaId: id, createdBy: user.id, updatedBy: user.id })),
      });
      return { horarios: await carregarHorarioEmpresa(tx, id) };
    });
  }

  /** Garante que o alias não está em uso por outra empresa. */
  private async ensureAliasDisponivel(alias: string, ignorarId?: string) {
    // Modo sistema: o alias é único na base inteira (é a URL de login).
    const emUso = await this.prisma.withSistema((tx) =>
      tx.empresa.findFirst({
        where: {
          alias,
          deletedAt: null,
          ...(ignorarId ? { NOT: { id: ignorarId } } : {}),
        },
        select: { id: true },
      }),
    );
    if (emUso) throw new ConflictException('Alias já em uso por outra empresa');
  }

  /** Define (ou remove, com null) o logo da empresa a partir do arquivo já gravado em disco. */
  async setLogo(id: string, filename: string | null, user: AtorEmpresa) {
    await this.garantirEscopo(user, id);
    const empresa = await this.findOne(id);

    // Remove o logo anterior (best-effort) para não acumular órfãos em disco.
    if (empresa.logoUrl) {
      const anterior = join(LOGOS_DIR, basename(empresa.logoUrl));
      if (existsSync(anterior)) unlink(anterior, () => undefined);
    }

    return this.prisma.empresa.update({
      where: { id },
      data: { logoUrl: filename ? logoPublicPath(filename) : null, updatedBy: user.id },
    });
  }

  /**
   * Define (ou remove, com `null`) o logo do DANFE a partir do arquivo já
   * gravado. O anterior sai do disco, como no logo da empresa.
   */
  async setLogoDanfe(id: string, filename: string | null, user: AtorEmpresa) {
    await this.garantirEscopo(user, id);
    const empresa = await this.findOne(id);

    if (empresa.logoDanfeUrl) {
      const anterior = join(LOGOS_DIR, basename(empresa.logoDanfeUrl));
      if (existsSync(anterior)) unlink(anterior, () => undefined);
    }

    return this.prisma.empresa.update({
      where: { id },
      data: {
        logoDanfeUrl: filename ? logoPublicPath(filename) : null,
        updatedBy: user.id,
      },
    });
  }

  /**
   * Define a imagem da faixa institucional a partir do arquivo já gravado.
   *
   * Não liga a faixa sozinha: enviar a imagem e decidir exibir são ações
   * diferentes, e o admin costuma subir a arte antes de publicar.
   */
  async setBanner(id: string, filename: string, user: AtorEmpresa) {
    await this.garantirEscopo(user, id);
    const empresa = await this.findOne(id);

    if (empresa.bannerImagemUrl) {
      const anterior = join(BANNERS_DIR, basename(empresa.bannerImagemUrl));
      if (existsSync(anterior)) unlink(anterior, () => undefined);
    }

    return this.prisma.empresa.update({
      where: { id },
      data: { bannerImagemUrl: bannerPublicPath(filename), updatedBy: user.id },
    });
  }

  async remove(id: string, userId: string) {
    await this.findOne(id);
    await this.prisma.empresa.update({
      where: { id },
      data: { deletedAt: new Date(), deletedBy: userId, situacao: 'cancelada' },
    });
    return { success: true };
  }
}
