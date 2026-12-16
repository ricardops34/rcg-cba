import { createZodDto } from 'nestjs-zod';
import {
  integracaoAmarracaoErroSchema,
  integracaoPesoConfirmadoSchema,
  integracaoProdutoCreateSchema,
  integracaoProdutoLoteSchema,
  integracaoProdutoQuerySchema,
  integracaoProdutoUpdateSchema,
} from '@plataforma/contracts';

export class IntegracaoProdutoCreateDto extends createZodDto(
  integracaoProdutoCreateSchema,
) {}
export class IntegracaoProdutoUpdateDto extends createZodDto(
  integracaoProdutoUpdateSchema,
) {}
export class IntegracaoProdutoQueryDto extends createZodDto(
  integracaoProdutoQuerySchema,
) {}

export class IntegracaoPesoConfirmadoDto extends createZodDto(
  integracaoPesoConfirmadoSchema,
) {}
export class IntegracaoPesoErroDto extends createZodDto(
  integracaoAmarracaoErroSchema,
) {}
export class IntegracaoProdutoLoteDto extends createZodDto(
  integracaoProdutoLoteSchema,
) {}
