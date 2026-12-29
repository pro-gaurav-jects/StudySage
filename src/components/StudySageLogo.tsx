import { useId } from 'react';

interface StudySageLogoProps {
  variant?: 'app' | 'cosmic';
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { icon: 22, text: 'text-lg', gap: 'gap-2' },
  md: { icon: 28, text: 'text-xl', gap: 'gap-2.5' },
  lg: { icon: 44, text: 'text-2xl', gap: 'gap-3' },
} as const;

export function StudySageLogo({
  variant = 'app',
  size = 'md',
  showWordmark = true,
  className = '',
}: StudySageLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `ss-bg-${uid}`;
  const goldGradId = `ss-gold-${uid}`;
  const metrics = SIZE_MAP[size];

  const isCosmic = variant === 'cosmic';

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap ${metrics.gap} ${className}`}
    >
      <svg
        width={metrics.icon}
        height={metrics.icon}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(15,92,82,0.22)]"
      >
        <defs>
          <linearGradient id={bgGradId} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            {isCosmic ? (
              <>
                <stop offset="0%" stopColor="#14B8A6" />
                <stop offset="100%" stopColor="#0F5C52" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#167C6E" />
                <stop offset="100%" stopColor="#0A3F38" />
              </>
            )}
          </linearGradient>
          <linearGradient id={goldGradId} x1="16" y1="4.5" x2="16" y2="17" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
        </defs>

        {/* Architectural squircle tile */}
        <rect x="1.5" y="1.5" width="29" height="29" rx="8.5" fill={`url(#${bgGradId})`} />
        <rect
          x="2"
          y="2"
          width="28"
          height="28"
          rx="8"
          stroke="#FFFFFF"
          strokeOpacity="0.24"
          strokeWidth="1"
        />

        {/* Open manuscript folio: left page + right page */}
        <path
          d="M7 14.4C7 13.5 7.7 12.8 8.6 12.9C11.5 13.2 13.9 14.4 15.6 16.4V24.6C13.6 22.8 11.1 21.8 8.3 21.6C7.6 21.5 7 20.9 7 20.2V14.4Z"
          fill="#FFFFFF"
          fillOpacity="0.96"
        />
        <path
          d="M25 14.4C25 13.5 24.3 12.8 23.4 12.9C20.5 13.2 18.1 14.4 16.4 16.4V24.6C18.4 22.8 20.9 21.8 23.7 21.6C24.4 21.5 25 20.9 25 20.2V14.4Z"
          fill="#FFFFFF"
          fillOpacity="0.72"
        />

        {/* Rising sage leaf / scholar quill nib sprouting from the center spine */}
        <path
          d="M16 5.2C18.9 7.8 20.1 10.9 18.5 13.8C17.8 15.1 16.8 16 16 16.6C15.2 16 14.2 15.1 13.5 13.8C11.9 10.9 13.1 7.8 16 5.2Z"
          fill={`url(#${goldGradId})`}
        />

        {/* Central nib slit & citation star core */}
        <path
          d="M16 8.3V15.4"
          stroke={isCosmic ? '#0B463E' : '#0A3F38'}
          strokeWidth="1.25"
          strokeLinecap="round"
        />
        <circle cx="16" cy="11.2" r="1.25" fill="#FFFFFF" fillOpacity="0.92" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display ${metrics.text} font-semibold tracking-tight ${
            isCosmic ? 'text-white' : 'text-ink'
          }`}
        >
          Study
          <span className={isCosmic ? 'text-[#5EEAD4]' : 'text-spruce'}>Sage</span>
        </span>
      )}
    </span>
  );
}
