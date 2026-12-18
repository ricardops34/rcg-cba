import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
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
import { EntregaVendaService } from '../rastreio/entrega-venda.service';
import { NotasSaidaService } from './notas-saida.service';
import { NotaSaidaLoteDto, NotaSaidaQueryDto } from './dto/nota-saida.dto';
import { zipDosXml } from '../central-notas/zip-xml';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('notas-saida')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('notas-saida')
export class NotasSaidaController {
  constructor(
    private readonly service: NotasSaidaService,
    private readonly entregaVenda: EntregaVendaService,
  ) {}

  @ApiOperation({
    summary: 'Listar notas de saída',
    description:
      'Notas fiscais de saída da empresa ativa (consulta — dados entram pelo import do ERP), ' +
      'restritas ao escopo hierárquico do usuário logado. Busca por número, chave NFe ou razão ' +
      'social do cliente. Requer notas-saida.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('notas-saida', 'visualizar', [
    'central-notas',
    'visualizar',
  ])
  @Get()
  findAll(@Query() query: NotaSaidaQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findAll(user.empresaAtivaId, user, query);
  }

  @ApiOperation({
    summary: 'Detalhar nota de saída (com itens)',
    description:
      'Requer notas-saida.visualizar ou posicao-cliente.visualizar — a cortina de detalhe da ' +
      'Posição de Cliente abre esta rota a partir de uma nota que a própria tela já listou.',
  })
  @RequirePermission(
    'notas-saida',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    // A Central de Notas lista as emitidas pela empresa (usuário, 17/12/2026).
    ['central-notas', 'visualizar'],
  )
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Entrega da nota de saída',
    description:
      'A régua da entrega, igual à do orçamento: `acompanhar` diz se ela aparece (rastreio ' +
      'ligado e entrega por transportadora). Requer notas-saida.visualizar ou ' +
      'posicao-cliente.visualizar, como o detalhe.',
  })
  @RequirePermission(
    'notas-saida',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    // A Central de Notas lista as emitidas pela empresa (usuário, 17/12/2026).
    ['central-notas', 'visualizar'],
  )
  @Get(':id/entrega')
  async entrega(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    // Passa pelo detalhe: quem não abre a nota não vê a entrega dela.
    await this.service.findOne(user.empresaAtivaId, user, id);
    return this.entregaVenda.dasNotas(user.empresaAtivaId, [id]);
  }

  @ApiOperation({
    summary: '2ª via do DANFE (PDF)',
    description:
      'Renderiza o DANFE a partir do XML autorizado que o ERP enviou. Recusa com 409 quando a ' +
      'nota ainda não tem XML na plataforma. É o mesmo arquivo que o atendimento por WhatsApp ' +
      'anexa na conversa. Requer notas-saida.visualizar ou posicao-cliente.visualizar.',
  })
  @ApiProduces('application/pdf')
  @ApiResponse({ status: 409, description: 'Nota sem XML autorizado na plataforma' })
  @RequirePermission(
    'notas-saida',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    // A Central de Notas lista as emitidas pela empresa (usuário, 17/12/2026).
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
      { tipo: 'usuario', user },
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
    summary: 'XML autorizado da NF-e',
    description:
      'O arquivo como veio do ERP — para escrituração e para o contador do cliente. ' +
      'Requer notas-saida.visualizar ou posicao-cliente.visualizar.',
  })
  @ApiProduces('application/xml')
  @ApiResponse({ status: 409, description: 'Nota sem XML autorizado na plataforma' })
  @RequirePermission(
    'notas-saida',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    // A Central de Notas lista as emitidas pela empresa (usuário, 17/12/2026).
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

  @ApiOperation({
    summary: 'XML das notas marcadas, num zip',
    description:
      'Central de Notas, emitidas pela empresa. Só as que o usuário alcança e que têm XML. ' +
      'Requer notas-saida.visualizar ou central-notas.visualizar.',
  })
  @RequirePermission('notas-saida', 'visualizar', [
    'central-notas',
    'visualizar',
  ])
  @Post('lote/xml')
  async xmlLote(
    @Body() dto: NotaSaidaLoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const arquivos = await this.service.xmlsLote(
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

  @ApiOperation({
    summary: 'DANFEs das notas marcadas, num PDF só',
    description:
      'Central de Notas, emitidas pela empresa. O nome do arquivo traz a quantidade. ' +
      'Requer notas-saida.visualizar ou central-notas.visualizar.',
  })
  @RequirePermission('notas-saida', 'visualizar', [
    'central-notas',
    'visualizar',
  ])
  @Post('lote/danfe')
  async danfeLote(
    @Body() dto: NotaSaidaLoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { quantidade, conteudo } = await this.service.danfesLote(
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
