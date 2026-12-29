import { LogOut, Moon, Sun, Upload } from 'lucide-react';
import type { AuthUser } from '../lib/auth';

export type NavTab = 'home' | 'ask' | 'practice' | 'groups' | 'workspace';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenUpload: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  user: AuthUser | null;
  onSignOut: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'ask', label: 'Ask' },
  { id: 'practice', label: 'Practice' },
  { id: 'groups', label: 'Groups' },
  { id: 'workspace', label: 'Workspace' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onOpenUpload,
  theme,
  onToggleTheme,
  user,
  onSignOut,
}: TopBarProps) {
  const userLabel = user?.displayName?.trim() || user?.email?.trim() || 'Signed in';
  const initial = userLabel.charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-surface/75 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-4 px-4 sm:gap-6 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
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

        <nav aria-label="Primary" className="hidden items-center gap-2 md:flex">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`thick-glass-btn inline-flex h-9 shrink-0 items-center justify-center rounded-xl px-4 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2 ${
                  isActive
                    ? 'thick-glass-btn-active'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {item.label}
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
            className="thick-glass-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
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
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-spruce/40 bg-spruce/90 px-3.5 text-sm font-semibold text-white shadow-[inset_0_1.5px_0_rgba(255,255,255,0.35),inset_0_-2.5px_0_rgba(0,0,0,0.28),0_5px_12px_-3px_rgba(15,92,82,0.35)] backdrop-blur-md transition-all hover:-translate-y-px hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Upload notes</span>
            <span className="sm:hidden">Upload</span>
          </button>

          {user && (
            <div className="flex items-center gap-1.5 pl-1">
              <div
                title={user.email ?? userLabel}
                className="hidden items-center gap-2 rounded-lg border border-line bg-surface-subtle/70 px-2.5 py-1.5 lg:flex"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                ) : (
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-spruce text-[11px] font-semibold text-white">
                    {initial}
                  </span>
                )}
                <span className="max-w-[120px] truncate text-xs font-medium text-ink">
                  {userLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="thick-glass-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Compact mobile thick-glass navigation row keeping sticky height under 15% */}
      <nav
        aria-label="Mobile"
        className="flex items-center gap-2 overflow-x-auto border-t border-line/60 px-3 py-2 md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`thick-glass-btn inline-flex h-8 shrink-0 items-center justify-center rounded-xl px-3.5 text-xs font-semibold whitespace-nowrap ${
                isActive
                  ? 'thick-glass-btn-active'
                  : 'text-ink-secondary hover:text-ink'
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
