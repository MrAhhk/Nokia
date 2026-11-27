import { forwardRef, lazy, Suspense, useImperativeHandle, useRef, useState } from 'react';
import { Image, LayoutGrid, Keyboard, Sparkles, ChevronRight, Check } from 'lucide-react';
import { APPEARANCES } from './appearanceStorage';
import MiniscreenClock from '@/components/MiniscreenClock';
import KeyboardColorFeature from './KeyboardColorFeature';
const ThemeFeature = lazy(() => import('./ThemeFeature'));

const KEYBOARD_COLOR_META = {
  black: { label: 'Obsidian Black', swatch: '#1c1e1f' },
  silver: { label: 'Classic Silver', swatch: '#cfd4d8' },
  white: { label: 'Pearl White', swatch: '#f2f3ee' },
  blue: { label: 'Nokia Blue', swatch: '#1e3a6e' },
  red: { label: 'Ruby Red', swatch: '#8b1e24' },
  gold: { label: 'Champagne Gold', swatch: '#c9a653' },
};

const CustomizationFeature = forwardRef(({
  appearance,
  onChange,
  onExit,
  currentTime,
  keyboardColor = 'black',
  onKeyboardColorChange,
  adGated = false,
  onOpenRemoveAds,
}, ref) => {
  const [colorsOpen, setColorsOpen] = useState(false);
  const [themeMode, setThemeMode] = useState(null);
  const themeRef = useRef(null);
  const colorRef = useRef(null);
  const [selected, setSelected] = useState(Math.max(0, APPEARANCES.indexOf(appearance)));
  const [keypadFocus, setKeypadFocus] = useState(false);
  const [message, setMessage] = useState('');
  const showUpsell = Boolean(adGated && onOpenRemoveAds);
  const totalItems = showUpsell ? 6 : 5;
  const kbMeta = KEYBOARD_COLOR_META[keyboardColor] || {
    label: keyboardColor ? keyboardColor[0].toUpperCase() + keyboardColor.slice(1) : 'Black',
    swatch: '#1c1e1f',
  };

  const choose = (value) => {
    setSelected(APPEARANCES.indexOf(value));
    setMessage(onChange(value) ? '' : 'Applied for now. Storage is unavailable.');
  };

  const activate = (index) => {
    if (index === 0 || index === 1) choose(APPEARANCES[index]);
    else if (index === 2) setColorsOpen(true);
    else if (index === 3) setThemeMode('wallpaper');
    else if (index === 4) setThemeMode('icons');
    else if (index === 5 && onOpenRemoveAds) onOpenRemoveAds();
  };

  useImperativeHandle(ref, () => ({
    handleKey(key) {
      if (themeMode) return themeRef.current?.handleKey(key) ?? false;
      if (colorsOpen) return colorRef.current?.handleKey(key) ?? false;
      if (['UP', 'LEFT', 'DOWN', 'RIGHT', '2', '4', '6', '8'].includes(key)) {
        const step = ['UP', 'LEFT', '2', '4'].includes(key) ? -1 : 1;
        setKeypadFocus(true);
        setSelected(index => (index + step + totalItems) % totalItems);
        return true;
      }
      if (['SELECT', 'SEND', 'GREEN', '5', 'SOFT_CENTER'].includes(key)) {
        activate(selected);
        return true;
      }
      if (['SOFT_RIGHT', 'HASH', 'BACK'].includes(key)) { onExit(); return true; }
      return false;
    },
  }));

  if (themeMode) {
    return (
      <Suspense fallback={null}>
        <ThemeFeature
          ref={themeRef}
          mode={themeMode}
          adGated={adGated}
          onOpenRemoveAds={onOpenRemoveAds}
          onExit={() => { setKeypadFocus(false); setThemeMode(null); }}
        />
      </Suspense>
    );
  }
  if (colorsOpen) {
    return (
      <KeyboardColorFeature
        ref={colorRef}
        color={keyboardColor}
        onChange={onKeyboardColorChange}
        currentTime={currentTime}
        onExit={() => { setKeypadFocus(false); setColorsOpen(false); }}
      />
    );
  }

  return (
    <div className="lcd-screen lcd-list-screen customization-screen" data-testid="screen-customization" onPointerDown={() => setKeypadFocus(false)}>
      <header className="customization-header">
        <h2 className="customization-heading">Customization</h2>
        <MiniscreenClock currentTime={currentTime} />
      </header>

      <div className="customization-body">
        <div className="customization-section-label">Phone shell</div>
        <div className="customization-shell-grid" role="radiogroup" aria-label="Phone appearance">
          {APPEARANCES.map((value, index) => {
            const active = appearance === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`appearance-${value}`}
                className={`customization-choice customization-shell-card ${active ? 'is-active' : ''} ${keypadFocus && selected === index ? 'is-focused' : ''}`}
                onClick={() => { setKeypadFocus(false); choose(value); }}
              >
                <span className={`customization-preview customization-preview--${value}`} aria-hidden="true" />
                <span className="customization-shell-title">
                  {value === 'nokia' ? 'Nokia Original' : 'Sidephone Classic'}
                </span>
                <span className="customization-check" aria-hidden="true">
                  {active ? <Check size={13} strokeWidth={2.5} /> : '○'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="customization-section-label">Look &amp; style</div>
        <div className="customization-actions">
          <button
            type="button"
            className={`customization-choice customization-action-card ${keypadFocus && selected === 2 ? 'is-focused' : ''}`}
            onClick={() => { setKeypadFocus(false); setSelected(2); setColorsOpen(true); }}
            data-testid="open-keyboard-color"
          >
            <span className="customization-icon-box" aria-hidden="true">
              <Keyboard size={16} strokeWidth={1.9} />
              <span className="customization-swatch-dot" style={{ backgroundColor: kbMeta.swatch }} />
            </span>
            <span className="customization-action-text">
              <strong>Keyboard color</strong>
              <small>{kbMeta.label}</small>
            </span>
            <span className="customization-check" aria-hidden="true"><ChevronRight size={16} /></span>
          </button>

          <button
            type="button"
            className={`customization-choice customization-action-card ${keypadFocus && selected === 3 ? 'is-focused' : ''}`}
            onClick={() => { setKeypadFocus(false); setSelected(3); setThemeMode('wallpaper'); }}
            data-testid="open-miniscreen-theme"
          >
            <span className="customization-icon-box" aria-hidden="true">
              <Image size={16} strokeWidth={1.9} />
            </span>
            <span className="customization-action-text">
              <strong>Miniscreen theme</strong>
              <small>{adGated ? 'Wallpapers & photos · 1 ad / unlock' : 'Wallpapers & custom photos'}</small>
            </span>
            <span className="customization-check" aria-hidden="true"><ChevronRight size={16} /></span>
          </button>

          <button
            type="button"
            className={`customization-choice customization-action-card ${keypadFocus && selected === 4 ? 'is-focused' : ''}`}
            onClick={() => { setKeypadFocus(false); setSelected(4); setThemeMode('icons'); }}
            data-testid="open-icon-style"
          >
            <span className="customization-icon-box" aria-hidden="true">
              <LayoutGrid size={16} strokeWidth={1.9} />
            </span>
            <span className="customization-action-text">
              <strong>Icon style</strong>
              <small>Home screen shortcut icons</small>
            </span>
            <span className="customization-check" aria-hidden="true"><ChevronRight size={16} /></span>
          </button>

          {showUpsell && (
            <button
              type="button"
              className={`customization-choice customization-upsell-card ${keypadFocus && selected === 5 ? 'is-focused' : ''}`}
              onClick={() => { setKeypadFocus(false); setSelected(5); onOpenRemoveAds(); }}
              data-testid="customization-remove-ads"
            >
              <span className="customization-icon-box customization-icon-box--upsell" aria-hidden="true">
                <Sparkles size={15} strokeWidth={2} />
              </span>
              <span className="customization-action-text">
                <strong>Remove ads forever</strong>
                <small>Lifetime · Unlimited themes &amp; photos</small>
              </span>
              <span className="customization-check" aria-hidden="true"><ChevronRight size={16} /></span>
            </button>
          )}
        </div>
      </div>

      {message && <p className="customization-message" role="status">{message}</p>}
      <div className="lcd-list-softkeys">
        <span>↑ ↓</span>
        <button type="button" onClick={() => activate(selected)}>{selected >= 2 ? 'Open' : 'Apply'}</button>
        <button type="button" onClick={onExit}>Back</button>
      </div>
    </div>
  );
});

export default CustomizationFeature;
