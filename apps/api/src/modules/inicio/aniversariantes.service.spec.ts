import { Test } from '@nestjs/testing';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AniversariantesService } from './aniversariantes.service';

describe('AniversariantesService', () => {
  it('junta usuário, vendedor e quem não usa o sistema, sem expor o ano', async () => {
    const hoje = new Date();
    const data = { dia: hoje.getDate(), mes: hoje.getMonth() + 1 };
    const findMany = jest.fn().mockResolvedValue([
      { id: '1', nome: null, ...data, usuario: { nome: 'Maria' }, vendedor: null },
      { id: '2', nome: 'Zeca', ...data, usuario: null, vendedor: null },
      { id: '3', nome: null, ...data, usuario: null, vendedor: { nome: 'Ana' } },
    ]);
    const withTenant = jest.fn().mockImplementation((_id, fn) => fn({ aniversariante: { findMany } }));
    const module = await Test.createTestingModule({ providers: [AniversariantesService, { provide: PrismaService, useValue: { withTenant } }] }).compile();
    const result = await module.get(AniversariantesService).listar('empresa');
    expect(withTenant).toHaveBeenCalledWith('empresa', expect.any(Function));
    expect(findMany.mock.calls[0][0].select).not.toHaveProperty('ano');
    expect(result).toEqual([
      { id: '3', nome: 'Ana', ...data, emDias: 0 },
      { id: '1', nome: 'Maria', ...data, emDias: 0 },
      { id: '2', nome: 'Zeca', ...data, emDias: 0 },
    ]);
  });
});
