import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { TenantTx } from '../prisma/prisma.service';

/**
 * O aniversário da pessoa fica só em `aniversariantes` (15/12/2026). Usuário,
 * vendedor, perfil, primeiro acesso e a carga do ERP leem e gravam por aqui.
 *
 * Um registro por pessoa, com um vínculo só: ao usuário, se ela usa o sistema,
 * ou ao vendedor, se não usa. Vendedor com usuário é achado pelo usuário — por
 * isso vale em todas as empresas do grupo.
 */
export const SELECT_ANIVERSARIO = {
  select: { dia: true, mes: true, ano: true },
} as const;

/** As duas relações por onde se acha o aniversário do vendedor. */
export const SELECT_ANIVERSARIO_VENDEDOR = {
  aniversariante: SELECT_ANIVERSARIO,
  usuario: { select: { aniversariante: SELECT_ANIVERSARIO } },
} as const;

export type Aniversario = { dia: number; mes: number; ano: number | null };
export type AniversarioVendedor = {
  usuarioId: string | null;
  aniversariante: Aniversario | null;
  usuario: { aniversariante: Aniversario | null } | null;
};

export const aniversarioDoVendedor = (
  v: AniversarioVendedor,
): Aniversario | null =>
  (v.usuarioId ? v.usuario?.aniversariante : v.aniversariante) ?? null;

/** A data completa, para os formulários; nula quando só se sabe dia e mês. */
export const nascimentoDe = (a: Aniversario | null | undefined): Date | null =>
  a?.ano ? new Date(Date.UTC(a.ano, a.mes - 1, a.dia)) : null;

/** "MM-DD". */
export const mesDiaDe = (
  a: { dia: number; mes: number } | null | undefined,
): string | null =>
  a
    ? `${String(a.mes).padStart(2, '0')}-${String(a.dia).padStart(2, '0')}`
    : null;

/** Troca as relações pelo `dataNascimento` que as telas conhecem. */
export function comNascimento<T extends AniversarioVendedor>(vendedor: T) {
  const dataNascimento = nascimentoDe(aniversarioDoVendedor(vendedor));
  const resto: Omit<T, 'aniversariante' | 'usuario'> & {
    aniversariante?: unknown;
    usuario?: unknown;
  } = { ...vendedor };
  delete resto.aniversariante;
  delete resto.usuario;
  return { ...resto, dataNascimento };
}

/** Quem a empresa tem hoje: usuário ativo, vendedor ativo ou cadastro avulso dela. */
export const pessoasDaEmpresa = (
  empresaId: string,
): Prisma.AniversarianteWhereInput => ({
  OR: [
    { empresaId, usuarioId: null, vendedorId: null },
    { vendedor: { empresaId, deletedAt: null, ativo: true, desligado: false } },
    {
      usuario: {
        ativo: true,
        deletedAt: null,
        usuarioEmpresas: { some: { empresaId, ativo: true, deletedAt: null } },
      },
    },
  ],
});

export const normalizarNome = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

type Alvo = { usuarioId: string } | { vendedorId: string };

/**
 * Grava a data de nascimento do usuário ou do vendedor.
 *
 * `null` apaga, menos quando só há dia e mês: os formulários com data completa
 * mostram esse registro em branco, e salvar sem mexer o apagaria.
 */
export async function gravarNascimento(
  tx: TenantTx,
  empresaId: string,
  alvo: Alvo,
  data: Date | null,
  autor: string,
) {
  let onde: Alvo = alvo;
  if ('vendedorId' in alvo) {
    const v = await tx.vendedor.findFirst({
      where: { id: alvo.vendedorId, empresaId },
      select: { usuarioId: true },
    });
    if (v?.usuarioId) onde = { usuarioId: v.usuarioId };
  }
  if (!data) {
    await tx.aniversariante.deleteMany({
      where: { ...onde, ano: { not: null } },
    });
    return;
  }
  if (Number.isNaN(data.getTime()))
    throw new BadRequestException('Data de nascimento inválida');
  const partes = {
    dia: data.getUTCDate(),
    mes: data.getUTCMonth() + 1,
    ano: data.getUTCFullYear(),
    updatedBy: autor,
  };
  const { count } = await tx.aniversariante.updateMany({
    where: onde,
    data: partes,
  });
  if (count) return;
  const avulso = await avulsoDaPessoa(tx, empresaId, onde, partes);
  if (avulso) {
    await tx.aniversariante.update({
      where: { id: avulso },
      data: { ...partes, ...onde, nome: null },
    });
    return;
  }
  await tx.aniversariante.create({
    data: { ...partes, ...onde, empresaId, createdBy: autor },
  });
}

/** Quem já estava cadastrado sem vínculo (mesmo nome, dia e mês) não vira dois. */
async function avulsoDaPessoa(
  tx: TenantTx,
  empresaId: string,
  alvo: Alvo,
  { dia, mes }: { dia: number; mes: number },
): Promise<string | null> {
  const candidatos = await tx.aniversariante.findMany({
    where: { empresaId, usuarioId: null, vendedorId: null, dia, mes },
    select: { id: true, nome: true },
  });
  if (!candidatos.length) return null;
  const pessoa =
    'usuarioId' in alvo
      ? await tx.usuario.findUnique({
          where: { id: alvo.usuarioId },
          select: { nome: true },
        })
      : await tx.vendedor.findFirst({
          where: { id: alvo.vendedorId, empresaId },
          select: { nome: true },
        });
  const nome = normalizarNome(pessoa?.nome ?? '');
  return (
    candidatos.find((c) => normalizarNome(c.nome ?? '') === nome)?.id ?? null
  );
}

/** Vendedor que ganhou usuário: o registro passa ao usuário, ou some se ele já tem o seu. */
export async function juntarAniversarioAoUsuario(
  tx: TenantTx,
  vendedorIds: string[],
  usuarioId: string,
  autor: string,
) {
  if (!vendedorIds.length) return;
  const registros = await tx.aniversariante.findMany({
    where: { vendedorId: { in: vendedorIds } },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!registros.length) return;
  const jaTem = await tx.aniversariante.count({ where: { usuarioId } });
  const apagar = registros.map((r) => r.id);
  if (!jaTem) {
    await tx.aniversariante.update({
      where: { id: apagar.shift() },
      data: { usuarioId, vendedorId: null, nome: null, updatedBy: autor },
    });
  }
  if (apagar.length)
    await tx.aniversariante.deleteMany({ where: { id: { in: apagar } } });
}

/**
 * Data de nascimento vinda do ERP: vale para o vendedor sem acesso ao sistema.
 * A de quem tem usuário é a que a própria pessoa informou — o ERP só completa a
 * que falta. Vazio no ERP não apaga nada.
 */
export async function gravarNascimentoDoErp(
  tx: TenantTx,
  empresaId: string,
  vendedor: { id: string } & AniversarioVendedor,
  data: Date | null | undefined,
  autor: string,
) {
  if (!data) return;
  if (vendedor.usuarioId && aniversarioDoVendedor(vendedor)) return;
  await gravarNascimento(
    tx,
    empresaId,
    { vendedorId: vendedor.id },
    data,
    autor,
  );
}
