import archiver from 'archiver';
import { xmlParaArquivo } from './documento-erp';

/**
 * Junta os XML num zip em memória (algumas centenas de até 5 MB, comprimidos),
 * cada um na codificação que o prólogo dele declara.
 */
export async function zipDosXml(
  arquivos: { nome: string; conteudo: string }[],
): Promise<Buffer> {
  const zip = archiver('zip', { zlib: { level: 6 } });
  const partes: Buffer[] = [];
  zip.on('data', (b: Buffer) => partes.push(b));
  const fim = new Promise<void>((ok, falha) => {
    zip.on('end', () => ok());
    zip.on('error', falha);
  });
  for (const a of arquivos)
    zip.append(xmlParaArquivo(a.conteudo), { name: a.nome });
  await zip.finalize();
  await fim;
  return Buffer.concat(partes);
}
