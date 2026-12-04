import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import {
  PRODUTOS_DIR,
  produtoFotoPublicPath,
} from '../../common/uploads/uploads.config';

/**
 * Miniatura da foto de produto: quadrado de 160 px, JPEG, foto inteira
 * centralizada sobre fundo branco — o mesmo enquadramento da padronização do
 * envio (apps/web/src/lib/padronizar-foto.ts), só que pequeno.
 *
 * Existe porque a listagem de produtos carregava a foto inteira (1200 px,
 * 150–250 kB) para mostrar um quadradinho; a página de 50 produtos passava de
 * 10 MB no 4G (decisão de 2026-12-04). A miniatura tem ~10 kB e serve também
 * ao PDF do orçamento, que desenha a foto em 12 mm.
 *
 * É gerada aqui, na API, e não no navegador: assim vale para todo caminho de
 * entrada — tela, importação em lote e a foto que o assistente anexa.
 *
 * Fica ao lado da foto, no mesmo diretório, com o sufixo `-mini.jpg`; o
 * endereço vai para `produto_fotos.miniaturaUrl`. Falhar não impede gravar a
 * foto: a coluna fica nula e a tela usa a foto inteira.
 */
export const LADO_MINIATURA = 160;
const QUALIDADE = 78;
const logger = new Logger('ProdutoMiniatura');

export function nomeDaMiniatura(arquivoFoto: string) {
  const nome = basename(arquivoFoto);
  return `${nome.slice(0, nome.length - extname(nome).length)}-mini.jpg`;
}

/**
 * Gera (ou regera) a miniatura de uma foto já gravada em `PRODUTOS_DIR`.
 * Devolve o endereço público, ou nulo se não deu.
 */
export async function gerarMiniaturaProduto(
  arquivoFoto: string,
): Promise<string | null> {
  const origem = join(PRODUTOS_DIR, basename(arquivoFoto));
  if (!existsSync(origem)) return null;
  const nome = nomeDaMiniatura(arquivoFoto);
  try {
    await sharp(origem, { failOn: 'none' })
      // Foto de celular "deitada" no arquivo sai em pé.
      .rotate()
      .resize(LADO_MINIATURA, LADO_MINIATURA, {
        fit: 'contain',
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: QUALIDADE, mozjpeg: true })
      .toFile(join(PRODUTOS_DIR, nome));
    return produtoFotoPublicPath(nome);
  } catch (erro) {
    logger.warn(
      `Miniatura não gerada para ${basename(arquivoFoto)}: ${
        erro instanceof Error ? erro.message : String(erro)
      }`,
    );
    return null;
  }
}

/** Apaga a foto e a miniatura dela do disco; o que não existir é ignorado. */
export async function apagarArquivosDaFoto(
  url: string,
  miniaturaUrl?: string | null,
) {
  const arquivos = [basename(url), nomeDaMiniatura(url)];
  if (miniaturaUrl) arquivos.push(basename(miniaturaUrl));
  await Promise.all(
    [...new Set(arquivos)].map((arquivo) =>
      unlink(join(PRODUTOS_DIR, arquivo)).catch(() => undefined),
    ),
  );
}
