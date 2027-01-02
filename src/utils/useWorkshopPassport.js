import { useCallback, useEffect, useRef, useState } from 'react';
import { PASSPORT_KEY, readPassport, updatePassport } from './workshopPlay';
import catalog from '../data/workshops.json';

function load() {
  try { return { data: readPassport(localStorage.getItem(PASSPORT_KEY), catalog), temporary: false }; }
  catch { return { data: readPassport(null, catalog), temporary: true }; }
}

export default function useWorkshopPassport() {
  const [state, setState] = useState(load);
  const latest = useRef(state.data);
  useEffect(() => {
    const sync = event => {
      if (event.key !== PASSPORT_KEY && event.key !== null) return;
      const next = load();
      latest.current = next.data;
      setState(next);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const record = useCallback((key, id) => {
    const data = updatePassport(latest.current, key, id);
    if (data === latest.current) return;
    latest.current = data;
    // Save synchronously because Start workshop may navigate in the same tab.
    let temporary = false;
    try { localStorage.setItem(PASSPORT_KEY, JSON.stringify(data)); }
    catch { temporary = true; }
    setState({ data, temporary });
  }, []);
  return { ...state, record };
}
