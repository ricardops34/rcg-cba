import { zodResolver } from "@hookform/resolvers/zod";
import type { FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";

/**
 * `zodResolver` com a tipagem que os formulários usam: `useForm<XCreate>`,
 * o tipo já validado (saída do schema).
 *
 * Desde o @hookform/resolvers 5 (zod 4), o resolver separa o tipo de entrada
 * (campos com `.default()` opcionais, `coerce` como `unknown`) do de saída, e
 * `useForm<XCreate>` deixa de aceitar o resolver. O comportamento em execução
 * é o mesmo; só a tipagem volta a ser a de antes.
 */
export function resolverZod<T extends FieldValues>(
  schema: z.ZodType<T, unknown>,
): Resolver<T> {
  return zodResolver(schema as never) as unknown as Resolver<T>;
}
