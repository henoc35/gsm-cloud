import { useI18n } from '../i18n/context';

/** Schéma « serveurs → panneau », en SVG pur (aucune image à télécharger). */
export function HeroIllustration() {
  const { t } = useI18n();
  const servers = [
    { y: 28, sites: ['wp', 'node', 'php'], sleeping: -1 },
    { y: 148, sites: ['py', 'go', 'wp'], sleeping: 2 },
    { y: 268, sites: ['java', 'static', 'wp'], sleeping: -1 },
  ];
  return (
    <svg
      viewBox="0 0 520 380"
      role="img"
      aria-labelledby="hero-ill-title hero-ill-desc"
      className="h-auto w-full max-w-xl"
    >
      <title id="hero-ill-title">{t.home.illustrationTitle}</title>
      <desc id="hero-ill-desc">{t.home.illustrationDesc}</desc>
      <defs>
        <linearGradient id="wire" x1="0" x2="1">
          <stop offset="0" stopColor="#4aa386" stopOpacity="0.15" />
          <stop offset="1" stopColor="#9be3c5" stopOpacity="0.9" />
        </linearGradient>
      </defs>

      {servers.map((s, i) => (
        <g key={i}>
          <rect x="8" y={s.y} width="232" height="84" rx="12" fill="#1c1917" stroke="#44403c" />
          <text x="24" y={s.y + 24} fill="#a8a29e" fontFamily="ui-monospace, monospace" fontSize="11" letterSpacing="1.5">
            {t.home.illustrationServer.toUpperCase()} {String(i + 1).padStart(2, '0')}
          </text>
          <circle cx="222" cy={s.y + 20} r="4" fill="#9be3c5" className="pulse-dot" />
          {s.sites.map((name, j) => {
            const asleep = j === s.sleeping;
            return (
              <g key={j}>
                <rect
                  x={24 + j * 70}
                  y={s.y + 38}
                  width="62"
                  height="30"
                  rx="6"
                  fill={asleep ? 'none' : '#0d4536'}
                  stroke={asleep ? '#57534e' : '#1f8a6a'}
                  strokeDasharray={asleep ? '4 3' : undefined}
                />
                <text
                  x={55 + j * 70}
                  y={s.y + 57}
                  textAnchor="middle"
                  fill={asleep ? '#78716c' : '#d6ebe3'}
                  fontFamily="ui-monospace, monospace"
                  fontSize={asleep ? 9 : 11}
                >
                  {asleep ? t.home.illustrationSleeping : name}
                </text>
              </g>
            );
          })}
          <path
            d={`M240 ${s.y + 42} C 300 ${s.y + 42}, 300 190, 352 190`}
            fill="none"
            stroke="url(#wire)"
            strokeWidth="2"
          />
        </g>
      ))}

      <rect x="352" y="118" width="160" height="144" rx="16" fill="#17735a" />
      <rect x="352" y="118" width="160" height="144" rx="16" fill="none" stroke="#9be3c5" strokeOpacity="0.5" />
      <g transform="translate(372 138)">
        <rect width="28" height="28" rx="7" fill="#05201a" />
        <rect x="6" y="6.5" width="16" height="4" rx="1.3" fill="#d6ebe3" />
        <rect x="6" y="12" width="16" height="4" rx="1.3" fill="#9be3c5" />
        <rect x="6" y="17.5" width="16" height="4" rx="1.3" fill="#d6ebe3" />
      </g>
      <text x="372" y="190" fill="#ffffff" fontSize="15" fontWeight="700">
        {t.home.illustrationPanel}
      </text>
      <rect x="372" y="206" width="120" height="6" rx="3" fill="#9be3c5" fillOpacity="0.55" />
      <rect x="372" y="220" width="90" height="6" rx="3" fill="#d6ebe3" fillOpacity="0.35" />
      <rect x="372" y="234" width="104" height="6" rx="3" fill="#d6ebe3" fillOpacity="0.35" />
    </svg>
  );
}
