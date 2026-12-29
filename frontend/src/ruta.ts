import { useCallback, useSyncExternalStore } from 'react';

export type Ruta = 'resumen' | 'registrar' | 'movimientos' | 'plan' | 'categorias' | 'ajustes';
export const RUTAS: Ruta[] = ['resumen', 'registrar', 'movimientos', 'plan', 'categorias', 'ajustes'];

function actual(): Ruta {
  const h = window.location.hash.replace(/^#\/?/, '') as Ruta;
  return RUTAS.includes(h) ? h : 'resumen';
}

function suscribir(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

// Navegación por hash: funciona con el botón "atrás" del móvil y permite abrir una sección directo.
export function useRuta(): [Ruta, (r: Ruta) => void] {
  const ruta = useSyncExternalStore(suscribir, actual, () => 'resumen' as Ruta);
  const ir = useCallback((r: Ruta) => {
    window.location.hash = `/${r}`;
    window.scrollTo({ top: 0 });
  }, []);
  return [ruta, ir];
}
