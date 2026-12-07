import type { PrismaService } from '../../common/prisma/prisma.service';
import type { ParametrosService } from '../parametros/parametros.service';
import { classificarMensagem } from './caixa-classificador';
import { CaixaEmailService, linhasDoDestinatario } from './caixa-email.service';
import { montarConta } from './leitura-caixa';

const crlf = (linhas: string[]) => linhas.join('\r\n');
const devolucao = (acao: string) =>
  crlf([
    'From: Mail Delivery System <Mailer-Daemon@srv.x.com>',
    'Auto-Submitted: auto-replied',
    'Content-Type: multipart/report; report-type=delivery-status;',
    ' boundary="b1"',
    'Message-Id: <bounce@srv.x.com>',
    '',
    '--b1',
    'Content-type: text/plain',
    '',
    'could not be delivered',
    '--b1',
    'Content-type: message/delivery-status',
    '',
    'Reporting-MTA: dns; srv.x.com',
    '',
    `Action: ${acao}`,
    'Final-Recipient: rfc822;Fulano@cliente.com',
    'Status: 5.0.0',
    'Diagnostic-Code: smtp; 550 5.1.1 user',
    ' unknown',
    '',
    '--b1',
    'Content-type: text/rfc822-headers',
    '',
    'From: plataforma@x.com',
    'Message-ID: <envio@x.com>',
    '',
    '--b1--',
  ]);
const recibo = (disposicao: string) =>
  crlf([
    'From: "Fulano" <fulano@cliente.com>',
    'Content-Type: multipart/report; report-type=disposition-notification; boundary=b',
    '',
    '--b',
    'Content-Type: message/disposition-notification',
    '',
    'Final-Recipient: rfc822;fulano@cliente.com',
    'Original-Message-ID: <envio@x.com>',
    `Disposition: manual-action/MDN-sent-manually; ${disposicao}`,
    '',
    '--b--',
  ]);
const resposta = (...extra: string[]) =>
  crlf([
    'From: "Silva, Ana" <Ana@cliente.com>',
    'In-Reply-To: <envio@x.com>',
    ...extra,
    '',
    'Message-ID: <nao-conta@x.com>',
  ]);

describe('classificarMensagem', () => {
  it('devolução: destinatário, motivo em português e o id do original', () => {
    const r = classificarMensagem(devolucao('failed'));
    expect(r).toEqual({
      situacao: 'devolvido',
      ids: ['<envio@x.com>'],
      destinatarios: [
        {
          enderecos: ['fulano@cliente.com'],
          motivo: 'Endereço não encontrado (550 5.1.1 user unknown)',
        },
      ],
    });
  });

  it('aviso de atraso não é devolução', () => {
    expect(classificarMensagem(devolucao('delayed'))).toBeNull();
  });

  it('recibo: só "displayed" é leitura', () => {
    expect(classificarMensagem(recibo('displayed'))).toEqual({
      situacao: 'lido',
      ids: ['<envio@x.com>'],
      destinatarios: [{ enderecos: ['fulano@cliente.com'] }],
    });
    expect(classificarMensagem(recibo('deleted'))).toBeNull();
  });

  it('resposta de pessoa conta; automática e mensagem solta, não', () => {
    expect(classificarMensagem(resposta())).toEqual({
      situacao: 'respondido',
      ids: ['<envio@x.com>'],
      destinatarios: [{ enderecos: ['ana@cliente.com'] }],
    });
    expect(
      classificarMensagem(resposta('Auto-Submitted: auto-replied')),
    ).toBeNull();
    expect(classificarMensagem('From: a@b.com\r\n\r\noi')).toBeNull();
  });
});

describe('linhasDoDestinatario', () => {
  const linhas = [{ destino: 'A@c.com' }, { destino: 'b@c.com' }];
  const de = (situacao: 'lido' | 'respondido', e: string, l = linhas) =>
    linhasDoDestinatario(l, situacao, { enderecos: [e] }, 'caixa@x.com');

  it('casa o endereço; sem casar, só sem dúvida', () => {
    expect(de('lido', 'a@c.com')).toEqual([linhas[0]]);
    expect(de('lido', 'outro@c.com')).toEqual([]);
    expect(de('lido', 'outro@c.com', [linhas[0]])).toEqual([linhas[0]]);
    expect(de('respondido', 'outro@c.com')).toEqual(linhas);
  });

  it('colega respondendo na conversa não é resposta do cliente', () => {
    expect(de('respondido', 'vendedor@x.com')).toEqual([]);
  });
});

describe('montarConta', () => {
  const antes = { ...process.env };
  afterEach(() => {
    process.env = { ...antes };
  });

  it('conta da plataforma ignora o servidor informado pela empresa', () => {
    process.env.SMTP_HOST = 'mail.plataforma';
    process.env.SMTP_USER = 'p@plataforma.com';
    process.env.SMTP_PASSWORD = 's';
    expect(montarConta(null, { host: 'mail.outro', porta: 143 })).toMatchObject(
      { host: 'mail.plataforma', porta: 993 },
    );
  });
});

describe('CaixaEmailService.aplicar', () => {
  const montar = (count: number) => {
    const tx = {
      emailEnviado: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'l1',
            tipo: 'boleto',
            destino: 'fulano@cliente.com',
            clienteId: 'c1',
            vendedorId: 'v1',
            autorId: 'u1',
            cliente: { razaoSocial: 'Cliente' },
          },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count }),
      },
      vendedor: { findFirst: jest.fn().mockResolvedValue({ usuarioId: 'u2' }) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const prisma = {
      withTenant: (_: string, fn: (t: typeof tx) => unknown) => fn(tx),
    };
    const service = new CaixaEmailService(
      prisma as unknown as PrismaService,
      {} as ParametrosService,
    );
    return { tx, service };
  };
  const aplicar = (s: CaixaEmailService, fonte: string) =>
    s.aplicar('e', classificarMensagem(fonte)!, new Date(), 'caixa@x.com');

  it('devolvido avisa o vendedor e quem enviou, uma vez só', async () => {
    const novo = montar(1);
    await aplicar(novo.service, devolucao('failed'));
    expect(novo.tx.$executeRaw).toHaveBeenCalledTimes(2);

    const repetido = montar(0);
    await aplicar(repetido.service, devolucao('failed'));
    expect(repetido.tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('lido não volta um e-mail já respondido', async () => {
    const { tx, service } = montar(1);
    await aplicar(service, recibo('displayed'));
    const [[{ where }]] = tx.emailEnviado.updateMany.mock.calls as [
      [{ where: { status: unknown } }],
    ];
    expect(where.status).toEqual({
      in: ['enviado', 'aberto', 'devolvido'],
    });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
