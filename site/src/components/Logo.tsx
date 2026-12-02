import { config } from '../config';

/**
 * Logo Navirack : la proue (un voilier dont la coque est faite de trois serveurs) et le mot « navirack ».
 * Fichiers de la charte, servis depuis public/brand : version sombre (blanc et safran) sur l'indigo, claire ailleurs.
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
