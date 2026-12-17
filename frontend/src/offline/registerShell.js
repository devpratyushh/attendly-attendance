export function registerOfflineShell() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { type: 'module' }).catch(() => {
      window.dispatchEvent(new Event('offline-shell-change'));
    });
  }
}
