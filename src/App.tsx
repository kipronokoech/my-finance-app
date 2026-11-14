import { useEffect, useLayoutEffect, type ComponentType } from 'react';
import { ConfirmProvider, ToastProvider } from './components/feedback';
import { Layout } from './components/Layout';
import { TxEditorProvider, useTxEditor } from './components/TxEditor';
import { useRoute } from './lib/router';
import { StoreProvider, useStore } from './lib/store';
import { useResolvedTheme } from './lib/theme';
import Accounts from './pages/Accounts';
import Budgets from './pages/Budgets';
import Currencies from './pages/Currencies';
import Dashboard from './pages/Dashboard';
import Goals from './pages/Goals';
import Insights from './pages/Insights';
import Onboarding from './pages/Onboarding';
import Recurring from './pages/Recurring';
import Settings from './pages/Settings';
import Templates from './pages/Templates';
import Transactions from './pages/Transactions';

const PAGES: Record<string, ComponentType> = {
  '/': Dashboard,
  '/transactions': Transactions,
  '/accounts': Accounts,
  '/budgets': Budgets,
  '/goals': Goals,
  '/recurring': Recurring,
  '/insights': Insights,
  '/templates': Templates,
  '/currencies': Currencies,
  '/settings': Settings,
};

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/transactions': 'Transactions',
  '/accounts': 'Accounts',
  '/budgets': 'Budgets',
  '/goals': 'Goals',
  '/recurring': 'Bills & recurring',
  '/insights': 'Insights',
  '/templates': 'Templates',
  '/currencies': 'Currencies',
  '/settings': 'Settings',
};

/** Applies theme and privacy mode to <html>, so CSS can react to them. */
function DocumentAttributes() {
  const theme = useResolvedTheme();
  const { privacy } = useStore().state.settings;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.privacy = privacy ? 'on' : 'off';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1a1a19' : '#fcfcfb');
  }, [theme, privacy]);
  return null;
}

/** "N" opens the new-transaction form from anywhere. */
function KeyboardShortcuts() {
  const openTx = useTxEditor();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('.overlay')) return;
      e.preventDefault();
      openTx();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openTx]);
  return null;
}

function Router() {
  const { state } = useStore();
  const route = useRoute();

  useEffect(() => {
    document.title = state.settings.onboarded ? `${TITLES[route.path] ?? 'Not found'} · My Wallet` : 'Welcome · My Wallet';
  }, [route.path, state.settings.onboarded]);

  if (!state.settings.onboarded) return <Onboarding />;

  const Page = PAGES[route.path] ?? Dashboard;
  return (
    <Layout path={route.path}>
      <Page key={`${route.path}?${route.params.toString()}`} />
    </Layout>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <ConfirmProvider>
          <TxEditorProvider>
            <DocumentAttributes />
            <KeyboardShortcuts />
            <Router />
          </TxEditorProvider>
        </ConfirmProvider>
      </ToastProvider>
    </StoreProvider>
  );
}
