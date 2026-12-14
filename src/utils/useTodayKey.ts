import { useEffect, useState } from 'react';
import { formatDateKey } from './date';

export function useTodayKey() {
  const [key, setKey] = useState(() => formatDateKey(new Date()));
  useEffect(() => {
    const update = () => setKey(formatDateKey(new Date()));
    const now = new Date();
    const timer = setTimeout(update, new Date().setHours(24, 0, 0, 0) - now.getTime() + 50);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, [key]);
  return key;
}
