import { createZodDto } from 'nestjs-zod';
import {
  integracaoAmarracaoConfirmadaSchema,
  integracaoAmarracaoErroSchema,
  integracaoAmarracaoQuerySchema,
  integracaoProdutoClienteCreateSchema,
  integracaoProdutoClienteLoteSchema,
  integracaoProdutoFornecedorCreateSchema,
  integracaoProdutoFornecedorLoteSchema,
} from '@plataforma/contracts';

export class IntegracaoAmarracaoQueryDto extends createZodDto(
  integracaoAmarracaoQuerySchema,
) {}
export class IntegracaoProdutoFornecedorCreateDto extends createZodDto(
  integracaoProdutoFornecedorCreateSchema,
) {}
export class IntegracaoProdutoFornecedorLoteDto extends createZodDto(
  integracaoProdutoFornecedorLoteSchema,
) {}
export class IntegracaoProdutoClienteCreateDto extends createZodDto(
  integracaoProdutoClienteCreateSchema,
) {}
export class IntegracaoProdutoClienteLoteDto extends createZodDto(
  integracaoProdutoClienteLoteSchema,
) {}
export class IntegracaoAmarracaoConfirmadaDto extends createZodDto(
  integracaoAmarracaoConfirmadaSchema,
) {}
export class IntegracaoAmarracaoErroDto extends createZodDto(
  integracaoAmarracaoErroSchema,
) {}
