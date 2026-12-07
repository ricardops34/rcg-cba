/**
 * O que uma mensagem da caixa diz sobre um e-mail que a plataforma enviou
 * (docs/planos/2026-12-07-acompanhamento-emails.md). Trabalha no texto bruto:
 * os relatórios (RFC 3464 e 8098) são texto simples, e o corpo da resposta de
 * uma pessoa não interessa e não é lido.
 */
export interface RetornoDestinatario {
  /** Endereços que podem identificar o destinatário, do mais certo ao menos. */
  enderecos: string[];
  motivo?: string;
}

export interface RetornoEmail {
  situacao: 'lido' | 'respondido' | 'devolvido';
  /** Message-IDs do envio original, como gravados (com `<>`). */
  ids: string[];
  destinatarios: RetornoDestinatario[];
}

const ENDERECO = /[^\s<>";,:]+@[^\s<>";,:]+/;
const endereco = (v: string | undefined) =>
  ENDERECO.exec(v ?? '')?.[0].toLowerCase();
const idsDe = (v: string | undefined) => v?.match(/<[^<>\s]+@[^<>\s]+>/g) ?? [];
const presentes = (v: (string | undefined)[]) => [
  ...new Set(v.filter((e): e is string => !!e)),
];

/** Cabeçalhos de um bloco, com as linhas continuadas emendadas. */
function campos(bloco: string) {
  const mapa = new Map<string, string>();
  for (const linha of bloco.replace(/\n[ \t]+/g, ' ').split('\n')) {
    const m = /^([\w-]+):\s*(.*)$/.exec(linha);
    if (m && !mapa.has(m[1].toLowerCase()))
      mapa.set(m[1].toLowerCase(), m[2].trim());
  }
  return mapa;
}

/** O conteúdo da parte `message/<tipo>` do relatório. */
function parte(corpo: string, tipo: string) {
  const inicio = new RegExp(
    `\\ncontent-type:\\s*message/(?:global-)?${tipo}\\b`,
    'i',
  ).exec(corpo);
  if (!inicio) return '';
  const resto = corpo.slice(inicio.index + 1);
  const vazia = resto.indexOf('\n\n');
  if (vazia < 0) return '';
  const conteudo = resto.slice(vazia + 2);
  const fim = conteudo.search(/^--\S/m);
  return fim < 0 ? conteudo : conteudo.slice(0, fim);
}

/** O motivo em português, com a resposta do servidor para quem for investigar. */
function motivoDaDevolucao(status = '', diagnostico = '') {
  const codigo = /\b[45]\.\d{1,3}\.\d{1,3}\b/.exec(
    `${diagnostico} ${status}`,
  )?.[0];
  const texto = /^[45]\.1\.(1|2|3|10)$/.test(codigo ?? '')
    ? 'Endereço não encontrado'
    : /^[45]\.2\.2$/.test(codigo ?? '')
      ? 'Caixa do destinatário cheia'
      : 'Recusado pelo servidor do destinatário';
  const detalhe = diagnostico.replace(/^smtp;\s*/i, '') || status;
  return (detalhe ? `${texto} (${detalhe})` : texto).slice(0, 500);
}

/** `null` quando a mensagem não diz nada sobre um envio. */
export function classificarMensagem(fonte: string): RetornoEmail | null {
  const texto = fonte.replace(/\r\n/g, '\n');
  const fim = texto.indexOf('\n\n');
  const topo = campos(fim < 0 ? texto : texto.slice(0, fim));
  const corpo = fim < 0 ? '' : texto.slice(fim);
  const citados = [
    ...idsDe(topo.get('in-reply-to')),
    ...idsDe(topo.get('references')),
  ];
  const relatorio = /^multipart\/report\b/i.test(
    topo.get('content-type') ?? '',
  );

  const recibo = relatorio ? parte(corpo, 'disposition-notification') : '';
  if (recibo) {
    const c = campos(recibo);
    // "deleted" (apagado sem abrir) e os demais não são leitura.
    if (!/;\s*displayed\b/i.test(c.get('disposition') ?? '')) return null;
    return {
      situacao: 'lido',
      ids: presentes([...idsDe(c.get('original-message-id')), ...citados]),
      destinatarios: [
        {
          enderecos: presentes([
            endereco(c.get('original-recipient')),
            endereco(c.get('final-recipient')),
            endereco(topo.get('from')),
          ]),
        },
      ],
    };
  }

  const entrega = relatorio ? parte(corpo, 'delivery-status') : '';
  const recusados = topo.get('x-failed-recipients');
  if (entrega || recusados) {
    let destinatarios: RetornoDestinatario[] = entrega
      .split(/\n\s*\n/)
      .map(campos)
      // "delayed" é aviso de atraso: o servidor ainda vai tentar.
      .filter((c) => /^failed\b/i.test(c.get('action') ?? ''))
      .map((c) => ({
        enderecos: presentes([
          endereco(c.get('original-recipient')),
          endereco(c.get('final-recipient')),
        ]),
        motivo: motivoDaDevolucao(c.get('status'), c.get('diagnostic-code')),
      }));
    if (!entrega && recusados)
      destinatarios = recusados.split(',').map((r) => ({
        enderecos: presentes([endereco(r)]),
        motivo: motivoDaDevolucao(),
      }));
    if (!destinatarios.length) return null;
    // O e-mail original vem anexado, inteiro ou só os cabeçalhos.
    const original = [
      ...corpo.matchAll(/^message-id:\s*(<[^<>\s]+@[^<>\s]+>)/gim),
    ].map((m) => m[1]);
    return {
      situacao: 'devolvido',
      ids: presentes([...original, ...citados]),
      destinatarios,
    };
  }

  // Resposta de pessoa; a automática (férias, protocolo) não conta.
  const automatica =
    relatorio ||
    /^auto-/i.test(topo.get('auto-submitted') ?? '') ||
    topo.has('x-autoreply') ||
    topo.has('x-autorespond') ||
    /^(bulk|junk|list|auto_reply)/i.test(topo.get('precedence') ?? '');
  const de = endereco(topo.get('from')?.replace(/^.*</, ''));
  if (automatica || !citados.length || !de) return null;
  return {
    situacao: 'respondido',
    ids: presentes(citados),
    destinatarios: [{ enderecos: [de] }],
  };
}
