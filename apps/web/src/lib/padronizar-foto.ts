/**
 * Padroniza a foto de produto no navegador antes do envio.
 *
 * Toda foto sai no mesmo formato: quadrado de `LADO` px, JPEG, imagem inteira
 * centralizada (sem corte) e fundo branco nas sobras. Assim as fotos ficam
 * alinhadas na grade, no orçamento e no PDF, e uma foto de celular de 4000 px
 * e vários MB vira algumas centenas de kB — a API recusa acima de 5 MB.
 *
 * PNG com transparência ganha fundo branco. O nome do arquivo é preservado (a
 * importação associa pelo nome); só a extensão vira .jpg — a API ignora a
 * extensão ao casar o código. Arquivo que não abre como imagem segue como
 * veio, e a API decide.
 */

export const LADO_FOTO_PRODUTO = 1200;
const QUALIDADE_JPEG = 0.85;

export async function padronizarFotoProduto(
  arquivo: File,
  lado = LADO_FOTO_PRODUTO,
): Promise<File> {
  if (!["image/jpeg", "image/png"].includes(arquivo.type)) return arquivo;

  let imagem: ImageBitmap;
  try {
    // imageOrientation: foto de celular "deitada" no arquivo sai em pé.
    imagem = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
  } catch {
    return arquivo;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = lado;
    canvas.height = lado;
    const ctx = canvas.getContext("2d");
    if (!ctx) return arquivo;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, lado, lado);

    const escala = Math.min(lado / imagem.width, lado / imagem.height);
    const largura = Math.round(imagem.width * escala);
    const altura = Math.round(imagem.height * escala);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      imagem,
      Math.round((lado - largura) / 2),
      Math.round((lado - altura) / 2),
      largura,
      altura,
    );

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", QUALIDADE_JPEG),
    );
    if (!blob) return arquivo;

    const nome = arquivo.name.replace(/\.[^.]*$/, "") + ".jpg";
    return new File([blob], nome, {
      type: "image/jpeg",
      lastModified: arquivo.lastModified,
    });
  } finally {
    imagem.close();
  }
}

/** Uma por vez — várias fotos grandes em paralelo podem esgotar a memória do
 * navegador no celular. */
export async function padronizarFotosProduto(arquivos: File[]): Promise<File[]> {
  const prontos: File[] = [];
  for (const arquivo of arquivos) prontos.push(await padronizarFotoProduto(arquivo));
  return prontos;
}
