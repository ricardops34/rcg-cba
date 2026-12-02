import { urlHttpsPublica } from '@plataforma/contracts';
import { motivoUrlNaoPublica } from './url-publica';

/** SEC-20: endereço configurado pela empresa não alcança a rede interna. */
describe('endereço externo configurável (SEC-20)', () => {
  it.each([
    'https://router.project-osrm.org',
    'https://nominatim.openstreetmap.org/search',
    'https://maps.googleapis.com/maps/api/geocode/json',
    'https://osrm.minhaempresa.com.br:8443/',
    'https://8.8.8.8/x',
  ])('aceita %s', (u) => expect(urlHttpsPublica(u)).toBe(true));

  it.each([
    'http://router.project-osrm.org',
    'https://osrm:5000',
    'https://minio:9000/bucket',
    'https://localhost/x',
    'https://api.localhost/x',
    'https://servidor.local/x',
    'https://servico.internal/x',
    'https://127.0.0.1/x',
    'https://10.0.0.5/x',
    'https://172.20.0.3/x',
    'https://192.168.1.10/x',
    'https://169.254.169.254/latest/meta-data',
    'https://100.64.0.1/x',
    'https://[::1]/x',
    'https://user@router.project-osrm.org/x',
  ])('recusa %s', (u) => expect(urlHttpsPublica(u)).toBe(false));

  it('recusa na hora da chamada o que o schema recusa', async () => {
    await expect(motivoUrlNaoPublica('http://osrm:5000')).resolves.toMatch(
      /recusado/,
    );
  });

  it('IP público literal passa sem consulta de nome', async () => {
    await expect(motivoUrlNaoPublica('https://8.8.8.8/x')).resolves.toBeNull();
  });
});
