import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  CHAVES_SERVICOS_EXTERNOS,
  SERVICOS_EXTERNOS,
  enderecoPermitido,
  enderecosGravadosSchema,
  type ChaveServicoExterno,
  type ConferenciaEndereco,
  type EnderecosGravados,
  type ServicosExternos,
} from '@plataforma/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { acharEndereco, lerPagina, respondeEm } from './pagina-oficial';

/** Um JSON só, na empresa que administra a plataforma. */
const PARAMETRO = 'SERVICOS_ENDERECOS';
/** Outra instância da API pode ter gravado. */
const CACHE_MS = 60_000;
const VERIFICAR_A_CADA_MS = 60 * 60_000;
const CONFERIR_A_CADA_MS = 24 * 60 * 60_000;

/**
 * Endereços dos serviços fiscais e das transportadoras, num cadastro só, em
 * vez de no código (pedido do usuário, 17/12/2026). Uma vez por dia confere com
 * a página oficial de cada um e, com a atualização automática ligada, troca
 * sozinho; nunca por cima do que alguém gravou à mão, nem por endereço fora do
 * domínio oficial ou que não responde.
 */
@Injectable()
export class ServicosExternosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ServicosExternosService.name);
  private cache: { em: number; dados: EnderecosGravados } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private conferindo: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    setTimeout(() => void this.conferirSePreciso(), 2 * 60_000).unref();
    this.timer = setInterval(
      () => void this.conferirSePreciso(),
      VERIFICAR_A_CADA_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** O endereço em vigor. Não lança: sem banco, vale o padrão. */
  async url(chave: ChaveServicoExterno): Promise<string> {
    const gravado = await this.ler().then(
      (g) => g.enderecos[chave]?.url,
      (e) => {
        this.logger.warn(`Endereços dos serviços ilegíveis: ${e}`);
        return undefined;
      },
    );
    return gravado && enderecoPermitido(chave, gravado)
      ? gravado
      : SERVICOS_EXTERNOS[chave].padrao;
  }

  async listar(): Promise<ServicosExternos> {
    const g = await this.ler(true);
    return {
      automatico: g.automatico,
      servicos: CHAVES_SERVICOS_EXTERNOS.map((chave) => {
        const s = SERVICOS_EXTERNOS[chave];
        const gravado = g.enderecos[chave];
        return {
          chave,
          grupo: s.grupo,
          nome: s.nome,
          url: gravado?.url ?? s.padrao,
          padrao: s.padrao,
          dominio: s.dominio,
          paginaOficial: s.fonte.pagina,
          origem: gravado?.origem ?? ('padrao' as const),
          alteradoEm: gravado?.em ?? null,
          alteradoPor: gravado?.por ?? null,
          conferencia: g.conferencias[chave] ?? null,
        };
      }),
    };
  }

  /** Troca à mão. `null` volta ao padrão, e a conferência volta a cuidar dele. */
  async alterar(chave: ChaveServicoExterno, url: string | null, por: string) {
    if (url !== null && !enderecoPermitido(chave, url)) {
      throw new BadRequestException(
        `Endereço recusado: precisa começar com https:// e ser de ${SERVICOS_EXTERNOS[chave].dominio}`,
      );
    }
    await this.gravar((g) => {
      if (url === null) delete g.enderecos[chave];
      else
        g.enderecos[chave] = {
          url,
          origem: 'manual',
          em: new Date().toISOString(),
          por,
        };
      delete g.conferencias[chave];
    });
    return this.listar();
  }

  async configurar(automatico: boolean) {
    await this.gravar((g) => {
      g.automatico = automatico;
    });
    return this.listar();
  }

  /** Conferência pedida na tela: usa a que já estiver em curso. */
  async conferirAgora() {
    await this.conferir();
    return this.listar();
  }

  private async conferirSePreciso() {
    try {
      const g = await this.ler(true);
      if (!g.automatico || !(await this.empresaDaPlataforma())) return;
      const ultima = Math.max(
        0,
        ...Object.values(g.conferencias).map((c) => Date.parse(c.em) || 0),
      );
      if (Date.now() - ultima >= CONFERIR_A_CADA_MS) await this.conferir();
    } catch (e) {
      this.logger.warn(`Conferência dos endereços falhou: ${e}`);
    }
  }

  private conferir() {
    this.conferindo ??= this.conferirTodos().finally(() => {
      this.conferindo = null;
    });
    return this.conferindo;
  }

  private async conferirTodos() {
    // Uma página serve a vários endereços: lê cada uma uma vez, todas juntas.
    const paginas = new Map<string, Promise<string>>();
    for (const chave of CHAVES_SERVICOS_EXTERNOS) {
      const { pagina } = SERVICOS_EXTERNOS[chave].fonte;
      if (paginas.has(pagina)) continue;
      const leitura = lerPagina(pagina);
      leitura.catch(() => undefined); // tratado em quem espera
      paginas.set(pagina, leitura);
    }
    const g = await this.ler(true);
    const resultados = await Promise.all(
      CHAVES_SERVICOS_EXTERNOS.map(
        async (chave) =>
          [
            chave,
            await this.conferirUm(
              chave,
              g,
              paginas.get(SERVICOS_EXTERNOS[chave].fonte.pagina)!,
            ),
          ] as const,
      ),
    );
    await this.gravar((atual) => {
      for (const [chave, r] of resultados) {
        const antes = g.enderecos[chave]?.url;
        // Alterado na tela enquanto se conferia: este resultado já é velho.
        if (atual.enderecos[chave]?.url !== antes) continue;
        atual.conferencias[chave] = r;
        if (r.situacao === 'atualizado' && r.encontrado) {
          atual.enderecos[chave] = {
            url: r.encontrado,
            origem: 'automatica',
            em: r.em,
            por: null,
          };
          this.logger.warn(`Endereço ${chave} atualizado para ${r.encontrado}`);
        }
      }
    });
  }

  private async conferirUm(
    chave: ChaveServicoExterno,
    g: EnderecosGravados,
    pagina: Promise<string>,
  ): Promise<ConferenciaEndereco> {
    const em = new Date().toISOString();
    const falha = (mensagem: string): ConferenciaEndereco => ({
      em,
      situacao: 'falha',
      encontrado: null,
      mensagem,
    });
    let encontrado: string | null;
    try {
      encontrado = acharEndereco(
        chave,
        SERVICOS_EXTERNOS[chave].fonte,
        await pagina,
      );
    } catch (e) {
      return falha(
        `Não foi possível ler a página oficial: ${e instanceof Error ? e.message : 'erro desconhecido'}`,
      );
    }
    if (!encontrado) {
      return falha('O endereço não foi encontrado na página oficial.');
    }
    const gravado = g.enderecos[chave];
    if (encontrado === (gravado?.url ?? SERVICOS_EXTERNOS[chave].padrao)) {
      return { em, situacao: 'igual', encontrado, mensagem: null };
    }
    const diferente = (mensagem: string): ConferenciaEndereco => ({
      em,
      situacao: 'diferente',
      encontrado,
      mensagem,
    });
    if (gravado?.origem === 'manual') {
      return diferente('Gravado à mão: não é trocado sozinho.');
    }
    if (!g.automatico) {
      return diferente('A atualização automática está desligada.');
    }
    if (!(await respondeEm(encontrado))) {
      return diferente(
        'O endereço novo ainda não responde. Será tentado de novo na próxima conferência.',
      );
    }
    return { em, situacao: 'atualizado', encontrado, mensagem: null };
  }

  // ------------------------------------------------------------------ banco

  private async ler(direto = false): Promise<EnderecosGravados> {
    if (!direto && this.cache && Date.now() - this.cache.em < CACHE_MS) {
      return this.cache.dados;
    }
    const empresaId = await this.empresaDaPlataforma();
    const linha = empresaId
      ? await this.prisma.withTenant(empresaId, (tx) =>
          tx.parametroEmpresa.findFirst({
            where: { empresaId, parametro: PARAMETRO },
            select: { conteudo: true },
          }),
        )
      : null;
    const dados = interpretar(linha?.conteudo);
    this.cache = { em: Date.now(), dados };
    return dados;
  }

  private async gravar(mudar: (g: EnderecosGravados) => void) {
    const empresaId = await this.empresaDaPlataforma();
    if (!empresaId) {
      throw new ConflictException(
        'Nenhuma empresa está marcada como administradora da plataforma',
      );
    }
    const dados = await this.prisma.withTenant(empresaId, async (tx) => {
      await tx.parametroEmpresa.createMany({
        data: [
          {
            empresaId,
            parametro: PARAMETRO,
            tipo: 'texto',
            descricao:
              'Endereços dos serviços externos. Altere em Plataforma > Endereços dos serviços, e não aqui.',
          },
        ],
        skipDuplicates: true,
      });
      // Trava a linha: a conferência e a tela podem gravar juntas.
      const [linha] = await tx.$queryRaw<{ conteudo: string | null }[]>`
        SELECT "conteudo" FROM "parametros_empresa"
         WHERE "empresaId" = ${empresaId} AND "parametro" = ${PARAMETRO}
           FOR UPDATE`;
      const g = interpretar(linha?.conteudo);
      mudar(g);
      await tx.parametroEmpresa.updateMany({
        where: { empresaId, parametro: PARAMETRO },
        data: { conteudo: JSON.stringify(g) },
      });
      return g;
    });
    this.cache = { em: Date.now(), dados };
  }

  private async empresaDaPlataforma(): Promise<string | null> {
    // Vale para todas as empresas e não é dado de nenhuma: modo sistema.
    const e = await this.prisma.withSistema((tx) =>
      tx.empresa.findFirst({
        where: { ePlataforma: true, deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return e?.id ?? null;
  }
}

function interpretar(conteudo: string | null | undefined): EnderecosGravados {
  let json: unknown = {};
  try {
    json = JSON.parse(conteudo || '{}');
  } catch {
    // Mexido à mão na tela de Parâmetros: vale o vazio, com os padrões.
  }
  const lido = enderecosGravadosSchema.safeParse(json);
  return lido.success ? lido.data : enderecosGravadosSchema.parse({});
}
