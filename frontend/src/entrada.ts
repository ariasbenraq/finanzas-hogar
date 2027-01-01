// Filtros para que cada campo solo reciba el tipo de dato que le corresponde, al escribir o pegar.

// Monto: solo dígitos y un punto con hasta dos decimales. Acepta la coma como separador decimal
// y quita el símbolo de moneda y los separadores de miles de un monto pegado ("S/. 1,250.50").
export function soloMonto(texto: string): string {
  let s = texto.replace(/S\/\.?|US\$/gi, '').replace(/[^\d.,]/g, '');
  s = s.includes('.') ? s.replace(/,/g, '') : s.replace(',', '.');
  const [entero, ...resto] = s.split('.');
  const recortado = entero.slice(0, 10);
  return resto.length ? `${recortado}.${resto.join('').slice(0, 2)}` : recortado;
}

export const soloDigitos = (texto: string, largo: number) => texto.replace(/\D/g, '').slice(0, largo);

// Entero entre 1 y max (días del mes, plazos). Los dígitos que se pasan no se escriben.
export function soloEntero(texto: string, max: number): string {
  let s = texto.replace(/\D/g, '').replace(/^0+/, '');
  while (Number(s) > max) s = s.slice(0, -1);
  return s;
}
