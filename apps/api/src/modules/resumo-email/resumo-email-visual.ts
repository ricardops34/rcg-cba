/**
 * Visual do resumo por e-mail (docs/planos/2026-12-03-resumo-por-email.md).
 *
 * HTML de e-mail: tabelas e estilo inline (Outlook e Gmail ignoram CSS de
 * classe e flex), largura do layout padrão da plataforma (620 px). A situação
 * de cada número vai em cor **e** em texto ("No ritmo", "Atenção", "Abaixo"):
 * nunca só a cor.
 */

export type Tom = 'bom' | 'atencao' | 'ruim' | 'neutro';

const TOM: Record<Tom, { cor: string; fundo: string; texto: string }> = {
  bom: { cor: '#15803d', fundo: '#dcfce7', texto: 'No ritmo' },
  atencao: { cor: '#b45309', fundo: '#fef3c7', texto: 'Atenção' },
  ruim: { cor: '#b91c1c', fundo: '#fee2e2', texto: 'Abaixo' },
  neutro: { cor: '#475569', fundo: '#f1f5f9', texto: '' },
};

export const COR = {
  texto: '#0f172a',
  suave: '#64748b',
  borda: '#e2e8f0',
  zebra: '#f8fafc',
  trilho: '#e2e8f0',
};

export const esc = (v: string | number | null | undefined) =>
  (v === null || v === undefined ? '' : String(v))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Etiqueta de situação: cor e texto juntos. */
export function chip(tom: Tom, texto?: string) {
  const t = TOM[tom];
  const rotulo = texto ?? t.texto;
  if (!rotulo) return '';
  return `<span style="display:inline-block;padding:2px 8px;border-radius:10px;background:${t.fundo};color:${t.cor};font-size:11px;font-weight:700;white-space:nowrap">${esc(rotulo)}</span>`;
}

/** Cor do número conforme a situação. */
export const corDoTom = (tom: Tom) => TOM[tom].cor;

export interface Destaque {
  rotulo: string;
  valor: string;
  detalhe?: string;
  tom: Tom;
  /** Texto do selo, quando o padrão ("No ritmo") não serve. */
  selo?: string;
}

/** Selos de pendência (atrasados, risco, sem resposta): zero é "Em dia". */
export const SELO_PENDENCIA: Record<Tom, string> = {
  bom: 'Em dia',
  atencao: 'Atenção',
  ruim: 'Crítico',
  neutro: '',
};

/** Números em destaque no topo: dois por linha (cabe no celular). */
export function destaques(itens: Destaque[]) {
  if (!itens.length) return '';
  const celula = (d: Destaque | undefined) =>
    d
      ? `<td width="50%" style="padding:6px;vertical-align:top">
          <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid ${COR.borda};border-radius:10px;border-top:4px solid ${corDoTom(d.tom)}">
            <tr><td style="padding:12px 14px">
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700">${esc(d.rotulo)}</div>
              <div style="font-size:26px;font-weight:800;color:${d.tom === 'neutro' ? COR.texto : corDoTom(d.tom)};line-height:1.2;margin-top:4px">${esc(d.valor)}</div>
              <div style="margin-top:6px;font-size:12px;color:${COR.suave}">${chip(d.tom, d.selo)} ${d.detalhe ? esc(d.detalhe) : ''}</div>
            </td></tr>
          </table>
        </td>`
      : '<td width="50%" style="padding:6px"></td>';
  const linhas: string[] = [];
  for (let i = 0; i < itens.length; i += 2)
    linhas.push(`<tr>${celula(itens[i])}${celula(itens[i + 1])}</tr>`);
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:8px -6px 8px">${linhas.join('')}</table>`;
}

/** Barra de progresso; `marco` (0–100) é a referência, escrita embaixo. */
export function barra(pct: number, tom: Tom, legenda?: string) {
  const w = Math.max(0, Math.min(100, Math.round(pct)));
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:6px 0 2px">
    <tr><td style="background:${COR.trilho};border-radius:6px;height:10px;font-size:0;line-height:0">
      <table cellpadding="0" cellspacing="0" border="0" width="${w || 1}%"><tr>
        <td style="background:${corDoTom(tom)};border-radius:6px;height:10px;font-size:0;line-height:0">&nbsp;</td>
      </tr></table>
    </td></tr>
  </table>
  ${legenda ? `<div style="font-size:12px;color:${COR.suave}">${esc(legenda)}</div>` : ''}`;
}

/**
 * Linhas "rótulo ........ valor" (resumo individual). Com `colunas`, cada
 * linha mostra dois valores — o período e o acumulado do mês (pedido do
 * usuário, 03/12/2026: "resumo da semana e do mês").
 */
export function lista(
  itens: { rotulo: string; valor: string; mes?: string; tom?: Tom }[],
  colunas?: [string, string],
) {
  const cor = (t?: Tom) => (t && t !== 'neutro' ? corDoTom(t) : COR.texto);
  const linha = (i: (typeof itens)[number], n: number) => {
    const borda = n ? `border-top:1px solid ${COR.borda};` : '';
    return `<tr>
        <td style="padding:8px 0;${borda}font-size:14px;color:${COR.suave}">${esc(i.rotulo)}</td>
        <td style="padding:8px 0 8px 12px;${borda}font-size:14px;font-weight:700;text-align:right;color:${cor(i.tom)};white-space:nowrap">${esc(i.valor)}</td>
        ${colunas ? `<td style="padding:8px 0 8px 16px;${borda}font-size:14px;font-weight:700;text-align:right;color:${COR.texto};white-space:nowrap">${esc(i.mes ?? '')}</td>` : ''}
      </tr>`;
  };
  const cab = colunas
    ? `<tr><td></td>${colunas
        .map(
          (c, k) =>
            `<td style="padding:0 0 4px ${k ? 16 : 12}px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;font-weight:700;color:${COR.suave}">${esc(c)}</td>`,
        )
        .join('')}</tr>`
    : '';
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%">${cab}${itens.map(linha).join('')}</table>`;
}

/** Célula de tabela: texto puro ou HTML já pronto (chip). */
export type Celula = string | { html: string };

const conteudo = (c: Celula) => (typeof c === 'string' ? esc(c) : c.html);

/** Tabela de equipe: cabeçalho, linhas alternadas e a linha de total. */
export function tabela(
  cabecalho: string[],
  linhas: Celula[][],
  total?: Celula[],
  max = 60,
) {
  const alinha = (i: number) => (i ? 'right' : 'left');
  const th = cabecalho
    .map(
      (c, i) =>
        `<th style="text-align:${alinha(i)};padding:6px 5px;font-size:10px;text-transform:uppercase;letter-spacing:0.3px;color:${COR.suave};font-weight:700;border-bottom:2px solid ${COR.borda};vertical-align:bottom">${esc(c)}</th>`,
    )
    .join('');
  const tr = (l: Celula[], n: number) =>
    `<tr style="background:${n % 2 ? COR.zebra : '#ffffff'}">${l
      .map(
        (c, i) =>
          `<td style="text-align:${alinha(i)};padding:7px 5px;font-size:12px;color:${COR.texto};white-space:nowrap">${conteudo(c)}</td>`,
      )
      .join('')}</tr>`;
  const corpo = linhas.slice(0, max).map(tr).join('');
  const mais =
    linhas.length > max
      ? `<tr><td colspan="${cabecalho.length}" style="padding:7px 8px;font-size:12px;color:${COR.suave}">e mais ${linhas.length - max}</td></tr>`
      : '';
  const tot = total
    ? `<tr>${total
        .map(
          (c, i) =>
            `<td style="text-align:${alinha(i)};padding:9px 5px;font-size:12px;font-weight:800;color:${COR.texto};border-top:2px solid ${COR.borda};white-space:nowrap">${conteudo(c)}</td>`,
        )
        .join('')}</tr>`
    : '';
  return `<div style="overflow-x:auto"><table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse">
    <tr>${th}</tr>${corpo || `<tr><td colspan="${cabecalho.length}" style="padding:10px 8px;font-size:13px;color:${COR.suave}">Nada no período.</td></tr>`}${mais}${tot}
  </table></div>`;
}

/** Cartão de uma seção, com a faixa de cor à esquerda do título. */
export function secao(
  titulo: string,
  cor: string,
  corpo: string,
  nota?: string,
  /** Link para a lista no sistema (o e-mail não leva nomes — LGPD). */
  link?: { texto: string; href: string } | null,
) {
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:18px;border:1px solid ${COR.borda};border-radius:10px">
    <tr><td style="padding:14px 16px 4px">
      <table cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="width:4px;background:${cor};border-radius:2px">&nbsp;</td>
        <td style="padding-left:10px;font-size:16px;font-weight:800;color:${COR.texto}">${esc(titulo)}</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:6px 16px 14px">
      ${corpo}
      ${nota ? `<div style="font-size:11px;color:${COR.suave};margin-top:8px;line-height:1.5">${esc(nota)}</div>` : ''}
      ${link ? `<div style="margin-top:10px"><a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer" style="font-size:13px;font-weight:700;color:${cor};text-decoration:none">${esc(link.texto)} &rarr;</a></div>` : ''}
    </td></tr>
  </table>`;
}

/** Cor de cada seção (identidade, não situação). */
export const COR_SECAO = {
  metas: '#2563eb',
  evolucao: '#0891b2',
  cobertura: '#0d9488',
  oportunidades: '#65a30d',
  risco: '#dc2626',
  comodato: '#a16207',
  leads: '#7c3aed',
  orcamentos: '#ea580c',
  atendimento: '#16a34a',
  agenda: '#db2777',
} as const;

/** Botão (tabela: o Outlook não respeita padding em link). */
export function botao(texto: string, href: string, cor: string) {
  return `<table cellpadding="0" cellspacing="0" border="0" style="margin:24px auto 4px">
    <tr><td style="background:${cor};border-radius:8px">
      <a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none">${esc(texto)}</a>
    </td></tr>
  </table>`;
}

/** "RUBENS DE MORAES" → "Rubens". */
export function primeiroNome(nome: string) {
  const p = nome.trim().split(/\s+/)[0] ?? '';
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : '';
}

// ------------------------------------------------------------ situações

/** Meta: comparado ao quanto do mês já passou. Sem meta, neutro. */
export function tomMeta(perc: number, ritmo: number, temMeta: boolean): Tom {
  if (!temMeta) return 'neutro';
  if (perc >= ritmo) return 'bom';
  if (perc >= ritmo * 0.8) return 'atencao';
  return 'ruim';
}

export function tomCobertura(pct: number | null): Tom {
  if (pct === null) return 'neutro';
  if (pct >= 70) return 'bom';
  if (pct >= 40) return 'atencao';
  return 'ruim';
}

/** Quantidade de pendências: zero é bom. */
export function tomPendencias(n: number, ruimAPartirDe = 5): Tom {
  if (n <= 0) return 'bom';
  return n >= ruimAPartirDe ? 'ruim' : 'atencao';
}

export function tomResposta(min: number | null): Tom {
  if (min === null) return 'neutro';
  if (min <= 15) return 'bom';
  if (min <= 60) return 'atencao';
  return 'ruim';
}

/**
 * Gráfico de colunas (venda por mês), em tabela: cada coluna é uma célula
 * com a altura proporcional — abre em todo programa de e-mail, sem imagem.
 * O valor vai escrito em cima de cada coluna (não só a altura).
 */
export function colunas(
  itens: {
    rotulo: string;
    valor: number;
    texto: string;
    destaque?: boolean;
    tracejada?: boolean;
  }[],
  cor: string,
  alturaMax = 110,
) {
  const max = Math.max(1, ...itens.map((i) => i.valor));
  const cel = (i: (typeof itens)[number]) => {
    const h = Math.max(
      i.valor > 0 ? 3 : 0,
      Math.round((i.valor / max) * alturaMax),
    );
    const fundo = i.tracejada ? '#ffffff' : i.destaque ? cor : `${cor}66`;
    const borda = i.tracejada
      ? `border:2px dashed ${cor};border-bottom:0;`
      : '';
    return `<td valign="bottom" align="center" style="padding:0 4px">
      <div style="font-size:10px;font-weight:700;color:${COR.texto};white-space:nowrap;margin-bottom:3px">${esc(i.texto)}</div>
      <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
        <td height="${h}" style="height:${h}px;background:${fundo};${borda}border-radius:4px 4px 0 0;font-size:0;line-height:0">&nbsp;</td>
      </tr></table>
    </td>`;
  };
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:6px">
    <tr style="height:${alturaMax + 20}px">${itens.map(cel).join('')}</tr>
    <tr>${itens
      .map(
        (i) =>
          `<td align="center" style="padding:6px 4px 0;border-top:1px solid ${COR.borda};font-size:11px;color:${i.destaque ? COR.texto : COR.suave};font-weight:${i.destaque ? 700 : 400};white-space:nowrap">${esc(i.rotulo)}</td>`,
      )
      .join('')}</tr>
  </table>`;
}
