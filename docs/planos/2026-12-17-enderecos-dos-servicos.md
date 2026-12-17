# Cadastro dos endereços dos serviços externos

Pedido do usuário em 2026-12-17: tirar do código os endereços dos serviços
fiscais e de transporte, com atualização manual e automática, para não precisar
de imagem nova quando um deles mudar. **Situação: implementado em 17/12/2026.**

Tela: **Plataforma > Endereços dos serviços** (só administrador da plataforma;
vale para todas as empresas). São 16 endereços: distribuição e eventos da NF-e,
distribuição do CT-e, NFS-e (produção e homologação), SSW e FL.

- **Manual**: editar grava o endereço, que deixa de ser trocado sozinho até
  voltar ao padrão.
- **Automática** (ligada; dá para desligar): uma vez por dia a plataforma lê a
  página oficial de cada serviço. Endereço diferente só é trocado se for do mesmo
  domínio oficial, se responder e se não foi gravado à mão. Senão, a tela mostra
  que mudou e qual é o novo.
- **Trava**: só aceita `https://` e o domínio oficial de cada serviço, também na
  edição manual. Por ali passam o certificado da empresa e as senhas.
- Se a página oficial sair do ar, vale o endereço gravado. Sem nada gravado, vale
  o padrão do código (`packages/contracts/src/servicos-externos.ts`).

Fica num parâmetro da empresa da plataforma (`SERVICOS_ENDERECOS`), sem tabela nova.

**NFCom ficou fora**: a plataforma não coleta NFCom, e a lista oficial de serviços
não mostra um de distribuição ao destinatário, como existe para NF-e e CT-e. Não
há endereço para cadastrar. Se o serviço for criado, entra uma linha no catálogo
junto com a coleta.

**Conferido em 17/12/2026**: os 16 endereços padrão são iguais aos das páginas
oficiais, e todos respondem. Os da NFS-e encerram a conexão de quem não apresenta
certificado, e a conferência conta isso como resposta.
