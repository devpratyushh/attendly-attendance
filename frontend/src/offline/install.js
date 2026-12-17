// Listen before authentication finishes so the browser's one-time installation
// event remains available when the teacher workspace mounts.
const subscribers = new Set();
const displayMode = window.matchMedia('(display-mode: standalone)');
let state = { installed: displayMode.matches || navigator.standalone === true, prompt: null, busy: false };
const update = patch => { state = { ...state, ...patch }; subscribers.forEach(callback => callback()); };
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  update({ prompt: event });
});
window.addEventListener('appinstalled', () => update({ installed: true, prompt: null, busy: false }));
displayMode.addEventListener('change', event => update({ installed: event.matches || navigator.standalone === true }));

export const subscribeInstall = callback => { subscribers.add(callback); return () => subscribers.delete(callback); };
export const installSnapshot = () => state;
export async function promptInstall() {
  const event = state.prompt;
  if (!event || state.busy) return false;
  update({ busy: true, prompt: null });
  try {
    await event.prompt();
    await event.userChoice;
    // Only appinstalled or display-mode confirms installation, not acceptance.
    return true;
  } finally { update({ busy: false }); }
}
