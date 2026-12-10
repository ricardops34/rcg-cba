import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { pedidoCompraQuerySchema } from '@plataforma/contracts';
import { PedidosCompraService } from './pedidos-compra.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

class PedidoCompraQueryDto extends createZodDto(pedidoCompraQuerySchema) {}

// Espelho do ERP (consulta): os dados entram por /integracao/pedidos-compra.

@ApiTags('pedidos-compra')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pedidos-compra')
export class PedidosCompraController {
  constructor(private readonly service: PedidosCompraService) {}

  @ApiOperation({
    summary: 'Listar pedidos de compra',
    description: 'Requer pedidos-compra.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('pedidos-compra', 'visualizar')
  @Get()
  listar(
    @Query() query: PedidoCompraQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, query);
  }

  @ApiOperation({ summary: 'Detalhar pedido de compra, com os itens' })
  @RequirePermission('pedidos-compra', 'visualizar')
  @Get(':id')
  detalhar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalhar(user.empresaAtivaId, id);
  }
}
