import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import DumbModeFeature from './DumbModeFeature';
import * as api from '@/lib/launcherApps';
jest.mock('@/lib/launcherApps',()=>({getDumbModeState:jest.fn(),getDumbModeApps:jest.fn(),prepareDumbMode:jest.fn(),activateDumbMode:jest.fn(),setDumbModeSchedule:jest.fn(),cancelDumbModeSetup:jest.fn(),unlockDumbMode:jest.fn(),subscribeToDumbModeUpdates:jest.fn(),subscribeToInstalledAppsUpdates:jest.fn(),subscribeToSystemSettingReturns:jest.fn(),beginDumbModeUnlockChallenge:jest.fn(),verifyDumbModeUnlockChallenge:jest.fn(),cancelDumbModeUnlockChallenge:jest.fn(),openSystemSetting:jest.fn(),openNotificationAccessSettings:jest.fn(),acceptAccessibilityDisclosure:jest.fn()}));
global.IS_REACT_ACT_ENVIRONMENT=true;
let root, host, ref, installedChanged;
const off={state:'OFF',active:false,revision:1,blockedIds:[],mandatoryIds:['game'],savedIds:[],enforcementAvailable:true,accessibilityAvailable:true,defaultLauncherAvailable:true};
const on={...off,state:'ACTIVE',active:true,revision:2,blockedIds:['game','social'],savedIds:['social'],hasSavedSelection:true};
const proposal={challengeId:'attempt1',reference:'4827190635186240',blankIndices:[0,2,4,7,9,11,12,14],snapshot:on};
const buttons=()=>[...host.querySelectorAll('button')];
const button=text=>buttons().find(node=>(node.getAttribute('aria-label')||node.textContent.trim()).startsWith(text));
const click=async text=>act(async()=>button(text).click());
const mount=async(state=off,props={})=>{
  api.getDumbModeState.mockResolvedValue(state);api.getDumbModeApps.mockResolvedValue({snapshot:state,apps:[{id:'game',name:'A Game',mandatory:true,selected:true},{id:'social',name:'Instagram',selected:false},{id:'snake',name:'Snake',mandatory:false}]});
  await act(async()=>root.render(<DumbModeFeature ref={ref} {...props}/>));
};
const entry=()=>[...host.querySelectorAll('[data-digit-slot]')].map(input=>input.value).join('');
const enter=async value=>act(async()=>value.split('').forEach(key=>ref.current.handleKey(key)));
beforeEach(()=>{
  jest.clearAllMocks();host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);ref=createRef();
  api.subscribeToDumbModeUpdates.mockReturnValue(()=>{});api.subscribeToSystemSettingReturns.mockReturnValue(()=>{});
  api.subscribeToInstalledAppsUpdates.mockImplementation(callback=>{installedChanged=callback;return ()=>{};});
  api.cancelDumbModeSetup.mockResolvedValue({});api.cancelDumbModeUnlockChallenge.mockResolvedValue({});
  api.prepareDumbMode.mockResolvedValue({setupId:'setup',snapshot:off});api.activateDumbMode.mockResolvedValue(on);
  api.beginDumbModeUnlockChallenge.mockResolvedValue(proposal);api.verifyDumbModeUnlockChallenge.mockResolvedValue({validated:true});api.unlockDumbMode.mockResolvedValue({...off,revision:3,savedIds:['social'],hasSavedSelection:true});
});
afterEach(()=>{act(()=>root.unmount());host.remove();});

test('starts at an alphabetical picker, mandates games, exempts Snake, then explicitly confirms',async()=>{
  const exit=jest.fn();await mount(off,{onExit:exit});
  expect(host.querySelector('h2').textContent).toBe('Block distractions');
  const game=host.querySelector('input[aria-label="A Game"]');expect(game.checked).toBe(true);expect(game.disabled).toBe(true);
  expect(host.querySelector('input[aria-label=Snake]')).toBeNull();
  act(()=>host.querySelector('input[aria-label=Instagram]').click());await click('Continue');
  expect(api.prepareDumbMode).toHaveBeenCalledWith({selectedIds:['game','social'],expectedRevision:1});
  expect(host.querySelector('h2').textContent).toBe('Confirm Dumb Mode');expect(api.activateDumbMode).not.toHaveBeenCalled();
  await click('Turn on');expect(api.activateDumbMode).toHaveBeenCalledWith({setupId:'setup',expectedRevision:1});expect(exit).toHaveBeenCalledTimes(1);
});
test('eight missing digits require verify then an explicit final off, and Back makes a fresh attempt',async()=>{
  await mount(on);await click('Turn off');expect(host.querySelectorAll('.dm-v2__answers input')).toHaveLength(8);
  expect(host.querySelectorAll('.dm-v2__given')).toHaveLength(8);
  await enter('42165864');expect(entry()).toBe('42165864');
  expect(api.unlockDumbMode).not.toHaveBeenCalled();await click('Continue');
  expect(api.verifyDumbModeUnlockChallenge).toHaveBeenCalledWith({challengeId:'attempt1',digits:'42165864',expectedRevision:2});
  expect(host.querySelector('h2').textContent).toBe('Turn Dumb Mode off?');expect(api.unlockDumbMode).not.toHaveBeenCalled();
  api.beginDumbModeUnlockChallenge.mockResolvedValue({...proposal,challengeId:'attempt2',reference:'9012763450881792',blankIndices:[1,3,5,6,8,10,12,15]});await click('Back');
  expect(api.cancelDumbModeUnlockChallenge).toHaveBeenCalledWith({challengeId:'attempt1'});expect(entry()).toBe('');
  await enter('00000000');await click('Continue');await click('Turn off');expect(api.unlockDumbMode).toHaveBeenCalledWith({challengeId:'attempt2',expectedRevision:2});
});
test('incorrect digits stay editable and do not impose a new challenge or cooldown',async()=>{
  await mount(on);await click('Turn off');await enter('00000000');api.verifyDumbModeUnlockChallenge.mockRejectedValue(new Error('incorrect_digits'));
  await click('Continue');expect(host.textContent).toContain('Edit your entry');expect(entry()).toBe('00000000');
  expect(api.beginDumbModeUnlockChallenge).toHaveBeenCalledTimes(1);expect(button('Continue').disabled).toBe(false);
  act(()=>ref.current.handleKey('LEFT'));await enter('6');expect(entry()).not.toBe('00000000');
});
test('exit recovery never scans apps, prepares or activates a new restriction',async()=>{
  await mount(on,{recoveryOnly:true});expect(api.getDumbModeApps).not.toHaveBeenCalled();await click('Turn off');await enter('42165864');await click('Continue');await click('Turn off');
  expect(api.unlockDumbMode).toHaveBeenCalledTimes(1);expect(api.prepareDumbMode).not.toHaveBeenCalled();expect(api.activateDumbMode).not.toHaveBeenCalled();
});
test('parent snapshot is reused and pending late attempts are canceled after unmount',async()=>{
  let resolve;api.beginDumbModeUnlockChallenge.mockReturnValue(new Promise(done=>{resolve=done;}));
  await mount(on,{dumbModeSnapshot:on});expect(api.getDumbModeState).not.toHaveBeenCalled();expect(api.subscribeToDumbModeUpdates).not.toHaveBeenCalled();
  act(()=>button('Turn off').click());act(()=>root.unmount());root=createRoot(host);
  await act(async()=>resolve(proposal));expect(api.cancelDumbModeUnlockChallenge).toHaveBeenCalledWith({challengeId:'attempt1'});
});
test('missing permissions appear on confirmation and require explicit disclosure agreement',async()=>{
  const missing={...off,enforcementAvailable:false,accessibilityAvailable:false,defaultLauncherAvailable:false};api.prepareDumbMode.mockResolvedValue({setupId:'setup',snapshot:missing});
  await mount(missing);await click('Continue');
  expect(button('Turn on').disabled).toBe(true);await click('Enable app blocking');expect(host.textContent).toContain('stays on-device');
  await click('Decline');expect(api.acceptAccessibilityDisclosure).not.toHaveBeenCalled();
  await click('Enable app blocking');await click('Agree');expect(api.acceptAccessibilityDisclosure).toHaveBeenCalledTimes(1);
});


test('corrupt-store blocking always offers local exit even when the paid inventory rejects',async()=>{
  const corrupt={...off,state:'ERROR',storageUnavailableBlock:true,enforcementAvailable:true};
  api.getDumbModeState.mockResolvedValue(corrupt);api.getDumbModeApps.mockRejectedValue(new Error('dumb_mode_error'));
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={corrupt}/>));
  expect(host.querySelector('h2').textContent).toBe('Dumb Mode');expect(host.querySelector('.dm-status').textContent).toBe('PAUSED');expect(api.getDumbModeApps).not.toHaveBeenCalled();
  await click('Turn off');expect(api.beginDumbModeUnlockChallenge).toHaveBeenCalledWith({expectedRevision:1});
});
test('authoritative ERROR without a parent snapshot survives an unavailable inventory',async()=>{
  api.getDumbModeState.mockResolvedValue({...off,state:'ERROR',storageUnavailableBlock:true});api.getDumbModeApps.mockRejectedValue(new Error('dumb_mode_error'));
  await act(async()=>root.render(<DumbModeFeature ref={ref}/>));
  expect(host.querySelector('h2').textContent).toBe('Dumb Mode');expect(button('Turn off')).toBeDefined();
});


test('gap inputs retain their own positions when filled out of order or edited',async()=>{
  await mount(on);await click('Turn off');
  expect(host.querySelector('input[aria-label="Eight missing digits"]')).toBeNull();
  expect(host.querySelectorAll('[data-digit-slot]')).toHaveLength(8);
  act(()=>host.querySelector('[data-digit-slot="7"]').focus());await enter('4');
  expect(button('Continue').disabled).toBe(true);
  act(()=>host.querySelector('[data-digit-slot="0"]').focus());await enter('4216586');
  expect(entry()).toBe('42165864');expect(button('Continue').disabled).toBe(false);
  act(()=>host.querySelector('[data-digit-slot="3"]').focus());act(()=>ref.current.handleKey('DELETE'));
  expect(host.querySelector('[data-digit-slot="3"]').value).toBe('');
  expect(host.querySelector('[data-digit-slot="4"]').value).toBe('5');
  expect(button('Continue').disabled).toBe(true);await enter('6');await click('Continue');
  expect(api.verifyDumbModeUnlockChallenge).toHaveBeenCalledWith({challengeId:'attempt1',digits:'42165864',expectedRevision:2});
});


test('pending operations keep the same actions without loading or please-wait copy',async()=>{
  let resolve;api.prepareDumbMode.mockReturnValue(new Promise(done=>{resolve=done;}));
  await mount(off);const footer=host.querySelector('.dm-footer');
  await click('Continue');
  expect(host.querySelector('.dm-footer')).toBe(footer);
  expect(host.textContent).not.toMatch(/please wait|loading apps/i);
  expect(host.querySelector('.dm-footer').getAttribute('aria-busy')).toBe('true');
  await act(async()=>resolve({setupId:'setup',snapshot:off}));
  expect(host.querySelector('.dm-footer')).toBe(footer);
});

test('prepared inventory renders immediately and saved selection overrides old catalog defaults',async()=>{
  const snapshot={...off,hasSavedSelection:true,savedIds:['game']};
  act(()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={{apps:[{id:'game',name:'A Game',mandatory:true},{id:'social',name:'Instagram',selected:true}]}}/>));
  expect(host.querySelector('input[aria-label=Instagram]').checked).toBe(false);
  expect(host.textContent).not.toMatch(/loading|please wait/i);
  expect(api.getDumbModeApps).not.toHaveBeenCalled();
});


test('notification permission opens its own Android settings without changing app selections',async()=>{
  const missing={...off,notificationBlockingAvailable:false};api.prepareDumbMode.mockResolvedValue({setupId:'setup',snapshot:missing});
  await mount(missing);await click('Continue');
  await click('Enable notification blocking');
  expect(api.openNotificationAccessSettings).toHaveBeenCalledTimes(1);
  expect(api.activateDumbMode).not.toHaveBeenCalled();
  expect(host.querySelector('h2').textContent).toBe('Confirm Dumb Mode');
});


test('new distracting suggestions join saved choices without reselecting old opt-outs',async()=>{
  const snapshot={...off,hasSavedSelection:true,savedIds:['game','saved']};
  const initialInventory={apps:[
    {id:'game',name:'A Game',mandatory:true},
    {id:'saved',name:'Saved app',selected:false},
    {id:'optout',name:'Old opt-out',selected:true,newlySuggested:false},
    {id:'new-social',name:'New social',selected:true,newlySuggested:true},
    {id:'new-tool',name:'New tool',selected:false,newlySuggested:false},
  ]};
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={initialInventory}/>));
  expect(host.querySelector('input[aria-label="Saved app"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="Old opt-out"]').checked).toBe(false);
  expect(host.querySelector('input[aria-label="New social"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="New tool"]').checked).toBe(false);
  act(()=>host.querySelector('input[aria-label="New social"]').click());
  await click('Continue');
  expect(api.prepareDumbMode).toHaveBeenCalledWith({selectedIds:['game','saved'],expectedRevision:1});
});

test('package changes refresh an open picker and retain explicit checkbox edits',async()=>{
  const snapshot={...off,inventoryRevision:1,hasSavedSelection:true,savedIds:['social']};
  const original=[{id:'social',name:'Old social',selected:true},{id:'tool',name:'Useful tool',selected:false}];
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={{apps:original}}/>));
  act(()=>host.querySelector('input[aria-label="Old social"]').click());
  act(()=>host.querySelector('input[aria-label="Useful tool"]').click());
  api.getDumbModeApps.mockResolvedValue({snapshot:{...snapshot,inventoryRevision:2},apps:[...original,
    {id:'new-social',name:'New social',selected:true,newlySuggested:true},
    {id:'game',name:'New game',mandatory:true,selected:true},
    {id:'unknown',name:'Unknown app',selected:false},
    {id:'snake',name:'Snake',selected:true},
  ]});
  await act(async()=>installedChanged());
  expect(host.querySelector('input[aria-label="Old social"]').checked).toBe(false);
  expect(host.querySelector('input[aria-label="Useful tool"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="New social"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="New game"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="New game"]').disabled).toBe(true);
  expect(host.querySelector('input[aria-label="Unknown app"]').checked).toBe(false);
  expect(host.querySelector('input[aria-label=Snake]')).toBeNull();
  await click('Continue');
  expect(api.prepareDumbMode).toHaveBeenCalledWith({selectedIds:['tool','new-social','game'],expectedRevision:1});
});

test('inventory revision refreshes prepared rows even without an installed-app UI event',async()=>{
  const snapshot={...off,inventoryRevision:1,hasSavedSelection:true,savedIds:[]};
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={{apps:[]}}/>));
  api.getDumbModeApps.mockResolvedValue({snapshot:{...snapshot,inventoryRevision:2},apps:[{id:'new',name:'Fresh social',selected:true,newlySuggested:true}]});
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={{...snapshot,inventoryRevision:2}} initialInventory={{apps:[]}}/>));
  expect(host.querySelector('input[aria-label="Fresh social"]').checked).toBe(true);
});

test('a late bootstrap cannot replace inventory refreshed after installation',async()=>{
  let finishBootstrap;
  api.getDumbModeApps.mockReturnValueOnce(new Promise(resolve=>{finishBootstrap=resolve;}));
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={off}/>));
  api.getDumbModeApps.mockResolvedValue({snapshot:off,apps:[{id:'new',name:'Installed now',selected:true}]});
  await act(async()=>installedChanged());
  await act(async()=>finishBootstrap({snapshot:off,apps:[{id:'old',name:'Old response',selected:true}]}));
  expect(host.querySelector('input[aria-label="Installed now"]')).not.toBeNull();
  expect(host.querySelector('input[aria-label="Old response"]')).toBeNull();
});

test('install events coalesce while a catalog read is pending and discard its stale rows',async()=>{
  const snapshot={...off,inventoryRevision:1};let finishOld;
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={{apps:[]}}/>));
  api.getDumbModeApps.mockReturnValueOnce(new Promise(resolve=>{finishOld=resolve;}));
  act(()=>{installedChanged();});act(()=>{installedChanged();});act(()=>{installedChanged();});
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(1);
  api.getDumbModeApps.mockResolvedValue({snapshot:{...snapshot,inventoryRevision:2},apps:[{id:'new',name:'Newest social',selected:true}]});
  await act(async()=>finishOld({snapshot,apps:[{id:'stale',name:'Stale response',selected:true}]}));
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(2);
  expect(host.querySelector('input[aria-label="Newest social"]')).not.toBeNull();
  expect(host.querySelector('input[aria-label="Stale response"]')).toBeNull();
});

test('late classification updates untouched rows while retaining a deliberate uncheck',async()=>{
  const snapshot={...off,inventoryRevision:1,hasSavedSelection:true,savedIds:[]};
  const apps=[{id:'untouched',name:'Untouched app',selected:false},{id:'edited',name:'Edited app',selected:false}];
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={{apps}}/>));
  act(()=>host.querySelector('input[aria-label="Edited app"]').click());
  act(()=>host.querySelector('input[aria-label="Edited app"]').click());
  api.getDumbModeApps.mockResolvedValue({snapshot:{...snapshot,inventoryRevision:2},apps:apps.map(app=>({...app,selected:true,newlySuggested:true}))});
  await act(async()=>installedChanged());
  expect(host.querySelector('input[aria-label="Untouched app"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="Edited app"]').checked).toBe(false);
});

test('stale native catalogs have a bounded recovery budget and never replace current choices',async()=>{
  const snapshot={...off,inventoryRevision:1};
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot} initialInventory={{apps:[{id:'keep',name:'Keep choice',selected:true}]}}/>));
  api.getDumbModeApps.mockResolvedValue({snapshot,apps:[{id:'old',name:'Old response',selected:true}]});
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={{...snapshot,inventoryRevision:2}} initialInventory={{apps:[]}}/>));
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(3);
  expect(host.querySelector('input[aria-label="Keep choice"]').checked).toBe(true);
  expect(host.querySelector('input[aria-label="Old response"]')).toBeNull();
});

test('bootstrap inventory older than the authoritative snapshot is refreshed rather than displayed',async()=>{
  const snapshot={...off,inventoryRevision:2};
  api.getDumbModeApps.mockResolvedValueOnce({snapshot:{...snapshot,inventoryRevision:1},apps:[{id:'old',name:'Stale bootstrap',selected:true}]})
    .mockResolvedValue({snapshot,apps:[{id:'new',name:'Fresh bootstrap',selected:true}]});
  await act(async()=>root.render(<DumbModeFeature ref={ref} dumbModeSnapshot={snapshot}/>));
  expect(host.querySelector('input[aria-label="Stale bootstrap"]')).toBeNull();
  expect(host.querySelector('input[aria-label="Fresh bootstrap"]')).not.toBeNull();
  expect(api.getDumbModeApps).toHaveBeenCalledTimes(2);
});
