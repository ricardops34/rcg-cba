import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PARAMETROS_CATALOGO,
  parametrosDaRota,
  situacaoDosParametros,
} from '@plataforma/contracts';
import {
  EMAIL_MODELOS_PARAMETROS,
  EMAIL_PARAMETROS,
} from '../email/email-config.service';
import { GEO_PARAMETROS } from '../geocodificacao/geocodificacao.service';
import { POLITICA_PADRAO } from '../politica-senha/politica-senha.service';
import { RECEITA_PARAMETROS } from '../receita-base/receita-base.service';
import { SMS_PARAMETROS } from '../sms/sms.service';
import { ParametrosService } from './parametros.service';

type Definicao = { tipo: string; padrao: string | null };
const CATALOGO = Object.entries(
  PARAMETROS_CATALOGO as Record<string, Definicao>,
);

/**
 * Lidos pelo código e fora do botão, com o motivo. Parâmetro novo que falhar
 * aqui: em geral o lugar dele é o catálogo (docs/padrao-telas.md).
 */
const FORA_DO_BOTAO: [RegExp, string][] = [
  [/^(SMTP_|EMAIL_)/, 'configuração de envio: Administração > E-mail'],
  [/^SMS_TOKEN$/, 'credencial: Administração > SMS'],
  [/^RESUMO_/, 'Administração > E-mail, Envios automáticos'],
  [/^RECEITA_/, 'Administração > Base da Receita'],
  [/^GEO_/, 'serviço e chave: Administração > Geolocalização'],
  [/^LEAD_CONTEUDO_INICIAL$/, 'controle interno, não se configura'],
  [/^ULTIMA_COMUNICACAO_ERP$/, 'gravado pela integração'],
  [/^SERVICOS_ENDERECOS$/, 'Plataforma > Endereços dos serviços'],
  [/^TABELA_PRECO_/, 'declarado e não lido por nenhuma tela'],
];

describe('parâmetros por tela', () => {
  it('parâmetro lido pelo código está no catálogo ou nas exceções', () => {
    const raiz = join(__dirname, '..', '..');
    const chaves = new Set<string>();
    for (const f of readdirSync(raiz, { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.ts') || f.endsWith('.spec.ts')) continue;
      const fonte = readFileSync(join(raiz, f), 'utf8');
      for (const re of [
        /obter(?:Numero|Boolean|Texto)\(\s*[\w.]+,\s*'([A-Z][A-Z0-9_]+)'/g,
        /\bPARAM(?!ETROS_|\w*CHAVE)\w*\s*=\s*'([A-Z][A-Z0-9_]+)'/g,
        /\bparametro: '([A-Z][A-Z0-9_]+)'/g,
      ])
        for (const m of fonte.matchAll(re)) chaves.add(m[1]);
    }
    expect(chaves.size).toBeGreaterThan(50);
    expect(
      [...chaves].filter(
        (c) =>
          !(c in PARAMETROS_CATALOGO) &&
          !FORA_DO_BOTAO.some(([re]) => re.test(c)),
      ),
    ).toEqual([]);
  });

  it('toda chave do catálogo é lida em algum lugar da API', () => {
    const raiz = join(__dirname, '..', '..');
    const fontes = readdirSync(raiz, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))
      .map((f) => readFileSync(join(raiz, f), 'utf8'))
      .join('\n');
    // Estas duas têm o nome nos contratos, não na API.
    const noContrato = [
      'CONSULTA_VENDAS_BASE_VENDEDOR',
      'RELATORIO_VENDAS_QUEBRA_VENDEDOR',
    ];
    expect(
      CATALOGO.map(([chave]) => chave).filter(
        (c) => !noContrato.includes(c) && !fontes.includes(`'${c}'`),
      ),
    ).toEqual([]);
  });

  it('tipo e padrão batem com as definições do código', () => {
    const definicoes = new Map(
      [
        EMAIL_PARAMETROS,
        EMAIL_MODELOS_PARAMETROS,
        SMS_PARAMETROS,
        GEO_PARAMETROS,
        RECEITA_PARAMETROS,
      ]
        .flatMap((g) =>
          Object.values<Definicao & { parametro: string }>(g as never),
        )
        .map((d) => [d.parametro, d]),
    );
    const conferidos = CATALOGO.filter(([chave]) => definicoes.has(chave));
    expect(conferidos.length).toBeGreaterThan(20);
    for (const [chave, d] of conferidos) {
      const codigo = definicoes.get(chave)!;
      expect([chave, d.tipo, d.padrao || null]).toEqual([
        chave,
        codigo.tipo,
        codigo.padrao || null,
      ]);
    }
    const senha = CATALOGO.filter(([c]) => c.startsWith('SENHA_')).map(
      ([, d]) => d.padrao,
    );
    expect(senha.sort()).toEqual(
      Object.values(POLITICA_PADRAO).map(String).sort(),
    );
  });

  it('a tela abaixo de outra usa a rota mais específica', () => {
    expect(parametrosDaRota('/crm/orcamentos/123')).toContain(
      'ORCAMENTO_DIAS_VALIDADE',
    );
    expect(parametrosDaRota('/comercial/leads/relatorios')).toEqual([]);
    expect(parametrosDaRota('/comercial/mapa-leads')).toContain(
      'GEO_ROTAS_LIGADAS',
    );
    expect(parametrosDaRota('/consultas/vendas-cliente')).toContain(
      'VENDAS_SERIES_NOTA',
    );
    expect(parametrosDaRota('/perfil')).toEqual([]);
  });

  it('ausente, vazio ou desativado vale o padrão', () => {
    const linha = (conteudo: string | null, ativo = true) => [
      {
        parametro: 'ORCAMENTO_DIAS_VALIDADE',
        conteudo,
        preenchido: !!conteudo,
        ativo,
      },
    ];
    const ver = (g: ReturnType<typeof linha>) => {
      const [s] = situacaoDosParametros(['ORCAMENTO_DIAS_VALIDADE'], g);
      return [s.valor, s.usaPadrao];
    };
    expect(ver(linha('45'))).toEqual(['45', false]);
    expect(ver(linha('45', false))).toEqual(['30', true]);
    expect(ver(linha(null))).toEqual(['30', true]);
    expect(ver([])).toEqual(['30', true]);
  });

  it('senha nunca sai: só diz se está preenchida', async () => {
    const tx = {
      parametroEmpresa: {
        findMany: jest.fn().mockResolvedValue([
          {
            parametro: 'RASTREIO_FL_SENHA',
            tipo: 'senha',
            conteudo: 'segredo',
            ativo: true,
          },
        ]),
      },
    };
    const prisma = {
      withTenant: (_: string, fn: (t: typeof tx) => unknown) => fn(tx),
    };
    const r = await new ParametrosService(prisma as never).daTela(
      'e1',
      '/administrativo/entregas',
    );
    expect(JSON.stringify(r)).not.toContain('segredo');
    expect(r.data.find((p) => p.chave === 'RASTREIO_FL_SENHA')).toMatchObject({
      valor: null,
      preenchido: true,
    });
  });
});
