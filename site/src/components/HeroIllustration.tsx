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
          <stop offset="0" stopColor="#6A72B0" stopOpacity="0.2" />
          <stop offset="1" stopColor="#F4A300" stopOpacity="0.95" />
        </linearGradient>
      </defs>

      {servers.map((s, i) => (
        <g key={i}>
          <rect x="8" y={s.y} width="232" height="84" rx="12" fill="#1B2050" stroke="#3A4290" />
          <text x="24" y={s.y + 24} fill="#A9AED6" fontFamily="'Azeret Mono Variable', ui-monospace, monospace" fontSize="11" letterSpacing="1.5">
            {t.home.illustrationServer.toUpperCase()} {String(i + 1).padStart(2, '0')}
          </text>
          <circle cx="222" cy={s.y + 20} r="4" fill="#6BCCB4" className="pulse-dot" />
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
                  fill={asleep ? 'none' : '#2E3570'}
                  stroke={asleep ? '#5A62A0' : '#6A72B0'}
                  strokeDasharray={asleep ? '4 3' : undefined}
                />
                <text
                  x={55 + j * 70}
                  y={s.y + 57}
                  textAnchor="middle"
                  fill={asleep ? '#8C92C4' : '#EEF0FA'}
                  fontFamily="'Azeret Mono Variable', ui-monospace, monospace"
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

      <rect x="352" y="118" width="160" height="144" rx="14" fill="#FFFFFF" />
      <rect x="352" y="118" width="160" height="144" rx="14" fill="none" stroke="#F4A300" strokeWidth="2" />
      {/* Navirack prow: a sailing boat whose hull is three stacked servers. */}
      <g transform="translate(370 134) scale(0.5)">
        <rect x="30.5" y="5" width="3" height="23" rx="1.5" fill="#252C6B" />
        <path d="M35 7 L53 27 H35 Z" fill="#F4A300" />
        <path d="M28.5 13 V27 H16 Z" fill="#252C6B" />
        <rect x="6" y="31" width="52" height="8" rx="2.5" fill="#252C6B" />
        <rect x="11" y="42" width="42" height="8" rx="2.5" fill="#252C6B" />
        <rect x="17" y="53" width="30" height="7" rx="2.5" fill="#252C6B" />
      </g>
      <text x="372" y="190" fill="#1A1D45" fontSize="15" fontWeight="600" fontFamily="'Bai Jamjuree', 'Gantari Variable', sans-serif">
        {t.home.illustrationPanel}
      </text>
      <rect x="372" y="206" width="120" height="6" rx="3" fill="#F4A300" />
      <rect x="372" y="220" width="90" height="6" rx="3" fill="#DADDEB" />
      <rect x="372" y="234" width="104" height="6" rx="3" fill="#DADDEB" />
    </svg>
  );
}
