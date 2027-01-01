// Apariencia elegida en este dispositivo. "auto" sigue al celular o la computadora.
export type Tema = 'auto' | 'claro' | 'oscuro';

const CLAVE = 'tema';
const sistema = window.matchMedia('(prefers-color-scheme: dark)');

export function leerTema(): Tema {
  try {
    const t = localStorage.getItem(CLAVE);
    return t === 'claro' || t === 'oscuro' ? t : 'auto';
  } catch {
    return 'auto';
  }
}

let elegido = leerTema();

function aplicar() {
  const oscuro = elegido === 'oscuro' || (elegido === 'auto' && sistema.matches);
  document.documentElement.dataset.tema = oscuro ? 'oscuro' : 'claro';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', oscuro ? '#0f1016' : '#eef0f4');
}

export function guardarTema(t: Tema) {
  elegido = t;
  try {
    localStorage.setItem(CLAVE, t);
  } catch {
    /* sin almacenamiento dura hasta cerrar la app */
  }
  aplicar();
}

sistema.addEventListener('change', aplicar);
aplicar();
