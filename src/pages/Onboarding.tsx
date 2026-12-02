import { useMemo, useState } from 'react';
import { ShieldCheck, Sparkles, Wallet } from 'lucide-react';
import { ChipIcon, Field } from '../components/ui';
import { emptyState, uid } from '../lib/defaults';
import { allCurrencies, currencyName, guessCurrency, prefersWholeUnits } from '../lib/money';
import { isNativeApp } from '../lib/native';
import { buildDemoState } from '../lib/seed';
import { useStore } from '../lib/store';

export default function Onboarding() {
  const { state, dispatch } = useStore();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState(guessCurrency);
  const [mode, setMode] = useState<'demo' | 'fresh'>('demo');
  const currencies = useMemo(allCurrencies, []);

  const start = async () => {
    const settings = { ...state.settings, name: name.trim(), baseCurrency: currency, hideDecimals: prefersWholeUnits(currency), onboarded: true };
    if (mode === 'demo') {
      if (!(await dispatch({ type: 'state/replace', state: buildDemoState(settings) }))) return;
      return;
    }
    const fresh = emptyState();
    if (!(await dispatch({
      type: 'state/replace',
      state: {
        ...fresh,
        settings,
        accounts: [{ id: uid(), name: 'Cash', type: 'cash', currency, openingBalance: 0, color: 3, archived: false, createdAt: Date.now() }],
      },
    }))) return;
  };

  return (
    <div className="onboarding">
      <form
        className="card onboarding-card"
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <span className="brand-mark" style={{ width: 44, height: 44, borderRadius: 13 }}>
          <Wallet size={24} />
        </span>
        <div>
          <h1>Welcome to My Wallet</h1>
          <p className="secondary" style={{ marginTop: 6 }}>
            Track spending, set budgets and grow your savings. Everything stays on this device.
          </p>
        </div>

        <Field label="Your name (optional)">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="What should we call you?" autoFocus maxLength={40} />
        </Field>

        <Field label="Main currency" hint="Totals, budgets and goals use this. You can hold other currencies too.">
          <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c} · {currencyName(c)}
              </option>
            ))}
          </select>
        </Field>

        <div className="field">
          <span className="field-label">How would you like to start?</span>
          <div className="stack" style={{ gap: 8 }}>
            <button type="button" className="choice" aria-pressed={mode === 'demo'} onClick={() => setMode('demo')}>
              <ChipIcon icon={Sparkles} color={6} size="sm" />
              <span>
                <span className="title">Explore with sample data</span>
                <span className="desc" style={{ display: 'block' }}>
                  Six months of realistic activity so you can see everything working. Clear it any time from Settings.
                </span>
              </span>
            </button>
            <button type="button" className="choice" aria-pressed={mode === 'fresh'} onClick={() => setMode('fresh')}>
              <ChipIcon icon={Wallet} color={0} size="sm" />
              <span>
                <span className="title">Start fresh</span>
                <span className="desc" style={{ display: 'block' }}>
                  Begin with an empty wallet and a Cash account. Add your own accounts next.
                </span>
              </span>
            </button>
          </div>
        </div>

        <button type="submit" className="btn primary block" style={{ height: 44 }}>
          Get started
        </button>

        <p className="row muted" style={{ fontSize: 12.5, gap: 8 }}>
          <ShieldCheck size={16} style={{ flex: 'none' }} />
          No sign-up, no servers. Your data is saved {isNativeApp() ? 'on this phone' : 'in this browser'} only, so export a backup from Settings now and then.
        </p>
      </form>
    </div>
  );
}
