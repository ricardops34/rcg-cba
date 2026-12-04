/**
 * Visual do resumo por e-mail (docs/planos/2026-12-03-resumo-por-email.md).
 *
 * **Resumo, não relatório** (decisão do usuário, 03/12/2026: "enviar conteúdo
 * gigante não atende; a ideia são resumos, os dados detalhados somente na
 * plataforma"): um cartão por item, com o número principal, a situação e uma
 * linha de contexto, e onde está o detalhe no menu — em texto: **o e-mail não
 * leva link nenhum** (decisão do usuário, 03/12/2026).
 *
 * HTML de e-mail: tabelas e estilo inline (Outlook e Gmail ignoram CSS de
 * classe e flex). A situação vai em cor **e** texto, nunca só a cor.
 */

export type Tom = 'bom' | 'atencao' | 'ruim' | 'neutro';

const TOM: Record<Tom, { cor: string; fundo: string; texto: string }> = {
  bom: { cor: '#15803d', fundo: '#dcfce7', texto: 'No ritmo' },
  atencao: { cor: '#b45309', fundo: '#fef3c7', texto: 'Atenção' },
  ruim: { cor: '#b91c1c', fundo: '#fee2e2', texto: 'Abaixo' },
  neutro: { cor: '#475569', fundo: '#f1f5f9', texto: '' },
};

/** Selos de pendência (atrasados, risco, sem resposta): zero é "Em dia". */
export const SELO_PENDENCIA: Record<Tom, string> = {
  bom: 'Em dia',
  atencao: 'Atenção',
  ruim: 'Crítico',
  neutro: '',
};

export const COR = {
  texto: '#0f172a',
  suave: '#64748b',
  borda: '#e2e8f0',
  trilho: '#e2e8f0',
};

export const esc = (v: string | number | null | undefined) =>
  (v === null || v === undefined ? '' : String(v))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const corDoTom = (tom: Tom) => TOM[tom].cor;

/** Etiqueta de situação: cor e texto juntos. */
export function chip(tom: Tom, texto?: string) {
  const t = TOM[tom];
  const rotulo = texto ?? t.texto;
  if (!rotulo) return '';
  return `<span style="display:inline-block;padding:2px 8px;border-radius:10px;background:${t.fundo};color:${t.cor};font-size:11px;font-weight:700;white-space:nowrap">${esc(rotulo)}</span>`;
}

/** Barrinha de progresso (meta, cobertura). */
function barra(pct: number, tom: Tom) {
  const w = Math.max(0, Math.min(100, Math.round(pct)));
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:8px">
    <tr><td style="background:${COR.trilho};border-radius:4px;height:6px;font-size:0;line-height:0">
      <table cellpadding="0" cellspacing="0" border="0" width="${w || 1}%"><tr>
        <td style="background:${corDoTom(tom)};border-radius:4px;height:6px;font-size:0;line-height:0">&nbsp;</td>
      </tr></table>
    </td></tr>
  </table>`;
}

/** Um cartão do resumo: o número, a situação, o contexto e onde ver o detalhe. */
export interface Cartao {
  rotulo: string;
  valor: string;
  tom: Tom;
  /** Texto do selo, quando o padrão ("No ritmo") não serve. */
  selo?: string;
  /** Uma linha de contexto. */
  detalhe?: string;
  /** Barrinha de progresso, 0–100. */
  progresso?: number;
  /** Onde ver o detalhe, pelo caminho do menu ("Comercial > Dashboard"). Texto, não link. */
  onde?: string;
}

/** Os cartões, dois por linha (cabe no celular). */
export function cartoes(itens: Cartao[]) {
  if (!itens.length) return '';
  const cel = (c: Cartao | undefined) =>
    c
      ? `<td width="50%" style="padding:6px;vertical-align:top">
          <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid ${COR.borda};border-radius:10px;border-top:4px solid ${c.tom === 'neutro' ? '#94a3b8' : corDoTom(c.tom)}">
            <tr><td style="padding:12px 14px">
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700">${esc(c.rotulo)}</div>
              <div style="font-size:24px;font-weight:800;color:${c.tom === 'neutro' ? COR.texto : corDoTom(c.tom)};line-height:1.2;margin-top:4px">${esc(c.valor)}</div>
              ${c.progresso !== undefined ? barra(c.progresso, c.tom) : ''}
              <div style="margin-top:6px;font-size:12px;color:${COR.suave};line-height:1.5">${chip(c.tom, c.selo)} ${c.detalhe ? esc(c.detalhe) : ''}</div>
              ${c.onde ? `<div style="margin-top:8px;font-size:11px;color:${COR.suave}">Detalhes em <strong style="color:${COR.texto}">${esc(c.onde)}</strong></div>` : ''}
            </td></tr>
          </table>
        </td>`
      : '<td width="50%" style="padding:6px"></td>';
  const linhas: string[] = [];
  for (let i = 0; i < itens.length; i += 2)
    linhas.push(`<tr>${cel(itens[i])}${cel(itens[i + 1])}</tr>`);
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:12px -6px 0">${linhas.join('')}</table>`;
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
 * Gráfico compacto de colunas (vendas por mês), em tabela: abre em todo
 * programa de e-mail, sem imagem nem link. O valor vai escrito em cima de
 * cada coluna (não só a altura).
 */
export function graficoColunas(
  titulo: string,
  itens: {
    rotulo: string;
    valor: number;
    texto: string;
    destaque?: boolean;
    tracejada?: boolean;
  }[],
  cor: string,
  nota?: string,
  alturaMax = 70,
) {
  const max = Math.max(1, ...itens.map((i) => i.valor));
  const coluna = (i: (typeof itens)[number]) => {
    const h = Math.max(
      i.valor > 0 ? 3 : 0,
      Math.round((i.valor / max) * alturaMax),
    );
    const fundo = i.tracejada ? '#ffffff' : i.destaque ? cor : `${cor}66`;
    const borda = i.tracejada
      ? `border:2px dashed ${cor};border-bottom:0;`
      : '';
    return `<td valign="bottom" align="center" style="padding:0 3px">
      <div style="font-size:10px;font-weight:700;color:${COR.texto};white-space:nowrap;margin-bottom:2px">${esc(i.texto)}</div>
      <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
        <td height="${h}" style="height:${h}px;background:${fundo};${borda}border-radius:3px 3px 0 0;font-size:0;line-height:0">&nbsp;</td>
      </tr></table>
    </td>`;
  };
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px;border:1px solid ${COR.borda};border-radius:10px">
    <tr><td style="padding:12px 14px 10px">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700;margin-bottom:6px">${esc(titulo)}</div>
      <table cellpadding="0" cellspacing="0" border="0" width="100%">
        <tr style="height:${alturaMax + 16}px">${itens.map(coluna).join('')}</tr>
        <tr>${itens
          .map(
            (i) =>
              `<td align="center" style="padding:4px 3px 0;border-top:1px solid ${COR.borda};font-size:10px;color:${i.destaque ? COR.texto : COR.suave};font-weight:${i.destaque ? 700 : 400};white-space:nowrap">${esc(i.rotulo)}</td>`,
          )
          .join('')}</tr>
      </table>
      ${nota ? `<div style="font-size:10px;color:${COR.suave};margin-top:6px">${esc(nota)}</div>` : ''}
    </td></tr>
  </table>`;
}
