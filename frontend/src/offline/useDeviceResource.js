import { useEffect, useState } from 'react';
import { cacheWorkspace, readWorkspace } from './client';

// Local reads never wait for a request timeout. Authorization failures still
// replace cached data; only transport failures permit continued offline use.
export function useDeviceResource(owner, key, load) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (owner == null || !key) return;
    let active = true;
    let generation = 0;
    const refresh = async () => {
      const current = ++generation;
      const cached = await readWorkspace(owner, key).catch(() => null);
      if (!active || current !== generation) return;
      if (cached !== null) setState({ owner, key, data: cached, cached: true });
      try {
        const data = await load();
        if (!active || current !== generation) return;
        setState({ owner, key, data, cached: false });
        await cacheWorkspace(owner, key, data).catch(()=>{});
      } catch (error) {
        if (!active || current !== generation) return;
        if(error.status)await cacheWorkspace(owner,key,null).catch(()=>{});
        if (error.status || cached === null) setState({ owner, key, error: error.message, data: null });
      }
    };
    refresh();
    window.addEventListener('online', refresh);
    return () => { active = false; window.removeEventListener('online', refresh); };
  }, [owner, key, load]);
  return state?.owner === owner && state?.key === key ? state : null;
}
