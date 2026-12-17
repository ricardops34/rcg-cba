import { SERVICOS_EXTERNOS, enderecoPermitido } from '@plataforma/contracts';
import { acharEndereco } from './pagina-oficial';

const linha = (servico: string, versao: string, url: string) =>
  `<tr><td class="altura21">${servico}</td><td class="altura21">${versao}</td><td class="altura21">${url}</td></tr>`;
const portal = (linhas: string) =>
  `<a name="MT"></a><table>${linha('RecepcaoEvento', '4.00', 'https://nfe.sefaz.mt.gov.br/x')}</table>` +
  `<a name="AN"></a><table>${linhas}</table>` +
  `<a name="SP"></a><table>${linha('RecepcaoEvento', '4.00', 'https://nfe.fazenda.sp.gov.br/x')}</table>`;
const achar = (chave: keyof typeof SERVICOS_EXTERNOS, texto: string) =>
  acharEndereco(chave, SERVICOS_EXTERNOS[chave].fonte, texto);

describe('endereço na página oficial', () => {
  it('no portal, só a tabela do Ambiente Nacional e a maior versão', () => {
    const t = portal(
      linha(
        'RecepcaoEvento',
        '1.00',
        'https://www.nfe.fazenda.gov.br/v1.asmx',
      ) +
        linha(
          'RecepcaoEvento',
          '4.00',
          'https://novo.nfe.fazenda.gov.br/v4.asmx',
        ),
    );
    expect(achar('NFE_EVENTO_PRODUCAO', t)).toBe(
      'https://novo.nfe.fazenda.gov.br/v4.asmx',
    );
    expect(achar('NFE_DISTRIBUICAO_PRODUCAO', t)).toBeNull();
  });

  it('fora do domínio oficial, sem https ou em dúvida, não serve', () => {
    const um = (url: string) =>
      achar(
        'CTE_DISTRIBUICAO_PRODUCAO',
        portal(linha('CTeDistribuicaoDFe', '1.00', url)),
      );
    expect(um('https://fazenda.gov.br.golpe.com/x.asmx')).toBeNull();
    expect(um('https://golpefazenda.gov.br/x.asmx')).toBeNull();
    expect(um('http://www1.cte.fazenda.gov.br/x.asmx')).toBeNull();
    expect(
      achar(
        'CTE_DISTRIBUICAO_PRODUCAO',
        portal(
          linha(
            'CTeDistribuicaoDFe',
            '1.00',
            'https://a.cte.fazenda.gov.br/x',
          ) +
            linha(
              'CTeDistribuicaoDFe',
              '1.00',
              'https://b.cte.fazenda.gov.br/x',
            ),
        ),
      ),
    ).toBeNull();
  });

  it('WSDL, página de ajuda e lista da NFS-e', () => {
    expect(
      achar(
        'FL_RASTREIO',
        '<soap:address location="https://n.expressojundiai.com.br/T.asmx"/><soap12:address location="https://n.expressojundiai.com.br/T.asmx"/>',
      ),
    ).toBe('https://n.expressojundiai.com.br/T.asmx');
    expect(
      achar(
        'SSW_NOTAS',
        '<h2>Endpoint</h2>\n <a href="x">https://ssw.inf.br/api/v2/notfis</a> <a>https://ssw.inf.br/outro</a>',
      ),
    ).toBe('https://ssw.inf.br/api/v2/notfis');
    const nfse =
      'https://adn.nfse.gov.br/contribuintes/docs/index.html https://adn.producaorestrita.nfse.gov.br/contribuintes/docs/index.html';
    expect(achar('NFSE_DISTRIBUICAO_PRODUCAO', nfse)).toBe(
      'https://adn.nfse.gov.br/contribuintes/DFe/',
    );
    expect(achar('NFSE_DISTRIBUICAO_HOMOLOGACAO', nfse)).toBe(
      'https://adn.producaorestrita.nfse.gov.br/contribuintes/DFe/',
    );
  });

  it('todo padrão passa na própria regra', () => {
    for (const [chave, s] of Object.entries(SERVICOS_EXTERNOS))
      expect([
        chave,
        enderecoPermitido(chave as keyof typeof SERVICOS_EXTERNOS, s.padrao),
      ]).toEqual([chave, true]);
  });
});
