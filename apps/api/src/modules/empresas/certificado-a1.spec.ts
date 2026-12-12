import forge from 'node-forge';
import {
  CertificadoInvalidoError,
  diasParaVencer,
  lerCertificadoA1,
  raizCnpj,
} from './certificado-a1';

/** Gera um PFX de teste: chave RSA, certificado autoassinado e uma "AC" junto. */
function gerarPfx(opcoes: {
  cn: string;
  senha: string;
  cnpjOtherName?: string;
  semChave?: boolean;
  algoritmo?: '3des' | 'aes256';
}): Buffer {
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = '0a1b2c';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 100 * 86_400_000);
  cert.setSubject([{ name: 'commonName', value: opcoes.cn }]);
  cert.setIssuer([{ name: 'commonName', value: 'AC TESTE' }]);
  if (opcoes.cnpjOtherName) {
    // otherName ICP-Brasil: OID 2.16.76.1.3.3 + [0] { OCTET STRING cnpj }
    const outro = forge.asn1.create(
      forge.asn1.Class.CONTEXT_SPECIFIC,
      0,
      true,
      [
        forge.asn1.create(
          forge.asn1.Class.UNIVERSAL,
          forge.asn1.Type.OID,
          false,
          forge.asn1.oidToDer('2.16.76.1.3.3').getBytes(),
        ),
        forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
          forge.asn1.create(
            forge.asn1.Class.UNIVERSAL,
            forge.asn1.Type.OCTETSTRING,
            false,
            opcoes.cnpjOtherName,
          ),
        ]),
      ],
    );
    cert.setExtensions([
      {
        name: 'subjectAltName',
        value: forge.asn1
          .toDer(
            forge.asn1.create(
              forge.asn1.Class.UNIVERSAL,
              forge.asn1.Type.SEQUENCE,
              true,
              [outro],
            ),
          )
          .getBytes(),
      },
    ]);
  }
  cert.sign(par.privateKey, forge.md.sha256.create());

  // Uma "AC" com outra chave vem antes, para conferir a escolha pelo par.
  const parAc = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 });
  const ac = forge.pki.createCertificate();
  ac.publicKey = parAc.publicKey;
  ac.serialNumber = '01';
  ac.validity.notBefore = cert.validity.notBefore;
  ac.validity.notAfter = cert.validity.notAfter;
  ac.setSubject([{ name: 'commonName', value: 'AC TESTE' }]);
  ac.setIssuer([{ name: 'commonName', value: 'AC TESTE' }]);
  ac.sign(parAc.privateKey, forge.md.sha256.create());

  const p12 = forge.pkcs12.toPkcs12Asn1(
    opcoes.semChave ? null : par.privateKey,
    [ac, cert],
    opcoes.senha,
    { algorithm: opcoes.algoritmo ?? '3des' },
  );
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}

describe('lerCertificadoA1', () => {
  it('lê titular, CNPJ do CN, emissor e validade; escolhe o certificado do par', () => {
    const pfx = gerarPfx({
      cn: 'EMPRESA TESTE LTDA:03715067000109',
      senha: 's3nha',
    });
    const lido = lerCertificadoA1(pfx, 's3nha');
    expect(lido.titular).toBe('EMPRESA TESTE LTDA:03715067000109');
    expect(lido.cnpj).toBe('03715067000109');
    expect(lido.emissor).toBe('AC TESTE');
    expect(lido.numeroSerie).toBe('0a1b2c');
    expect(lido.validoAte.getTime()).toBeGreaterThan(Date.now());
    expect(lido.chavePrivada.n).toBeDefined();
  });

  it('prefere o CNPJ do otherName ICP-Brasil', () => {
    const pfx = gerarPfx({
      cn: 'EMPRESA SEM CNPJ NO CN',
      senha: 'x',
      cnpjOtherName: '03715067000290',
      algoritmo: 'aes256',
    });
    expect(lerCertificadoA1(pfx, 'x').cnpj).toBe('03715067000290');
  });

  it('recusa senha errada', () => {
    const pfx = gerarPfx({ cn: 'A:03715067000109', senha: 'certa' });
    expect(() => lerCertificadoA1(pfx, 'errada')).toThrow(
      CertificadoInvalidoError,
    );
  });

  it('recusa arquivo que não é PKCS#12', () => {
    expect(() =>
      lerCertificadoA1(Buffer.from('nao e certificado'), 'x'),
    ).toThrow(CertificadoInvalidoError);
  });

  it('recusa PFX sem chave privada', () => {
    const pfx = gerarPfx({
      cn: 'A:03715067000109',
      senha: 'x',
      semChave: true,
    });
    expect(() => lerCertificadoA1(pfx, 'x')).toThrow(/chave privada/);
  });
});

describe('auxiliares', () => {
  it('raizCnpj ignora máscara', () => {
    expect(raizCnpj('03.715.067/0001-09')).toBe('03715067');
  });

  it('diasParaVencer conta dias inteiros e fica negativo depois', () => {
    const agora = new Date('2026-12-11T12:00:00Z');
    expect(diasParaVencer(new Date('2026-12-21T12:00:00Z'), agora)).toBe(10);
    expect(diasParaVencer(new Date('2026-12-10T12:00:00Z'), agora)).toBe(-1);
  });
});
