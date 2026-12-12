import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import {
  EMPRESA_CERTIFICADO_EXAMPLE,
  EMPRESA_EXAMPLE,
} from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import {
  CERTIFICADO_TAMANHO_MAXIMO,
  EmpresaCertificadoService,
} from './empresa-certificado.service';

/** Em memória: o arquivo vai cifrado para o banco, nunca para o disco. */
const uploadCertificado = {
  storage: memoryStorage(),
  limits: { fileSize: CERTIFICADO_TAMANHO_MAXIMO, files: 1 },
  fileFilter: (
    _req: Request,
    file: Express.Multer.File,
    cb: (error: Error | null, acceptFile: boolean) => void,
  ) => {
    if (!/\.(pfx|p12)$/i.test(file.originalname)) {
      return cb(
        new BadRequestException(
          'Envie o certificado A1 em arquivo .pfx ou .p12.',
        ),
        false,
      );
    }
    cb(null, true);
  },
};

/**
 * Certificado digital A1 da empresa (Central de Notas, fase 3a). O arquivo e
 * a senha nunca voltam: as rotas só devolvem titular, CNPJ, emissor e
 * validade.
 */
@ApiTags('empresas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('empresas')
export class EmpresaCertificadoController {
  constructor(private readonly service: EmpresaCertificadoService) {}

  @ApiOperation({
    summary: 'Certificado digital A1 da empresa',
    description:
      'Dados do certificado em uso (sem o arquivo e a senha), ou null. Requer empresas.visualizar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_EXAMPLE.id })
  @ApiResponse({
    status: 200,
    schema: { example: EMPRESA_CERTIFICADO_EXAMPLE },
  })
  @RequirePermission('empresas', 'visualizar')
  @Get(':id/certificado')
  consultar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.consultar(id, user);
  }

  @ApiOperation({
    summary: 'Enviar o certificado digital A1',
    description:
      'Recebe o .pfx/.p12 e a senha; confere senha, chave privada, validade e a raiz do CNPJ, ' +
      'e grava cifrado. Substitui o anterior. Requer empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_EXAMPLE.id })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'senha'],
      properties: {
        file: { type: 'string', format: 'binary' },
        senha: { type: 'string' },
      },
    },
  })
  @ApiResponse({
    status: 201,
    schema: { example: EMPRESA_CERTIFICADO_EXAMPLE },
  })
  @RequirePermission('empresas', 'editar')
  @Post(':id/certificado')
  @UseInterceptors(FileInterceptor('file', uploadCertificado))
  enviar(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('senha') senha: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado');
    return this.service.enviar(
      id,
      file.buffer,
      typeof senha === 'string' ? senha : '',
      user,
    );
  }

  @ApiOperation({
    summary: 'Remover o certificado digital A1',
    description:
      'Apaga o certificado; a consulta à SEFAZ para até um novo ser enviado. Requer empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_EXAMPLE.id })
  @RequirePermission('empresas', 'editar')
  @Delete(':id/certificado')
  remover(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remover(id, user);
  }
}
