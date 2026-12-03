import { createZodDto } from 'nestjs-zod';
import {
  resumoEmailConfigSchema,
  resumoEmailPreviaQuerySchema,
  resumoEmailTesteSchema,
} from '@plataforma/contracts';

export class ResumoEmailConfigDto extends createZodDto(
  resumoEmailConfigSchema,
) {}
export class ResumoEmailPreviaQueryDto extends createZodDto(
  resumoEmailPreviaQuerySchema,
) {}
export class ResumoEmailTesteDto extends createZodDto(resumoEmailTesteSchema) {}
