import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import {
  documentoRecebidoIgnorarSchema,
  documentoRecebidoQuerySchema,
  SEFAZ_COLETA_SITUACAO_EXAMPLE,
} from '@plataforma/contracts';
import { CentralNotasService } from './central-notas.service';
import { SefazColetaService } from './sefaz/sefaz-coleta.service';
import { DOCUMENTO_XML_MAX_BYTES } from './documento-xml';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

class DocumentoRecebidoQueryDto extends createZodDto(
  documentoRecebidoQuerySchema,
) {}
class DocumentoRecebidoIgnorarDto extends createZodDto(
  documentoRecebidoIgnorarSchema,
) {}

/** Até 50 XML por envio, 5 MB cada; em memória (o arquivo vai para o banco). */
const uploadXml = {
  limits: { fileSize: DOCUMENTO_XML_MAX_BYTES, files: 50 },
  fileFilter: (
    _req: Request,
    file: Express.Multer.File,
    cb: (error: Error | null, acceptFile: boolean) => void,
  ) => {
    if (!/\.xml$/i.test(file.originalname)) {
      return cb(
        new BadRequestException(`${file.originalname}: só arquivos .xml.`),
        false,
      );
    }
    cb(null, true);
  },
};

/**
 * Central de Notas (docs/planos/2026-12-10-central-de-notas.md): documentos
 * fiscais recebidos — NF-e e CT-e. Fase 2: upload, lista, detalhe e XML.
 */
@ApiTags('central-notas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('central-notas')
export class CentralNotasController {
  constructor(
    private readonly service: CentralNotasService,
    private readonly coleta: SefazColetaService,
  ) {}

  @ApiOperation({
    summary: 'Listar documentos recebidos',
    description: 'Requer central-notas.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('central-notas', 'visualizar')
  @Get()
  listar(
    @Query() query: DocumentoRecebidoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Contadores por grupo do acompanhamento',
    description:
      'Quantidade e valor de não lançados, lançados, cancelados e ignorados. Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get('resumo')
  resumo(
    @Query() query: DocumentoRecebidoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resumo(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Situação da coleta na SEFAZ',
    description:
      'Ambiente (parâmetro SEFAZ_DFE_AMBIENTE), certificado em uso, última e próxima consulta da ' +
      'NF-e e do CT-e e a fila da Ciência da Operação. Requer central-notas.visualizar.',
  })
  @ApiResponse({
    status: 200,
    schema: { example: SEFAZ_COLETA_SITUACAO_EXAMPLE },
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get('sefaz')
  situacaoSefaz(@CurrentUser() user: AuthenticatedUser) {
    return this.coleta.situacao(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Enviar XML (NF-e/CT-e)',
    description:
      'Até 50 arquivos .xml. Cada um volta com a situação (incluído, completado, já existia, recusado) ' +
      'e o motivo. Requer central-notas.cadastrar.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @RequirePermission('central-notas', 'cadastrar')
  @Post('upload')
  @UseInterceptors(FilesInterceptor('files', 50, uploadXml))
  enviar(
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!files?.length) throw new BadRequestException('Nenhum arquivo enviado');
    return this.service.receberArquivos(user.empresaAtivaId, user.id, files);
  }

  @ApiOperation({
    summary: 'Detalhar documento, com itens e amarração',
    description: 'Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get(':id')
  detalhar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalhar(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Baixar o XML do documento',
    description: 'Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get(':id/xml')
  async xml(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { nome, conteudo } = await this.service.xml(user.empresaAtivaId, id);
    const buffer = Buffer.from(conteudo, 'utf8');
    res.set({
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nome}"`,
      'Content-Length': String(buffer.length),
    });
    return new StreamableFile(buffer);
  }

  @ApiOperation({
    summary: 'Reenviar a Ciência da Operação que deu erro',
    description:
      'Devolve o documento à fila; a próxima passagem da coleta envia. Requer central-notas.editar.',
  })
  @RequirePermission('central-notas', 'editar')
  @Patch(':id/manifestar')
  reenviarCiencia(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.reenviarCiencia(user.empresaAtivaId, user.id, id);
  }

  @ApiOperation({
    summary: 'Ignorar documento (não entra), com motivo',
    description: 'Sai da lista de não lançados. Requer central-notas.editar.',
  })
  @RequirePermission('central-notas', 'editar')
  @Patch(':id/ignorar')
  ignorar(
    @Param('id') id: string,
    @Body() dto: DocumentoRecebidoIgnorarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.ignorar(user.empresaAtivaId, user.id, id, dto.motivo);
  }

  @ApiOperation({
    summary: 'Desfazer o ignorar',
    description: 'Requer central-notas.editar.',
  })
  @RequirePermission('central-notas', 'editar')
  @Patch(':id/reativar')
  reativar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.reativar(user.empresaAtivaId, user.id, id);
  }
}
