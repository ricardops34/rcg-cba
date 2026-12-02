import { z } from "zod";

/**
 * Notificação no celular (Web Push).
 *
 * O aparelho assina pelo navegador (`PushManager.subscribe`) e manda aqui o
 * que o serviço de push devolveu. O aviso só sai enquanto a sessão de onde a
 * assinatura veio estiver aberta — ver `push_assinaturas` na API.
 */
/**
 * Serviços de push dos navegadores (Chrome/Android, Firefox, Safari, Edge).
 * O servidor faz POST no endpoint a cada aviso: aceitar qualquer URL deixaria
 * qualquer usuário logado apontar a API para a rede interna (SEC-19).
 */
const HOSTS_DE_PUSH = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];

export function endpointDePushValido(endpoint: string): boolean {
  // https, sem usuário, sem porta: o host vai até a primeira barra.
  const m = /^https:\/\/([a-z0-9.-]+)(\/[^\s]*)?$/i.exec(endpoint.trim());
  if (!m) return false;
  const host = m[1].toLowerCase();
  return HOSTS_DE_PUSH.some((re) => re.test(host));
}

export const pushAssinaturaInputSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(1000)
    .refine(endpointDePushValido, "Serviço de notificação do navegador não reconhecido"),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
  /**
   * Religamento automático ao abrir o app logado: só reaponta para a sessão
   * atual a assinatura que já é deste usuário. Num celular compartilhado, o
   * aviso de uma pessoa não passa para a outra sem ela ligar no Perfil.
   */
  religar: z.boolean().optional(),
});
export type PushAssinaturaInput = z.infer<typeof pushAssinaturaInputSchema>;

export const pushCancelarInputSchema = z.object({
  endpoint: z.string().url().max(1000),
});
export type PushCancelarInput = z.infer<typeof pushCancelarInputSchema>;

/** Chave pública VAPID; `null` quando o servidor não tem o envio configurado. */
export const pushConfigSchema = z.object({
  chavePublica: z.string().nullable(),
});
export type PushConfig = z.infer<typeof pushConfigSchema>;
