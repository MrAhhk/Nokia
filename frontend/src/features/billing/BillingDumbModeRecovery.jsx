import { useCallback, useRef, useState } from 'react';
import NokiaFrame from '@/components/NokiaFrame';
import DumbModeFeature from '@/features/dumbMode/DumbModeFeature';
import { loadAppearance } from '@/features/customization/appearanceStorage';
import { loadSoundSettings } from '@/features/sound/soundStorage';
import { playKeypadTone } from '@/features/sound/nokiaAudioEngine';

// Local Dumb Mode exit survives access expiry; never scans apps or starts a lock.
export default function BillingDumbModeRecovery({ onExit }) {
  const [appearance] = useState(loadAppearance);
  const feature = useRef(null);
  const handleKey = useCallback(key => {
    const settings = loadSoundSettings();
    playKeypadTone(key, settings.keypadTone, settings.volume, settings.vibrate);
    return feature.current?.handleKey(key);
  }, []);
  return <NokiaFrame appearance={appearance} onKeypadPress={handleKey}>
    <DumbModeFeature ref={feature} recoveryOnly onExit={onExit} />
  </NokiaFrame>;
}
