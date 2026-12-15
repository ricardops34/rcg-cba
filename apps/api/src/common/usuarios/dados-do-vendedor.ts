import { normalizarWhatsapp } from './whatsapp-do-usuario';

/** O telefone do vendedor é o WhatsApp da conta vinculada. */
export const DADOS_VENDEDOR_SELECT = {
  codigoErp: true,
  nomeReduzido: true,
  telefone: true,
} as const;

export type DadosVendedor = {
  codigoErp: string | null;
  nomeReduzido: string | null;
  telefone: string | null;
};

/** Dados da conta são únicos no grupo: não escolhe arbitrariamente uma empresa. */
export function dadosDoVendedor(vendedores: DadosVendedor[]) {
  const texto = (campo: 'codigoErp' | 'nomeReduzido' | 'telefone') => {
    const valores = [
      ...new Set(
        vendedores.map((v) => campo === 'telefone' ? normalizarWhatsapp(v.telefone) : v[campo]?.trim()).filter((v): v is string => !!v),
      ),
    ];
    return valores.length === 1 ? valores[0] : null;
  };
  return {
    codigoErp: texto('codigoErp'),
    nomeReduzido: texto('nomeReduzido'),
    telefone: normalizarWhatsapp(texto('telefone')),
    celular: normalizarWhatsapp(texto('telefone')),
  };
}
