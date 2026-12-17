import type { Prisma } from '@prisma/client';
import type { TenantTx } from '../../common/prisma/prisma.service';
import {
  alcancaInativosSql,
  perfilComCarteiraCompleta,
  resolverEscopoVendedores,
} from '../../common/escopo/escopo-vendedores';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

/**
 * A instância de WhatsApp **deste usuário** — o recorte de tudo que lê ou fala
 * pelo WhatsApp no sistema (Atendimento, sino, ações, agendamento, agente de
 * IA, Posição de Cliente). Decisão do usuário, 06/10/2026: a instância é da
 * empresa + usuário + vendedor + número, e "tudo no sistema tem que respeitar
 * isso". Equipe se acompanha só em Gerencial → Histórico do WhatsApp
 * (`escopoHistoricoWhatsapp`, leitura pura).
 *
 * - empresa: a ativa (e a RLS);
 * - vendedor: o cadastro ativo do usuário nesta empresa;
 * - usuário: quem conectou (`whatsapp_sessoes.usuarioId`) tem de ser quem
 *   está logado — trocar o vínculo vendedor × usuário não entrega o aparelho;
 * - número: único entre as sessões conectadas (`whatsapp_numero_em_uso`).
 *
 * `null` = o usuário não tem instância (sem cadastro de vendedor): não vê nada.
 */
export async function sessaoDoUsuarioWhere(
  tx: TenantTx,
  empresaId: string,
  user: AuthenticatedUser,
): Promise<Prisma.WhatsappSessaoWhereInput | null> {
  const vendedor = await tx.vendedor.findFirst({
    where: { usuarioId: user.id, empresaId, deletedAt: null },
    select: { id: true },
  });
  if (!vendedor) return null;
  return {
    empresaId,
    tipo: 'vendedor',
    vendedorId: vendedor.id,
    usuarioId: user.id,
  };
}

/**
 * Quais vendedores este usuário pode **ler** no WhatsApp.
 *
 * A hierarquia (`resolverEscopoVendedores`) diz quem está no time; a
 * permissão `whatsapp-equipe.visualizar` diz se ler o time é permitido. As
 * duas coisas são necessárias: um supervisor sem essa permissão continua
 * vendo só o próprio atendimento.
 *
 * Note a diferença para o resto do sistema: aqui, usuário sem cadastro de
 * vendedor e sem a permissão de equipe não vê **nada**, em vez de ver tudo.
 * Conversa de cliente é dado pessoal — o default é não enxergar.
 *
 * `null` = sem restrição (admin); `[]` = não vê nada.
 *
 * É função solta, e não método de service, porque quem precisa dela está fora
 * do módulo: a listagem de Posição de Cliente oferece "Atendimento" só para o
 * cliente cuja conversa este usuário pode abrir, e injetar
 * `WhatsappSessaoService` no `ClientesService` fecharia um ciclo de módulos
 * (WhatsApp já depende de Orçamentos, que depende de Clientes).
 */
export async function escopoLeituraWhatsapp(
  tx: TenantTx,
  empresaId: string,
  user: AuthenticatedUser,
): Promise<string[] | null> {
  if (user.isAdmin) return null;

  const vendedor = await tx.vendedor.findFirst({
    where: { usuarioId: user.id, empresaId, deletedAt: null },
    select: { id: true },
  });
  // "Vê a carteira inteira" do perfil só vale para quem não é vendedor: o
  // ligado a um Vendedor fica na hierarquia (ver resolverEscopoDoUsuario).
  if (!vendedor && (await perfilComCarteiraCompleta(tx, empresaId, user.id))) {
    return null;
  }

  const podeVerEquipe = user.permissoes.includes('whatsapp-equipe.visualizar');

  if (podeVerEquipe) {
    // Para supervisor/gerente vem a lista do time, que é exatamente "quem eu
    // supervisiono" + eu mesmo.
    return resolverEscopoVendedores(tx, empresaId, user);
  }

  return vendedor ? [vendedor.id] : [];
}

/**
 * Escopo hierárquico para o histórico gerencial do WhatsApp.
 *
 * Administrador e quem, sem vendedor ligado, tem perfil `carteiraCompleta`
 * veem tudo (`null`).
 * Supervisores veem a si mesmos e toda a árvore abaixo, incluindo
 * vendedores inativos (`deletedAt IS NOT NULL`) cujo último superior cadastrado
 * esteja no time do supervisor. Perfil do tipo Vendedor não alcança inativos
 * (ver `alcancaInativosSql`).
 */
export async function escopoHistoricoWhatsapp(
  tx: TenantTx,
  empresaId: string,
  user: AuthenticatedUser,
): Promise<string[] | null> {
  if (user.isAdmin) return null;

  const vendedor = await tx.vendedor.findFirst({
    where: { usuarioId: user.id, empresaId },
    select: { id: true },
  });
  // Ligado a um Vendedor: a árvore dele, mesmo com "vê a carteira inteira" no
  // perfil (ver resolverEscopoDoUsuario).
  if (!vendedor) {
    return (await perfilComCarteiraCompleta(tx, empresaId, user.id))
      ? null
      : [];
  }

  const linhas = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE time_do_vendedor AS (
      SELECT v."id"
      FROM "vendedores" v
      WHERE v."id" = ${vendedor.id}
        AND v."empresaId" = ${empresaId}
      UNION
      SELECT abaixo."id"
      FROM "vendedores" abaixo
      JOIN time_do_vendedor t ON abaixo."superiorId" = t."id"
      WHERE abaixo."empresaId" = ${empresaId}
        AND ${alcancaInativosSql(vendedor.id)}
    )
    SELECT "id" FROM time_do_vendedor;
  `;

  return linhas.map((l) => l.id);
}

