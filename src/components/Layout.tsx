import { useState, type ReactNode } from 'react';
import {
  ArrowLeftRight, CalendarClock, ChartColumn, Coins, Eye, EyeOff, Gauge, LayoutDashboard, Menu, Moon, Plus,
  Settings as SettingsIcon, Sun, Target, Wallet, Zap, type LucideIcon,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { useResolvedTheme } from '../lib/theme';
import { useTxEditor } from './TxEditor';
import { Modal } from './ui';

interface NavItem {
  path: string;
  label: string;
  short?: string;
  icon: LucideIcon;
}

export const NAV: NavItem[] = [
  { path: '/', label: 'Overview', short: 'Home', icon: LayoutDashboard },
  { path: '/transactions', label: 'Transactions', short: 'Activity', icon: ArrowLeftRight },
  { path: '/accounts', label: 'Accounts', icon: Wallet },
  { path: '/budgets', label: 'Budgets', icon: Gauge },
  { path: '/goals', label: 'Goals', icon: Target },
  { path: '/recurring', label: 'Bills & recurring', icon: CalendarClock },
  { path: '/insights', label: 'Insights', icon: ChartColumn },
  { path: '/templates', label: 'Templates', icon: Zap },
  { path: '/currencies', label: 'Currencies', icon: Coins },
  { path: '/settings', label: 'Settings', icon: SettingsIcon },
];

const MOBILE_TABS = ['/', '/transactions', '/budgets', '/goals'];

function BrandMark() {
  return (
    <span className="brand-mark">
      <Wallet size={17} strokeWidth={2.2} />
    </span>
  );
}

function PrivacyButton({ withLabel }: { withLabel?: boolean }) {
  const { state, dispatch } = useStore();
  const on = state.settings.privacy;
  const Icon = on ? EyeOff : Eye;
  return (
    <button
      type="button"
      className={`btn ghost ${withLabel ? 'block' : 'icon'}`}
      style={withLabel ? { justifyContent: 'flex-start' } : undefined}
      onClick={() => dispatch({ type: 'settings/update', patch: { privacy: !on } })}
      aria-pressed={on}
      aria-label={on ? 'Show amounts' : 'Hide amounts'}
      title={on ? 'Show amounts' : 'Hide amounts'}
    >
      <Icon size={18} />
      {withLabel && (on ? 'Show amounts' : 'Hide amounts')}
    </button>
  );
}

function ThemeButton({ withLabel }: { withLabel?: boolean }) {
  const { dispatch } = useStore();
  const isDark = useResolvedTheme() === 'dark';
  const Icon = isDark ? Sun : Moon;
  return (
    <button
      type="button"
      className={`btn ghost ${withLabel ? 'block' : 'icon'}`}
      style={withLabel ? { justifyContent: 'flex-start' } : undefined}
      onClick={() => dispatch({ type: 'settings/update', patch: { theme: isDark ? 'light' : 'dark' } })}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Light mode' : 'Dark mode'}
    >
      <Icon size={18} />
      {withLabel && (isDark ? 'Light mode' : 'Dark mode')}
    </button>
  );
}

export function Layout({ path, children }: { path: string; children: ReactNode }) {
  const openTx = useTxEditor();
  const [moreOpen, setMoreOpen] = useState(false);
  const active = (p: string) => (p === '/' ? path === '/' : path.startsWith(p));

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <BrandMark />
          My Wallet
        </div>
        <button type="button" className="btn primary block btn-add" onClick={() => openTx()}>
          <Plus size={18} /> Add transaction
          <span className="kbd" style={{ marginLeft: 'auto', background: 'transparent', color: 'inherit', borderColor: 'rgba(255,255,255,0.4)' }}>
            N
          </span>
        </button>
        <nav className="stack" style={{ gap: 2 }}>
          {NAV.map(({ path: p, label, icon: Icon }) => (
            <a key={p} href={`#${p}`} className="nav-link" aria-current={active(p) ? 'page' : undefined}>
              <Icon size={18} />
              {label}
            </a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <PrivacyButton withLabel />
          <ThemeButton withLabel />
        </div>
      </aside>

      <div className="main">
        <div className="mobile-topbar">
          <div className="brand" style={{ padding: 0 }}>
            <BrandMark />
            My Wallet
          </div>
          <div className="row" style={{ gap: 4 }}>
            <PrivacyButton />
            <ThemeButton />
          </div>
        </div>
        <main className="page">{children}</main>
      </div>

      <button type="button" className="fab" onClick={() => openTx()} aria-label="Add transaction">
        <Plus size={26} />
      </button>

      <nav className="bottom-nav" aria-label="Main navigation">
        {NAV.filter((n) => MOBILE_TABS.includes(n.path)).map(({ path: p, label, short, icon: Icon }) => (
          <a key={p} href={`#${p}`} aria-current={active(p) ? 'page' : undefined}>
            <Icon size={21} />
            {short ?? label}
          </a>
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-current={NAV.some((n) => !MOBILE_TABS.includes(n.path) && active(n.path)) ? 'page' : undefined}
        >
          <Menu size={21} />
          More
        </button>
      </nav>

      {moreOpen && (
        <Modal title="More" onClose={() => setMoreOpen(false)} size="sm">
          <nav className="menu-sheet" onClick={() => setMoreOpen(false)}>
            {NAV.filter((n) => !MOBILE_TABS.includes(n.path)).map(({ path: p, label, icon: Icon }) => (
              <a key={p} href={`#${p}`} className="nav-link" aria-current={active(p) ? 'page' : undefined}>
                <Icon size={18} />
                {label}
              </a>
            ))}
          </nav>
        </Modal>
      )}
    </div>
  );
}
