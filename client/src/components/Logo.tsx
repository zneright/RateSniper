import { t } from '../i18n';

// The RateSniper mark: two shards that meet on a diagonal. Traced from the brand artwork.
export const MARK_A = '10,311 946,10 135,832 343,392';
export const MARK_B = '994,63 787,498 1119,580 184,885';

export function LogoMark({ className = 'h-6 w-auto' }: { className?: string }) {
  return (
    <svg viewBox="0 0 1129 895" className={className} aria-hidden>
      <polygon points={MARK_A} className="fill-[#10264a] dark:fill-[#e7f0f7]" />
      <polygon points={MARK_B} className="fill-[#0e8e62] dark:fill-[#19b07b]" />
    </svg>
  );
}

export function Logo({ size = 'md', className = '' }: { size?: 'md' | 'lg'; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark className={size === 'lg' ? 'h-7 w-auto' : 'h-[22px] w-auto'} />
      <span className={`${size === 'lg' ? 'text-[19px]' : 'text-[17px]'} font-bold tracking-tight`}>RateSniper</span>
    </span>
  );
}

// The two shards drifting apart and snapping back together, for anything that loads.
export function LogoLoader({ label = t('Loading'), className = '' }: { label?: string; className?: string }) {
  return (
    <span role="status" className={`inline-flex flex-col items-center gap-3 text-[13px] text-muted ${className}`}>
      <svg viewBox="-200 -200 1529 1295" className="h-9 w-auto overflow-visible" aria-hidden>
        <polygon points={MARK_A} className="logo-loader-a fill-[#10264a] dark:fill-[#e7f0f7]" />
        <polygon points={MARK_B} className="logo-loader-b fill-[#0e8e62] dark:fill-[#19b07b]" />
      </svg>
      {label}
    </span>
  );
}
