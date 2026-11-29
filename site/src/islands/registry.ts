import type { ComponentType } from 'react';
import { CopyCommand } from '../components/CopyCommand';
import { PriceCalculator } from '../components/PriceCalculator';

/**
 * Îlots interactifs. Tout le reste du site est du HTML statique sans JavaScript :
 * React n'est téléchargé que sur les pages qui contiennent un îlot.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const islands: Record<string, ComponentType<any>> = {
  'price-calculator': PriceCalculator,
  'copy-command': CopyCommand,
};
