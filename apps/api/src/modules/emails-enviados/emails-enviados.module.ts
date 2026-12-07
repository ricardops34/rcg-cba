import { Module } from '@nestjs/common';
import { EmailsEnviadosController } from './emails-enviados.controller';
import { EmailsEnviadosService } from './emails-enviados.service';

/** Comercial > E-mails Enviados e o envio com registro (07/12/2026). */
@Module({
  controllers: [EmailsEnviadosController],
  providers: [EmailsEnviadosService],
  exports: [EmailsEnviadosService],
})
export class EmailsEnviadosModule {}
