import { createZodDto } from 'nestjs-zod';
import {
  resumoEmailConfigSchema,
  resumoEmailExcluirSchema,
  resumoEmailHistoricoQuerySchema,
  resumoEmailPreviaQuerySchema,
  resumoEmailTesteSchema,
} from '@plataforma/contracts';

export class ResumoEmailConfigDto extends createZodDto(
  resumoEmailConfigSchema,
) {}
export class ResumoEmailPreviaQueryDto extends createZodDto(
  resumoEmailPreviaQuerySchema,
) {}
export class ResumoEmailHistoricoQueryDto extends createZodDto(
  resumoEmailHistoricoQuerySchema,
) {}
export class ResumoEmailExcluirDto extends createZodDto(
  resumoEmailExcluirSchema,
) {}
export class ResumoEmailTesteDto extends createZodDto(resumoEmailTesteSchema) {}
