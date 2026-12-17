import { Global, Module } from '@nestjs/common';
import { AcessosController } from './acessos.controller';
import { UsoRotinaController } from './uso-rotina.controller';
import { AcessosService } from './acessos.service';
import { ParametrosModule } from '../parametros/parametros.module';
import { HorarioTrabalhoService } from './horario-trabalho.service';

/**
 * Global de propósito: `AcessosService` é usado pelo AuthService (registro dos
 * eventos de login) e `HorarioTrabalhoService` pelo `JwtAuthGuard`, que é
 * declarado em todos os módulos com rota autenticada. Sem @Global, cada um
 * deles teria de importar este módulo só para o guard conseguir resolver a
 * dependência.
 */
@Global()
@Module({
  imports: [ParametrosModule],
  controllers: [AcessosController, UsoRotinaController],
  providers: [AcessosService, HorarioTrabalhoService],
  exports: [AcessosService, HorarioTrabalhoService],
})
export class AcessosModule {}
