import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Lead } from '@prisma/client';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import { registrarEventoLead } from './registrar-evento-lead';
import { LeadsService } from './leads.service';
import type {
  LeadCriar,
  LeadDuplicados,
  LeadEtiqueta,
  LeadEtiquetaSalvar,
  LeadPessoa,
  LeadPessoaSalvar,
  LeadVisao,
  LeadVisaoSalvar,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

/** Só dígitos, sem o DDI 55 — "(67) 99988-7766" e "5567999887766" casam. */
export function digitosTelefone(v: string | null | undefined) {
  const d = (v ?? '').replace(/\D/g, '');
  return d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
}

const cnpjFormatado = (d: string) =>
  d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

const tituloLead = (l: {
  empresaInformada: string | null;
  nomeFantasia: string | null;
  razaoSocial: string | null;
  nome: string | null;
}) =>
  l.empresaInformada || l.nomeFantasia || l.razaoSocial || l.nome || 'Sem nome';

/**
 * Campos que a mesclagem copia do lead duplicado quando o que fica não tem
 * (nunca sobrescreve). CNPJ e conversa são únicos e têm tratamento próprio.
 */
const CAMPOS_MESCLA = [
  'nome',
  'empresaInformada',
  'documento',
  'telefone',
  'telefone2',
  'email',
  'interesse',
  'razaoSocial',
  'nomeFantasia',
  'situacaoCadastral',
  'dataAbertura',
  'naturezaJuridica',
  'porte',
  'capitalSocial',
  'endereco',
  'bairro',
  'municipio',
  'uf',
  'cep',
  'municipioId',
  'naturezaJuridicaId',
  'mei',
  'motivoClassificacao',
] as const;

/**
 * Organização dos leads (Fase 2 de docs/planos/2026-12-03-trabalhar-o-lead.md):
 * etiquetas, pessoas de contato, visões salvas, duplicados e mesclagem, e o
 * cadastro à mão.
 *
 * Acesso é código, com o recorte do `LeadsService`: quem distribui mexe em
 * qualquer lead; quem não distribui, só nos seus.
 */
@Injectable()
export class LeadsOrganizacaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leads: LeadsService,
  ) {}

  private async exigirDistribui(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
  ) {
    const escopo = await resolverEscopoVendedores(tx, empresaId, user);
    if (!(await this.leads.distribui(tx, empresaId, user, escopo)))
      throw new ForbiddenException(
        'Só a supervisão cadastra e altera etiquetas.',
      );
  }

  // ---------------------------------------------------------------- etiquetas

  async etiquetas(empresaId: string): Promise<LeadEtiqueta[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.leadEtiqueta.findMany({
        where: { empresaId },
        include: { _count: { select: { vinculos: true } } },
        orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
      });
      return linhas.map((e) => ({
        id: e.id,
        nome: e.nome,
        cor: e.cor,
        ativo: e.ativo,
        total: e._count.vinculos,
      }));
    });
  }

  async salvarEtiqueta(
    empresaId: string,
    user: AuthenticatedUser,
    id: string | null,
    input: LeadEtiquetaSalvar,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.exigirDistribui(tx, empresaId, user);
      const mesmoNome = await tx.leadEtiqueta.findFirst({
        where: {
          empresaId,
          nome: { equals: input.nome, mode: 'insensitive' },
          ...(id ? { NOT: { id } } : {}),
        },
        select: { id: true },
      });
      if (mesmoNome)
        throw new ConflictException('Já existe uma etiqueta com esse nome.');
      if (!id)
        return tx.leadEtiqueta.create({
          data: { empresaId, nome: input.nome, cor: input.cor },
        });
      const atual = await tx.leadEtiqueta.findFirst({
        where: { id, empresaId },
      });
      if (!atual) throw new NotFoundException('Etiqueta não encontrada');
      return tx.leadEtiqueta.update({
        where: { id },
        data: {
          nome: input.nome,
          cor: input.cor,
          ...(input.ativo !== undefined ? { ativo: input.ativo } : {}),
        },
      });
    });
  }

  /** Exclui a etiqueta e tira dos leads (os vínculos caem em cascata). */
  async excluirEtiqueta(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      await this.exigirDistribui(tx, empresaId, user);
      const atual = await tx.leadEtiqueta.findFirst({
        where: { id, empresaId },
      });
      if (!atual) throw new NotFoundException('Etiqueta não encontrada');
      await tx.leadEtiqueta.delete({ where: { id } });
    });
    return { ok: true };
  }

  /** Troca as etiquetas do lead pelas informadas (só as ativas da empresa). */
  async definirEtiquetas(
    empresaId: string,
    user: AuthenticatedUser,
    leadId: string,
    etiquetaIds: string[],
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leads.leadVisivel(tx, empresaId, user, leadId);
      const validas = await tx.leadEtiqueta.findMany({
        where: { empresaId, ativo: true, id: { in: etiquetaIds } },
        select: { id: true, nome: true },
      });
      const atuais = await tx.leadEtiquetaVinculo.findMany({
        where: { empresaId, leadId },
        include: { etiqueta: { select: { nome: true } } },
      });
      const novas = validas.filter(
        (v) => !atuais.some((a) => a.etiquetaId === v.id),
      );
      const saem = atuais.filter(
        (a) => !validas.some((v) => v.id === a.etiquetaId),
      );
      if (!novas.length && !saem.length) return;
      if (saem.length)
        await tx.leadEtiquetaVinculo.deleteMany({
          where: {
            empresaId,
            leadId,
            etiquetaId: { in: saem.map((s) => s.etiquetaId) },
          },
        });
      if (novas.length)
        await tx.leadEtiquetaVinculo.createMany({
          data: novas.map((n) => ({ empresaId, leadId, etiquetaId: n.id })),
          skipDuplicates: true,
        });
      await registrarEventoLead(tx, {
        empresaId,
        leadId,
        tipo: 'etiquetas',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: [
          novas.length
            ? `${user.nome} pôs: ${novas.map((n) => n.nome).join(', ')}`
            : null,
          saem.length
            ? `tirou: ${saem.map((s) => s.etiqueta.nome).join(', ')}`
            : null,
        ]
          .filter(Boolean)
          .join(' — '),
      });
    });
    return this.leads.obter(empresaId, user, leadId);
  }

  // ------------------------------------------------------------------ pessoas

  async pessoas(
    empresaId: string,
    user: AuthenticatedUser,
    leadId: string,
  ): Promise<LeadPessoa[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.leads.leadVisivel(tx, empresaId, user, leadId);
      return tx.leadPessoa.findMany({
        where: { empresaId, leadId },
        select: {
          id: true,
          nome: true,
          cargo: true,
          telefone: true,
          whatsapp: true,
          email: true,
          principal: true,
        },
        orderBy: [{ principal: 'desc' }, { nome: 'asc' }],
      });
    });
  }

  async salvarPessoa(
    empresaId: string,
    user: AuthenticatedUser,
    leadId: string,
    pessoaId: string | null,
    input: LeadPessoaSalvar,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leads.leadVisivel(tx, empresaId, user, leadId);
      const dados = {
        nome: input.nome,
        cargo: input.cargo ?? null,
        telefone: input.telefone ?? null,
        whatsapp: input.whatsapp ?? false,
        email: input.email ?? null,
        principal: input.principal ?? false,
      };
      // Uma pessoa principal por lead.
      if (dados.principal)
        await tx.leadPessoa.updateMany({
          where: {
            empresaId,
            leadId,
            ...(pessoaId ? { NOT: { id: pessoaId } } : {}),
          },
          data: { principal: false },
        });
      if (pessoaId) {
        const atual = await tx.leadPessoa.findFirst({
          where: { id: pessoaId, empresaId, leadId },
        });
        if (!atual) throw new NotFoundException('Pessoa não encontrada');
        await tx.leadPessoa.update({ where: { id: pessoaId }, data: dados });
      } else {
        await tx.leadPessoa.create({
          data: { ...dados, empresaId, leadId, createdBy: user.id },
        });
      }
      await registrarEventoLead(tx, {
        empresaId,
        leadId,
        tipo: 'pessoa',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: `${user.nome} ${pessoaId ? 'alterou' : 'incluiu'} ${dados.nome}${dados.cargo ? ` (${dados.cargo})` : ''}`,
      });
    });
    return this.pessoas(empresaId, user, leadId);
  }

  async excluirPessoa(
    empresaId: string,
    user: AuthenticatedUser,
    leadId: string,
    pessoaId: string,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leads.leadVisivel(tx, empresaId, user, leadId);
      const atual = await tx.leadPessoa.findFirst({
        where: { id: pessoaId, empresaId, leadId },
      });
      if (!atual) throw new NotFoundException('Pessoa não encontrada');
      await tx.leadPessoa.delete({ where: { id: pessoaId } });
      await registrarEventoLead(tx, {
        empresaId,
        leadId,
        tipo: 'pessoa',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: `${user.nome} retirou ${atual.nome}`,
      });
    });
    return this.pessoas(empresaId, user, leadId);
  }

  // ------------------------------------------------------------------- visões

  async visoes(
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<LeadVisao[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.leadVisao.findMany({
        where: { empresaId, usuarioId: user.id },
        orderBy: { nome: 'asc' },
      });
      return linhas.map((v) => ({
        id: v.id,
        nome: v.nome,
        filtros: v.filtros as LeadVisao['filtros'],
      }));
    });
  }

  /** Salva (ou regrava, pelo nome) uma visão do próprio usuário. */
  async salvarVisao(
    empresaId: string,
    user: AuthenticatedUser,
    input: LeadVisaoSalvar,
  ) {
    await this.prisma.withTenant(empresaId, (tx) =>
      tx.leadVisao.upsert({
        where: {
          empresaId_usuarioId_nome: {
            empresaId,
            usuarioId: user.id,
            nome: input.nome,
          },
        },
        create: {
          empresaId,
          usuarioId: user.id,
          nome: input.nome,
          filtros: input.filtros,
        },
        update: { filtros: input.filtros },
      }),
    );
    return this.visoes(empresaId, user);
  }

  async excluirVisao(empresaId: string, user: AuthenticatedUser, id: string) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      // Só as do próprio usuário: a de outro "não existe".
      const r = await tx.leadVisao.deleteMany({
        where: { id, empresaId, usuarioId: user.id },
      });
      if (!r.count) throw new NotFoundException('Visão não encontrada');
    });
    return this.visoes(empresaId, user);
  }

  // --------------------------------------------------------------- duplicados

  /**
   * Outros leads e clientes com o mesmo telefone ou CNPJ. Só aparece o que o
   * usuário pode ver (leads: recorte do `LeadsService`; clientes: carteira);
   * o resto entra na contagem `outros`, sem nome.
   */
  async duplicados(
    empresaId: string,
    user: AuthenticatedUser,
    leadId: string,
  ): Promise<LeadDuplicados> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leads.leadVisivel(tx, empresaId, user, leadId);
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const distribui = await this.leads.distribui(tx, empresaId, user, escopo);
      const fones = [lead.telefone, lead.telefone2]
        .map(digitosTelefone)
        .filter((d) => d.length >= 10);
      const fim4 = [...new Set(fones.map((f) => f.slice(-4)))];
      const casaFone = (...vs: (string | null)[]) =>
        vs.some((v) => fones.includes(digitosTelefone(v)));

      const resultado: LeadDuplicados = { leads: [], clientes: [], outros: 0 };
      if (!fones.length && !lead.cnpj) return resultado;

      const candidatos = fim4.length
        ? await tx.lead.findMany({
            where: {
              empresaId,
              id: { not: lead.id },
              mescladoEmId: null,
              OR: fim4.flatMap((f) => [
                { telefone: { endsWith: f } },
                { telefone2: { endsWith: f } },
              ]),
            },
            select: {
              id: true,
              nome: true,
              empresaInformada: true,
              nomeFantasia: true,
              razaoSocial: true,
              situacao: true,
              vendedorId: true,
              telefone: true,
              telefone2: true,
            },
            take: 200,
          })
        : [];
      const leadsDup = candidatos.filter((c) =>
        casaFone(c.telefone, c.telefone2),
      );
      const nomes = await this.leads.nomesVendedores(
        tx,
        empresaId,
        leadsDup.map((l) => l.vendedorId),
      );
      for (const l of leadsDup) {
        const visivel =
          distribui ||
          (!!l.vendedorId && (escopo ?? []).includes(l.vendedorId));
        if (!visivel) {
          resultado.outros++;
          continue;
        }
        resultado.leads.push({
          id: l.id,
          titulo: tituloLead(l),
          situacao: l.situacao,
          vendedorNome: l.vendedorId ? (nomes.get(l.vendedorId) ?? null) : null,
          motivo: 'telefone',
        });
      }

      const clientes = await tx.cliente.findMany({
        where: {
          empresaId,
          OR: [
            ...(lead.cnpj
              ? [{ cnpjCpf: { in: [lead.cnpj, cnpjFormatado(lead.cnpj)] } }]
              : []),
            ...fim4.flatMap((f) => [
              { telefone: { endsWith: f } },
              { telefone2: { endsWith: f } },
              { celular: { endsWith: f } },
            ]),
          ],
        },
        select: {
          id: true,
          razaoSocial: true,
          nomeFantasia: true,
          codigoErp: true,
          cnpjCpf: true,
          vendedorId: true,
          telefone: true,
          telefone2: true,
          celular: true,
        },
        take: 200,
      });
      for (const c of clientes) {
        const porCnpj =
          !!lead.cnpj && (c.cnpjCpf ?? '').replace(/\D/g, '') === lead.cnpj;
        if (!porCnpj && !casaFone(c.telefone, c.telefone2, c.celular)) continue;
        // Dado do cliente segue o acesso ao cliente (carteira).
        const visivel =
          escopo === null || (!!c.vendedorId && escopo.includes(c.vendedorId));
        if (!visivel) {
          resultado.outros++;
          continue;
        }
        resultado.clientes.push({
          id: c.id,
          nome: c.nomeFantasia || c.razaoSocial,
          codigoErp: c.codigoErp,
          motivo: porCnpj ? 'cnpj' : 'telefone',
        });
      }
      return resultado;
    });
  }

  /**
   * Mescla o lead `origemId` em `destinoId` (o que fica): copia o que falta,
   * traz histórico, pessoas, etiquetas, atividades e orçamentos, soma as
   * tentativas, e encerra o duplicado como descartado apontando para o que
   * ficou — nada é apagado.
   */
  async mesclar(
    empresaId: string,
    user: AuthenticatedUser,
    destinoId: string,
    origemId: string,
  ) {
    if (destinoId === origemId)
      throw new BadRequestException('Escolha outro lead para mesclar.');
    await this.prisma.withTenant(empresaId, async (tx) => {
      const destino = await this.leads.leadVisivel(
        tx,
        empresaId,
        user,
        destinoId,
      );
      const origem = await this.leads.leadVisivel(
        tx,
        empresaId,
        user,
        origemId,
      );
      if (destino.mescladoEmId || origem.mescladoEmId)
        throw new ConflictException('Um dos leads já foi mesclado.');
      if (origem.situacao === 'convertido')
        throw new ConflictException(
          'O outro lead já virou cliente. Abra a ficha dele e mescle este nele.',
        );

      const dados: Prisma.LeadUncheckedUpdateInput = {};
      const copiados: string[] = [];
      for (const c of CAMPOS_MESCLA) {
        const v = origem[c as keyof Lead];
        const atual = destino[c as keyof Lead];
        if ((atual === null || atual === '') && v !== null && v !== '') {
          (dados as Record<string, unknown>)[c] = v;
          copiados.push(c);
        }
      }
      if (destino.dadosReceita === null && origem.dadosReceita !== null)
        dados.dadosReceita = origem.dadosReceita;
      if (
        destino.latitude === null &&
        origem.latitude !== null &&
        origem.longitude !== null
      ) {
        dados.latitude = origem.latitude;
        dados.longitude = origem.longitude;
        dados.coordenadaAproximada = origem.coordenadaAproximada;
      }
      if (!destino.proximoPassoEm && origem.proximoPassoEm) {
        dados.proximoPassoEm = origem.proximoPassoEm;
        dados.proximoPassoTipo = origem.proximoPassoTipo;
        dados.proximoPassoDescricao = origem.proximoPassoDescricao;
      }
      dados.tentativas = destino.tentativas + origem.tentativas;
      const maisRecente = (a: Date | null, b: Date | null) =>
        a && b ? (a > b ? a : b) : (a ?? b);
      const maisAntigo = (a: Date | null, b: Date | null) =>
        a && b ? (a < b ? a : b) : (a ?? b);
      dados.ultimoContatoEm = maisRecente(
        destino.ultimoContatoEm,
        origem.ultimoContatoEm,
      );
      // Só conta o primeiro atendimento de quem é dono do lead que fica.
      if (destino.vendedorId && destino.vendedorId === origem.vendedorId)
        dados.primeiroAtendimentoEm = maisAntigo(
          destino.primeiroAtendimentoEm,
          origem.primeiroAtendimentoEm,
        );
      if (origem.observacao && origem.observacao !== destino.observacao)
        dados.observacao = [destino.observacao, origem.observacao]
          .filter(Boolean)
          .join('\n\n');

      // Únicos (CNPJ e conversa): libera no duplicado antes de passar.
      // Guardados antes: o duplicado é atualizado primeiro.
      const cnpjOrigem = origem.cnpj;
      const conversaOrigem = origem.conversaId;
      const levaCnpj = !destino.cnpj && !!cnpjOrigem;
      const levaConversa = !destino.conversaId && !!conversaOrigem;
      await tx.lead.update({
        where: { id: origem.id },
        data: {
          situacao: 'descartado',
          mescladoEmId: destino.id,
          proximoPassoEm: null,
          proximoPassoTipo: null,
          proximoPassoDescricao: null,
          ...(levaCnpj ? { cnpj: null } : {}),
          ...(levaConversa ? { conversaId: null } : {}),
        },
      });
      await tx.lead.update({
        where: { id: destino.id },
        data: {
          ...dados,
          ...(levaCnpj ? { cnpj: cnpjOrigem } : {}),
          ...(levaConversa ? { conversaId: conversaOrigem } : {}),
        },
      });

      const de = { empresaId, leadId: origem.id };
      const para = { leadId: destino.id };
      await tx.leadEvento.updateMany({ where: de, data: para });
      await tx.leadPessoa.updateMany({ where: de, data: para });
      await tx.leadDistribuicao.updateMany({ where: de, data: para });
      await tx.atividade.updateMany({ where: de, data: para });
      await tx.orcamento.updateMany({ where: de, data: para });
      const etiquetas = await tx.leadEtiquetaVinculo.findMany({ where: de });
      if (etiquetas.length) {
        await tx.leadEtiquetaVinculo.createMany({
          data: etiquetas.map((e) => ({
            empresaId,
            leadId: destino.id,
            etiquetaId: e.etiquetaId,
          })),
          skipDuplicates: true,
        });
        await tx.leadEtiquetaVinculo.deleteMany({ where: de });
      }
      if (
        !(await tx.leadCnae.count({ where: { empresaId, leadId: destino.id } }))
      )
        await tx.leadCnae.updateMany({ where: de, data: para });

      const tituloOrigem = tituloLead(origem);
      await registrarEventoLead(tx, {
        empresaId,
        leadId: destino.id,
        tipo: 'mesclado',
        usuarioId: user.id,
        vendedorId: destino.vendedorId,
        descricao:
          `${user.nome} mesclou aqui o lead duplicado "${tituloOrigem}"` +
          (copiados.length || levaCnpj || levaConversa
            ? ' — dados que faltavam foram copiados'
            : '') +
          '. O histórico dele está nesta linha do tempo.',
        detalhe: {
          origemId: origem.id,
          campos: copiados,
          cnpj: levaCnpj,
          conversa: levaConversa,
        },
      });
      // No duplicado fica só o aviso de para onde foi.
      await registrarEventoLead(tx, {
        empresaId,
        leadId: origem.id,
        tipo: 'descartado',
        usuarioId: user.id,
        vendedorId: origem.vendedorId,
        descricao: `Descartado por ${user.nome}: duplicado, mesclado em "${tituloLead(destino)}"`,
        detalhe: { mescladoEmId: destino.id },
      });
    });
    return this.leads.obter(empresaId, user, destinoId);
  }

  // ------------------------------------------------------------ cadastro manual

  /**
   * Lead cadastrado à mão (origem "manual"). O vendedor que cadastra fica como
   * dono; quem distribui escolhe (ou deixa na fila). O CNPJ passa pelo mesmo
   * caminho do PATCH: Receita, um lead por CNPJ, e ligação ao cliente.
   */
  async criar(empresaId: string, user: AuthenticatedUser, input: LeadCriar) {
    const { id, cnpj, entregarA } = await this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);
        const distribui = await this.leads.distribui(
          tx,
          empresaId,
          user,
          escopo,
        );
        // Quem distribui e já escolhe o vendedor entrega depois, pelo PATCH:
        // distribuição, histórico e aviso ao vendedor como sempre.
        let vendedorId: string | null = null;
        let entregarA: string | null = null;
        if (distribui) {
          entregarA = input.vendedorId ?? null;
          if (entregarA && escopo !== null && !escopo.includes(entregarA))
            throw new ForbiddenException('Esse vendedor não é da sua equipe.');
        } else {
          const meu = await tx.vendedor.findFirst({
            where: { usuarioId: user.id, empresaId, deletedAt: null },
            select: { id: true },
          });
          if (!meu)
            throw new ForbiddenException(
              'Seu usuário não tem cadastro de vendedor.',
            );
          vendedorId = meu.id;
        }
        if (input.cnpj) {
          const existe = await tx.lead.findFirst({
            where: { empresaId, cnpj: input.cnpj },
            select: { id: true },
          });
          if (existe)
            throw new ConflictException('Já existe um lead com esse CNPJ.');
        }
        const lead = await tx.lead.create({
          data: {
            empresaId,
            origem: 'manual',
            nome: input.nome || null,
            empresaInformada: input.empresaInformada || null,
            telefone: input.telefone ? digitosTelefone(input.telefone) : null,
            email: input.email || null,
            municipio: input.municipio || null,
            uf: input.uf || null,
            interesse: input.interesse || null,
            temperatura: input.temperatura ?? 'morno',
            vendedorId,
            // O vendedor que cadastra já está com ele.
            ...(vendedorId
              ? {
                  situacao: 'em_atendimento' as const,
                  assumidoPor: user.id,
                  assumidoEm: new Date(),
                }
              : {}),
          },
        });
        await registrarEventoLead(tx, {
          empresaId,
          leadId: lead.id,
          tipo: 'criado',
          usuarioId: user.id,
          vendedorId,
          descricao: `Cadastrado à mão por ${user.nome}`,
        });
        return { id: lead.id, cnpj: input.cnpj, entregarA };
      },
    );
    // CNPJ (Receita, cliente com o mesmo CNPJ) e entrega pelo caminho de sempre.
    if (cnpj || entregarA)
      await this.leads.atualizar(empresaId, user, id, {
        ...(cnpj ? { cnpj } : {}),
        ...(entregarA ? { vendedorId: entregarA } : {}),
      });
    return this.leads.obter(empresaId, user, id);
  }
}
