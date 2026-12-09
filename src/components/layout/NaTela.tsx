'use client';

import { createPortal } from 'react-dom';

/**
 * Renderiza direto no <body>.
 *
 * Para diálogos com `position: fixed`: as páginas entram com uma animação de
 * transform (animate-entrada) que, no Chrome, continua valendo depois de
 * terminar — e um ancestral com transform vira a referência do `fixed`. O
 * diálogo ficava preso na área da página, fora da vista. No <body> ele volta a
 * cobrir a tela inteira.
 */
export function NaTela({ children }: { children: React.ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
