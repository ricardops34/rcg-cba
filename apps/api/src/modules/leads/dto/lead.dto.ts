import { createZodDto } from 'nestjs-zod';
import {
  leadRelatorioQuerySchema,
  leadCadenciaAplicarSchema,
  leadCadenciaLoteSchema,
  leadCadenciaSalvarSchema,
  leadCriarSchema,
  leadEtiquetaSalvarSchema,
  leadEtiquetasDefinirSchema,
  leadMesclarSchema,
  leadPessoaSalvarSchema,
  leadVisaoSalvarSchema,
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
export class LeadCriarDto extends createZodDto(leadCriarSchema) {}
export class LeadEtiquetaSalvarDto extends createZodDto(
  leadEtiquetaSalvarSchema,
) {}
export class LeadEtiquetasDefinirDto extends createZodDto(
  leadEtiquetasDefinirSchema,
) {}
export class LeadPessoaSalvarDto extends createZodDto(leadPessoaSalvarSchema) {}
export class LeadVisaoSalvarDto extends createZodDto(leadVisaoSalvarSchema) {}
export class LeadMesclarDto extends createZodDto(leadMesclarSchema) {}
export class LeadCadenciaSalvarDto extends createZodDto(
  leadCadenciaSalvarSchema,
) {}
export class LeadCadenciaAplicarDto extends createZodDto(
  leadCadenciaAplicarSchema,
) {}
export class LeadCadenciaLoteDto extends createZodDto(leadCadenciaLoteSchema) {}
export class LeadRelatorioQueryDto extends createZodDto(
  leadRelatorioQuerySchema,
) {}
