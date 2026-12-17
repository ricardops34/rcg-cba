import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  CHAVES_SERVICOS_EXTERNOS,
  servicoExternoUpdateSchema,
  servicosExternosConfigSchema,
  type ChaveServicoExterno,
} from '@plataforma/contracts';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../decorators/current-user.decorator';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { PlatformAdminGuard } from '../guards/platform-admin.guard';
import { ServicosExternosService } from './servicos-externos.service';

class ServicoExternoUpdateDto extends createZodDto(
  servicoExternoUpdateSchema,
) {}
class ServicosExternosConfigDto extends createZodDto(
  servicosExternosConfigSchema,
) {}
const CHAVES = Object.fromEntries(CHAVES_SERVICOS_EXTERNOS.map((c) => [c, c]));

/**
 * Só a administração da plataforma: o endereço vale para todas as empresas, e é
 * para ele que vai o certificado delas.
 */
@ApiTags('plataforma')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
@Controller('plataforma/servicos-externos')
export class ServicosExternosController {
  constructor(private readonly service: ServicosExternosService) {}

  @ApiOperation({
    summary: 'Endereços dos serviços fiscais e das transportadoras',
  })
  @Get()
  listar() {
    return this.service.listar();
  }

  @ApiOperation({ summary: 'Ligar ou desligar a atualização automática' })
  @Patch('config')
  configurar(@Body() dto: ServicosExternosConfigDto) {
    return this.service.configurar(dto.automatico);
  }

  @ApiOperation({
    summary: 'Conferir agora com as páginas oficiais',
    description:
      'Com a atualização automática ligada, troca o que mudou; senão, só mostra.',
  })
  @Post('conferir')
  @HttpCode(200)
  conferir() {
    return this.service.conferirAgora();
  }

  @ApiOperation({
    summary: 'Alterar um endereço',
    description:
      'Só https e no domínio oficial do serviço. `url` nula volta ao padrão.',
  })
  @Patch(':chave')
  alterar(
    @Param('chave', new ParseEnumPipe(CHAVES)) chave: ChaveServicoExterno,
    @Body() dto: ServicoExternoUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.alterar(chave, dto.url, user.nome);
  }
}
