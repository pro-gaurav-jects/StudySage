import { LogOut, Moon, Sun, Upload } from 'lucide-react';
import type { AuthUser } from '../lib/auth';
import { StudySageLogo } from './StudySageLogo';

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
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-2 px-3 sm:px-4 md:gap-3 lg:gap-5 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          aria-label="StudySage home"
          className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
        >
          <StudySageLogo variant="app" size="md" />
        </button>

        <nav aria-label="Primary" className="hidden min-w-0 items-center gap-1 md:flex lg:gap-1.5 xl:gap-2">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`thick-glass-btn inline-flex h-9 shrink-0 items-center justify-center rounded-xl px-2.5 text-xs font-semibold whitespace-nowrap lg:px-3.5 lg:text-sm xl:px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2 ${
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

        <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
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
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-spruce/40 bg-spruce/90 px-2.5 text-xs font-semibold text-white shadow-[inset_0_1.5px_0_rgba(255,255,255,0.35),inset_0_-2.5px_0_rgba(0,0,0,0.28),0_5px_12px_-3px_rgba(15,92,82,0.35)] backdrop-blur-md transition-all hover:-translate-y-px hover:bg-spruce-hover lg:gap-2 lg:px-3.5 lg:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">Upload notes</span>
            <span className="lg:hidden">Upload</span>
          </button>

          {user && (
            <div className="flex shrink-0 items-center gap-1.5">
              <div
                title={user.email ?? userLabel}
                className="hidden items-center gap-2 rounded-lg border border-line bg-surface-subtle/70 px-2.5 py-1.5 xl:flex"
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
                className="thick-glass-btn inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Compact mobile navigation row with wrapping so smaller screens never require sideways scrolling */}
      <nav
        aria-label="Mobile"
        className="flex flex-wrap items-center justify-center gap-1.5 border-t border-line/60 px-3 py-2 md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`thick-glass-btn inline-flex h-8 shrink-0 items-center justify-center rounded-xl px-3 text-xs font-semibold whitespace-nowrap ${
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
