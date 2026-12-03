import { config } from '../config';

/**
 * Navirack logo: the bow (a sailboat whose hull is made of three servers) and the word "navirack".
 * Brand files served from public/brand: dark version (white and saffron) on indigo, light elsewhere.
 */
export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <img
      src={dark ? '/brand/navirack-proue-logo-sombre.svg' : '/brand/navirack-proue-logo-clair.svg'}
      alt={config.productName}
      width="135"
      height="32"
      className="h-8 w-auto"
    />
  );
}
