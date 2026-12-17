import { useState, useSyncExternalStore } from 'react';
import { installSnapshot, promptInstall, subscribeInstall } from '../offline/install';
import Dialog from './Dialog';
import Icon from './Icon';

export default function InstallApp() {
  const install = useSyncExternalStore(subscribeInstall, installSnapshot);
  const [guide, setGuide] = useState(false);
  if (install.installed) return null;
  return <>
    <button className="install-app-button" disabled={install.busy} onClick={async () => {
      if (!install.prompt) { setGuide(true); return; }
      try { await promptInstall(); } catch { setGuide(true); }
    }} aria-label="Install Attendly"><Icon name="install" size={18}/><span>{install.busy ? 'Installing…' : 'Install'}</span></button>
    {guide && <Dialog title="Install Attendly" description="Keep Attendly on your home screen for your next class." onClose={() => setGuide(false)}>
      <div className="install-guide"><h3>Android</h3><p>Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, then follow the browser’s instructions.</p><h3>iPhone or iPad</h3><p>Open Attendly in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p><h3>Before going offline</h3><p>Sign in on this device and wait for <strong>Available offline</strong>. Your assigned classes and the app must finish saving first. Photos are saved privately on this device; recognition and official confirmation happen when the server is reachable.</p></div>
      <button className="btn btn-primary btn-full" onClick={() => setGuide(false)}>Got it</button>
    </Dialog>}
  </>;
}
