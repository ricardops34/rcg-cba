import { createZodDto } from 'nestjs-zod';
import {
  concorrenteCreateSchema,
  concorrenteQuerySchema,
  concorrenteRapidoSchema,
  concorrenteUpdateSchema,
} from '@plataforma/contracts';

export class ConcorrenteCreateDto extends createZodDto(
  concorrenteCreateSchema,
) {}
export class ConcorrenteUpdateDto extends createZodDto(
  concorrenteUpdateSchema,
) {}
export class ConcorrenteRapidoDto extends createZodDto(
  concorrenteRapidoSchema,
) {}
export class ConcorrenteQueryDto extends createZodDto(concorrenteQuerySchema) {}
