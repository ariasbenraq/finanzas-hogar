import { describe, expect, it } from 'vitest';
import { excede } from './reglas.js';

describe('techo del presupuesto global', () => {
  it('permite llegar exactamente al global', () => expect(excede(2300, 2000, 300, 0)).toBe(false));
  it('rechaza un céntimo por encima', () => expect(excede(2300, 2000, 300.01, 0)).toBe(true));
  it('no arrastra errores de decimales', () => expect(excede(0.3, 0.1, 0.2, 0)).toBe(false));
  it('permite reducir aunque ya esté excedido', () => expect(excede(2300, 2300, 400, 500)).toBe(false));
  it('no permite subir si ya está excedido', () => expect(excede(2300, 2300, 501, 500)).toBe(true));
  it('sin presupuesto global no hay techo', () => expect(excede(null, 9000, 100, 0)).toBe(false));
});
