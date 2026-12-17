import { Body, Controller, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AvisosService } from './avisos.service';

/**
 * Sem login: quem chama é o sistema da transportadora, e o segredo é o token do
 * endereço. O limite é alto porque todas as transportadoras do SSW chegam pelo
 * mesmo servidor.
 */
@ApiTags('transportadoras')
@Controller('transportadora-avisos')
export class AvisosController {
  constructor(private readonly service: AvisosService) {}

  @ApiOperation({
    summary: 'Recebe ocorrências, CT-e ou faturas de uma transportadora (SSW)',
  })
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Post(':token/:tipo')
  @HttpCode(200)
  async receber(
    @Param('token') token: string,
    @Param('tipo') tipo: string,
    @Body() corpo: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.service.receber(token, tipo, corpo);
    res.status(r.status);
    return r.corpo;
  }
}
