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
  documentoFornecedorCadastroSchema,
  documentoPainelQuerySchema,
  documentoRecebidoIgnorarSchema,
  documentoRecebidoLoteIgnorarSchema,
  documentoRecebidoLoteSchema,
  documentoRecebidoQuerySchema,
  SEFAZ_COLETA_SITUACAO_EXAMPLE,
} from '@plataforma/contracts';
import { EntregaCompraService } from '../rastreio/entrega-compra.service';
import { EntregaVendaService } from '../rastreio/entrega-venda.service';
import { CentralNotasService } from './central-notas.service';
import { zipDosXml } from './zip-xml';
import { DocumentoErpService } from './documento-erp.service';
import { DocumentoPainelService } from './documento-painel.service';
import { FornecedorCentralService } from './fornecedor-central.service';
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
class DocumentoPainelQueryDto extends createZodDto(
  documentoPainelQuerySchema,
) {}
class DocumentoRecebidoIgnorarDto extends createZodDto(
  documentoRecebidoIgnorarSchema,
) {}
class DocumentoFornecedorCadastroDto extends createZodDto(
  documentoFornecedorCadastroSchema,
) {}
class DocumentoRecebidoLoteDto extends createZodDto(
  documentoRecebidoLoteSchema,
) {}
class DocumentoRecebidoLoteIgnorarDto extends createZodDto(
  documentoRecebidoLoteIgnorarSchema,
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
 * fiscais recebidos — NF-e, CT-e e NFS-e nacional. Fase 2: upload, lista, detalhe e XML.
 */
@ApiTags('central-notas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('central-notas')
export class CentralNotasController {
  constructor(
    private readonly service: CentralNotasService,
    private readonly coleta: SefazColetaService,
    private readonly fornecedores: FornecedorCentralService,
    private readonly documentosErp: DocumentoErpService,
    private readonly painel: DocumentoPainelService,
    private readonly entregas: EntregaCompraService,
    private readonly entregaVenda: EntregaVendaService,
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
    summary: 'Dashboard de documentos recebidos e lançados',
    description:
      'NF-e, CT-e e NFS-e por mês de emissão e fornecedor: o lançado vem das notas de entrada; ' +
      'o que falta lançar, da Central. Período de até um ano. Requer dashboard-documentos.visualizar.',
  })
  @RequirePermission('dashboard-documentos', 'visualizar')
  @Get('dashboard')
  dashboard(
    @Query() query: DocumentoPainelQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.painel.consultar(user.empresaAtivaId, query);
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
    summary: 'Enviar XML (NF-e, CT-e ou NFS-e nacional)',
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
    summary: 'Entrega da nota de compra, ou das notas que o CT-e transporta',
    description:
      'Andamento da transportadora; `acompanhar` falso = não há o que mostrar. No CT-e, ' +
      'a entrega das notas de venda que ele leva (ou, sem elas, da nota de compra). ' +
      'Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get(':id/entrega')
  async entrega(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const empresaId = user.empresaAtivaId;
    const doCte = await this.service.notasDoCteDe(empresaId, id);
    if (!doCte) return this.entregas.daNota(empresaId, { id });
    const vendas = doCte.flatMap((n) =>
      n.origem === 'saida' && n.id ? [n.id] : [],
    );
    if (vendas.length > 0) {
      return {
        ...(await this.entregaVenda.dasNotas(empresaId, vendas)),
        entrada: null,
      };
    }
    const compra = doCte.find((n) => n.origem === 'central' && n.id);
    if (compra?.id) return this.entregas.daNota(empresaId, { id: compra.id });
    return this.entregas.daNota(empresaId, { id });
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
    summary: 'Dados do emitente sem cadastro, lidos do XML',
    description:
      'Para conferir antes de cadastrar o fornecedor. Requer central-notas.cadastrar.',
  })
  @RequirePermission('central-notas', 'cadastrar')
  @Get(':id/fornecedor')
  emitente(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.fornecedores.emitente(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Cadastrar o fornecedor do documento a partir do XML',
    description:
      'Cria o fornecedor aguardando o ERP (que gera o código e devolve pela fila ' +
      '/integracao/fornecedores/pendentes) e liga a ele os documentos sem cadastro do mesmo ' +
      'CNPJ/CPF. Requer central-notas.cadastrar (quem pode enviar XML).',
  })
  @RequirePermission('central-notas', 'cadastrar')
  @Post(':id/fornecedor')
  cadastrarFornecedor(
    @Param('id') id: string,
    @Body() dto: DocumentoFornecedorCadastroDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fornecedores.cadastrar(user.empresaAtivaId, user.id, id, dto);
  }

  @ApiOperation({
    summary: 'Reenviar ao ERP o fornecedor recusado',
    description: 'Requer central-notas.cadastrar.',
  })
  @RequirePermission('central-notas', 'cadastrar')
  @Patch(':id/fornecedor/reenviar')
  reenviarFornecedor(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fornecedores.reenviar(user.empresaAtivaId, user.id, id);
  }

  @ApiOperation({
    summary: 'DANFE, DACTE ou DANFSe (PDF gerado do XML)',
    description:
      'Para ver na tela (inline): DANFE da NF-e, DACTE do CT-e, DANFSe da NFS-e. 409 no CT-e OS e na ' +
      'NFS-e do DANFSe Especial (locação, condomínio), que têm outro leiaute. Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Get(':id/danfe')
  async danfe(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { nome, conteudo } = await this.service.impresso(
      user.empresaAtivaId,
      id,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${nome}"`,
      'Content-Length': String(conteudo.length),
    });
    return new StreamableFile(conteudo);
  }

  @ApiOperation({
    summary: 'Baixar os XML dos documentos marcados (zip)',
    description:
      'Até 200 documentos; os que não têm XML ficam de fora. Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Post('lote/xml')
  async xmlLote(
    @Body() dto: DocumentoRecebidoLoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const arquivos = await this.service.xmlsLote(user.empresaAtivaId, dto.ids);
    if (!arquivos.length) {
      throw new BadRequestException('Nenhum dos documentos marcados tem XML.');
    }
    const buffer = await zipDosXml(arquivos);
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="xml-${arquivos.length}-documentos.zip"`,
      'Content-Length': String(buffer.length),
    });
    return new StreamableFile(buffer);
  }

  @ApiOperation({
    summary: 'DANFEs, DACTEs e DANFSes dos documentos marcados, num PDF só',
    description:
      'Para imprimir de uma vez. Só os que têm XML; os demais ficam de fora. O nome do arquivo ' +
      'traz a quantidade. Requer central-notas.visualizar.',
  })
  @RequirePermission('central-notas', 'visualizar')
  @Post('lote/danfe')
  async danfeLote(
    @Body() dto: DocumentoRecebidoLoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { quantidade, conteudo } = await this.service.impressosLote(
      user.empresaAtivaId,
      dto.ids,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="documentos-${quantidade}.pdf"`,
      'Content-Length': String(conteudo.length),
    });
    return new StreamableFile(conteudo);
  }

  @ApiOperation({
    summary: 'Reenviar a Ciência dos documentos marcados',
    description:
      'Só os que estão com Ciência com erro e sem XML voltam à fila; os demais são contados como ' +
      'ignorados. Requer central-notas.editar.',
  })
  @RequirePermission('central-notas', 'editar')
  @Post('lote/manifestar')
  reenviarCienciaLote(
    @Body() dto: DocumentoRecebidoLoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.reenviarCienciaLote(
      user.empresaAtivaId,
      user.id,
      dto.ids,
    );
  }

  @ApiOperation({
    summary: 'Enviar ao ERP o XML dos documentos marcados',
    description:
      'Só NF-e com XML, não lançada e com emitente cadastrado; os demais são contados como ' +
      'ignorados. Requer central-notas.cadastrar.',
  })
  @RequirePermission('central-notas', 'cadastrar')
  @Post('lote/enviar-erp')
  enviarErpLote(
    @Body() dto: DocumentoRecebidoLoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.documentosErp.solicitarLote(
      user.empresaAtivaId,
      user.id,
      dto.ids,
    );
  }

  @ApiOperation({
    summary: 'Enviar o XML do documento ao ERP',
    description:
      'Põe a NF-e na fila /integracao/documentos-recebidos/pendentes; o ERP grava o documento ' +
      'importado e os itens, sem gerar a pré-nota. 400 com o motivo quando não se aplica. ' +
      'Requer central-notas.cadastrar.',
  })
  @RequirePermission('central-notas', 'cadastrar')
  @Post(':id/enviar-erp')
  async enviarErp(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.documentosErp.solicitar(user.empresaAtivaId, user.id, id);
    return this.service.detalhar(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Ignorar os documentos marcados, com o mesmo motivo',
    description:
      'Os já ignorados ficam como estão. Requer central-notas.editar.',
  })
  @RequirePermission('central-notas', 'editar')
  @Post('lote/ignorar')
  ignorarLote(
    @Body() dto: DocumentoRecebidoLoteIgnorarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.ignorarLote(
      user.empresaAtivaId,
      user.id,
      dto.ids,
      dto.motivo,
    );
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
