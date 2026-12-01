import { SetMetadata } from '@nestjs/common';
import type { Acao } from '@plataforma/contracts';

export const PERMISSION_KEY = 'permission';

/**
 * Exige que o usuário (ou ApiClient) autenticado possua a permissão
 * `${rotinaCodigo}.${acao}` no perfil da empresa ativa. Alternativas extras
 * (ex.: uma rota alcançável por mais de uma tela, cada uma com sua própria
 * permissão) tornam a checagem um OR — basta ter uma delas.
 */
/**
 * Alternativa para as rotas de que a tela de orçamento depende (cliente, mix,
 * posição, produtos, condições, oportunidades, linha do tempo, lead): quem pode
 * montar orçamento usa todos os recursos da rotina, sem precisar da permissão
 * de cada cadastro (decisão do usuário, 01/12/2026). O acesso ao **dado**
 * continua sendo o da carteira/hierarquia — cada serviço aplica o escopo, e
 * fora dele o registro "não existe".
 */
export const MONTA_ORCAMENTO: [rotinaCodigo: string, acao: Acao][] = [
  ['orcamentos', 'cadastrar'],
  ['orcamentos', 'editar'],
];

export const RequirePermission = (
  rotinaCodigo: string,
  acao: Acao,
  ...alternativas: [rotinaCodigo: string, acao: Acao][]
) =>
  SetMetadata(PERMISSION_KEY, [
    `${rotinaCodigo}.${acao}`,
    ...alternativas.map(([r, a]) => `${r}.${a}`),
  ]);
