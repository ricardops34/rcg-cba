import { createZodDto } from 'nestjs-zod';
import {
  leadAtualizarSchema,
  leadDistribuirSchema,
  leadMapaQuerySchema,
  leadQuerySchema,
} from '@plataforma/contracts';

export class LeadQueryDto extends createZodDto(leadQuerySchema) {}
export class LeadAtualizarDto extends createZodDto(leadAtualizarSchema) {}
export class LeadMapaQueryDto extends createZodDto(leadMapaQuerySchema) {}
export class LeadDistribuirDto extends createZodDto(leadDistribuirSchema) {}
