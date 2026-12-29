import { coincideOrigen, leerCorreo, proponerEtiquetas, validarFormato } from './parser.js';

const formato = validarFormato({
  remitente: 'no-reply@servicioalcliente.sip.pe',
  asunto: 'realizaste un consumo',
  etiquetas: {
    establecimiento: 'Establecimiento:',
    monto: 'Monto:',
    fecha: 'Fecha de operación:',
    tarjeta: 'Tarjeta Titular:',
  },
});

const consumo = `| |
| Hola, PERSONA. |
| * Has realizado una transacción con tu Tarjeta de Crédito Sip. * |
| Tarjeta Titular: | XXXXXXXXXXXX1234 |
| Establecimiento: | 123 TIENDA DEMO |
| Monto: | S/. 45.90 |
| Fecha de operación: | 15/03/2027 a las 18:40 |`;

const esperado = {
  establecimiento: '123 TIENDA DEMO',
  monto: 45.9,
  moneda: 'S',
  fecha: '2027-03-15T18:40',
  ultimos4: '1234',
  errores: [],
};

describe('parser de correos', () => {
  it('lee el consumo en texto con tablas', () => {
    expect(leerCorreo(consumo, formato)).toMatchObject(esperado);
  });

  it('lee el mismo consumo en HTML', () => {
    const fila = (a: string, b: string) => `<tr>\n <td><b>${a}</b></td>\n <td>${b}</td>\n</tr>`;
    const html = `<table>${fila('Tarjeta Titular:', 'XXXX1234')}${fila('Establecimiento:', '123 TIENDA DEMO')}${fila('Monto:', 'S/. 45.90')}${fila('Fecha de operaci&oacute;n:', '15/03/2027 a las 18:40')}</table>`;
    expect(leerCorreo(html, formato)).toMatchObject(esperado);
  });

  it('lee la estructura HTML real (tablas anidadas)', () => {
    const fila = (a: string, b: string) => `<tr>\r
  <td style="padding: 15px 0;">\r
    <table width="100%">\r
      <tr style="vertical-align: bottom;">\r
        <td align="left">\r
          ${a}\r
        </td>\r
        <td align="right">\r
          ${b}\r
        </td>\r
      </tr>\r
    </table>\r
  </td>\r
</tr>\r\n`;
    const html = `<meta charset="UTF-8">\r\n<table><tbody>${fila('Tarjeta Titular:', 'XXXXXXXXXXXX1234')}${fila('Establecimiento:', '123 TIENDA DEMO')}${fila('Monto:', 'S/. 45.90')}${fila(' Fecha de operaci&oacute;n:', '15/03/2027 a las 18:40')}</tbody></table>`;
    expect(leerCorreo(html, formato)).toMatchObject(esperado);
  });

  it('lee dólares con miles, hora p. m. y comercios con asterisco', () => {
    const t = consumo
      .replace('123 TIENDA DEMO', 'IZI*TIENDA')
      .replace('S/. 45.90', 'US$ 1,250.50')
      .replace('18:40', '6:40 p. m.');
    expect(leerCorreo(t, formato)).toMatchObject({
      establecimiento: 'IZI*TIENDA',
      monto: 1250.5,
      moneda: 'D',
      fecha: '2027-03-15T18:40',
    });
  });

  it('informa lo que no puede leer', () => {
    expect(leerCorreo('Monto: gratis', formato).errores).toHaveLength(3);
  });

  it('descarta rechazos y otros remitentes por el origen', () => {
    const de = 'Sip <no-reply@servicioalcliente.sip.pe>';
    expect(coincideOrigen(formato, de, 'Sip, realizaste un consumo con tu Tarjeta')).toBe(true);
    expect(coincideOrigen(formato, de, 'Se rechazó tu compra por Pin inválido')).toBe(false);
    expect(coincideOrigen(formato, 'x@otro.pe', 'realizaste un consumo')).toBe(false);
  });

  it('propone etiquetas desde el ejemplo', () => {
    expect(proponerEtiquetas(consumo)).toEqual(formato.etiquetas);
  });
});
