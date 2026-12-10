import { createZodDto } from 'nestjs-zod';
import {
  clienteComplementoSchema,
  clienteCreateSchema,
  clientesReceitaLoteBodySchema,
  clienteContatoCreateSchema,
  clienteQuerySchema,
  clienteUpdateSchema,
  cnaesEscopoQuerySchema,
  municipiosEscopoQuerySchema,
  posicaoClienteListQuerySchema,
  posicaoClienteMapaQuerySchema,
  ufsEscopoQuerySchema,
  vendedoresEscopoQuerySchema,
} from '@plataforma/contracts';

export class ClienteCreateDto extends createZodDto(clienteCreateSchema) {}
export class ClienteUpdateDto extends createZodDto(clienteUpdateSchema) {}
export class ClienteComplementoDto extends createZodDto(
  clienteComplementoSchema,
) {}
export class ClienteQueryDto extends createZodDto(clienteQuerySchema) {}
export class PosicaoClienteListQueryDto extends createZodDto(
  posicaoClienteListQuerySchema,
) {}
export class PosicaoClienteMapaQueryDto extends createZodDto(
  posicaoClienteMapaQuerySchema,
) {}
export class VendedoresEscopoQueryDto extends createZodDto(
  vendedoresEscopoQuerySchema,
) {}
export class MunicipiosEscopoQueryDto extends createZodDto(
  municipiosEscopoQuerySchema,
) {}
export class UfsEscopoQueryDto extends createZodDto(ufsEscopoQuerySchema) {}
export class CnaesEscopoQueryDto extends createZodDto(cnaesEscopoQuerySchema) {}
export class ClienteContatoCreateDto extends createZodDto(
  clienteContatoCreateSchema,
) {}

export class ClientesReceitaLoteBodyDto extends createZodDto(
  clientesReceitaLoteBodySchema,
) {}
