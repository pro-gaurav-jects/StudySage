import { Upload } from 'lucide-react';

export type NavTab = 'ask' | 'practice' | 'notes' | 'architecture';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenUpload: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'ask', label: 'Ask' },
  { id: 'practice', label: 'Practice' },
  { id: 'notes', label: 'Notes' },
  { id: 'architecture', label: 'Architecture' },
];

export function TopBar({ activeTab, onSelectTab, onOpenUpload }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('ask')}
          className="font-display shrink-0 whitespace-nowrap text-xl font-semibold tracking-tight text-ink transition-colors hover:text-spruce focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
        >
          StudySage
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

        <button
          type="button"
          onClick={onOpenUpload}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>Upload notes</span>
        </button>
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
