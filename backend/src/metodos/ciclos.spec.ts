import { cicloDe, fechaPago, periodoDe } from './ciclos.js';

const sip = { dia_corte: 28, pago_modo: 'dia', pago_valor: 25 } as const;

describe('ciclos', () => {
  it('cierra el 28 y paga el 25 del mes siguiente', () => {
    expect(cicloDe('2026-11-25', sip)).toEqual({
      periodo: '2026-11-25',
      inicio: '2026-11-29',
      cierre: '2026-12-28',
      pago: '2027-01-25',
    });
  });

  it('ajusta el día 31 a meses cortos', () => {
    const c = cicloDe('2027-01-25', { ...sip, dia_corte: 31 });
    expect([c.inicio, c.cierre]).toEqual(['2027-02-01', '2027-02-28']);
  });

  it('paga a N días del cierre', () => {
    expect(fechaPago('2026-12-25', { dia_corte: 25, pago_modo: 'dias', pago_valor: 27 })).toBe('2027-01-21');
  });

  it('asigna la fecha a su periodo en el borde del corte', () => {
    expect(periodoDe('2026-12-28', 28)).toBe('2026-11-25');
    expect(periodoDe('2026-12-29', 28)).toBe('2026-12-25');
    expect(periodoDe('2027-01-01', 28)).toBe('2026-12-25');
  });
});
