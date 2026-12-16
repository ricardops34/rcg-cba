import { Injectable } from '@nestjs/common';
import type { EntregaLinha, EventoEntrega } from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { AnexoEmail } from '../../common/mail/mail.service';
import { EntregasService } from '../entregas/entregas.service';
import { ParametrosService } from '../parametros/parametros.service';
import { diaLocal } from './resumo-email-config.service';
import { ResumoEmailMontagemService } from './resumo-email-montagem.service';
import { COR, cartoes, chip, esc, ladoALado } from './resumo-email-visual';

/** Emissão das notas olhadas; o que for mais antigo fica na tela. */
export const DIAS_FRETES = 90;
/** Notas listadas no corpo: o resto fica na tela, e o corpo avisa. */
const LIMITE_NOTAS = 80;

const moeda = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (ymd: string) => ymd.slice(0, 10).split('-').reverse().join('/');
const plural = (n: number, um: string, varios: string) =>
  `${n} ${n === 1 ? um : varios}`;

interface Cte {
  chave: string;
  numero: string | null;
  serie: string | null;
  dtEmissao: Date | null;
  documentosReferenciados: string[];
}

/** O que a tela Entregas não traz e o e-mail mostra. */
interface Detalhe {
  chaveNfe: string | null;
  eventos: EventoEntrega[];
  clienteDocumento: string | null;
  ctes: Cte[];
}

/** As notas que a transportadora leva juntas para o mesmo cliente. */
interface Carga {
  cliente: string;
  destino: string;
  coletaEm: string | null;
  diasColeta: number | null;
  ctes: Cte[];
  notas: { linha: EntregaLinha; detalhe: Detalhe }[];
  /** Outras notas dos mesmos CT-e, sem pendência. */
  outras: EntregaLinha[];
}

/**
 * O cliente como sai no e-mail. Nome de empresa vai, por pedido do usuário
 * (15/12/2026); o de pessoa física não (LGPD) — nem o do MEI, cuja razão social
 * é o nome da pessoa com o CPF ou a raiz do CNPJ. Fica o código do cadastro.
 */
export function nomeDoCliente(
  cliente: EntregaLinha['cliente'],
  documento: string | null,
) {
  if (!cliente) return 'Cliente não identificado';
  const empresa = (documento ?? '').replace(/\D/g, '').length === 14;
  const razao = cliente.razaoSocial.trim();
  const mei =
    /\d{11}$/.test(razao.replace(/[.\-\s]/g, '')) ||
    /^\d{2}\.?\d{3}\.?\d{3}\s/.test(razao);
  const codigo = cliente.codigoErp ? `código ${cliente.codigoErp}` : null;
  const nome = empresa && !mei ? razao : 'Pessoa física';
  return [nome, codigo].filter(Boolean).join(' · ');
}

/**
 * E-mail dos fretes em atraso e com ocorrência
 * (docs/planos/2026-12-15-email-fretes-pendentes.md): a mesma conta da tela
 * Administrativo > Entregas, para a empresa inteira.
 */
@Injectable()
export class ResumoEmailFretesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entregas: EntregasService,
    private readonly montagem: ResumoEmailMontagemService,
    private readonly parametros: ParametrosService,
  ) {}

  private detalhar(empresaId: string, ids: string[]) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const notas = await tx.notaSaida.findMany({
        where: { empresaId, id: { in: ids } },
        select: {
          id: true,
          chaveNfe: true,
          entregaEventos: true,
          cliente: { select: { cnpjCpf: true } },
        },
      });
      const chaves = notas.flatMap((n) => n.chaveNfe ?? []);
      const ctes: Cte[] = chaves.length
        ? await tx.documentoRecebido.findMany({
            where: {
              empresaId,
              deletedAt: null,
              modelo: '57',
              documentosReferenciados: { hasSome: chaves },
              OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
            },
            select: {
              chave: true,
              numero: true,
              serie: true,
              dtEmissao: true,
              documentosReferenciados: true,
            },
            orderBy: [{ dtEmissao: 'asc' }, { numero: 'asc' }],
          })
        : [];
      return new Map<string, Detalhe>(
        notas.map((n) => [
          n.id,
          {
            chaveNfe: n.chaveNfe,
            eventos: (n.entregaEventos ?? []) as unknown as EventoEntrega[],
            clienteDocumento: n.cliente?.cnpjCpf ?? null,
            ctes: ctes.filter(
              (c) =>
                n.chaveNfe && c.documentosReferenciados.includes(n.chaveNfe),
            ),
          },
        ]),
      );
    });
  }

  async montar(
    empresaId: string,
    agora = new Date(),
  ): Promise<{
    assunto: string;
    html: string;
    anexos: AnexoEmail[];
    /** Notas em atraso ou com ocorrência; zero não gera e-mail. */
    pendentes: number;
  }> {
    const hoje = diaLocal(agora);
    const de = new Date(Date.parse(hoje) - DIAS_FRETES * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const { linhas, transportadoras, rastreioAtivo } =
      await this.entregas.consultarEmpresa(empresaId, { de, ate: hoje }, agora);
    const pendentes = linhas
      .filter(
        (l) => l.fase === 'ocorrencia' || (l.atrasada && l.fase !== 'entregue'),
      )
      // Ocorrência primeiro, e a mais antiga antes: é a ordem de cobrar.
      .sort(
        (a, b) =>
          Number(b.fase === 'ocorrencia') - Number(a.fase === 'ocorrencia') ||
          b.dias - a.dias,
      );
    const mostradas = pendentes.slice(0, LIMITE_NOTAS);
    const detalhes = await this.detalhar(
      empresaId,
      mostradas.map((l) => l.notaId),
    );
    const rastreioDias = Math.max(
      1,
      await this.parametros.obterNumero(empresaId, 'RASTREIO_ENTREGA_DIAS', 30),
    );

    const ocorrencias = pendentes.filter((l) => l.fase === 'ocorrencia');
    const atrasadas = pendentes.filter((l) => l.atrasada);
    const valor = (l: EntregaLinha[]) =>
      moeda(l.reduce((s, x) => s + x.vlrNota, 0));

    const grupos = new Map<string, EntregaLinha[]>();
    for (const l of mostradas)
      grupos.set(l.transportadoraChave, [
        ...(grupos.get(l.transportadoraChave) ?? []),
        l,
      ]);
    const porTransportadora = [...grupos].map(([chave, dela]) => {
      const t = transportadoras.find((x) => x.chave === chave);
      // Transportador autônomo: o nome é de pessoa física.
      const nome =
        t?.documento?.length === 11
          ? 'Transportador autônomo'
          : dela[0].transportadoraNome;
      const total = pendentes.filter((l) => l.transportadoraChave === chave);
      return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px;border:1px solid ${COR.borda};border-radius:10px;border-collapse:separate;font-size:13px;color:${COR.texto}">
        <tr><td style="padding:12px 14px;background:#f8fafc;border-radius:10px 10px 0 0">
          <div style="font-size:15px;font-weight:700">${esc(nome)}</div>
          <div style="color:${COR.suave};margin-top:2px">${plural(total.length, 'nota pendente', 'notas pendentes')} · ${esc(valor(total))}${t?.prazoDias ? ` · prazo de ${plural(t.prazoDias, 'dia', 'dias')}` : ''}</div>
        </td></tr>
        ${agrupar(dela, linhas, pendentes, detalhes)
          .map((c) => desenharCarga(c, rastreioDias))
          .join('')}
      </table>`;
    });

    const corpo = `
      <div style="font-size:22px;font-weight:800;color:${COR.texto};line-height:1.3">Fretes em atraso e com ocorrência</div>
      <div style="font-size:14px;color:${COR.suave};margin-top:4px">
        Situação em <strong style="color:${COR.texto}">${dataBr(hoje)}</strong> · notas emitidas nos últimos ${DIAS_FRETES} dias
      </div>
      ${
        pendentes.length
          ? `${cartoes([
              {
                rotulo: 'Com ocorrência',
                valor: String(ocorrencias.length),
                tom: ocorrencias.length ? 'ruim' : 'neutro',
                selo: valor(ocorrencias),
              },
              {
                rotulo: 'Em atraso',
                valor: String(atrasadas.length),
                tom: atrasadas.length ? 'atencao' : 'neutro',
                selo: valor(atrasadas),
              },
            ])}${ladoALado(porTransportadora)}${
              pendentes.length > mostradas.length
                ? `<div style="margin-top:12px;font-size:12px;color:${COR.texto}">E mais ${plural(pendentes.length - mostradas.length, 'nota', 'notas')} na tela Entregas.</div>`
                : ''
            }`
          : `<p style="font-size:14px;color:${COR.texto};margin-top:16px">${
              rastreioAtivo
                ? 'Nenhum frete em atraso ou com ocorrência.'
                : 'O rastreio de entregas está desligado: sem ele não há como saber o que atrasou ou teve ocorrência.'
            }</p>`
      }
      <div style="font-size:11px;color:${COR.suave};text-align:center;margin-top:18px;line-height:1.5">
        A nota com ocorrência que também passou do prazo conta nos dois quadros. Transportadora sem prazo no cadastro e
        com poucas entregas não entra no atraso. O detalhe está no sistema, em
        <strong style="color:${COR.texto}">Administrativo &gt; Entregas</strong>.
      </div>`;
    const envelope = await this.montagem.envelope(empresaId, corpo, 'Fretes');
    return {
      assunto: `[FRETES] ${atrasadas.length} em atraso e ${ocorrencias.length} com ocorrência — ${dataBr(hoje)}`,
      html: envelope.html,
      anexos: envelope.anexos,
      pendentes: pendentes.length,
    };
  }
}

/** Junta as notas do mesmo cliente nos mesmos CT-e; sem CT-e, cada uma só. */
function agrupar(
  dela: EntregaLinha[],
  todas: EntregaLinha[],
  pendentes: EntregaLinha[],
  detalhes: Map<string, Detalhe>,
): Carga[] {
  const comPendencia = new Set(pendentes.map((l) => l.notaId));
  const cargas = new Map<string, Carga>();
  for (const linha of dela) {
    const detalhe = detalhes.get(linha.notaId);
    if (!detalhe) continue;
    const id = detalhe.ctes.length
      ? `${linha.cliente?.id ?? ''}|${detalhe.ctes.map((c) => c.chave).join()}`
      : linha.notaId;
    const carga = cargas.get(id) ?? {
      cliente: nomeDoCliente(linha.cliente, detalhe.clienteDocumento),
      destino: [linha.municipio, linha.uf].filter(Boolean).join(' / '),
      coletaEm: linha.coletaEm,
      diasColeta: linha.diasColeta,
      ctes: detalhe.ctes,
      notas: [],
      outras: todas.filter(
        (o) =>
          !comPendencia.has(o.notaId) &&
          o.transportadoraChave === linha.transportadoraChave &&
          o.ctes.some((n) =>
            detalhe.ctes.some((c) => (c.numero ?? c.chave) === n),
          ),
      ),
    };
    carga.notas.push({ linha, detalhe });
    cargas.set(id, carga);
  }
  return [...cargas.values()];
}

/** Cliente, coleta e CT-e; embaixo, cada nota transportada e o andamento. */
function desenharCarga(c: Carga, rastreioDias: number) {
  const rotulo = (t: string) => `<span style="color:${COR.suave}">${t}:</span>`;
  const chave = (v: string) =>
    `<div style="font-size:11px;color:${COR.suave};word-break:break-all">${esc(v)}</div>`;
  const serie = (v: string | null) => (v ? ` série ${esc(v)}` : '');
  const depois =
    c.diasColeta === 0
      ? ' (no dia da nota)'
      : c.diasColeta
        ? ` (${plural(c.diasColeta, 'dia', 'dias')} depois da nota)`
        : '';
  const ctes = c.ctes.length
    ? c.ctes
        .map(
          (x) =>
            `<div style="margin-top:2px">${rotulo('CT-e')} <strong>${esc(x.numero ?? '—')}</strong>${serie(x.serie)}${x.dtEmissao ? ` · emitido em ${dataBr(x.dtEmissao.toISOString())}` : ''}</div>${chave(x.chave)}`,
        )
        .join('')
    : `<div style="margin-top:2px">${rotulo('CT-e')} não recebido</div>`;
  const notas = c.notas
    .map(({ linha: l, detalhe: d }) => {
      const ocorrencia = l.fase === 'ocorrencia';
      const ultimo = [...d.eventos]
        .sort((a, b) => a.em.localeCompare(b.em))
        .at(-1);
      const selos = [
        ocorrencia ? chip('ruim', 'Ocorrência') : '',
        l.atrasada && l.prazoDias !== null
          ? chip(
              'atencao',
              `Atraso de ${plural(l.dias - l.prazoDias, 'dia', 'dias')}`,
            )
          : '',
      ].join(' ');
      return `<div style="margin-top:8px;padding:8px 10px;background:#f8fafc;border-radius:8px">
        <div>${rotulo('NF-e')} <strong>${esc(l.numero)}</strong>${serie(l.serie)} · ${dataBr(l.dtEmissao)} · ${esc(moeda(l.vlrNota))}</div>
        ${d.chaveNfe ? chave(d.chaveNfe) : ''}
        <div style="margin-top:4px">${selos}</div>
        ${
          ultimo
            ? `<div style="margin-top:4px">${rotulo(ocorrencia ? 'Ocorrência' : 'Último andamento')} ${dataBr(ultimo.em)} · ${esc(ultimo.descricao)}${ultimo.cidade ? ` · ${esc(ultimo.cidade)}` : ''}</div>`
            : ''
        }
        ${
          l.dias > rastreioDias
            ? `<div style="margin-top:4px;color:${COR.suave}">Passou de ${rastreioDias} dias e o rastreio não consulta mais: confirme com a transportadora.</div>`
            : ''
        }
      </div>`;
    })
    .join('');
  const outras = c.outras.length
    ? `<div style="margin-top:6px;color:${COR.suave}">No mesmo CT-e, sem pendência: NF-e ${esc(c.outras.map((o) => o.numero).join(', '))}</div>`
    : '';
  return `<tr><td style="padding:12px 14px;border-top:1px solid ${COR.borda}">
    <div style="font-size:13px;font-weight:700">${esc(c.cliente)}</div>
    ${c.destino ? `<div style="color:${COR.suave}">${esc(c.destino)}</div>` : ''}
    <div style="margin-top:6px">${rotulo('Coleta')} ${c.coletaEm ? `${dataBr(c.coletaEm)}${depois}` : 'não informada'}</div>
    ${ctes}${notas}${outras}
  </td></tr>`;
}
