import { createZodDto } from 'nestjs-zod';
import {
  integracaoCadastroFiscalQuerySchema,
  integracaoCentroCustoCreateSchema,
  integracaoCentroCustoLoteSchema,
  integracaoNaturezaCreateSchema,
  integracaoNaturezaLoteSchema,
  integracaoTesCreateSchema,
  integracaoTesLoteSchema,
  integracaoTransportadoraCreateSchema,
  integracaoTransportadoraLoteSchema,
} from '@plataforma/contracts';

export class IntegracaoCadastroFiscalQueryDto extends createZodDto(
  integracaoCadastroFiscalQuerySchema,
) {}
export class IntegracaoTransportadoraCreateDto extends createZodDto(
  integracaoTransportadoraCreateSchema,
) {}
export class IntegracaoTransportadoraLoteDto extends createZodDto(
  integracaoTransportadoraLoteSchema,
) {}
export class IntegracaoTesCreateDto extends createZodDto(
  integracaoTesCreateSchema,
) {}
export class IntegracaoTesLoteDto extends createZodDto(
  integracaoTesLoteSchema,
) {}
export class IntegracaoNaturezaCreateDto extends createZodDto(
  integracaoNaturezaCreateSchema,
) {}
export class IntegracaoNaturezaLoteDto extends createZodDto(
  integracaoNaturezaLoteSchema,
) {}
export class IntegracaoCentroCustoCreateDto extends createZodDto(
  integracaoCentroCustoCreateSchema,
) {}
export class IntegracaoCentroCustoLoteDto extends createZodDto(
  integracaoCentroCustoLoteSchema,
) {}
