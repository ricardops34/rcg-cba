import { Module } from '@nestjs/common';
import { AmarracoesProdutoController } from './amarracoes-produto.controller';
import { AmarracoesProdutoService } from './amarracoes-produto.service';

/** Amarração produto × fornecedor (SA5) e produto × cliente (SA7) na tela. */
@Module({
  controllers: [AmarracoesProdutoController],
  providers: [AmarracoesProdutoService],
  exports: [AmarracoesProdutoService],
})
export class AmarracoesProdutoModule {}
