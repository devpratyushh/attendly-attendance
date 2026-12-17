import { useEffect, useState } from 'react';
import { api } from '../api';
import { offlineModules } from './client';
import { latestBiometricUpdates } from './biometrics';

const reviewStates = new Set(['capturing', 'needs_review', 'failed', 'auth_required']);

export default function useWorkspaceAttention(user, canReviewBiometrics) {
  const { id, role, roll_no: rollNo } = user;
  const [biometrics, setBiometrics] = useState(null);
  const [captures, setCaptures] = useState(null);
  useEffect(() => {
    if (!canReviewBiometrics && (role !== 'student' || !rollNo)) return;
    let alive = true;
    let controller;
    const refresh = async () => {
      if (!navigator.onLine || document.hidden) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const { signal } = request;
      const timeout = setTimeout(() => request.abort(), 15000);
      try {
        const count = canReviewBiometrics
          ? await api.getPendingBiometricCount(signal)
          : latestBiometricUpdates(await api.getBiometricStatus(rollNo, signal)).filter(photo => photo.status === 'rejected').length;
        if (alive && !signal.aborted) setBiometrics({ id, count });
      } catch { /* Retain the last successful count until the next refresh. */ }
      finally { clearTimeout(timeout); }
    };
    const events = ['focus', 'online', 'biometric-status-change'];
    events.forEach(event => window.addEventListener(event, refresh));
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 30000);
    refresh();
    return () => {
      alive = false;
      controller?.abort();
      clearInterval(timer);
      events.forEach(event => window.removeEventListener(event, refresh));
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [id, role, rollNo, canReviewBiometrics]);

  useEffect(() => {
    if (role !== 'teacher') return;
    let version = 0;
    const refresh = async () => {
      const current = ++version;
      try {
        const { store } = await offlineModules();
        const jobs = await store.jobs(id);
        if (current === version) setCaptures({ id, count: jobs.filter(job => reviewStates.has(job.state)).length });
      } catch { /* Device Status reports storage failures. */ }
    };
    refresh();
    window.addEventListener('attendance-queue', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      version++;
      window.removeEventListener('attendance-queue', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [id, role]);

  const notices = {};
  if (biometrics?.id === id && biometrics.count > 0) {
    const count = biometrics.count;
    notices[canReviewBiometrics ? 'biometrics' : 'biometric'] = canReviewBiometrics
      ? `${count} photo${count === 1 ? '' : 's'} awaiting approval`
      : `${count} photo${count === 1 ? ' needs' : 's need'} a retake`;
  }
  if (role === 'teacher' && captures?.id === id && captures.count > 0) {
    const count = captures.count;
    notices.attendance = `${count} capture${count === 1 ? ' needs' : 's need'} attention`;
  }
  return notices;
}
