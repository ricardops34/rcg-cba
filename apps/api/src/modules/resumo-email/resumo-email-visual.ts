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
  /** Barra sem destaque: tom médio, que se lê no fundo claro e no escuro. */
  barra: '#94a3b8',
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

/**
 * Blocos lado a lado que se ajustam à largura: `porLinha` na janela larga, e
 * menos conforme ela estreita (regras `rs-b*` do layout). Onde não há essas
 * regras, a largura mínima faz a quebra; o Outlook do Windows, que ignora as
 * duas coisas, recebe a tabela dos comentários `mso`.
 */
export function blocos(itens: string[], porLinha: 1 | 2 | 3 | 4) {
  const l = itens.filter(Boolean);
  if (!l.length) return '';
  if (porLinha === 1) return l.join('');
  const largura = { 2: '50%', 3: '33.33%', 4: '25%' }[porLinha];
  const minima = porLinha === 2 ? 300 : 150;
  const mso = (html: string) => `<!--[if mso]>${html}<![endif]-->`;
  const celulas = l
    .map(
      (b, i) =>
        `${mso(`${i && i % porLinha === 0 ? '</tr><tr>' : ''}<td width="${largura}" valign="top">`)}<div class="rs-b${porLinha}" style="display:inline-block;width:${largura};min-width:${minima}px;vertical-align:top;box-sizing:border-box;padding:0 6px;font-size:14px;text-align:left">${b}</div>${mso('</td>')}`,
    )
    .join('');
  return `<div style="margin:0 -6px;font-size:0">${mso('<table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>')}${celulas}${mso('</tr></table>')}</div>`;
}

/** Tabelas e quadros aos pares; sozinho, o bloco ocupa a largura toda. */
export const ladoALado = (itens: string[]) =>
  blocos(itens, itens.filter(Boolean).length > 1 ? 2 : 1);

/** Os cartões: até quatro por linha na janela larga, dois no celular. */
export function cartoes(itens: Cartao[]) {
  const cartao = (
    c: Cartao,
  ) => `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px;border:1px solid ${COR.borda};border-radius:10px;border-collapse:separate;overflow:hidden">
      <tr><td height="4" style="height:4px;background:${c.tom === 'neutro' ? COR.barra : corDoTom(c.tom)};font-size:0;line-height:0">&nbsp;</td></tr>
      <tr><td style="padding:12px 14px">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700">${esc(c.rotulo)}</div>
        <div style="font-size:24px;font-weight:800;color:${c.tom === 'neutro' ? COR.texto : corDoTom(c.tom)};line-height:1.2;margin-top:4px">${esc(c.valor)}</div>
        ${c.progresso !== undefined ? barra(c.progresso, c.tom) : ''}
        <div style="margin-top:6px;font-size:12px;color:${COR.suave};line-height:1.5">${chip(c.tom, c.selo)} ${c.detalhe ? esc(c.detalhe) : ''}</div>
        ${c.onde ? `<div style="margin-top:8px;font-size:11px;color:${COR.suave}">Detalhes em <strong style="color:${COR.texto}">${esc(c.onde)}</strong></div>` : ''}
      </td></tr>
    </table>`;
  const n = itens.length;
  return blocos(
    itens.map(cartao),
    // Cinco e seis fecham melhor em três; o resto, em quatro.
    n <= 1 ? 1 : n === 2 ? 2 : n === 3 || n === 5 || n === 6 ? 3 : 4,
  );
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

interface Coluna {
  rotulo: string;
  valor: number;
  texto: string;
  destaque?: boolean;
  /** Parte ainda por acontecer, em tracejado, em cima do valor. */
  projetado?: number;
}

/** Quadro com título em volta de um gráfico ou tabela. */
export function quadro(titulo: string, miolo: string, nota?: string) {
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px;border:1px solid ${COR.borda};border-radius:10px;border-collapse:separate">
    <tr><td style="padding:12px 14px">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:${COR.suave};font-weight:700;margin-bottom:8px">${esc(titulo)}</div>
      ${miolo}
      ${nota ? `<div style="font-size:11px;color:${COR.suave};margin-top:8px">${esc(nota)}</div>` : ''}
    </td></tr>
  </table>`;
}

/** Uma barra em pé: o valor cheio e, em cima, o que falta acontecer. */
function barraEmPe(
  c: Coluna,
  cor: string,
  escala: number,
  largura = 'width="100%" style="max-width:64px;margin:0 auto"',
) {
  const cheia = c.valor > 0 ? Math.max(3, Math.round(c.valor * escala)) : 0;
  const falta = Math.round((c.projetado ?? 0) * escala);
  const tracejada =
    falta > 3
      ? `<tr><td height="${falta}" style="height:${falta}px;border:2px dashed ${cor};border-bottom:0;box-sizing:border-box;font-size:0;line-height:0">&nbsp;</td></tr>`
      : '';
  const solida = cheia
    ? `<tr><td height="${cheia}" style="height:${cheia}px;background:${c.destaque ? cor : COR.barra};font-size:0;line-height:0">&nbsp;</td></tr>`
    : '';
  return `<table cellpadding="0" cellspacing="0" border="0" ${largura}>${tracejada}${solida}</table>`;
}

const rodapeColuna = (texto: string, destaque?: boolean, colunas = 1) =>
  `<td colspan="${colunas}" align="center" style="padding:5px 2px 0;border-top:1px solid ${COR.borda};font-size:12px;color:${destaque ? COR.texto : COR.suave};font-weight:${destaque ? 700 : 400}">${esc(texto)}</td>`;

const valorColuna = (texto: string) =>
  `<div style="font-size:12px;font-weight:700;color:${COR.texto};margin-bottom:3px;line-height:1.2">${esc(texto)}</div>`;

/**
 * Gráfico compacto de colunas (vendas por mês), em tabela: abre em todo
 * programa de e-mail, sem imagem nem link. O valor vai escrito em cima de
 * cada coluna (não só a altura).
 *
 * Cores: sólidas e de tom médio. A transparência (`#rrggbbaa`) e o branco de
 * antes sumiam no Outlook e nos leitores com tema escuro (relato do usuário,
 * 15/12/2026).
 */
export function graficoColunas(
  titulo: string,
  itens: Coluna[],
  cor: string,
  nota?: string,
  alturaMax = 120,
) {
  const max = Math.max(1, ...itens.map((i) => i.valor + (i.projetado ?? 0)));
  return quadro(
    titulo,
    `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="table-layout:fixed">
        <tr>${itens
          .map(
            (i) =>
              `<td valign="bottom" align="center" style="padding:0 3px">${valorColuna(i.texto)}${barraEmPe(i, cor, alturaMax / max)}</td>`,
          )
          .join('')}</tr>
        <tr>${itens.map((i) => rodapeColuna(i.rotulo, i.destaque)).join('')}</tr>
      </table>`,
    nota,
  );
}

/** Largura em pontos, e não em %: cabem cinco pares na tela do celular. */
const PAR = 'width="26" style="width:26px"';

/** Pares de colunas: o esperado (cinza) ao lado do que aconteceu e do projetado. */
export function graficoPares(
  titulo: string,
  itens: { rotulo: string; esperado: number; coluna: Coluna }[],
  cor: string,
  legenda: { esperado: string; valor: string; projetado: string },
  alturaMax = 120,
) {
  const max = Math.max(
    1,
    ...itens.flatMap((i) => [
      i.esperado,
      i.coluna.valor + (i.coluna.projetado ?? 0),
    ]),
  );
  const escala = alturaMax / max;
  const marca = (estilo: string, texto: string) =>
    `<span style="display:inline-block;margin-right:14px;white-space:nowrap"><span style="display:inline-block;width:10px;height:10px;${estilo};vertical-align:middle;margin-right:5px;box-sizing:border-box"></span>${esc(texto)}</span>`;
  return quadro(
    titulo,
    `<div style="font-size:12px;color:${COR.suave};margin-bottom:10px">
        ${marca(`background:${COR.barra}`, legenda.esperado)}${marca(`background:${cor}`, legenda.valor)}${marca(`border:2px dashed ${cor}`, legenda.projetado)}
      </div>
      <table cellpadding="0" cellspacing="0" border="0" width="100%" style="table-layout:fixed">
        <tr>${itens
          .map(
            (i) =>
              `<td colspan="2" align="center" valign="bottom">${valorColuna(i.coluna.texto)}</td>`,
          )
          .join('')}</tr>
        <tr>${itens
          .map(
            (i) =>
              `<td valign="bottom" align="right" style="padding:0 1px 0 4px">${barraEmPe({ rotulo: '', texto: '', valor: i.esperado }, cor, escala, PAR)}</td>
               <td valign="bottom" align="left" style="padding:0 4px 0 1px">${barraEmPe({ ...i.coluna, destaque: true }, cor, escala, PAR)}</td>`,
          )
          .join('')}</tr>
        <tr>${itens.map((i) => rodapeColuna(i.rotulo, i.coluna.destaque, 2)).join('')}</tr>
      </table>`,
  );
}

/** Tabela simples: a primeira coluna à esquerda, as outras à direita. Células em HTML. */
export function tabelaSimples(cabecalho: string[], linhas: string[][]) {
  const lado = (i: number) => (i ? 'align="right"' : 'align="left"');
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size:12px;color:${COR.texto}">
      <tr>${cabecalho.map((c, i) => `<td ${lado(i)} style="padding:4px ${i ? 3 : 0}px;font-size:12px;color:${COR.suave}">${esc(c)}</td>`).join('')}</tr>
      ${linhas
        .map(
          (l) =>
            `<tr>${l.map((c, i) => `<td ${lado(i)} style="padding:6px ${i ? 3 : 0}px;border-top:1px solid ${COR.borda};${i ? 'white-space:nowrap' : ''}">${c}</td>`).join('')}</tr>`,
        )
        .join('')}
    </table>`;
}
