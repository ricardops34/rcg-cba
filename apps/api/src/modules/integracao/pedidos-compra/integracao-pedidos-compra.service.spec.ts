import {
  saldoDoItem,
  situacaoDoPedido,
} from './integracao-pedidos-compra.service';

describe('pedido de compra: saldo e situação', () => {
  const item = {
    quantidade: 10,
    quantidadeEntregue: 4,
    residuo: false,
    encerrado: false,
  };

  it('saldo é o que falta entregar, zero se resíduo ou encerrado', () => {
    expect(saldoDoItem(item)).toBe(6);
    expect(saldoDoItem({ ...item, quantidadeEntregue: 12 })).toBe(0);
    expect(saldoDoItem({ ...item, residuo: true })).toBe(0);
    expect(saldoDoItem({ ...item, encerrado: true })).toBe(0);
  });

  it('situação pelos itens: aberto, parcial, atendido', () => {
    expect(situacaoDoPedido([{ saldo: 10, quantidadeEntregue: 0 }])).toBe(
      'aberto',
    );
    expect(
      situacaoDoPedido([
        { saldo: 6, quantidadeEntregue: 4 },
        { saldo: 5, quantidadeEntregue: 0 },
      ]),
    ).toBe('parcial');
    expect(
      situacaoDoPedido([
        { saldo: 0, quantidadeEntregue: 10 },
        { saldo: 0, quantidadeEntregue: 0 },
      ]),
    ).toBe('atendido');
    expect(situacaoDoPedido([])).toBe('aberto');
  });
});
