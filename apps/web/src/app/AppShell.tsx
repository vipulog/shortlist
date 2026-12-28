import { NavLink, Outlet } from 'react-router';

const NAV_ITEMS = [
  { to: '/matches', label: 'Matches' },
  { to: '/saved', label: 'Saved' },
  { to: '/pipeline', label: 'Pipeline' },
  { to: '/archive', label: 'Archive' },
  { to: '/runs', label: 'Runs' },
  { to: '/settings', label: 'Settings' },
] as const;

export function AppShell() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <span className="text-sm font-semibold tracking-tight">Shortlist</span>
          <nav aria-label="Primary" className="flex items-center gap-4">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `text-sm transition-colors ${
                    isActive ? 'font-medium text-ink' : 'text-ink-secondary hover:text-ink'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
