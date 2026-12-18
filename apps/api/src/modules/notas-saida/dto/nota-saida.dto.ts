import { createZodDto } from 'nestjs-zod';
import {
  documentoRecebidoLoteSchema,
  notaSaidaQuerySchema,
} from '@plataforma/contracts';

export class NotaSaidaQueryDto extends createZodDto(notaSaidaQuerySchema) {}

/** Ids marcados na Central de Notas (emitidas pela empresa). */
export class NotaSaidaLoteDto extends createZodDto(
  documentoRecebidoLoteSchema,
) {}
