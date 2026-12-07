import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import { EmailsEnviadosModule } from '../emails-enviados/emails-enviados.module';
import { EmailConfigController } from './email-config.controller';
import { EmailConfigService } from './email-config.service';

@Module({
  imports: [ParametrosModule, EmailsEnviadosModule],
  controllers: [EmailConfigController],
  providers: [EmailConfigService],
  // Documentos por e-mail e senha do vendedor conferem a funcionalidade aqui.
  exports: [EmailConfigService],
})
export class EmailConfigModule {}
