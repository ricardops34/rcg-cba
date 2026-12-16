import { BadRequestException, ConflictException } from '@nestjs/common';
import { CentralNotasService } from './central-notas.service';
import type { PrismaService } from '../../common/prisma/prisma.service';

const CHAVE = '50261299888777000166550010000045671000045678';

const xmlNfe = (chave: string, nome = 'DISTRIBUIDORA XYZ') =>
  `<?xml version="1.0" encoding="ISO-8859-1"?><nfeProc><NFe><infNFe Id="NFe${chave}">` +
  `<ide><mod>55</mod><nNF>1</nNF><serie>1</serie><dhEmi>2026-12-05T09:00:00-04:00</dhEmi><tpNF>1</tpNF></ide>` +
  `<emit><CNPJ>99888777000166</CNPJ><xNome>${nome}</xNome></emit>` +
  `<dest><CNPJ>11222333000181</CNPJ><xNome>EMPRESA</xNome></dest>` +
  `<total><ICMSTot><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;

/** Recepção pelo ERP: validação da rota; a gravação é a mesma do upload. */
describe('CentralNotasService.receberDoErp', () => {
  let service: CentralNotasService;
  let gravar: jest.SpyInstance;
  let gravarSemXml: jest.SpyInstance;

  beforeEach(() => {
    service = new CentralNotasService({} as PrismaService);
    gravar = jest.spyOn(service, 'gravar').mockResolvedValue({
      situacao: 'incluido',
      mensagem: 'Documento incluído.',
      documentoId: 'id',
      chave: CHAVE,
    });
    gravarSemXml = jest.spyOn(service, 'gravarSemXml').mockResolvedValue({
      situacao: 'sem_xml',
      mensagem: 'Documento incluído sem XML.',
    });
  });

  it('recusa chave que não tem 44 dígitos', async () => {
    await expect(
      service.receberDoErp('e', 'api', '123', { xml: xmlNfe(CHAVE) }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lê o base64 respeitando o ISO-8859-1 do prólogo e grava como ERP', async () => {
    const latin = Buffer.from(xmlNfe(CHAVE, 'AÇÚCAR UNIÃO'), 'latin1').toString(
      'base64',
    );
    const r = await service.receberDoErp('e', 'api', CHAVE, {
      xmlBase64: latin,
    });
    expect(r).toEqual({
      chave: CHAVE,
      situacao: 'incluido',
      mensagem: 'Documento incluído.',
    });
    const [, lido, , origem] = gravar.mock.calls[0] as [
      string,
      { emitente: { nome: string } },
      string,
      string,
    ];
    expect(lido.emitente.nome).toBe('AÇÚCAR UNIÃO');
    expect(origem).toBe('erp');
  });

  it('409 quando a chave do XML não confere com a da rota', async () => {
    const outra = CHAVE.replace(/8$/, '9');
    await expect(
      service.receberDoErp('e', 'api', outra, { xml: xmlNfe(CHAVE) }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(gravar).not.toHaveBeenCalled();
  });

  it('409 com o motivo quando o XML não é documento fiscal', async () => {
    await expect(
      service.receberDoErp('e', 'api', CHAVE, { xml: '<pedido/>' }),
    ).rejects.toThrow(/não é uma NF-e, um CT-e nem uma NFS-e/);
  });

  it('409 quando a empresa não é a destinatária', async () => {
    gravar.mockResolvedValueOnce({
      situacao: 'recusado',
      mensagem: 'A empresa não é a destinatária desta NF-e.',
      documentoId: null,
      chave: CHAVE,
    });
    await expect(
      service.receberDoErp('e', 'api', CHAVE, { xml: xmlNfe(CHAVE) }),
    ).rejects.toThrow(/destinatária/);
  });

  it('sem arquivo: grava pelo resumo', async () => {
    const resumo = { modelo: '55' as const, motivo: 'Arquivo não encontrado' };
    const r = await service.receberDoErp('e', 'api', CHAVE, { resumo });
    expect(gravarSemXml).toHaveBeenCalledWith('e', CHAVE, resumo, 'api');
    expect(r.situacao).toBe('sem_xml');
  });
});
