# Criptografia: o que fazer depois do anúncio de dezembro/2026

Pedido de 09/12/2026, depois das notícias sobre fraquezas na criptografia encontradas
com IA.

## O que foi anunciado

- 02/12: as agências do governo dos EUA (ONCD, NSA e CISA) disseram que empresas de IA
  informaram descobertas que afetam parte da criptografia em uso.
- 05/12: OpenAI e Anthropic confirmaram. As fraquezas estão na **matemática da
  criptografia de chave pública**, e os detalhes não foram publicados. Os padrões
  pós-quânticos do NIST não foram afetados.
- O que já se sabe:
  - O Chrome, o Edge e o Windows vão deixar de confiar em chaves P-256 de autoridade
    certificadora. No Chrome isso vale a partir de 15/03/2027.
  - Uma fonte diz que a P-256 foi quebrada, e isso ainda não foi confirmado.
- Ninguém fala em risco imediato.

## Onde o sistema está

**Criptografia própria (fora da classe afetada):** é toda simétrica ou de hash.

| Uso | Algoritmo | Onde |
|---|---|---|
| Segredos guardados (SMTP_SENHA, SMS_TOKEN) | AES-256-GCM | `common/cripto/segredo-cifrado.ts` |
| Token de login | JWT HS256 (HMAC) | `auth/strategies/jwt.strategy.ts` |
| Links assinados, webhook de SMS | HMAC-SHA256 | `common/uploads/link-assinado.ts`, `sms/` |
| Senhas | bcrypt | `auth`, `politica-senha`, `portal-cliente` |
| Tokens (recuperação, refresh, orçamento, chave de integração) | aleatório + SHA-256 | vários |

**Dependência de chave pública:**

- HTTPS do sistema: Traefik com Let's Encrypt (`letsencryptresolver`), configurado na
  VPS e não no repositório.
- Chamadas que o sistema faz a ERP, Google, EvoGo e SMTP/IMAP. Cada fornecedor cuida
  da sua parte.
- SSH da VPS.

## Ações propostas (aguardam decisão do usuário)

1. **Traefik:** atualizar para a versão mais recente, que negocia a troca de chaves
   híbrida pós-quântica (X25519MLKEM768) com navegadores atuais. Conferir o tipo de
   chave do certificado: se for EC256 (P-256), trocar para RSA.
   - Fazer na VPS, na janela do usuário.
2. **JWT:** fixar `algorithms: ['HS256']` na estratégia (higiene, mudança pequena).
3. **SSH da VPS:** listar as chaves autorizadas e trocar as ECDSA P-256 por Ed25519.
4. **Acompanhar:** quando os detalhes saírem, rever esta lista, inclusive o
   certificado digital A1 do ERP, que fica fora da plataforma.

## Situação

- 09/12/2026: o usuário decidiu deixar no planejamento. Nada foi executado. Retomar
  quando ele pedir ou quando os detalhes técnicos forem publicados.
