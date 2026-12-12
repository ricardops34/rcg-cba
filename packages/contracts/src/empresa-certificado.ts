import { z } from "zod";

/**
 * Certificado digital A1 da empresa (Central de Notas, fase 3a).
 *
 * Só o que pode ser mostrado: o arquivo e a senha ficam cifrados na API e
 * nunca voltam para a tela. Os dados abaixo são lidos do próprio certificado
 * quando ele é enviado.
 */
export const empresaCertificadoSchema = z.object({
  titular: z.string(),
  cnpj: z.string(),
  emissor: z.string(),
  numeroSerie: z.string(),
  validoDe: z.string(),
  validoAte: z.string(),
  /** Dias até vencer (negativo = vencido). */
  diasParaVencer: z.number().int(),
  enviadoPor: z.string().nullable(),
  enviadoEm: z.string(),
});
export type EmpresaCertificado = z.infer<typeof empresaCertificadoSchema>;

/** A partir de quantos dias para o vencimento a tela e o aviso alertam. */
export const CERTIFICADO_DIAS_ALERTA = 30;

export const EMPRESA_CERTIFICADO_EXAMPLE: EmpresaCertificado = {
  titular: "EMPRESA EXEMPLO LTDA:12345678000190",
  cnpj: "12345678000190",
  emissor: "AC EXEMPLO RFB G5",
  numeroSerie: "1a2b3c4d5e6f",
  validoDe: "2026-03-01T12:00:00.000Z",
  validoAte: "2027-03-01T12:00:00.000Z",
  diasParaVencer: 80,
  enviadoPor: "Maria Souza",
  enviadoEm: "2026-12-11T15:00:00.000Z",
};
