import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';
import { CentralNotasController } from './central-notas.controller';

// A trava de Exportar vale para os relatórios; DANFE, DACTE, DANFSe e XML são o
// próprio documento: quem vê a Central vê e baixa (usuário, 16/12/2026).
describe('Central de Notas — permissão dos arquivos', () => {
  it.each(['danfe', 'danfeLote', 'xmlLote', 'xml'])(
    '%s exige só visualizar',
    (metodo) => {
      const rota = (
        CentralNotasController.prototype as unknown as Record<string, object>
      )[metodo];
      expect(Reflect.getMetadata(PERMISSION_KEY, rota)).toEqual([
        'central-notas.visualizar',
      ]);
    },
  );
});
