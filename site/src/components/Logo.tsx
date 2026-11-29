import { config } from '../config';

/** Marque : trois serveurs empilés dont un « allumé ». */
export function LogoMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="#17735a" />
      <rect x="7" y="7.5" width="18" height="4.5" rx="1.5" fill="#d6ebe3" />
      <rect x="7" y="13.75" width="18" height="4.5" rx="1.5" fill="#9be3c5" />
      <rect x="7" y="20" width="18" height="4.5" rx="1.5" fill="#d6ebe3" />
      <circle cx="21.5" cy="16" r="1.2" fill="#05201a" />
    </svg>
  );
}

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className={`text-lg font-bold tracking-tight ${dark ? 'text-white' : 'text-stone-900'}`}>
        {config.productName}
      </span>
    </span>
  );
}
