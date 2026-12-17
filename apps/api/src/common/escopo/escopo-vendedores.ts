import { Prisma } from '@prisma/client';
import type { TenantTx } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../decorators/current-user.decorator';

/**
 * null = sem restrição de carteira (Administrador, ou usuário **sem Vendedor
 * ligado** com perfil `carteiraCompleta`, ex.: Administrativo). string[] = ids de Vendedor cujas
 * carteiras o usuário logado pode ver/mexer — vazio para quem não tem
 * Vendedor ligado.
 *
 * Usado por Clientes, Notas de Saída, Itens e Títulos a Receber — a regra é
 * uma só (ver docs/planos/clientes-crud.md).
 */
export type EscopoVendedores = string[] | null;

/**
 * Resolve o escopo hierárquico do usuário logado a partir do cadastro de
 * Vendedor (vínculo por usuarioId): ele mesmo e **toda a árvore abaixo**.
 *
 * A hierarquia é um ponteiro só (`superiorId`) desde 2026-09-03, e sem número
 * fixo de níveis — por isso a CTE recursiva. Antes eram dois campos diretos
 * (`supervisorId`, `gerenteId`) e duas consultas simples resolviam, ao custo
 * de a hierarquia só existir em dois degraus e poder se contradizer.
 *
 * O recorte **não olha o `tipo`** do cadastro: quem tem gente abaixo enxerga
 * essa gente, qualquer que seja o rótulo do cargo. A exceção é o perfil do tipo
 * Vendedor, que não alcança inativos (ver `alcancaInativosSql`). Vendedor sem ninguém abaixo recebe só a
 * própria carteira, como antes.
 *
 * O `deletedAt IS NULL` está nos dois lados da recursão de propósito: um
 * supervisor excluído não deve continuar carregando o time dele para dentro do
 * escopo de quem estava acima.
 *
 * `UNION` (e não `UNION ALL`) já corta ciclo: um nó que reaparece não é
 * expandido de novo. O service impede ciclo na gravação, mas dado velho pode
 * ter um, e travar a consulta seria pior do que ignorá-lo.
 */
export async function resolverEscopoVendedores(
  tx: TenantTx,
  empresaId: string,
  user: AuthenticatedUser,
): Promise<EscopoVendedores> {
  return resolverEscopoDoUsuario(tx, empresaId, {
    usuarioId: user.id,
    isAdmin: user.isAdmin,
  });
}

/**
 * O mesmo escopo, a partir do **usuário** em vez da sessão autenticada.
 *
 * Existe para o atendimento institucional: o funcionário que escreve pelo
 * WhatsApp é reconhecido pelo telefone e pelo código que confirmou, não por um
 * login — não há `AuthenticatedUser` nenhum ali. Fabricar um sintético para
 * atravessar esta porta poria um ator de escopo indefinido circulando por
 * serviços que assumem uma pessoa com carteira, que é exatamente o que o
 * módulo já se recusou a fazer uma vez (ver o comentário da 2ª via de boleto
 * em `triagem-ferramentas.ts`).
 *
 * Separar assim garante que o WhatsApp use **a mesma regra** do sistema: se o
 * recorte mudar, muda para os dois.
 */
export async function resolverEscopoDoUsuario(
  tx: TenantTx,
  empresaId: string,
  quem: { usuarioId: string; isAdmin: boolean },
): Promise<EscopoVendedores> {
  if (quem.isAdmin) return null; // Administrador: carteira inteira

  // Usuário ligado a um Vendedor fica **sempre** na hierarquia dele: ele e a
  // árvore abaixo. O perfil decide as rotinas; o conteúdo dentro delas é da
  // hierarquia (decisão do usuário, 23/11/2026). Antes a marca
  // `carteiraCompleta` do perfil vinha primeiro, e uma cópia do perfil com a
  // marca soltava o vendedor na empresa inteira.
  const vendedor = await tx.vendedor.findFirst({
    where: { usuarioId: quem.usuarioId, empresaId, deletedAt: null },
    select: { id: true },
  });
  if (vendedor) return arvoreDoVendedor(tx, empresaId, vendedor.id);

  // Sem Vendedor: carteira inteira só com a marca do perfil (Administrativo),
  // que é atributo do perfil, não do nome — o grupo pode renomear ou criar os
  // seus. O vínculo ativo confirma que ele tem acesso a esta empresa.
  if (await perfilComCarteiraCompleta(tx, empresaId, quem.usuarioId)) {
    return null;
  }
  // Sem Vendedor e sem a marca: carteira nenhuma. Até 30/09/2026 isso era
  // "sem restrição" (decisão de 30/09/2026: só Administrador e Administrativo
  // veem tudo).
  return [];
}

/**
 * Escopo do Acompanhamento da Equipe e das Oportunidades da Carteira, como nos
 * resumos por e-mail: perfil do tipo Vendedor vê **só a própria carteira**,
 * mesmo com gente abaixo ou com "vê a carteira inteira" no perfil (decisão do
 * usuário, 17/12/2026). Os demais seguem `resolverEscopoVendedores`.
 */
export async function resolverEscopoAcompanhamento(
  tx: TenantTx,
  empresaId: string,
  user: AuthenticatedUser,
): Promise<EscopoVendedores> {
  if (user.isAdmin) return null;
  const usuario = await tx.usuario.findFirst({
    where: { id: user.id },
    select: { perfil: { select: { tipo: true } } },
  });
  if (usuario?.perfil.tipo !== 'vendedor')
    return resolverEscopoVendedores(tx, empresaId, user);
  const vendedor = await tx.vendedor.findFirst({
    where: { usuarioId: user.id, empresaId, deletedAt: null },
    select: { id: true },
  });
  return vendedor ? [vendedor.id] : [];
}

/**
 * O perfil do usuário tem "vê a carteira inteira"? Só vale para quem **não**
 * está ligado a um Vendedor — quem decide isso é o chamador (ver
 * resolverEscopoDoUsuario e o escopo do WhatsApp).
 */
export async function perfilComCarteiraCompleta(
  tx: TenantTx,
  empresaId: string,
  usuarioId: string,
): Promise<boolean> {
  const vinculo = await tx.usuarioEmpresa.findFirst({
    where: { usuarioId, empresaId, ativo: true },
    select: { usuario: { select: { perfil: { select: { carteiraCompleta: true } } } } },
  });
  return vinculo?.usuario.perfil.carteiraCompleta ?? false;
}

/**
 * Condição sobre o vendedor `abaixo` de uma árvore com raiz em `raizId`: quem
 * tem **perfil do tipo Vendedor** não alcança os inativos (nem quem está abaixo
 * deles); os demais perfis, sim, pelo histórico da equipe. Decisão do usuário,
 * 17/12/2026: com inativos ainda apontando para ele, um vendedor via o
 * faturamento de quase toda a empresa.
 */
export const alcancaInativosSql = (raizId: string) => Prisma.sql`(
  (abaixo."ativo" = true AND abaixo."deletedAt" IS NULL)
  OR NOT EXISTS (
    SELECT 1
    FROM "vendedores" raiz
    JOIN "usuarios" u ON u."id" = raiz."usuarioId"
    JOIN "perfis" p ON p."id" = u."perfilId"
    WHERE raiz."id" = ${raizId} AND p."tipo" = 'vendedor'
  ))`;

/**
 * O vendedor e toda a árvore abaixo dele (ver resolverEscopoDoUsuario). Separado
 * para quem precisa da árvore mesmo sem restrição de carteira — o filtro
 * "Minha equipe" do Administrador com vendedor vinculado, por exemplo.
 */
export async function arvoreDoVendedor(
  tx: TenantTx,
  empresaId: string,
  vendedorId: string,
): Promise<string[]> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE time_do_vendedor AS (
      SELECT v."id"
      FROM "vendedores" v
      WHERE v."id" = ${vendedorId}
        AND v."empresaId" = ${empresaId}
        AND v."deletedAt" IS NULL
      UNION
      SELECT abaixo."id"
      FROM "vendedores" abaixo
      JOIN time_do_vendedor t ON abaixo."superiorId" = t."id"
      WHERE abaixo."empresaId" = ${empresaId}
        AND abaixo."deletedAt" IS NULL
        AND ${alcancaInativosSql(vendedorId)}
    )
    SELECT "id" FROM time_do_vendedor
  `;
  return linhas.map((l) => l.id);
}

/**
 * Este vendedor pode atender e usar as ferramentas do WhatsApp (2ª via de
 * título, XML, boleto, orçamento) para cliente de carteira alheia?
 *
 * Permissão por vendedor (`Vendedor.atendeOutrasCarteiras`), não por perfil —
 * decisão de 2026-10-14. Vale no atendimento de WhatsApp
 * (`WhatsappAcoesService`) e, desde 2026-11-06, na rotina de orçamentos
 * (`resolverEscopoOrcamentos`) — inclusive, desde 2026-11-16, nas ações do
 * orçamento (PDF, solicitar/autorizar/recusar desconto); nenhuma outra tela
 * olha este campo.
 */
export async function podeAtenderOutraCarteira(
  tx: TenantTx,
  empresaId: string,
  vendedorId: string | null,
): Promise<boolean> {
  if (!vendedorId) return false;
  const vendedor = await tx.vendedor.findFirst({
    where: { id: vendedorId, empresaId },
    select: { atendeOutrasCarteiras: true },
  });
  return vendedor?.atendeOutrasCarteiras ?? false;
}

/**
 * Escopo da rotina de orçamentos (e da escolha do cliente dentro dela).
 *
 * Decisão de 2026-11-06: o "atende clientes de outras carteiras" do vendedor
 * deixou de valer só no WhatsApp e passou a liberar também o orçamento — quem
 * tem a marca lista, abre, cria e edita orçamento de qualquer cliente da
 * empresa. É a mesma permissão por vendedor, não por perfil: sem a marca, vale
 * o escopo hierárquico de sempre. Fora dos orçamentos (clientes, notas,
 * títulos) o escopo não muda.
 */
export async function resolverEscopoOrcamentos(
  tx: TenantTx,
  empresaId: string,
  user: AuthenticatedUser,
): Promise<EscopoVendedores> {
  const escopo = await resolverEscopoVendedores(tx, empresaId, user);
  if (escopo === null) return null; // já enxerga a carteira inteira
  const vendedor = await tx.vendedor.findFirst({
    where: { usuarioId: user.id, empresaId, deletedAt: null },
    select: { atendeOutrasCarteiras: true },
  });
  return vendedor?.atendeOutrasCarteiras ? null : escopo;
}

/**
 * Recorte de **leitura** de documento que pertence a um cliente (título,
 * orçamento): o do time de quem consulta **ou** o de cliente da carteira dele,
 * qualquer que seja o vendedor do documento. O que é do cliente segue o acesso
 * ao cliente (decisão do usuário, 23/11/2026). Alterar, excluir e as ações
 * continuam pelo vendedor do documento.
 *
 * Devolve condições para um `AND`, para não colidir com o `OR` da busca nem
 * com outros `AND` do chamador. `?vendedorId=` filtra pelo vendedor do
 * documento dentro desse alcance — nunca o alarga.
 */
export function escopoDeLeituraDoDocumento(
  escopo: EscopoVendedores,
  pedido?: string | string[] | null,
) {
  const condicoes: Array<
    | { vendedorId: string | { in: string[] } }
    | {
        OR: [
          { vendedorId: { in: string[] } },
          { cliente: { is: { vendedorId: { in: string[] } } } },
        ];
      }
  > = [];
  if (escopo !== null) {
    condicoes.push({
      OR: [
        { vendedorId: { in: escopo } },
        { cliente: { is: { vendedorId: { in: escopo } } } },
      ],
    });
  }
  const ids = listaDeVendedores(pedido);
  if (ids.length)
    condicoes.push({ vendedorId: ids.length === 1 ? ids[0] : { in: ids } });
  return condicoes;
}

/**
 * O documento é de vendedor fora do time de quem consulta? Quem o vê por
 * `escopoDeLeituraDoDocumento` (cliente da carteira) não o altera — a tela usa
 * isto para abrir só para visualizar.
 */
export function foraDoTime(escopo: EscopoVendedores, vendedorId: string | null) {
  return escopo !== null && (!vendedorId || !escopo.includes(vendedorId));
}

/**
 * Combina o escopo com o filtro ?vendedorId= da query sem deixar o filtro
 * sobrescrever a restrição: um vendedorId fora do escopo força resultado
 * vazio em vez de vazar carteiras de fora do time.
 */
export function combinarFiltroVendedor(
  escopo: EscopoVendedores,
  pedido?: string | string[] | null,
): { vendedorId?: string | { in: string[] } } {
  const ids = listaDeVendedores(pedido);
  if (!ids.length) return escopo === null ? {} : { vendedorId: { in: escopo } };
  const permitidos = vendedoresPermitidos(escopo, ids);
  // Um só: igualdade (o que já era); vários ou nenhum permitido: `in`.
  return permitidos.length === 1 && ids.length === 1
    ? { vendedorId: permitidos[0] }
    : { vendedorId: { in: permitidos } };
}

/** `string | string[] | null` → lista sem vazios nem repetidos. */
export function listaDeVendedores(pedido?: string | string[] | null): string[] {
  if (!pedido) return [];
  return [...new Set((Array.isArray(pedido) ? pedido : [pedido]).filter(Boolean))];
}

/**
 * Os vendedores pedidos no filtro da tela (docs/padrao-telas.md: filtro de
 * vendedor é sempre de seleção múltipla): `vendedorIds`, e o `vendedorId`
 * antigo, que links já existentes (sino, assistente, painéis) ainda mandam.
 */
export function vendedoresDoFiltro(q: {
  vendedorId?: string | null;
  vendedorIds?: string[] | null;
}): string[] | undefined {
  const ids = listaDeVendedores([
    ...(q.vendedorIds ?? []),
    ...(q.vendedorId ? [q.vendedorId] : []),
  ]);
  return ids.length ? ids : undefined;
}

/** Dos vendedores pedidos, só os que estão no escopo de quem consulta. */
export function vendedoresPermitidos(escopo: EscopoVendedores, pedidos: string[]) {
  return escopo === null ? pedidos : pedidos.filter((id) => escopo.includes(id));
}
