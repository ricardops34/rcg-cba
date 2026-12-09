import { createZodDto } from 'nestjs-zod';
import {
  atividadeCreateSchema,
  atividadeQuerySchema,
  atividadeUpdateSchema,
  historicoAtendimentoCreateSchema,
} from '@plataforma/contracts';

export class AtividadeCreateDto extends createZodDto(atividadeCreateSchema) {}
export class AtividadeUpdateDto extends createZodDto(atividadeUpdateSchema) {}
export class HistoricoAtendimentoCreateDto extends createZodDto(
  historicoAtendimentoCreateSchema,
) {}
export class AtividadeQueryDto extends createZodDto(atividadeQuerySchema) {}
