import { Controller, Get, Header, Param, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { EmailsEnviadosService } from './emails-enviados.service';

/** GIF transparente de 1x1. */
const IMAGEM = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

/**
 * Sem login: quem pede é o programa de e-mail do destinatário. A resposta é
 * sempre a mesma imagem, exista ou não o envio.
 */
@ApiTags('emails-enviados')
@Controller('emails-abertura')
export class EmailAberturaController {
  constructor(private readonly service: EmailsEnviadosService) {}

  @ApiOperation({
    summary: 'Imagem que registra a abertura do e-mail (só data e hora)',
  })
  @Header('Cache-Control', 'no-store, private')
  @Get(':empresaId/:arquivo')
  async imagem(
    @Param('empresaId') empresaId: string,
    @Param('arquivo') arquivo: string,
  ) {
    await this.service.registrarAbertura(
      empresaId,
      arquivo.replace(/\.gif$/, ''),
    );
    return new StreamableFile(IMAGEM, { type: 'image/gif' });
  }
}
