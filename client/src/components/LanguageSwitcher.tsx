import { LANGS, setLang, t, useLang, type Lang } from '../i18n';
import { cx } from './ui';

export function LanguageSwitcher({ className = '', compact }: { className?: string; compact?: boolean }) {
  const lang = useLang();
  return (
    <label className={cx('relative inline-flex h-9 items-center rounded-full text-muted hover:text-fg', className)}>
      <span className="sr-only">{t('Language')}</span>
      <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-2.5 size-4" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M3.5 12h17M12 3.5c2.5 2.6 3.7 5.4 3.7 8.5s-1.2 5.9-3.7 8.5c-2.5-2.6-3.7-5.4-3.7-8.5s1.2-5.9 3.7-8.5Z" />
      </svg>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
        className="h-9 cursor-pointer appearance-none rounded-full bg-transparent pr-2.5 pl-8 text-[13px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-accent/20"
      >
        {LANGS.map((l) => (
          <option key={l.id} value={l.id}>
            {compact ? l.id.toUpperCase() : l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
