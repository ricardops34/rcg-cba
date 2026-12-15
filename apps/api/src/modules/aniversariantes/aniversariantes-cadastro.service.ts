import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AniversarianteCadastro,
  AniversarianteImportar,
  AniversarianteImportarResultado,
  AniversariantePessoa,
  AniversarianteSalvar,
} from '@plataforma/contracts';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  normalizarNome,
  pessoasDaEmpresa,
} from '../../common/usuarios/aniversario';

const SELECT = {
  id: true,
  nome: true,
  setor: true,
  dia: true,
  mes: true,
  usuarioId: true,
  vendedorId: true,
  updatedAt: true,
  usuario: { select: { nome: true } },
  vendedor: { select: { nome: true } },
} as const;

type Linha = {
  id: string;
  nome: string | null;
  setor: string | null;
  dia: number;
  mes: number;
  usuarioId: string | null;
  vendedorId: string | null;
  updatedAt: Date;
  usuario: { nome: string } | null;
  vendedor: { nome: string } | null;
};

const apresentar = (a: Linha): AniversarianteCadastro => ({
  id: a.id,
  nome: a.usuario?.nome ?? a.vendedor?.nome ?? a.nome ?? '',
  setor: a.setor,
  dia: a.dia,
  mes: a.mes,
  vinculo: a.usuarioId ? 'usuario' : a.vendedorId ? 'vendedor' : 'nenhum',
  usuarioId: a.usuarioId,
  vendedorId: a.vendedorId,
  updatedAt: a.updatedAt.toISOString(),
});

/** Tela Administrativo > Aniversariantes. */
@Injectable()
export class AniversariantesCadastroService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(empresaId: string): Promise<AniversarianteCadastro[]> {
    const linhas = await this.prisma.withTenant(empresaId, (tx) =>
      tx.aniversariante.findMany({
        where: pessoasDaEmpresa(empresaId),
        select: SELECT,
        orderBy: [{ mes: 'asc' }, { dia: 'asc' }],
      }),
    );
    return linhas.map(apresentar);
  }

  pessoasSemData(empresaId: string): Promise<AniversariantePessoa[]> {
    return this.prisma.withTenant(empresaId, async (tx) =>
      (await this.pessoas(tx, empresaId))
        .filter((p) => !p.aniversarioId)
        .map(({ vinculo, id, nome }) => ({ vinculo, id, nome })),
    );
  }

  criar(
    empresaId: string,
    autor: string,
    input: AniversarianteSalvar,
  ): Promise<AniversarianteCadastro> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const vinculo = await this.resolverVinculo(tx, empresaId, input);
      await this.garantirSemRepetir(tx, vinculo);
      return apresentar(
        await tx.aniversariante.create({
          data: {
            empresaId,
            ...vinculo,
            setor: input.setor || null,
            dia: input.dia,
            mes: input.mes,
            createdBy: autor,
            updatedBy: autor,
          },
          select: SELECT,
        }),
      );
    });
  }

  atualizar(
    empresaId: string,
    autor: string,
    id: string,
    input: AniversarianteSalvar,
  ): Promise<AniversarianteCadastro> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const atual = await this.achar(tx, empresaId, id);
      const vinculo = await this.resolverVinculo(tx, empresaId, input);
      // A data de quem usa o sistema é dela: soltar o registro seria excluí-lo
      // por outro caminho, e passá-lo a outra pessoa levaria junto o ano.
      if (atual.usuarioId && vinculo.usuarioId !== atual.usuarioId)
        throw new BadRequestException(
          'O aniversário de quem usa o sistema não muda de pessoa. Corrija a data ou cadastre a outra pessoa à parte.',
        );
      await this.garantirSemRepetir(tx, vinculo, id);
      // O ano, se a pessoa informou a data completa, fica como está — menos
      // quando o registro passa a ser de outra.
      const outraPessoa =
        !!atual.vendedorId && vinculo.vendedorId !== atual.vendedorId;
      return apresentar(
        await tx.aniversariante.update({
          where: { id },
          data: {
            ...vinculo,
            ...(outraPessoa ? { ano: null } : {}),
            setor: input.setor || null,
            dia: input.dia,
            mes: input.mes,
            updatedBy: autor,
          },
          select: SELECT,
        }),
      );
    });
  }

  /** Apaga de vez: é dado pessoal, e não há histórico que dependa dele. */
  async excluir(empresaId: string, id: string): Promise<void> {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const atual = await this.achar(tx, empresaId, id);
      if (atual.usuarioId)
        throw new BadRequestException(
          'O aniversário de quem usa o sistema não se exclui: ele seria pedido de novo no próximo acesso. Corrija a data, se for o caso.',
        );
      await tx.aniversariante.delete({ where: { id } });
    });
  }

  /**
   * Planilha de nome, dia/mês e setor. Nome igual ao de um usuário ou vendedor
   * já nasce ligado a ele; se a pessoa já tem data, vale a que está lá. Sem
   * vínculo, o mesmo nome atualiza em vez de repetir.
   */
  importar(
    empresaId: string,
    autor: string,
    { linhas }: AniversarianteImportar,
  ): Promise<AniversarianteImportarResultado> {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const pessoas = new Map<
          string,
          Awaited<ReturnType<typeof this.pessoas>>
        >();
        for (const p of await this.pessoas(tx, empresaId)) {
          const chave = normalizarNome(p.nome);
          pessoas.set(chave, [...(pessoas.get(chave) ?? []), p]);
        }
        const avulsos = new Map(
          (
            await tx.aniversariante.findMany({
              where: { empresaId, usuarioId: null, vendedorId: null },
              select: { id: true, nome: true },
            })
          ).map((a) => [normalizarNome(a.nome ?? ''), a.id]),
        );

        const r: AniversarianteImportarResultado = {
          criados: 0,
          atualizados: 0,
          mantidos: [],
        };
        // Nome repetido na planilha: vale a última linha.
        const unicas = new Map(linhas.map((l) => [normalizarNome(l.nome), l]));
        for (const [chave, l] of unicas) {
          const iguais = pessoas.get(chave) ?? [];
          const dados = {
            dia: l.dia,
            mes: l.mes,
            setor: l.setor || null,
            updatedBy: autor,
          };
          if (iguais.some((p) => p.aniversarioId)) {
            r.mantidos.push(l.nome);
            continue;
          }
          const avulso = avulsos.get(chave);
          // Dois com o mesmo nome: não escolhe por conta própria.
          const pessoa = iguais.length === 1 ? iguais[0] : null;
          const vinculo = pessoa
            ? pessoa.vinculo === 'usuario'
              ? { usuarioId: pessoa.id, nome: null }
              : { vendedorId: pessoa.id, nome: null }
            : { nome: l.nome };
          if (avulso) {
            await tx.aniversariante.update({
              where: { id: avulso },
              data: { ...dados, ...vinculo },
            });
            r.atualizados++;
          } else {
            await tx.aniversariante.create({
              data: { ...dados, ...vinculo, empresaId, createdBy: autor },
            });
            r.criados++;
          }
        }
        return r;
      },
      { timeout: 60_000 },
    );
  }

  private async achar(tx: TenantTx, empresaId: string, id: string) {
    const atual = await tx.aniversariante.findFirst({
      where: { AND: [{ id }, pessoasDaEmpresa(empresaId)] },
      select: { id: true, usuarioId: true, vendedorId: true },
    });
    if (!atual) throw new NotFoundException('Aniversariante não encontrado');
    return atual;
  }

  /** Usuários e vendedores ativos da empresa, cada pessoa uma vez. */
  private async pessoas(tx: TenantTx, empresaId: string) {
    const [usuarios, vendedores] = await Promise.all([
      tx.usuario.findMany({
        where: {
          ativo: true,
          deletedAt: null,
          perfil: { administraPlataforma: false },
          usuarioEmpresas: {
            some: { empresaId, ativo: true, deletedAt: null },
          },
        },
        select: {
          id: true,
          nome: true,
          aniversariante: { select: { id: true } },
        },
      }),
      tx.vendedor.findMany({
        where: {
          empresaId,
          deletedAt: null,
          ativo: true,
          desligado: false,
          usuarioId: null,
          // `sistema` não é gente (escritório, e-commerce). Vazio é a maioria.
          OR: [{ vinculo: null }, { vinculo: { not: 'sistema' } }],
        },
        select: {
          id: true,
          nome: true,
          aniversariante: { select: { id: true } },
        },
      }),
    ]);
    const com =
      (vinculo: 'usuario' | 'vendedor') =>
      (p: {
        id: string;
        nome: string;
        aniversariante: { id: string } | null;
      }) => ({
        vinculo,
        id: p.id,
        nome: p.nome,
        aniversarioId: p.aniversariante?.id ?? null,
      });
    return [
      ...usuarios.map(com('usuario')),
      ...vendedores.map(com('vendedor')),
    ].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  /**
   * Um vínculo só: vendedor com usuário vira o usuário. A pessoa tem de ser da
   * empresa — o id vem da tela, e a RLS de usuários mostra o grupo inteiro.
   */
  private async resolverVinculo(
    tx: TenantTx,
    empresaId: string,
    input: AniversarianteSalvar,
  ) {
    let usuarioId = input.usuarioId || null;
    if (input.vendedorId) {
      const vendedor = await tx.vendedor.findFirst({
        where: { id: input.vendedorId, empresaId, deletedAt: null },
        select: { usuarioId: true },
      });
      if (!vendedor) throw new BadRequestException('Vendedor não encontrado');
      if (usuarioId && vendedor.usuarioId !== usuarioId)
        throw new BadRequestException(
          'Esse vendedor não está ligado a esse usuário. Ligue os dois em Vendedores, ou escolha só um.',
        );
      if (!vendedor.usuarioId)
        return { usuarioId: null, vendedorId: input.vendedorId, nome: null };
      usuarioId = vendedor.usuarioId;
    }
    if (!usuarioId)
      return { usuarioId: null, vendedorId: null, nome: input.nome ?? null };
    const usuario = await tx.usuario.count({
      where: {
        id: usuarioId,
        deletedAt: null,
        usuarioEmpresas: { some: { empresaId, ativo: true, deletedAt: null } },
      },
    });
    if (!usuario) throw new BadRequestException('Usuário não encontrado');
    return { usuarioId, vendedorId: null, nome: null };
  }

  private async garantirSemRepetir(
    tx: TenantTx,
    vinculo: { usuarioId: string | null; vendedorId: string | null },
    proprioId?: string,
  ) {
    const { usuarioId, vendedorId } = vinculo;
    if (!usuarioId && !vendedorId) return;
    const existente = await tx.aniversariante.findFirst({
      where: usuarioId ? { usuarioId } : { vendedorId },
      select: { id: true },
    });
    if (existente && existente.id !== proprioId)
      throw new ConflictException(
        'Essa pessoa já tem o aniversário cadastrado.',
      );
  }
}
