import { ConflictException } from '@nestjs/common';
import type { IntegracaoNfeXml } from '@plataforma/contracts';
import {
  extrairNfe,
  NFE_XML_MAX_BYTES,
  NfeXmlInvalidoError,
} from '../../notas-saida/nfe-xml';

/**
 * Lê o XML autorizado que o ERP manda (nota de saída ou entrada de formulário
 * próprio) **antes** de tocar o banco: XML que não é NF-e, ou sem chave de 44
 * dígitos, é recusado na hora (409), em vez de aparecer só na hora do DANFE.
 */
export function lerXmlNfeIntegracao(input: IntegracaoNfeXml) {
  const conteudo =
    input.xml ?? Buffer.from(input.xmlBase64 ?? '', 'base64').toString('utf8');
  const tamanho = Buffer.byteLength(conteudo, 'utf8');
  if (tamanho > NFE_XML_MAX_BYTES) {
    throw new ConflictException(
      `XML acima do limite de ${Math.round(NFE_XML_MAX_BYTES / 1024 / 1024)} MB`,
    );
  }

  let dados: ReturnType<typeof extrairNfe>;
  try {
    dados = extrairNfe(conteudo);
  } catch (erro) {
    throw new ConflictException(
      erro instanceof NfeXmlInvalidoError
        ? erro.message
        : 'Não foi possível ler o XML enviado',
    );
  }

  const situacao = dados.cancelada
    ? 'cancelada'
    : dados.protocolo
      ? 'autorizada'
      : 'sem_protocolo';
  return { conteudo, tamanho, dados, situacao };
}

/** Chave do XML × chave que a nota já tem: divergência é XML de outra nota. */
export function conferirChaveDoXml(
  chaveIntegracao: string,
  chaveDaNota: string | null,
  chaveDoXml: string,
): string {
  const atual = (chaveDaNota ?? '').replace(/\D/g, '');
  if (atual && atual !== chaveDoXml) {
    throw new ConflictException(
      `A chave do XML (${chaveDoXml}) não confere com a da nota ${chaveIntegracao} (${atual})`,
    );
  }
  return atual;
}
