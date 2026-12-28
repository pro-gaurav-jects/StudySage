import { Moon, Sun, Upload } from 'lucide-react';

export type NavTab = 'ask' | 'practice' | 'notes' | 'architecture';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenUpload: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'ask', label: 'Ask' },
  { id: 'practice', label: 'Practice' },
  { id: 'notes', label: 'Notes' },
  { id: 'architecture', label: 'Architecture' },
];

export function TopBar({ activeTab, onSelectTab, onOpenUpload, theme, onToggleTheme }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('ask')}
          className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap font-display text-xl font-semibold tracking-tight text-ink transition-colors hover:text-spruce focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0 text-spruce"
          >
            <rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor" />
            <path
              d="M7.5 8.5h4.2c1.1 0 1.8.6 1.8 1.6v6.4c0-.6-.7-1.1-1.6-1.1H7.5V8.5Z"
              fill="#FFFFFF"
            />
            <path
              d="M16.5 8.5h-2.1c-.4 0-.7.2-.9.5v7.5c.2-.5.8-1.1 1.6-1.1h1.4V8.5Z"
              fill="#FFFFFF"
              fillOpacity="0.72"
            />
          </svg>
          <span>StudySage</span>
        </button>

        <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative shrink-0 whitespace-nowrap py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2 ${
                  isActive
                    ? 'text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-spruce"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark reading theme'}
            title={theme === 'dark' ? 'Light mode' : 'Night reading mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-spruce px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2 sm:px-4"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Upload notes</span>
            <span className="sm:hidden">Upload</span>
          </button>
        </div>
      </div>

      {/* Compact mobile navigation row keeping sticky height well under 15% */}
      <nav
        aria-label="Mobile"
        className="flex items-center gap-5 overflow-x-auto border-t border-line px-4 md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`shrink-0 whitespace-nowrap border-b-2 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-spruce text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
