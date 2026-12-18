import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { NOTA_ENTRADA_EXAMPLE } from '@plataforma/contracts';
import { EntregaCompraService } from '../rastreio/entrega-compra.service';
import { NotasEntradaService } from './notas-entrada.service';
import { NotaEntradaQueryDto } from './dto/nota-entrada.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('notas-entrada')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('notas-entrada')
export class NotasEntradaController {
  constructor(
    private readonly service: NotasEntradaService,
    private readonly entregas: EntregaCompraService,
  ) {}

  @ApiOperation({
    summary: 'Listar notas de entrada',
    description:
      'Notas fiscais de compra da empresa ativa (consulta — os dados entram ' +
      'por /integracao/notas-entrada). Busca por número, chave NFe ou razão ' +
      'social do fornecedor. Requer notas-entrada.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('notas-entrada', 'visualizar')
  @Get()
  findAll(
    @Query() query: NotaEntradaQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.findAll(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Detalhar nota de entrada (com itens)',
    description:
      'Os itens vêm embutidos no detalhe — não têm rotina própria. ' +
      'Requer notas-entrada.visualizar, ou posicao-cliente.visualizar — este só ' +
      'alcança devolução (tipo D) de cliente da carteira do usuário, a nota que a ' +
      'aba Devoluções da Posição de Cliente lista.',
  })
  @ApiResponse({ status: 200, schema: { example: NOTA_ENTRADA_EXAMPLE } })
  @ApiResponse({ status: 404, description: 'Nota de entrada não encontrada' })
  @RequirePermission(
    'notas-entrada',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    // A Central de Notas lista as emitidas pela empresa (17/12/2026).
    ['central-notas', 'visualizar'],
  )
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Entrega da nota de compra',
    description:
      'Andamento da transportadora, pelo XML da nota na Central de Notas. ' +
      'Requer notas-entrada.visualizar.',
  })
  @RequirePermission('notas-entrada', 'visualizar')
  @Get(':id/entrega')
  async entrega(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const nota = await this.service.findOne(user.empresaAtivaId, user, id);
    // Sem chave (nota de papel, serviço) nenhum documento casa.
    return this.entregas.daNota(user.empresaAtivaId, {
      chave: nota.chaveNfe ?? '',
    });
  }

  @ApiOperation({
    summary: 'DANFE da nota de entrada de formulário próprio (PDF)',
    description:
      'A partir do XML autorizado que o ERP enviou. 409 quando a nota não tem XML (só a ' +
      'de formulário próprio recebe). Mesmo acesso do detalhe.',
  })
  @ApiProduces('application/pdf')
  @ApiResponse({
    status: 409,
    description: 'Nota sem XML autorizado na plataforma',
  })
  @RequirePermission(
    'notas-entrada',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ['central-notas', 'visualizar'],
  )
  @Get(':id/danfe')
  async danfe(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { conteudo, nomeArquivo } = await this.service.gerarDanfe(
      user.empresaAtivaId,
      user,
      id,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${nomeArquivo}"`,
      'Content-Length': String(conteudo.length),
    });
    return new StreamableFile(conteudo);
  }

  @ApiOperation({
    summary: 'XML autorizado da nota de entrada de formulário próprio',
    description: 'O arquivo como veio do ERP. Mesmo acesso do detalhe.',
  })
  @ApiProduces('application/xml')
  @ApiResponse({
    status: 409,
    description: 'Nota sem XML autorizado na plataforma',
  })
  @RequirePermission(
    'notas-entrada',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ['central-notas', 'visualizar'],
  )
  @Get(':id/xml')
  async xml(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { conteudo, nomeArquivo } = await this.service.obterXml(
      user.empresaAtivaId,
      user,
      id,
    );
    res.set({
      'Content-Type': 'application/xml',
      'Content-Disposition': `attachment; filename="${nomeArquivo}"`,
      'Content-Length': String(conteudo.length),
    });
    return new StreamableFile(conteudo);
  }
}
