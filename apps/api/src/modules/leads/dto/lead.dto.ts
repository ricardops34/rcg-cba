import { createZodDto } from 'nestjs-zod';
import {
  leadAnotacaoSchema,
  leadContatoRegistrarSchema,
  leadProximoPassoDefinirSchema,
  leadAtualizarSchema,
  leadDistribuirSchema,
  leadMapaQuerySchema,
  leadQuerySchema,
} from '@plataforma/contracts';

export class LeadQueryDto extends createZodDto(leadQuerySchema) {}
export class LeadAtualizarDto extends createZodDto(leadAtualizarSchema) {}
export class LeadMapaQueryDto extends createZodDto(leadMapaQuerySchema) {}
export class LeadDistribuirDto extends createZodDto(leadDistribuirSchema) {}
export class LeadContatoRegistrarDto extends createZodDto(
  leadContatoRegistrarSchema,
) {}
export class LeadProximoPassoDefinirDto extends createZodDto(
  leadProximoPassoDefinirSchema,
) {}
export class LeadAnotacaoDto extends createZodDto(leadAnotacaoSchema) {}
