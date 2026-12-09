import type { ComponentType } from 'react';
import { CopyCommand } from '../components/CopyCommand';
import { PriceCalculator } from '../components/PriceCalculator';

/**
 * Interactive islands. The rest of the site is static HTML without JavaScript:
 * React is only downloaded on pages that hold an island.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const islands: Record<string, ComponentType<any>> = {
  'price-calculator': PriceCalculator,
  'copy-command': CopyCommand,
};
