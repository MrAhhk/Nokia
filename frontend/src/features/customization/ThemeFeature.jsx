import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import catalog from './themeCatalog.json';
import { useMiniscreenTheme, assetUrl } from './ThemeProvider';
import { ICON_SETS, cropRect } from './themeState';
import { importPhotoFile, loadPhoto, renderPhotoCrop } from './photoImport';
import { isNativeLauncher, pickMiniscreenPhoto, prepareRewardedAdFree, releaseRewardedAdFree, showRewardedUnlock } from '@/lib/launcherApps';
import { isWallpaperLocked, loadUnlockedPhotos, loadUnlockedThemes, unlockPhotoForever, unlockThemeForever } from './themeUnlockStorage';
import { ThemeIcon, IconThemeContext } from './icons/ThemeIcon';
import './miniscreenTheme.css';
import { Phone, MessageSquare, Camera, Lock, Check } from 'lucide-react';

const GROUPS = [['default','Default'],['lcd','Classic LCD'],['nokia','Nokia originals'],['nature','Nature'],['custom','My photo']];
const ICON_LABELS = { default: 'Current icons', classic: 'Classic monochrome', s40: 'Series 40 inspired', s60: 'Symbian S60 inspired' };
const ThemeFeature = forwardRef(({ onExit, mode = 'wallpaper', adGated = false, onOpenRemoveAds }, ref) => {
  const { committed, preview, cancelPreview, apply } = useMiniscreenTheme();
  const initialGroup = committed.wallpaperId === 'custom' ? 'custom' : catalog.find(item=>item.id===committed.wallpaperId)?.group || 'default';
  const [choice, setChoice] = useState(committed), [group, setGroup] = useState(initialGroup), [selected, setSelected] = useState(() => mode==='icons' ? Math.max(0,ICON_SETS.indexOf(committed.iconSet)) : Math.max(0,catalog.filter(item=>item.group===initialGroup).findIndex(item=>item.id===committed.wallpaperId)));
  const [unlockedThemes, setUnlockedThemes] = useState(() => {
    const existing = loadUnlockedThemes();
    return committed.wallpaperId && committed.wallpaperId !== 'default' && committed.wallpaperId !== 'custom' && !existing.includes(committed.wallpaperId)
      ? unlockThemeForever(committed.wallpaperId)
      : existing;
  });
  const [unlockedPhotos, setUnlockedPhotos] = useState(() => {
    const existing = loadUnlockedPhotos();
    return committed.wallpaperId === 'custom' && committed.customImage ? unlockPhotoForever(committed.customImage) : existing;
  });
  // Every new custom photo upload requires 1 rewarded ad for free users (never for paid users).
  const [pendingUploadLocked, setPendingUploadLocked] = useState(false);
  const [busy, setBusy] = useState(false), [busyLabel, setBusyLabel] = useState('Saving…'), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [crop, setCrop] = useState(null), [position, setPosition] = useState({ x: 50, y: 50, zoom: 1 });
  const picker = useRef(null), screen = useRef(null), cropCanvas = useRef(null), alive = useRef(true), working = useRef(false);
  const icons = mode === 'icons';
  const items = icons ? ICON_SETS.map(id => ({ id, label: ICON_LABELS[id] }))
    : group === 'default' ? [{ id: 'default', label: 'Original LCD' }]
    : group === 'custom' ? (choice.customImage ? [{ id: 'custom', label: 'My photo', src: choice.customImage, foreground:choice.customForeground }] : [])
    : catalog.filter(item => item.group === group);
  const itemLocked = item => {
    if (icons || !adGated) return false;
    if (item.id === 'custom') return pendingUploadLocked;
    return isWallpaperLocked(item.id, null, { adGated, unlockedThemes, unlockedPhotos });
  };
  const choiceLocked = !icons && adGated && (choice.wallpaperId === 'custom'
    ? pendingUploadLocked
    : isWallpaperLocked(choice.wallpaperId, choice.customImage, { adGated, unlockedThemes, unlockedPhotos }));
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelPreview();
      if (adGated) releaseRewardedAdFree().catch(() => {});
    };
  }, [cancelPreview, adGated]);
  // High-intent warm preload: only warm 1 single-shot video when a free user selects a locked theme or crops a new photo.
  useEffect(() => {
    if (adGated && choiceLocked) prepareRewardedAdFree().catch(() => {});
  }, [adGated, choiceLocked]);
  useEffect(() => {
    screen.current?.querySelector('[data-theme-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  useEffect(() => {
    if (!crop || !cropCanvas.current) return;
    const canvas = cropCanvas.current, rect = cropRect(crop.image.naturalWidth, crop.image.naturalHeight, crop.ratio, position.zoom, position.x, position.y);
    canvas.width = 280; canvas.height = Math.round(280 / crop.ratio);
    canvas.getContext('2d').drawImage(crop.image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  }, [crop, position]);
  const previewChoice = next => {
    if (working.current) return;
    setChoice(next); preview(next);
    const lockedNext = !icons && isWallpaperLocked(next.wallpaperId, next.customImage, { adGated, unlockedThemes, unlockedPhotos });
    setMessage(lockedNext ? 'Preview · Watch 1 ad to unlock forever' : 'Preview · Apply to keep');
    setError('');
  };
  const choose = item => previewChoice(icons ? { ...choice, iconSet: item.id } : { ...choice, wallpaperId: item.id, foreground: item.foreground || choice.foreground });
  const exit = () => { if (!working.current) { cancelPreview(); onExit(); } };
  const commit = async () => {
    if (working.current) return;
    working.current = true; setBusy(true); setError('');
    try {
      if (choiceLocked) {
        setBusyLabel('Opening video…');
        const reward = await showRewardedUnlock();
        if (!alive.current) return;
        if (!reward?.granted) {
          setMessage(reward?.reason === 'closed_early'
            ? 'Watch the full video to unlock forever.'
            : reward?.reason === 'load_timeout'
              ? 'The video took too long to load. Try again.'
              : 'No video available right now. Try again later.');
          return;
        }
        if (choice.wallpaperId === 'custom') {
          setUnlockedPhotos(unlockPhotoForever(choice.customImage));
          setPendingUploadLocked(false);
        } else {
          setUnlockedThemes(unlockThemeForever(choice.wallpaperId));
        }
      }
      setBusyLabel('Saving…');
      if (!await apply(choice)) throw Error('Could not save the theme. Your previous theme is still saved.');
      if (alive.current) setMessage(choiceLocked ? 'Unlocked forever & applied' : 'Applied');
    } catch (e) { if (alive.current) setError(e.message || 'Could not save the theme.'); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };
  const openCrop = async src => {
    if (!alive.current) return;
    const image = await loadPhoto(src);
    if (!alive.current) return;
    const box = screen.current?.getBoundingClientRect();
    setCrop({ image, ratio: box?.width > 0 && box?.height > 0 ? box.width / box.height : 1.15 });
    setPosition({ x:50, y:50, zoom:1 }); setError('');
  };
  const importFile = async file => {
    if (!file || working.current) return;
    working.current = true; setBusy(true); setBusyLabel('Preparing…');
    try { await openCrop(await importPhotoFile(file)); }
    catch (e) { if (alive.current) setError(e.message); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };
  const pick = async () => {
    if (working.current) return;
    if (!isNativeLauncher()) { picker.current?.click(); return; }
    working.current = true; setBusy(true); setBusyLabel('Preparing…'); setError('');
    try { const result = await pickMiniscreenPhoto(); if (!result.cancelled && result.dataUrl) await openCrop(result.dataUrl); }
    catch (e) { if (alive.current) setError(e.message || 'The photo picker could not open.'); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };
  const acceptCrop = () => {
    try {
      const result = renderPhotoCrop(crop.image, { ratio: crop.ratio, ...position });
      const next = { ...choice, wallpaperId: 'custom', customImage: result.dataUrl, foreground: result.foreground, customForeground: result.foreground };
      // Every newly uploaded photo requires 1 rewarded ad for free users; paid users unlock immediately.
      const lockedPhoto = Boolean(adGated);
      setPendingUploadLocked(lockedPhoto);
      setChoice(next); preview(next); setCrop(null); setGroup('custom'); setSelected(0);
      setMessage(lockedPhoto ? 'Photo preview · Watch 1 ad to unlock forever' : 'Photo preview · Apply to keep');
    } catch (e) { setError(e.message); }
  };
  const changeGroup = id => {
    if (working.current) return;
    setGroup(id); setSelected(0);
    const first = id==='default' ? {id:'default'} : id==='custom' ? choice.customImage && {id:'custom',foreground:choice.customForeground} : catalog.find(item=>item.group===id);
    if(first) choose(first);
  };
  const toggleColor = () => previewChoice({...choice,colorMode:choice.colorMode==='auto'?'original':'auto'});
  useImperativeHandle(ref, () => ({ handleKey(key) {
    if (working.current) return true;
    if (['BACK','SOFT_RIGHT','HASH'].includes(key)) { if (crop) setCrop(null); else exit(); return true; }
    if (crop) {
      if (key === 'SOFT_LEFT' || key === 'DELETE') { setCrop(null); return true; }
      if (['SELECT','SOFT_CENTER','SEND','GREEN','5'].includes(key)) { acceptCrop(); return true; }
      const movement = { UP:['y',-5], '2':['y',-5], DOWN:['y',5], '8':['y',5], LEFT:['x',-5], '4':['x',-5], RIGHT:['x',5], '6':['x',5] }[key];
      if (movement) { setPosition(p => ({ ...p, [movement[0]]: Math.max(0,Math.min(100,p[movement[0]]+movement[1])) })); return true; }
      if (key === 'STAR' || key === '*') { setPosition(p => ({ ...p, zoom: p.zoom >= 3 ? 1 : p.zoom + .25 })); return true; }
      return true;
    }
    if (key === 'SOFT_LEFT' || key === 'DELETE') { if(icons) toggleColor(); else changeGroup(GROUPS[(GROUPS.findIndex(([id]) => id === group)+1)%GROUPS.length][0]); return true; }
    if (!icons && (key === 'STAR' || key === '*')) { pick(); return true; }
    if (['UP','DOWN','LEFT','RIGHT','2','4','6','8'].includes(key)) {
      if (!items.length) return true;
      const columns = window.matchMedia?.('(orientation: landscape)')?.matches ? 4 : 2;
      const distance = ['UP','DOWN','2','8'].includes(key) ? columns : 1;
      const step = ['UP','LEFT','2','4'].includes(key) ? -distance : distance, next = ((selected + step) % items.length + items.length) % items.length;
      setSelected(next); choose(items[next]); return true;
    }
    if (['SELECT','SOFT_CENTER','SEND','GREEN','5'].includes(key)) { if (group === 'custom' && !items.length && !icons) pick(); else commit(); return true; }
    return false;
  }}));
  return <section ref={screen} className="lcd-screen theme-screen" data-testid={icons ? 'screen-icon-style' : 'screen-miniscreen-theme'}>
    <header className="theme-header"><h2>{crop ? 'Position photo' : icons ? 'Icon style' : 'Miniscreen theme'}</h2><small>{crop ? 'Move · Zoom · Use crop' : icons ? 'Mix with any wallpaper' : adGated ? '1 ad unlocks any theme forever' : 'Preview before applying'}</small></header>
    {!icons && !crop && <nav className="theme-tabs" aria-label="Wallpaper collections">{GROUPS.map(([id,label]) => <button key={id} type="button" disabled={busy} data-theme-group={id} aria-pressed={group===id} onClick={() => changeGroup(id)}>{label}</button>)}</nav>}
    {adGated && !icons && !crop && onOpenRemoveAds && (
      <div className="theme-upsell-bar">
        <span>Unlock all themes &amp; photos without ads</span>
        <button type="button" disabled={busy} onClick={() => { cancelPreview(); onOpenRemoveAds(); }}>Go Ad-free</button>
      </div>
    )}
    <div className="theme-body">
      {crop ? <div className="theme-crop"><canvas ref={cropCanvas} aria-label="Cropped photo preview" />{[['x','Horizontal',0,100,1],['y','Vertical',0,100,1],['zoom','Zoom',1,3,.05]].map(([id,label,min,max,step]) => <label key={id}>{label}<input type="range" min={min} max={max} step={step} value={position[id]} onChange={e=>setPosition(p=>({...p,[id]:Number(e.target.value)}))}/></label>)}</div>
      : <>
        {!icons && group === 'custom' && <button type="button" className="theme-import" disabled={busy} onClick={pick}>{adGated ? 'Choose photo · 1 ad unlocks forever' : 'Choose photo from phone'}</button>}
        <div className={`theme-grid ${icons ? 'theme-grid--icons' : ''}`} role="group" aria-label={icons ? 'Icon styles' : 'Wallpapers'}>
          {items.map((item,index) => {
            const locked = itemLocked(item);
            const active = (icons ? committed.iconSet : committed.wallpaperId) === item.id;
            return <button key={item.id} type="button" disabled={busy} data-icon-set={icons ? item.id : undefined} data-wallpaper-id={icons ? undefined : item.id} data-theme-locked={locked ? 'true' : undefined} data-theme-selected={selected===index ? 'true' : undefined} aria-pressed={(icons ? choice.iconSet : choice.wallpaperId)===item.id} className={`theme-tile ${locked ? 'is-locked' : ''}`} onClick={()=>{if(!working.current){setSelected(index);choose(item);}}}>
              <div className="theme-tile__media">
                {icons ? <IconThemeContext.Provider value={{iconSet:item.id,colorMode:choice.colorMode}}><span className={`theme-icon-sample theme-icon-sample--${item.id}`} aria-hidden="true"><ThemeIcon semantic="phone" fallback={<Phone/>}/><ThemeIcon semantic="messages" fallback={<MessageSquare/>}/><ThemeIcon semantic="camera" fallback={<Camera/>}/></span></IconThemeContext.Provider>
                : item.id === 'default' ? <span className="theme-default-preview" aria-hidden="true">12:00</span> : <img src={item.id === 'custom' ? item.src : assetUrl(item.thumbnail || item.src)} loading="lazy" decoding="async" alt=""/>}
                {locked && <span className="theme-badge theme-badge--lock" aria-label="1 ad to unlock forever"><Lock size={10} aria-hidden="true" />1 ad</span>}
                {!locked && active && <span className="theme-badge theme-badge--active" aria-hidden="true"><Check size={10} /></span>}
              </div>
              <span>{item.label}</span>{item.sourceUrl && <small>{item.provenanceLabel || (item.group === 'nokia' ? 'Nokia collection' : 'Nature')}</small>}
            </button>;
          })}
        </div>
        {!items.length && group !== 'custom' && <p>No wallpapers available in this collection.</p>}
        {icons && <fieldset className="theme-color-mode" disabled={busy}><legend>Icon color</legend>{[['auto','Auto contrast'],['original','Original colors']].map(([id,label])=><label key={id}><input type="radio" name="theme-color" checked={choice.colorMode===id} onChange={()=>previewChoice({...choice,colorMode:id})}/>{label}</label>)}</fieldset>}
        {icons && <p className="theme-note">Applies to Home screen shortcut icons only.</p>}
        {!icons && group==='custom' && <p className="theme-note">{adGated ? 'Press * to choose a photo. Each upload unlocks permanently after 1 ad.' : 'Press * to choose or replace your photo.'}</p>}
      </>}
      <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Import wallpaper photo" onChange={e=>{const file=e.target.files?.[0];e.target.value='';importFile(file);}}/>
    </div>
    {error ? <p className="theme-feedback" role="alert">{error}</p> : <p className="theme-feedback" role="status">{busy ? busyLabel : message}</p>}
    <footer className="lcd-list-softkeys"><button type="button" disabled={busy} onClick={()=>crop?setCrop(null):icons?toggleColor():changeGroup(GROUPS[(GROUPS.findIndex(([id])=>id===group)+1)%GROUPS.length][0])}>{crop ? 'Cancel crop' : icons ? 'Color' : 'Collection'}</button><button type="button" data-testid="theme-apply" disabled={busy} onClick={crop?acceptCrop:commit}>{crop?'Use crop':busy?busyLabel:choiceLocked?'Unlock (1 ad)':'Apply'}</button><button type="button" disabled={busy} onClick={exit}>Back</button></footer>
  </section>;
});
export default ThemeFeature;
