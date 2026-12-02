# Rotas: motor por parâmetro (Google ou OSRM) e navegação pelo Google Maps e Waze

Pedido de 2026-11-30: "usar a API do Waze para calcular as rotas, mantendo a do
Google e a Waze, com parâmetro para habilitar".

## O que se descobriu antes de começar

O Waze **não tem API pública de cálculo de rota** para sistemas de terceiros.
Existe o link oficial (`https://waze.com/ul?ll=LAT,LON&navigate=yes`), que abre
o app navegando até **um** destino, sem paradas intermediárias, e não devolve
distância nem tempo. Os endpoints internos do site do Waze não são permitidos
pelos termos de uso e foram descartados.

## Decisão do usuário (2026-11-30)

"Também cálculo sem Google": o motor de cálculo vira parâmetro — Google (pago,
com trânsito) ou OSRM (OpenStreetMap, gratuito, sem trânsito em tempo real). O
Waze entra como navegação, ao lado do Google Maps, cada um ligado por parâmetro.

## Parâmetros (Administração > Geolocalização)

| Parâmetro | Valores | Padrão |
|---|---|---|
| `GEO_ROTAS_LIGADAS` | liga as ferramentas de rota; desligado, some o painel de rotas de visita (Mapa e Rotas) e o Calcular rota da aba Mapa, e a API recusa calcular/criar rota | `true` |
| `GEO_ROTAS_MOTOR` | `google`, `osrm` ou vazio (integração não configurada) | sem o parâmetro: `google` se `GEO_ROTAS_GOOGLE` estava ligado, senão vazio |
| `GEO_OSRM_URL` | URL do servidor OSRM | `https://router.project-osrm.org` (servidor de demonstração) |
| `GEO_NAVEGAR_GOOGLE` | liga o "Abrir no Google Maps" | `true` (como era) |
| `GEO_NAVEGAR_WAZE` | liga o "Abrir no Waze" | `false` |

`GEO_ROTAS_LIGADAS` foi pedido no mesmo dia: "quando desabilitado, não exibimos nenhuma ferramenta de rota". É separado do motor.

## Sem rota em linha reta (decisão de 2026-11-30)

"Não quero rota em linha reta, não tem como executar isso." A linha reta saiu de tudo:

- Motor vazio, ou Google sem chave: a rotina não calcula nada e avisa "Integração de rotas não configurada" (409, aviso amarelo na tela).
- Motor recusou ou fora do ar: erro com o motivo (502), sem rota substituta.
- Google com mais de 25 paradas: erro pedindo para dividir a rota.
- Ordem trocada à mão no painel: o motor refaz o caminho pelas ruas nessa ordem (`manterOrdem`).
- O mapa nunca desenha retas entre as paradas: sem caminho, só os pins numerados.
- Desligado (`GEO_ROTAS_LIGADAS`): não faz nem mostra nada, nem as rotas salvas (a API recusa listar/abrir/excluir). O mapa com os pins dos clientes continua.

`GEO_ROTAS_GOOGLE` continua sendo lido só para a migração do valor; a tela
grava `GEO_ROTAS_MOTOR`.

## Pontos de uso

- Rotas de visita (Gerencial > Mapa e Rotas): cálculo + links por trecho
  (Google, até 10 pontos por link) e por parada (Waze, um destino por link).
- Aba Mapa do cliente: rota da empresa/de mim até o cliente + links.
- `calculadaPor` ganha `osrm`.

## Pendente

- **Servidor OSRM da produção.** O servidor de demonstração do projeto OSRM é
  para uso eventual (1 pedido/s, sem garantia). Para uso diário, subir um OSRM
  próprio na VPS com o recorte do mapa da região — decisão de infraestrutura
  ainda não tomada; o parâmetro `GEO_OSRM_URL` já aceita o endereço.
  **Decisão de 02/12/2026 (SEC-20):** `GEO_OSRM_URL`, `GEO_URL` e
  `GEO_NOMINATIM_URL` só aceitam `https` em endereço público, e a API confere
  o IP resolvido na hora da chamada. O OSRM próprio precisa de domínio
  público com https (rota no Traefik), não `http://osrm:5000` na rede interna.
- Conferência visual e publicar.
