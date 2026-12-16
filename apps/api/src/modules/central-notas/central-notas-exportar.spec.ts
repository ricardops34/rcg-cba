import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';
import { CentralNotasController } from './central-notas.controller';

// PDF e download em lote só para quem tem Exportar (usuário, 16/12/2026).
// A rota do XML avulso fica em visualizar: é ela que alimenta a leitura na tela.
describe('Central de Notas — permissão dos arquivos', () => {
  it.each([
    ['danfe', 'central-notas.exportar'],
    ['danfeLote', 'central-notas.exportar'],
    ['xmlLote', 'central-notas.exportar'],
    ['xml', 'central-notas.visualizar'],
  ])('%s exige %s', (metodo, permissao) => {
    const rota = (
      CentralNotasController.prototype as unknown as Record<string, object>
    )[metodo];
    expect(Reflect.getMetadata(PERMISSION_KEY, rota)).toEqual([permissao]);
  });
});
