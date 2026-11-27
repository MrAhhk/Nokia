import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as api from '@/lib/launcherApps';
import AlphabetRail from '@/components/AlphabetRail';
import { sortAlphabetically } from '@/domain/alphabetIndex';
import { resolveContextualIntent, NOKIA_MULTI_TAP_CYCLES } from '@/domain/keyGrammar';
import { createMultiTapComposer } from '@/domain/multiTapComposer';
import { ACCESSIBILITY_DISCLOSURE, ACCESSIBILITY_DISCLOSURE_VERSION } from '@/features/onboarding/accessibilityDisclosure';
import { markCheckInDelight } from '@/features/checkIn/checkInState';
import { formatUsTimeMinutes } from '@/features/retention/retentionState';
import { sameDumbModeSnapshot, olderDumbModeSnapshot } from './snapshot';
import './dumbMode.css';
import '@/features/retention/retention.css';

const OFF = { state: 'LOADING', active: false, revision: -1, blockedIds: [], mandatoryIds: [], savedIds: [] };
const appLabel = app => app.name;
const selectionFor = (rows, state) => rows.filter(app => app.mandatory || (state?.hasSavedSelection ? (state.savedIds?.includes(app.id) || app.newlySuggested === true) : app.selected)).map(app => app.id);
const messageFor = failure => {
  const text = String(failure?.message || failure || '');
  if (/incorrect|invalid_answer/.test(text)) return 'Those digits do not match. Edit your entry and try again.';
  if (/stale|expired|challenge_missing|invalid_challenge/.test(text)) return 'This attempt changed. Go back and open a new challenge.';
  if (/unavailable|enforcement/.test(text)) return 'App blocking is unavailable. Check the requirements and try again.';
  return 'Could not complete this action. Your current mode is unchanged. Try again.';
};

const DumbModeFeature = forwardRef(function DumbModeFeature({ onExit, onStateChange, dumbModeSnapshot, recoveryOnly = false, initialPage = 'choose', initialInventory, initialSetup }, ref) {
  const [snapshot, setSnapshot] = useState(dumbModeSnapshot || OFF);
  const [step, setStep] = useState(dumbModeSnapshot?.active || dumbModeSnapshot?.storageUnavailableBlock || recoveryOnly ? 'details' : initialSetup ? 'confirm' : 'choose');
  const [apps, setApps] = useState(() => (initialInventory?.apps || []).filter(app => app.id !== 'snake'));
  const [selected, setSelected] = useState(() => selectionFor(initialInventory?.apps || [], dumbModeSnapshot));
  const [loaded, setLoaded] = useState(Boolean(initialInventory || dumbModeSnapshot?.active || recoveryOnly));
  const [query, setQuery] = useState(''), [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [challenge, setChallenge] = useState(null), [digits, setDigits] = useState(() => Array(8).fill('')), [cursor, setCursor] = useState(0);
  const [disclosure, setDisclosure] = useState(false);
  const [customOpen, setCustomOpen] = useState(() => dumbModeSnapshot?.schedule?.preset === 'custom');
  const [customStart, setCustomStart] = useState(() => dumbModeSnapshot?.schedule?.startMinutes ?? 540);
  const [customEnd, setCustomEnd] = useState(() => dumbModeSnapshot?.schedule?.endMinutes ?? 1020);
  const panel = useRef(null), list = useRef(null), focused = useRef(null), composer = useRef(null);
  const alive = useRef(false), epoch = useRef(0), working = useRef(false), setup = useRef(initialSetup || null), attempt = useRef(null);
  const latest = useRef(dumbModeSnapshot), current = useRef({}), changes = useRef(onStateChange), settingsArmed = useRef(false);
  const pickerChoices = useRef(new Map());
  const catalog = useRef({version:0,running:false,revision:dumbModeSnapshot?.inventoryRevision || 0});
  const refreshCatalog = useRef(null);
  changes.current = onStateChange; current.current = { step, snapshot, digits, cursor, challenge };
  const apply = value => {
    if (!alive.current || !value || !Number.isFinite(value.revision) || !Array.isArray(value.blockedIds)) return;
    if (olderDumbModeSnapshot(value, latest.current) || sameDumbModeSnapshot(latest.current, value)) return;
    latest.current = value; setSnapshot(value); changes.current?.(value);
  };
  refreshCatalog.current = () => {
    if (!alive.current || recoveryOnly || latest.current?.storageUnavailableBlock) return;
    const refresh = catalog.current; refresh.version += 1;
    if (refresh.running) return;
    refresh.running = true;
    return (async()=>{
      let version, staleReads = 0;
      do {
        version = refresh.version;
        try {
          const inventory = await api.getDumbModeApps();
          if (!alive.current || version !== refresh.version) continue;
          const fetched = inventory.snapshot || latest.current || OFF;
          if (olderDumbModeSnapshot(fetched, latest.current)) {
            if (++staleReads < 3) refresh.version += 1;
            else setError(messageFor('inventory_changed'));
            continue;
          }
          const value = fetched;
          const rows = (inventory.apps || []).filter(app=>app.id!=='snake');
          const defaults = new Set(selectionFor(rows,value));
          refresh.revision = value.inventoryRevision || 0;
          apply(value); setApps(rows);
          // Refresh native defaults only where the user has not made a live choice.
          setSelected(rows.filter(app=>app.mandatory || (pickerChoices.current.has(app.id)
            ? pickerChoices.current.get(app.id) : defaults.has(app.id))).map(app=>app.id));
          setLoaded(true);
        } catch (failure) {
          if (alive.current && version === refresh.version && !latest.current?.active) setError(messageFor(failure));
        }
      } while (alive.current && version !== refresh.version);
      refresh.running = false;
    })();
  };
  const cancelSetup = () => { const old = setup.current; setup.current = null; if (old) api.cancelDumbModeSetup({setupId:old.setupId}).catch(()=>{}); };
  const cancelAttempt = () => { const old = attempt.current; attempt.current = null; if (old) api.cancelDumbModeUnlockChallenge({challengeId:old.challengeId}).catch(()=>{}); };
  const run = async action => {
    if (working.current || !alive.current) return;
    working.current = true; setBusy(true); setError(''); const generation = epoch.current;
    const valid = () => alive.current && generation === epoch.current;
    try { await action(valid); } catch (failure) { if (valid()) setError(messageFor(failure)); }
    finally { working.current = false; if (valid()) setBusy(false); }
  };
  useEffect(() => {
    alive.current = true; let unsubscribe, removeSettings, removePackages;
    const bootstrapVersion = catalog.current.version;
    const parentOwns = Boolean(dumbModeSnapshot && Number.isFinite(dumbModeSnapshot.revision));
    if (!initialInventory) Promise.all([parentOwns ? Promise.resolve(dumbModeSnapshot) : api.getDumbModeState(), recoveryOnly || dumbModeSnapshot?.storageUnavailableBlock ? Promise.resolve({apps:[]}) : api.getDumbModeApps().catch(failure=>({apps:[],inventoryFailure:failure}))]).then(async ([state, inventory])=>{
      if (!alive.current) return;
      const fetched = inventory.snapshot || state;
      const staleInventory = olderDumbModeSnapshot(fetched, latest.current);
      const value = staleInventory ? latest.current : fetched;
      apply(value); const rows=(inventory.apps||[]).filter(app=>app.id!=='snake');
      if (staleInventory && bootstrapVersion === catalog.current.version) refreshCatalog.current?.();
      else if (bootstrapVersion === catalog.current.version) {
        catalog.current.revision = value.inventoryRevision || 0;
        setApps(rows); setSelected(selectionFor(rows,value));
        setStep(value.active||value.storageUnavailableBlock||recoveryOnly?'details':'choose');
      }
      setLoaded(true);
      if(inventory.inventoryFailure && !value.active && !value.storageUnavailableBlock && !recoveryOnly) setError(messageFor(inventory.inventoryFailure));
      if (bootstrapVersion === catalog.current.version && initialPage==='confirm' && !value.active && !value.storageUnavailableBlock && !recoveryOnly) {
        const prepared=await api.prepareDumbMode({selectedIds:selectionFor(rows,value),expectedRevision:value.revision});
        if(!alive.current){api.cancelDumbModeSetup({setupId:prepared.setupId}).catch(()=>{});return;}
        setup.current=prepared;apply(prepared.snapshot);setStep('confirm');
      }
    }).catch(failure=>{if(alive.current){setLoaded(true);setError(messageFor(failure));}});
    if (!parentOwns) Promise.resolve(api.subscribeToDumbModeUpdates(apply)).then(cleanup=>{if(alive.current)unsubscribe=cleanup;else cleanup?.();}).catch(()=>{});
    Promise.resolve(api.subscribeToInstalledAppsUpdates?.(()=>refreshCatalog.current?.())).then(cleanup=>{if(alive.current)removePackages=cleanup;else cleanup?.();}).catch(()=>{});
    const refresh = () => { if (!alive.current||!settingsArmed.current)return; settingsArmed.current=false; api.getDumbModeState().then(apply).catch(failure=>{if(alive.current)setError(messageFor(failure));}); };
    Promise.resolve(api.subscribeToSystemSettingReturns?.(refresh)).then(cleanup=>{if(alive.current)removeSettings=cleanup;else cleanup?.();}).catch(()=>{});
    window.addEventListener('focus',refresh);
    composer.current=createMultiTapComposer({cycles:NOKIA_MULTI_TAP_CYCLES,delay:350,onPreview:value=>{if(alive.current)setPreview(value);},onCommit:char=>{if(alive.current&&current.current.step==='choose')setQuery(value=>(value+char).slice(0,60));}});
    return ()=>{alive.current=false;epoch.current+=1;catalog.current.version+=1;unsubscribe?.();removeSettings?.();removePackages?.();window.removeEventListener('focus',refresh);cancelSetup();cancelAttempt();composer.current?.dispose();};
    // One bootstrap per mounted feature; the parent owns its normal subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{if(dumbModeSnapshot)apply(dumbModeSnapshot);});
  useEffect(()=>{
    if ((snapshot.inventoryRevision || 0) !== catalog.current.revision) refreshCatalog.current?.();
  },[snapshot.inventoryRevision]);
  useEffect(()=>{panel.current?.querySelector('h2')?.focus({preventScroll:true});focused.current=null;if(list.current)list.current.scrollTop=0;if(step==='challenge')panel.current?.querySelector('[data-digit-slot="0"]')?.focus({preventScroll:true});},[step]);
  useEffect(()=>{if(disclosure)panel.current?.querySelector('.dm-consent button')?.focus();},[disclosure]);
  const leave=()=>{epoch.current+=1;cancelSetup();cancelAttempt();onExit?.();};
  const enterChallenge=()=>run(async valid=>{
    cancelAttempt();setChallenge(null);setDigits(Array(8).fill(''));setCursor(0);
    const value=await api.beginDumbModeUnlockChallenge({expectedRevision:current.current.snapshot.revision});
    if(!valid()){api.cancelDumbModeUnlockChallenge({challengeId:value.challengeId}).catch(()=>{});return;}
    attempt.current=value;
    if(!/^\d{16}$/.test(value.reference)||!Array.isArray(value.blankIndices)||value.blankIndices.length!==8||new Set(value.blankIndices).size!==8||value.blankIndices.some(index=>!Number.isInteger(index)||index<0||index>15))throw Error('invalid_challenge');
    attempt.current=value;setChallenge({...value,blankIndices:[...value.blankIndices].sort((a,b)=>a-b)});apply(value.snapshot);setStep('challenge');
  });
  const back=()=>{if(working.current)return;setError('');if(disclosure){setDisclosure(false);return;}if(step==='confirm'){cancelSetup();setStep('choose');}else if(step==='challenge'){cancelAttempt();setChallenge(null);setDigits(Array(8).fill(''));setStep('details');}else if(step==='final')enterChallenge();else leave();};
  const focusDigit = index => {
    current.current.cursor = index;
    setCursor(index);
    panel.current?.querySelector(`[data-digit-slot="${index}"]`)?.focus({ preventScroll: true });
  };
  const insertDigit = digit => {
    const state = current.current;
    if (state.step !== 'challenge' || working.current) return;
    const index = Math.max(0, Math.min(7, state.cursor));
    const next = [...state.digits]; next[index] = digit;
    current.current.digits = next; setDigits(next); setError('');
    focusDigit(Math.min(index + 1, 7));
  };
  const deleteDigit = () => {
    const state = current.current;
    if (working.current || state.step !== 'challenge') return;
    const index = state.digits[state.cursor] ? state.cursor : Math.max(0, state.cursor - 1);
    const next = [...state.digits]; next[index] = '';
    current.current.digits = next; setDigits(next); setError(''); focusDigit(index);
  };
  useImperativeHandle(ref,()=>({handleKey(key){
    const s=current.current,intent=resolveContextualIntent(key,'dumb-mode');
    if(intent==='HOME'||intent==='END'){leave();return true;}
    const rail=document.activeElement?.closest?.('[data-alphabet-rail]');
    if(rail&&['UP','DOWN','LEFT','SELECT','BACK'].includes(intent)){document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:({UP:'ArrowUp',DOWN:'ArrowDown',LEFT:'ArrowLeft',SELECT:'Enter',BACK:'Escape'})[intent],bubbles:true,cancelable:true}));return true;}
    if(intent==='BACK'){back();return true;}
    if(disclosure){
      const actions=[...(panel.current?.querySelectorAll('.dm-consent button:not(:disabled)')||[])];
      if(['UP','DOWN','LEFT','RIGHT','TAB'].includes(intent))actions[(actions.indexOf(document.activeElement)+1)%actions.length]?.focus();
      if(intent==='SELECT')(actions.includes(document.activeElement)?document.activeElement:actions[0])?.click();
      return true;
    }
    if(s.step==='challenge'){
      if(/^\d$/.test(key)){insertDigit(key);return true;}if(intent==='DELETE'){deleteDigit();return true;}
      if(intent==='LEFT'||intent==='RIGHT'){focusDigit(Math.max(0,Math.min(7,s.cursor+(intent==='LEFT'?-1:1))));return true;}
    }
    if(['UP','DOWN','TAB'].includes(intent)){composer.current?.commit();const controls=[...(panel.current?.querySelectorAll('button:not(:disabled),input:not(:disabled),summary')||[])];const active=panel.current?.contains(document.activeElement)?document.activeElement:focused.current;const next=controls[(controls.indexOf(active)+(intent==='UP'?-1:1)+controls.length)%controls.length];next?.focus({preventScroll:true});next?.scrollIntoView?.({block:'nearest'});return true;}
    if(intent==='SELECT'){composer.current?.commit();const target=panel.current?.contains(document.activeElement)?document.activeElement:focused.current;if(s.step==='challenge' && target?.matches('[data-digit-slot]')){panel.current?.querySelector('.dm-primary:not(:disabled)')?.click();}else if(target&&!target.disabled){const box=target.matches?.('.dm-app-row')?target.querySelector('input:not(:disabled)'):null;if(box)box.click();else target.click();}else panel.current?.querySelector('.dm-primary:not(:disabled)')?.click();return true;}
    if(s.step==='choose'){if(intent==='RIGHT'){panel.current?.querySelector('[data-alphabet-rail] [role=slider]')?.focus();}else if(intent==='DELETE'){if(!composer.current?.cancelPending())setQuery(value=>value.slice(0,-1));}else if(/^\d$/.test(key))composer.current?.press(key);}return true;
  }}));
  const visibleApps=useMemo(()=>sortAlphabetically(apps.filter(app=>app.name?.toLocaleLowerCase().includes((query+preview).toLocaleLowerCase())),appLabel),[apps,query,preview]);
  const selectedApps=apps.filter(app=>app.mandatory||selected.includes(app.id)),selectedIds=selectedApps.map(app=>app.id);
  const prepare=()=>run(async valid=>{composer.current?.reset();cancelSetup();const value=await api.prepareDumbMode({selectedIds,expectedRevision:snapshot.revision});if(!valid()){api.cancelDumbModeSetup({setupId:value.setupId}).catch(()=>{});return;}setup.current=value;apply(value.snapshot);setStep('confirm');});
  const activate=()=>run(async valid=>{const value=await api.activateDumbMode({setupId:setup.current?.setupId,expectedRevision:snapshot.revision});if(valid()){setup.current=null;apply(value);onExit?.();}});
  const verify=()=>run(async valid=>{const value=await api.verifyDumbModeUnlockChallenge({challengeId:attempt.current?.challengeId,digits:digits.join(''),expectedRevision:snapshot.revision});if(valid()&&value.validated===true)setStep('final');});
  const unlock=()=>run(async valid=>{const value=await api.unlockDumbMode({challengeId:attempt.current?.challengeId,expectedRevision:snapshot.revision});if(valid()){try{markCheckInDelight(window.localStorage);}catch{}attempt.current=null;apply(value);onExit?.();}});
  const saveSchedule=(nextPreset,nextStart=customStart,nextEnd=customEnd)=>run(async valid=>{
    if(typeof api.setDumbModeSchedule!=='function')return;
    const enabled=nextPreset!=='off';
    const payload={enabled,preset:nextPreset,startMinutes:nextStart,endMinutes:nextEnd};
    if(enabled&&!snapshot.active&&selectedIds.length>0)payload.selectedIds=selectedIds;
    const value=await api.setDumbModeSchedule(payload);
    if(valid()&&value){setCustomOpen(nextPreset==='custom');apply(value);}
  });
  const openSetting=key=>run(async()=>{settingsArmed.current=true;await api.openSystemSetting(key);});
  const agree=()=>run(async()=>{settingsArmed.current=true;await api.acceptAccessibilityDisclosure(ACCESSIBILITY_DISCLOSURE_VERSION);setDisclosure(false);});
  const names=(snapshot.blockedIds||[]).map(id=>apps.find(app=>app.id===id)?.name||id);
  const interrupted=(snapshot.active||snapshot.storageUnavailableBlock)&&(!snapshot.enforcementAvailable||snapshot.state==='ERROR');
  const ready=snapshot.enforcementAvailable&&snapshot.state!=='ERROR';
  const titles={choose:'Block distractions',confirm:'Confirm Dumb Mode',details:'Dumb Mode',challenge:'A deliberate exit',final:'Turn Dumb Mode off?'};
  const filled = digits.filter(Boolean).length;
  const active = snapshot.active || snapshot.storageUnavailableBlock;
  const hasHome = snapshot.defaultLauncherAvailable ?? snapshot.enforcementAvailable;
  const hasBlocking = snapshot.accessibilityAvailable ?? snapshot.enforcementAvailable;
  const requirements = (!ready || snapshot.notificationBlockingAvailable === false) && <section className="dm-setup" aria-label="Setup requirements">
    <div className="dm-setup__heading"><span>Finish setup</span><button aria-label="Check requirements" title="Check requirements" disabled={busy} onClick={()=>run(async()=>apply(await api.getDumbModeState()))}>↻</button></div>
    <div className="dm-setup__row"><span>Home app</span>{hasHome ? <span className="dm-setup__done">✓ Ready</span> : <button aria-label="Set default launcher" disabled={busy} onClick={()=>openSetting('default-launcher')}>Set default <span aria-hidden="true">↗</span></button>}</div>
    <div className="dm-setup__row"><span>App blocking</span>{hasBlocking ? <span className="dm-setup__done">✓ Ready</span> : <button aria-label="Enable app blocking" disabled={busy} onClick={()=>setDisclosure(true)}>Enable <span aria-hidden="true">↗</span></button>}</div>
    {snapshot.notificationBlockingAvailable === false && <div className="dm-setup__row"><span>Notifications</span><button disabled={busy} aria-label="Enable notification blocking" onClick={()=>run(async()=>{settingsArmed.current=true;await api.openNotificationAccessSettings();})}>Enable <span aria-hidden="true">&#8599;</span></button></div>}
  </section>;
  const reviewApps = (labels, caption) => <details className="dm-app-review"><summary><span>{caption}</span><span aria-hidden="true">⌄</span></summary><ul>{labels.map((name,index)=><li key={`${index}-${name}`}>{name}</li>)}</ul></details>;
  const sched = snapshot.schedule || { enabled: false, preset: 'off', startMinutes: 540, endMinutes: 1020 };
  const activePreset = sched.enabled ? (sched.preset || 'custom') : 'off';
  const scheduleSummary = sched.enabled
    ? `Daily ${formatUsTimeMinutes(sched.startMinutes)} – ${formatUsTimeMinutes(sched.endMinutes)}`
    : 'Manual only';
  const scheduleSection = !recoveryOnly && !snapshot.storageUnavailableBlock && (
    <section className="dm-schedule" aria-label="Daily schedule" data-testid="dumb-mode-schedule">
      <div className="dm-schedule__head">
        <strong>Auto-schedule</strong>
        <span>{scheduleSummary}</span>
      </div>
      <div className="dm-schedule__presets">
        <button type="button" disabled={busy} aria-label="Schedule Off" className={`dm-schedule__chip ${activePreset==='off'&&!customOpen?'is-active':''}`} onClick={()=>{setCustomOpen(false);if(sched.enabled)saveSchedule('off');}}>Off</button>
        <button type="button" disabled={busy} aria-label="Schedule Work 9 AM to 5 PM" className={`dm-schedule__chip ${activePreset==='work'&&!customOpen?'is-active':''}`} onClick={()=>saveSchedule('work',540,1020)}>9a–5p</button>
        <button type="button" disabled={busy} aria-label="Schedule Night 10 PM to 7 AM" className={`dm-schedule__chip ${activePreset==='night'&&!customOpen?'is-active':''}`} onClick={()=>saveSchedule('night',1320,420)}>10p–7a</button>
        <button type="button" disabled={busy} aria-label="Schedule Custom hours" className={`dm-schedule__chip ${customOpen||activePreset==='custom'?'is-active':''}`} onClick={()=>{setCustomOpen(true);saveSchedule('custom',customStart,customEnd);}}>Custom</button>
      </div>
      {(customOpen || activePreset === 'custom') && (
        <div className="dm-schedule__custom">
          <div className="dm-schedule__stepper">
            <button type="button" disabled={busy} aria-label="Earlier start hour" onClick={()=>{const s=(customStart+1380)%1440;setCustomStart(s);saveSchedule('custom',s,customEnd);}}>−</button>
            <span>{formatUsTimeMinutes(customStart)}</span>
            <button type="button" disabled={busy} aria-label="Later start hour" onClick={()=>{const s=(customStart+60)%1440;setCustomStart(s);saveSchedule('custom',s,customEnd);}}>+</button>
          </div>
          <span>to</span>
          <div className="dm-schedule__stepper">
            <button type="button" disabled={busy} aria-label="Earlier end hour" onClick={()=>{const e=(customEnd+1380)%1440;setCustomEnd(e);saveSchedule('custom',customStart,e);}}>−</button>
            <span>{formatUsTimeMinutes(customEnd)}</span>
            <button type="button" disabled={busy} aria-label="Later end hour" onClick={()=>{const e=(customEnd+60)%1440;setCustomEnd(e);saveSchedule('custom',customStart,e);}}>+</button>
          </div>
        </div>
      )}
      {sched.enabled && !ready && <p className="dm-schedule__note">Finish setup above so scheduled blocking can start automatically.</p>}
    </section>
  );
  const mark = locked => <svg className="dm-mode-mark" viewBox="0 0 48 48" aria-hidden="true"><path d={locked?'M14 22v-7a10 10 0 0 1 20 0v7':'M17 22v-8a9 9 0 0 1 17-4'} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/><rect x="9" y="21" width="30" height="23" rx="4" fill="none" stroke="currentColor" strokeWidth="3"/><path d="M24 29v7" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>;
  return <section className="dumb-mode lcd-screen dm-v2" data-step={step} ref={panel} aria-label="Dumb Mode" onFocusCapture={event=>{focused.current=event.target;}}>
    <header className="dm-header"><h2 tabIndex={-1}>{titles[step]}</h2><span className="dm-status">{interrupted?'PAUSED':active?'ON':'OFF'}</span></header>
    {error&&<p className="dm-alert" role="alert">{error}</p>}
    <>
      {step==='choose'&&<><div className="dm-picker-intro"><p>Choose what to leave behind.</p><span>{selectedIds.length} selected</span></div><div className="dm-search"><span aria-hidden="true">⌕</span><input aria-label="Find an app" placeholder="Find an app" inputMode="none" value={query+preview} onChange={event=>{composer.current?.reset();setQuery(event.target.value.slice(0,60));}}/>{(query||preview)&&<button aria-label="Clear search" onClick={()=>{composer.current?.reset();setQuery('');setPreview('');}}>×</button>}</div>
        <div className="dm-v2__picker"><div className="dumb-mode__body" ref={list}>{visibleApps.map(app=><label className="dm-app-row" data-alphabet-row tabIndex={-1} key={app.id}><input type="checkbox" aria-label={app.name} checked={app.mandatory||selected.includes(app.id)} disabled={app.mandatory||busy} onChange={event=>{pickerChoices.current.set(app.id,event.target.checked);setSelected(value=>event.target.checked?[...new Set([...value,app.id])]:value.filter(id=>id!==app.id));}}/><span>{app.name}</span>{app.mandatory&&<small>Included</small>}</label>)}{!visibleApps.length&&<p className="dm-note">No matching apps.</p>}</div><AlphabetRail items={visibleApps} getLabel={appLabel} scrollRef={list}/></div><p className="dm-caption dm-picker-note">Games blocked · Snake available</p>
      </>}
      {step==='confirm'&&<div className="dumb-mode__body dm-step-body" key="confirm" ref={list}>
        {requirements}
        <div className="dm-mode-summary">{mark(true)}<div><strong>{selectedIds.length} apps blocked</strong><p>More room for real life.</p></div></div>
        {scheduleSection}
        {reviewApps(selectedApps.map(app=>app.name),'Review selected apps')}
        <p className="dm-caption">Games blocked · Snake and calls available.</p>
        <div className="dm-quick-hint"><kbd>*</kbd><span>Hold on Home next time.</span></div>
      </div>}
      {step==='details'&&<div className="dumb-mode__body dm-step-body" key="details" ref={list}>
        {interrupted&&<p role="status" className="dm-warning">Blocking paused. Restore access or turn off below.</p>}{requirements}
        <div className="dm-mode-summary">{mark(active)}<div><strong>{active?'You’re in Dumb Mode':'Dumb Mode is off'}</strong><p>{names.length} apps blocked</p></div></div>
        {scheduleSection}
        {reviewApps(names,'Blocked apps')}
        <p className="dm-caption">Snake and calls stay available.</p>
        {active&&<p className="dm-exit-hint">To leave, fill eight missing digits.</p>}
      </div>}
      {step==='challenge'&&challenge&&<div className="dumb-mode__body dm-step-body dm-v2__challenge" key="challenge" ref={list}>
        <p className="dm-challenge-intro">Match the gaps using the keypad.</p>
        <div className="dm-number-card" role="group" aria-label="Eight missing digits">
          <div className="dm-number-card__label"><span>REFERENCE</span><span>{filled} / 8</span></div>
          <div className="dm-v2__reference" aria-label={`Reference ${challenge.reference.split('').join(' ')}`}>{challenge.reference.match(/.{4}/g).map((group,index)=><span key={index}>{group}</span>)}</div>
          <div className="dm-v2__answers" aria-label="Your entry">{challenge.reference.split('').map((digit,index)=>{
            const blank=challenge.blankIndices.indexOf(index);
            return blank<0 ? <span key={index} className="dm-v2__given">{digit}</span> : <input key={index} data-digit-slot={blank} className={cursor===blank?'is-current':''} aria-label={`Empty position ${index+1}, digit ${blank+1} of 8`} inputMode="none" autoComplete="off" maxLength={1} value={digits[blank]} disabled={busy}
              onFocus={()=>{current.current.cursor=blank;setCursor(blank);}}
              onPaste={event=>event.preventDefault()}
              onKeyDown={event=>{if(/^\d$/.test(event.key)){event.preventDefault();event.stopPropagation();insertDigit(event.key);}else if(['Backspace','Delete'].includes(event.key)){event.preventDefault();event.stopPropagation();deleteDigit();}else if(['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();event.stopPropagation();focusDigit(Math.max(0,Math.min(7,blank+(event.key==='ArrowLeft'?-1:1))));}}}
              onChange={event=>{const digit=event.target.value.replace(/\D/g,'').slice(-1);if(digit)insertDigit(digit);else{const next=[...digits];next[blank]='';current.current.digits=next;setDigits(next);setError('');}}}/>;
          })}</div>
        </div>
      </div>}
      {step==='final'&&<div className="dumb-mode__body dm-step-body dm-final" key="final" ref={list}>{mark(false)}<strong>Back to a full phone?</strong><p>{names.length} apps become available.</p><span className="dm-caption">Your selection stays saved.</span></div>}
    </>
    {disclosure&&<div className="dm-consent-backdrop"><section role="dialog" aria-modal="true" aria-label="Accessibility disclosure" className="dm-consent" onKeyDown={event=>{if(event.key==='Tab'){event.preventDefault();const actions=[...event.currentTarget.querySelectorAll('button:not(:disabled)')];const next=(actions.indexOf(document.activeElement)+(event.shiftKey?-1:1)+actions.length)%actions.length;actions[next]?.focus();}else if(event.key==='Escape'){event.preventDefault();setDisclosure(false);}}}><strong>Allow app control?</strong><div className="dm-consent__copy">{ACCESSIBILITY_DISCLOSURE.map(text=><p key={text}>{text}</p>)}</div><div className="dm-consent__actions"><button disabled={busy} onClick={()=>setDisclosure(false)}>Decline</button><button disabled={busy} onClick={agree}>Agree</button></div></section></div>}
    <footer className="dm-footer" aria-busy={busy}><div className="dm-actions"><button className="dm-back" disabled={busy} onClick={back}>Back</button>
      {step==='choose'&&!recoveryOnly&&<button className="dm-primary" disabled={busy||!loaded||!selectedIds.length} onClick={prepare}>Continue <span aria-hidden="true">→</span></button>}
      {step==='confirm'&&<button className="dm-primary" disabled={busy||!ready||!setup.current} onClick={activate}>Turn on</button>}
      {step==='details'&&active&&<><button className="dm-secondary dm-v2__keep" disabled={busy} onClick={leave}>Keep on</button><button className="dm-primary" disabled={busy} onClick={enterChallenge}>Turn off</button></>}
      {step==='challenge'&&<><button className="dm-secondary dm-v2__keep" aria-label="Delete digit" disabled={busy||!filled} onClick={deleteDigit}>Delete</button><button className="dm-primary" disabled={busy||filled!==8} onClick={verify}>Continue</button></>}
      {step==='final'&&<><button className="dm-secondary dm-v2__keep" disabled={busy} onClick={leave}>Keep on</button><button className="dm-primary" disabled={busy} onClick={unlock}>Turn off</button></>}
    </div></footer>
  </section>;
});
export default DumbModeFeature;
