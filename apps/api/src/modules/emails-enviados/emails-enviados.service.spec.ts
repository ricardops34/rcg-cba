import { paginationQuerySchema } from '@plataforma/contracts';
import type { MailService } from '../../common/mail/mail.service';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { ParametrosService } from '../parametros/parametros.service';
import { EmailsEnviadosService } from './emails-enviados.service';

// docs/planos/2026-12-07-acompanhamento-emails.md
describe('EmailsEnviadosService', () => {
  function montar(arvore: string[] = ['v1'], ligados: string[] = []) {
    const tx = {
      emailEnviado: {
        createMany: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      usuario: { findMany: jest.fn().mockResolvedValue([]) },
      vendedor: { findFirst: jest.fn().mockResolvedValue({ id: 'v1' }) },
      cliente: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue(arvore.map((id) => ({ id }))),
    };
    const prisma = {
      withTenant: (_: string, fn: (t: typeof tx) => unknown) => fn(tx),
    };
    const mail = { enviar: jest.fn() };
    const service = new EmailsEnviadosService(
      prisma as unknown as PrismaService,
      mail as unknown as MailService,
      {
        obterBoolean: (_: string, p: string) =>
          Promise.resolve(ligados.includes(p)),
      } as unknown as ParametrosService,
    );
    return { service, tx, mail };
  }
  const registro = { tipo: 'boleto' as const, clienteId: 'c1' };
  const mensagem = {
    para: ['a@x.com', 'b@x.com'],
    assunto: 'Boleto',
    html: '<p>corpo</p>',
  };
  type Update = [{ where: { id: { in: string[] } }; data: { status: string } }];

  it('uma linha por destinatário, sem o corpo; o recusado fica como falha', async () => {
    const { service, tx, mail } = montar();
    mail.enviar.mockResolvedValue({ messageId: '<1>', recusados: ['B@x.com'] });
    await expect(service.enviar('e', registro, mensagem)).resolves.toHaveLength(
      2,
    );

    const [[criado]] = tx.emailEnviado.createMany.mock.calls as [
      [{ data: { id: string; destino: string }[] }],
    ];
    expect(criado.data.map((l) => l.destino)).toEqual(['a@x.com', 'b@x.com']);
    expect(JSON.stringify(criado)).not.toContain('corpo');
    const updates = (tx.emailEnviado.updateMany.mock.calls as Update[]).map(
      ([u]) => [u.where.id.in, u.data.status],
    );
    expect(updates).toEqual([
      [[criado.data[0].id], 'enviado'],
      [[criado.data[1].id], 'falhou'],
    ]);
  });

  it('aba do cliente: cliente fora da carteira não lista nada', async () => {
    const { service, tx } = montar(['v1']);
    const user = { id: 'u', empresaAtivaId: 'e' } as never;
    const q = paginationQuerySchema.parse({});
    await expect(service.listarDoCliente('e', user, 'c1', q)).rejects.toThrow(
      'Cliente não encontrado',
    );
    expect(tx.emailEnviado.findMany).not.toHaveBeenCalled();

    tx.cliente.findFirst.mockResolvedValue({ id: 'c1' });
    await service.listarDoCliente('e', user, 'c1', q);
    expect(tx.cliente.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          vendedorId: { in: ['v1'] },
        }) as unknown,
      }),
    );
    expect(tx.emailEnviado.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { empresaId: 'e', clienteId: 'c1' } }),
    );
  });

  it('leitura da caixa ligada: recibo e respostas também para a caixa', async () => {
    const smtp = {
      host: 'mail.x',
      porta: 465,
      seguro: true,
      usuario: 'plataforma@x.com',
      senha: 's',
    };
    const envio = { ...mensagem, smtp, replyTo: ['vend@x.com'] };
    const ligado = montar([], ['EMAIL_LEITURA_ATIVA', 'EMAIL_RECIBO_CLIENTE']);
    ligado.mail.enviar.mockResolvedValue({ messageId: '<1>', recusados: [] });
    await ligado.service.enviar('e', registro, envio);
    expect(ligado.mail.enviar).toHaveBeenCalledWith({
      ...envio,
      reciboPara: 'plataforma@x.com',
      replyTo: ['vend@x.com', 'plataforma@x.com'],
    });

    const desligado = montar([], ['EMAIL_RECIBO_CLIENTE']);
    desligado.mail.enviar.mockResolvedValue({
      messageId: '<1>',
      recusados: [],
    });
    await desligado.service.enviar('e', registro, envio);
    expect(desligado.mail.enviar).toHaveBeenCalledWith(envio);
  });

  describe('imagem de abertura', () => {
    const antes = process.env.WEB_URL;
    beforeEach(() => {
      process.env.WEB_URL = 'https://p.x';
    });
    afterEach(() => {
      if (antes === undefined) delete process.env.WEB_URL;
      else process.env.WEB_URL = antes;
    });

    it('uma mensagem por endereço, cada uma com a sua imagem', async () => {
      const { service, mail } = montar([], ['EMAIL_ABERTURA_CLIENTE']);
      mail.enviar
        .mockResolvedValueOnce({ messageId: '<1>', recusados: [] })
        .mockRejectedValueOnce(new Error('550'));
      // Um falhou e o outro saiu: não vira erro, senão reenviariam aos dois.
      const ids = await service.enviar('e', registro, mensagem);
      expect(ids).toHaveLength(2);
      const enviadas = mail.enviar.mock.calls as [
        { para: string[]; html: string },
      ][];
      enviadas.forEach(([m], i) => {
        expect(m.para).toEqual([mensagem.para[i]]);
        expect(m.html).toContain(
          `https://p.x/api/v1/emails-abertura/e/${ids![i]}.gif`,
        );
      });
    });

    it('a do cliente não vale para a equipe', async () => {
      const { service, mail } = montar([], ['EMAIL_ABERTURA_CLIENTE']);
      mail.enviar.mockResolvedValue({ messageId: '<1>', recusados: [] });
      await service.enviar('e', { tipo: 'resumo' }, mensagem);
      expect(mail.enviar).toHaveBeenCalledWith(mensagem);
    });

    it('grava só data e hora, só a primeira vez; erro não propaga', async () => {
      const { service, tx } = montar();
      const id = '2113ce67-5cf9-40e6-b1ed-fa88281c2a92';
      await service.registrarAbertura('x', id);
      expect(tx.emailEnviado.updateMany).not.toHaveBeenCalled();
      tx.emailEnviado.updateMany.mockRejectedValue(new Error('banco'));
      await service.registrarAbertura(id, id);
      expect(tx.emailEnviado.updateMany).toHaveBeenCalledWith({
        where: { empresaId: id, id, status: 'enviado' },
        data: { status: 'aberto', statusEm: expect.any(Date) as Date },
      });
    });
  });

  it('servidor recusou: registra a falha e propaga o erro', async () => {
    const { service, tx, mail } = montar();
    mail.enviar.mockRejectedValue(new Error('535 recusado'));
    await expect(service.enviar('e', registro, mensagem)).rejects.toThrow(
      '535',
    );
    expect(tx.emailEnviado.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'falhou', erro: '535 recusado' },
      }),
    );
  });

  it('falha ao gravar a situação não vira erro de um e-mail que saiu', async () => {
    const { service, tx, mail } = montar();
    mail.enviar.mockResolvedValue({ messageId: '<1>', recusados: [] });
    tx.emailEnviado.updateMany.mockRejectedValue(new Error('banco'));
    await expect(service.enviar('e', registro, mensagem)).resolves.toHaveLength(
      2,
    );
  });
});
