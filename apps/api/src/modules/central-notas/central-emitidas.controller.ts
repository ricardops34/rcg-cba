import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import {
  centralEmitidasQuerySchema,
  documentoRecebidoLoteSchema,
} from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { CentralEmitidasService } from './central-emitidas.service';
import { zipDosXml } from './zip-xml';

class CentralEmitidasQueryDto extends createZodDto(
  centralEmitidasQuerySchema,
) {}
class EmitidasLoteDto extends createZodDto(documentoRecebidoLoteSchema) {}

/**
 * NF-e emitidas pela empresa na Central de Notas: saída e entrada de
 * formulário próprio. Registrado antes do CentralNotasController no módulo,
 * para `emitidas` não cair na rota `central-notas/:id`.
 */
@ApiTags('central-notas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('central-notas/emitidas')
export class CentralEmitidasController {
  constructor(private readonly service: CentralEmitidasService) {}

  @ApiOperation({
    summary: 'NF-e emitidas pela empresa',
    description:
      'Saída e entrada de formulário próprio (devolução de venda etc.) com o XML na ' +
      'plataforma, numa lista só. Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get()
  listar(
    @Query() query: CentralEmitidasQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, user, query);
  }

  @ApiOperation({ summary: 'XML das emitidas marcadas, num zip' })
  @RequirePermission('central-notas', 'visualizar')
  @Post('lote/xml')
  async xmlLote(
    @Body() dto: EmitidasLoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const arquivos = await this.service.xmls(
      user.empresaAtivaId,
      user,
      dto.ids,
    );
    if (!arquivos.length) {
      throw new BadRequestException('Nenhuma das notas marcadas tem XML.');
    }
    const buffer = await zipDosXml(arquivos);
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="xml-${arquivos.length}-notas.zip"`,
      'Content-Length': String(buffer.length),
    });
    return new StreamableFile(buffer);
  }

  @ApiOperation({ summary: 'DANFEs das emitidas marcadas, num PDF só' })
  @RequirePermission('central-notas', 'visualizar')
  @Post('lote/danfe')
  async danfeLote(
    @Body() dto: EmitidasLoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { quantidade, conteudo } = await this.service.danfes(
      user.empresaAtivaId,
      user,
      dto.ids,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="danfes-${quantidade}.pdf"`,
      'Content-Length': String(conteudo.length),
    });
    return new StreamableFile(conteudo);
  }
}
