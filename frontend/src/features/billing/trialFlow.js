import { startTrialNative } from '@/lib/launcherApps';

// The trial is local: no server, no network. Native decides, persists and grants; this only asks it to start.
export async function startTrial() {
  return { view: await startTrialNative(), outcome: 'started' };
}
