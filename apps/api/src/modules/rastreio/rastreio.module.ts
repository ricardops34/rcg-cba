import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import { RastreioService } from './rastreio.service';

@Module({
  imports: [ParametrosModule],
  providers: [RastreioService],
})
export class RastreioModule {}
