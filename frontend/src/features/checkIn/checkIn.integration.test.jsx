import { act } from "react";
import { createRoot } from "react-dom/client";
import NokiaLauncher from "@/components/NokiaLauncher";
import * as api from "@/lib/launcherApps";
import { BillingContext } from "@/features/billing/BillingContext";
import fixture from "@/features/billing/__fixtures__/billing-v1.json";
import { CHECK_IN_KEY, LEGACY_CHECK_IN_KEY, ONE_WEEK_MS, REMINDER_MS } from "./checkInState";
global.IS_REACT_ACT_ENVIRONMENT=true;
let root,container;
beforeEach(()=>{
  localStorage.clear();window.Capacitor={isNativePlatform:()=>true};
  localStorage.setItem('nokia-launcher.onboarding',JSON.stringify({completed:true}));
  localStorage.setItem(CHECK_IN_KEY,JSON.stringify({version:1,shown:false,paidSeenAt:Date.now()-ONE_WEEK_MS}));
  jest.spyOn(api,'getDeviceStatus').mockResolvedValue({});
  jest.spyOn(api,'getDeviceConversations').mockResolvedValue([]);
  container=document.createElement('div');document.body.appendChild(container);root=createRoot(container);
});
afterEach(()=>{act(()=>root.unmount());container.remove();delete window.Capacitor;jest.restoreAllMocks();});
const mount=(billing)=>act(async()=>{await import('./WeekCheckIn');root.render(billing?<BillingContext.Provider value={{billingView:{...fixture,access:billing}}}><NokiaLauncher apps={[]}/></BillingContext.Provider>:<NokiaLauncher apps={[]}/>);});
test("one-week invitation survives remount as consumed and blocks Home dial input",async()=>{
  await mount();
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
  expect(JSON.parse(localStorage.getItem(CHECK_IN_KEY)).shown).toBe(true);
  await act(async()=>container.querySelector('[data-testid="keypad-btn-2"]').click());
  expect(container.querySelector('.lcd-dial-number')).toBeNull();
  await act(async()=>window.dispatchEvent(new Event('nokia-home-request')));
  expect(container.querySelector('[data-testid="week-check-in"]')).toBeNull();
  act(()=>root.unmount());root=createRoot(container);await mount();
  expect(container.querySelector('[data-testid="week-check-in"]')).toBeNull();
});
test("does not consume the invitation while onboarding owns the LCD",async()=>{
  localStorage.removeItem('nokia-launcher.onboarding');
  await mount();
  expect(container.querySelector('[data-testid="onboarding-guide"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="week-check-in"]')).toBeNull();
  expect(JSON.parse(localStorage.getItem(CHECK_IN_KEY)).shown).toBe(false);
});
test("a trial user is not asked and the stored state is untouched",async()=>{
  const seeded=localStorage.getItem(CHECK_IN_KEY);
  await mount({full:true,sources:["trial"]});
  expect(container.querySelector('[data-testid="week-check-in"]')).toBeNull();
  expect(localStorage.getItem(CHECK_IN_KEY)).toBe(seeded);
});
test("Green selects the focused choice in the popup",async()=>{
  await mount();
  await act(async()=>container.querySelector('[data-testid="keypad-btn-tab"]').click());
  expect(container.querySelector('[data-check-in-step]').dataset.checkInStep).toBe("screen");
});
test("a paid store user is asked once billing says so",async()=>{
  await mount({full:true,sources:["storeLifetime"]});
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
});
test("an already-installed user with legacy evidence is asked after update",async()=>{
  localStorage.removeItem(CHECK_IN_KEY);
  localStorage.setItem(LEGACY_CHECK_IN_KEY,JSON.stringify({startedAt:Date.now()-2*ONE_WEEK_MS,shown:true}));
  await mount();
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
  expect(JSON.parse(localStorage.getItem(CHECK_IN_KEY)).shown).toBe(true);
});
test("a paying user who never set Nokia as Home still gets it: it shows over the 'Make Nokia your Home' card, which stays afterwards",async()=>{
  jest.spyOn(api,'getDumbModeState').mockResolvedValue({state:'OFF',active:false,revision:1,blockedIds:[],mandatoryIds:[],defaultLauncherAvailable:false});
  await mount();
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
  expect(JSON.parse(localStorage.getItem(CHECK_IN_KEY)).shown).toBe(true);
  await act(async()=>container.querySelector('[aria-label="Close check-in"]').click());
  expect(container.querySelector('[data-testid="week-check-in"]')).toBeNull();
  expect(container.querySelector('[data-testid="default-launcher-notice"]')).not.toBeNull();
});
test("closed without any action: it comes back once, 3 days later, as the final time",async()=>{
  localStorage.setItem(CHECK_IN_KEY,JSON.stringify({version:1,shown:true,paidSeenAt:Date.now()-2*ONE_WEEK_MS,shownAt:Date.now()-REMINDER_MS,engaged:false,final:false}));
  await mount();
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
  expect(container.textContent).toContain("Last time — we won't ask again.");
  expect(JSON.parse(localStorage.getItem(CHECK_IN_KEY)).final).toBe(true);
});
test("tapping an action in the popup records engagement so it never returns",async()=>{
  jest.spyOn(api,'openAppReview').mockResolvedValue(undefined);
  await mount();
  for (const label of ["Calmer","Yes","★ Rate on Google Play"]) await act(async()=>[...container.querySelectorAll('[data-check-in-choice]')].find(b=>b.textContent===label).click());
  expect(JSON.parse(localStorage.getItem(CHECK_IN_KEY)).engaged).toBe(true);
});
test("after 'Set as Home app' succeeds the check-in still shows later in the same session (the setup flag must not block it forever)",async()=>{
  localStorage.setItem(CHECK_IN_KEY,JSON.stringify({version:1,shown:false,paidSeenAt:Date.now()}));
  let emit;
  jest.spyOn(api,'subscribeToDumbModeUpdates').mockImplementation(callback=>{emit=callback;return jest.fn();});
  jest.spyOn(api,'openSystemSetting').mockResolvedValue(undefined);
  const off={state:'OFF',active:false,revision:1,blockedIds:[],mandatoryIds:[]};
  jest.spyOn(api,'getDumbModeState').mockResolvedValue({...off,defaultLauncherAvailable:false});
  await mount();
  const setup=[...container.querySelectorAll('[data-testid="default-launcher-notice"] button')].find(b=>/set as home/i.test(b.textContent));
  await act(async()=>setup.click());
  await act(async()=>emit({...off,defaultLauncherAvailable:true}));
  expect(container.querySelector('[data-testid="default-launcher-notice"]')).toBeNull();
  localStorage.setItem(CHECK_IN_KEY,JSON.stringify({version:1,shown:false,paidSeenAt:Date.now()-ONE_WEEK_MS}));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(container.querySelector('[data-testid="week-check-in"]')).not.toBeNull();
});
