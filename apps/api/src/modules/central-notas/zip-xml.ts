import archiver from 'archiver';
import { xmlParaArquivo } from './documento-erp';

/** Junta os arquivos num zip em memória (algumas centenas de até 5 MB). */
export async function zipar(
  arquivos: { nome: string; conteudo: string | Buffer }[],
): Promise<Buffer> {
  const zip = archiver('zip', { zlib: { level: 6 } });
  const partes: Buffer[] = [];
  zip.on('data', (b: Buffer) => partes.push(b));
  const fim = new Promise<void>((ok, falha) => {
    zip.on('end', () => ok());
    zip.on('error', falha);
  });
  for (const a of arquivos) zip.append(a.conteudo, { name: a.nome });
  await zip.finalize();
  await fim;
  return Buffer.concat(partes);
}

/** Os XML num zip, cada um na codificação que o prólogo dele declara. */
export const zipDosXml = (arquivos: { nome: string; conteudo: string }[]) =>
  zipar(
    arquivos.map((a) => ({
      nome: a.nome,
      conteudo: xmlParaArquivo(a.conteudo),
    })),
  );
