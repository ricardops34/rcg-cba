import { createZodDto } from 'nestjs-zod';
import { empresaCreateSchema, empresaHorariosSchema, empresaQuerySchema, empresaUpdateSchema } from '@plataforma/contracts';

export class EmpresaCreateDto extends createZodDto(empresaCreateSchema) {}
export class EmpresaUpdateDto extends createZodDto(empresaUpdateSchema) {}
export class EmpresaHorariosDto extends createZodDto(empresaHorariosSchema) {}
export class EmpresaQueryDto extends createZodDto(empresaQuerySchema) {}
