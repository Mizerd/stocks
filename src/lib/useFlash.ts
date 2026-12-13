import { useEffect, useRef, useState } from 'react';

export function useFlash(value: number) {
  const previous = useRef(value);
  const [flash, setFlash] = useState({ className: '', tick: 0 });

  useEffect(() => {
    if (value === previous.current) return;
    const className = value > previous.current ? 'flash up' : 'flash dn';
    previous.current = value;
    setFlash((old) => ({ className, tick: old.tick + 1 }));
  }, [value]);

  return flash;
}
