import forge from 'node-forge';

/**
 * Leitura do certificado digital A1 (.pfx / .p12) da empresa — Central de
 * Notas, fase 3a.
 *
 * node-forge e não o `crypto` do Node: o Node não abre PKCS#12 para extrair o
 * certificado, e o OpenSSL 3 recusa os PFX antigos (RC2/3DES) que muitas
 * certificadoras ainda entregam. A fase 3b assina os eventos de manifestação
 * com a chave privada que sai daqui.
 */

export class CertificadoInvalidoError extends Error {}

export interface CertificadoLido {
  titular: string;
  /** Só dígitos; vazio se o certificado não trouxer CNPJ. */
  cnpj: string;
  emissor: string;
  numeroSerie: string;
  validoDe: Date;
  validoAte: Date;
  certificado: forge.pki.Certificate;
  /** As demais do arquivo (AC intermediária, raiz): vão junto no TLS. */
  cadeia: forge.pki.Certificate[];
  chavePrivada: forge.pki.rsa.PrivateKey;
}

/** OID ICP-Brasil do CNPJ da pessoa jurídica no subjectAltName (otherName). */
const OID_CNPJ = '2.16.76.1.3.3';

const soDigitos = (v: string) => v.replace(/\D/g, '');

/** Raiz (8 primeiros dígitos) do CNPJ — o certificado da matriz serve às filiais. */
export const raizCnpj = (cnpj: string) => soDigitos(cnpj).slice(0, 8);

function atributo(
  nome: forge.pki.Certificate['subject'],
  campo: string,
): string {
  const a = nome.getField(campo) as { value?: unknown } | null;
  return typeof a?.value === 'string' ? a.value : '';
}

/**
 * CNPJ do e-CNPJ: primeiro pelo otherName 2.16.76.1.3.3 (o lugar oficial),
 * depois pelo CN no formato `RAZAO SOCIAL:CNPJ` que as AC da ICP-Brasil usam.
 */
function cnpjDoCertificado(cert: forge.pki.Certificate): string {
  const ext: { altNames?: { type: number; value: unknown }[] } | undefined =
    cert.getExtension('subjectAltName');
  for (const nome of ext?.altNames ?? []) {
    if (nome.type !== 0 || !Array.isArray(nome.value)) continue;
    const [oid, valor] = nome.value as forge.asn1.Asn1[];
    if (!oid || typeof oid.value !== 'string') continue;
    if (forge.asn1.derToOid(oid.value) !== OID_CNPJ) continue;
    const digitos = soDigitos(textoAsn1(valor));
    if (digitos.length >= 14) return digitos.slice(-14);
  }
  const cn = atributo(cert.subject, 'CN');
  const doCn = /:(\d{14})\s*$/.exec(cn);
  return doCn ? doCn[1] : '';
}

/** Desce pelos contêineres ([0] explícito, OCTET STRING...) até o texto. */
function textoAsn1(no: forge.asn1.Asn1 | undefined): string {
  if (!no) return '';
  if (typeof no.value === 'string') return no.value;
  return no.value.map((f) => textoAsn1(f)).join('');
}

function bags(p12: forge.pkcs12.Pkcs12Pfx, tipo: string) {
  return p12.getBags({ bagType: tipo })[tipo] ?? [];
}

/**
 * Abre o PFX com a senha. Recusa (CertificadoInvalidoError, mensagem para o
 * usuário) senha errada, arquivo que não é PKCS#12, falta de chave privada e
 * chave que não seja RSA.
 */
export function lerCertificadoA1(
  arquivo: Buffer,
  senha: string,
): CertificadoLido {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(
      forge.util.createBuffer(arquivo.toString('binary')),
    );
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha);
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/mac|password|invalid/i.test(msg) && !/asn\.?1|der/i.test(msg)) {
      throw new CertificadoInvalidoError('Senha do certificado incorreta.');
    }
    throw new CertificadoInvalidoError(
      'O arquivo não é um certificado A1 válido (.pfx ou .p12) ou a senha está incorreta.',
    );
  }

  const chaves = [
    ...bags(p12, forge.pki.oids.pkcs8ShroudedKeyBag),
    ...bags(p12, forge.pki.oids.keyBag),
  ]
    .map((b) => b.key)
    .filter((k): k is forge.pki.rsa.PrivateKey => !!k);
  if (!chaves.length) {
    throw new CertificadoInvalidoError(
      'O arquivo não traz a chave privada — exporte o certificado A1 com a chave.',
    );
  }
  const chave = chaves[0];
  if (!chave.n) {
    throw new CertificadoInvalidoError(
      'Só certificados com chave RSA são aceitos (padrão ICP-Brasil).',
    );
  }

  // O PFX costuma trazer a cadeia (AC raiz, intermediária): o da empresa é o
  // que tem a chave pública do par da chave privada.
  const certificados = bags(p12, forge.pki.oids.certBag)
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => !!c);
  const cert = certificados.find((c) => {
    const pub = c.publicKey as forge.pki.rsa.PublicKey;
    return pub.n?.equals(chave.n);
  });
  if (!cert) {
    throw new CertificadoInvalidoError(
      'O certificado da chave privada não está no arquivo.',
    );
  }

  return {
    titular: atributo(cert.subject, 'CN') || atributo(cert.subject, 'O'),
    cnpj: cnpjDoCertificado(cert),
    emissor: atributo(cert.issuer, 'CN') || atributo(cert.issuer, 'O'),
    numeroSerie: cert.serialNumber,
    validoDe: cert.validity.notBefore,
    validoAte: cert.validity.notAfter,
    certificado: cert,
    cadeia: certificados.filter((c) => c !== cert),
    chavePrivada: chave,
  };
}

/** Dias inteiros até vencer (negativo = vencido). */
export function diasParaVencer(validoAte: Date, agora = new Date()): number {
  return Math.floor((validoAte.getTime() - agora.getTime()) / 86_400_000);
}
