import { Module } from '@nestjs/common';
import { AniversariantesController } from './aniversariantes.controller';
import { AniversariantesCadastroService } from './aniversariantes-cadastro.service';

@Module({
  controllers: [AniversariantesController],
  providers: [AniversariantesCadastroService],
})
export class AniversariantesModule {}
