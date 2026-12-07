import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import { CaixaEmailService } from './caixa-email.service';
import { EmailAberturaController } from './email-abertura.controller';
import { EmailsEnviadosController } from './emails-enviados.controller';
import { EmailsEnviadosService } from './emails-enviados.service';

/** Envio com registro e a aba E-mails da Posição de Cliente (07/12/2026). */
@Module({
  imports: [ParametrosModule],
  controllers: [EmailsEnviadosController, EmailAberturaController],
  providers: [EmailsEnviadosService, CaixaEmailService],
  exports: [EmailsEnviadosService, CaixaEmailService],
})
export class EmailsEnviadosModule {}
