import { useEffect, useState } from 'react';
import { useStore } from './store';

const query = () => window.matchMedia('(prefers-color-scheme: dark)');

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() => query().matches);
  useEffect(() => {
    const mq = query();
    const onChange = () => setDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return dark;
}

/** The theme actually in effect, after resolving "system". */
export function useResolvedTheme(): 'light' | 'dark' {
  const pref = useStore().state.settings.theme;
  const systemDark = useSystemDark();
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
}
