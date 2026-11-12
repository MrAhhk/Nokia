import { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "fs";
import Keypad from "./Keypad";

test('quick D-pad taps animate the matching motion: the ring tilts toward Up/Down/Left/Right, Centre sinks only the centre key',()=>{
  const previousAnimate=Object.getOwnPropertyDescriptor(Element.prototype,'animate');
  const previousMedia=Object.getOwnPropertyDescriptor(window,'matchMedia');
  const calls=[];
  Object.defineProperty(Element.prototype,'animate',{configurable:true,value:function(frames,timing){calls.push({el:this,frames,timing});return {cancel(){}}; }});
  Object.defineProperty(window,'matchMedia',{configurable:true,value:()=>({matches:false})});
  const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
  const send=(key,type)=>act(()=>{const event=new Event(type,{bubbles:true});Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});key.dispatchEvent(event);});
  try {
    act(()=>root.render(<Keypad variant="launcher" onKeypadPress={()=>{}}/>));
    const tap=label=>{const key=host.querySelector(`[aria-label="${label}"]`);send(key,'pointerdown');send(key,'pointerup');return calls[calls.length-1];};
    const expected={Up:'rotateX(8deg)',Down:'rotateX(-8deg)',Left:'rotateY(-8deg)',Right:'rotateY(8deg)'};
    for(const [label,tilt] of Object.entries(expected)){
      const call=tap(label);
      expect(call.el.classList.contains('physical-dpad__rocker')).toBe(true);
      expect(call.frames[1].transform).toContain(tilt);
    }
    const select=tap('Select');
    expect(select.el.classList.contains('physical-dpad__cap')).toBe(true);
    expect(select.frames[1].transform).toContain('translateY(2px)');
  } finally {
    act(()=>root.unmount());host.remove();
    if(previousAnimate)Object.defineProperty(Element.prototype,'animate',previousAnimate);else delete Element.prototype.animate;
    if(previousMedia)Object.defineProperty(window,'matchMedia',previousMedia);else delete window.matchMedia;
  }
});

test('one continuous stroke per tap: down on press, spring back on release, never two motions or a queue; reduced motion is still',()=>{
  const previousAnimate=Object.getOwnPropertyDescriptor(Element.prototype,'animate');
  const previousMedia=Object.getOwnPropertyDescriptor(window,'matchMedia');
  const active=new Set();let reduce=false;const calls=[];
  const animate=jest.fn(function(frames,timing){const animation={frames,timing,playState:'running',onfinish:null,cancel:jest.fn(()=>{active.delete(animation);animation.playState='idle';}),
    finish(){this.playState='finished';active.delete(this);this.onfinish?.();}};active.add(animation);calls.push(animation);return animation;});
  Object.defineProperty(Element.prototype,'animate',{configurable:true,value:animate});
  Object.defineProperty(window,'matchMedia',{configurable:true,value:()=>({matches:reduce})});
  const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
  const send=(key,type)=>act(()=>{const event=new Event(type,{bubbles:true});Object.defineProperties(event,{pointerId:{value:1},pointerType:{value:'mouse'}});key.dispatchEvent(event);});
  try {
    act(()=>root.render(<Keypad variant="launcher" onKeypadPress={()=>{}}/>));
    const key=host.querySelector('[data-testid=keypad-btn-2]');
    for(let i=0;i<20;i++) {
      send(key,'pointerdown');
      const down=calls[calls.length-1];
      expect(active.size).toBe(1);
      expect(down.timing).toMatchObject({duration:90,fill:'forwards'});
      expect(down.frames[1].transform).toBe('translateY(3px) scaleY(.95)');
      // A quick tap released before the bottom keeps going down first: no spring until the press finishes.
      send(key,'pointerup');
      expect(calls[calls.length-1]).toBe(down);
      act(()=>down.finish());
      const up=calls[calls.length-1];
      expect(up).not.toBe(down);
      expect(up.timing.duration).toBe(230);
      expect(up.frames[0].transform).toBe('translateY(3px) scaleY(.95)');
      expect(up.frames[2].transform).toBe('translateY(0) scaleY(1)');
      expect(active.size).toBe(1);
    }
    act(()=>window.dispatchEvent(new Event('blur')));expect(active.size).toBe(0);
    reduce=true;const count=animate.mock.calls.length;send(key,'pointerdown');send(key,'pointerup');expect(animate).toHaveBeenCalledTimes(count);
  } finally {
    act(()=>root.unmount());host.remove();
    if(previousAnimate)Object.defineProperty(Element.prototype,'animate',previousAnimate);else delete Element.prototype.animate;
    if(previousMedia)Object.defineProperty(window,'matchMedia',previousMedia);else delete window.matchMedia;
  }
});

test('touch PointerEvents alone depress every finger and hand off cleanly to TouchList',()=>{
  const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
  act(()=>root.render(<Keypad variant="launcher" onKeypadPress={()=>{}}/>));
  const keys=Array.from(host.querySelectorAll('.physical-number')).slice(0,5);
  const send=(key,type,id)=>act(()=>{
    const event=new Event(type,{bubbles:true});Object.defineProperties(event,{pointerType:{value:'touch'},pointerId:{value:id}});key.dispatchEvent(event);
  });
  try {
    keys.forEach((key,id)=>send(key,'pointerdown',id));
    expect(host.querySelectorAll('[data-pressed=true]')).toHaveLength(5);
    keys.forEach((key,id)=>send(key,'pointerup',id));
    expect(host.querySelector('[data-pressed]')).toBeNull();
    keys.forEach((key,id)=>send(key,'pointerdown',id));
    act(()=>{const event=new Event('touchstart',{bubbles:true});Object.defineProperty(event,'touches',{value:keys.map((target,identifier)=>({target,identifier}))});keys[0].dispatchEvent(event);});
    keys.forEach((key,id)=>send(key,'pointerup',id));
    expect(host.querySelectorAll('[data-pressed=true]')).toHaveLength(5);
    act(()=>{const event=new Event('touchend',{bubbles:true});Object.defineProperty(event,'touches',{value:[]});keys[0].dispatchEvent(event);});
    expect(host.querySelector('[data-pressed]')).toBeNull();
  } finally {act(()=>root.unmount());host.remove();}
});

test('mobile TouchList retains all fingers through pointer-capture changes without a two/three touch limit',()=>{
  const host=document.createElement('div');document.body.appendChild(host);
  const root=createRoot(host);
  act(()=>root.render(<Keypad variant="launcher" onKeypadPress={()=>{}}/>));
  const keys=Array.from({length:9},(_,i)=>host.querySelector(`[data-testid="keypad-btn-${i+1}"]`));
  const touches=Array.from({length:32},(_,identifier)=>({identifier,target:keys[identifier%keys.length]}));
  const send=(type,active)=>act(()=>{const event=new Event(type,{bubbles:true});Object.defineProperty(event,'touches',{value:active});keys[0].dispatchEvent(event);});
  try {
    send('touchstart',touches);
    expect(host.querySelectorAll('[data-pressed=true]')).toHaveLength(9);
    act(()=>{const event=new Event('lostpointercapture',{bubbles:true});Object.defineProperties(event,{pointerId:{value:3},pointerType:{value:'touch'}});keys[2].dispatchEvent(event);});
    expect(host.querySelectorAll('[data-pressed=true]')).toHaveLength(9);
    send('touchend',touches.slice(23));
    expect(host.querySelectorAll('[data-pressed=true]')).toHaveLength(9);
    send('touchstart',[{identifier:23,target:keys[0]}]);
    expect(host.querySelectorAll('[data-pressed=true]')).toHaveLength(1);
    expect(keys[0].dataset.pressed).toBe('true');
    expect(keys[5].dataset.pressed).toBeUndefined();
    send('touchcancel',[]);expect(host.querySelector('[data-pressed]')).toBeNull();
  } finally {act(()=>root.unmount());host.remove();}
});

test('physical feedback belongs to each pointer and releases immediately during rapid taps', () => {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host); const onKeypadPress=jest.fn();
  act(()=>root.render(<Keypad variant="launcher" onKeypadPress={onKeypadPress}/>));
  const two=host.querySelector('[data-testid="keypad-btn-2"]');
  const three=host.querySelector('[data-testid="keypad-btn-3"]');
  const pointer=(key,type,id)=>act(()=>{
    const event=new Event(type,{bubbles:true});Object.defineProperty(event,'pointerId',{value:id});key.dispatchEvent(event);
  });
  try {
    pointer(two,'pointerdown',1);pointer(three,'pointerdown',2);
    expect(two.dataset.pressed).toBe('true');expect(three.dataset.pressed).toBe('true');
    pointer(two,'pointerup',1);expect(two.dataset.pressed).toBeUndefined();expect(three.dataset.pressed).toBe('true');
    pointer(three,'pointercancel',2);expect(three.dataset.pressed).toBeUndefined();
    onKeypadPress.mockClear();
    for(let i=0;i<20;i++) {
      pointer(two,'pointerdown',i+10);expect(two.dataset.pressed).toBe('true');
      pointer(two,'pointerup',i+10);expect(two.dataset.pressed).toBeUndefined();
    }
    expect(onKeypadPress).toHaveBeenCalledTimes(20);
    pointer(two,'pointerdown',90);pointer(three,'pointerdown',91);
    act(()=>window.dispatchEvent(new Event('blur')));
    expect(host.querySelector('[data-pressed]')).toBeNull();
  } finally {act(()=>root.unmount());host.remove();}
});

global.IS_REACT_ACT_ENVIRONMENT = true;

test("a held physical direction emits once even when its click arrives after 450 ms", () => {
  jest.useFakeTimers();
  const onKeypadPress = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<Keypad variant="launcher" onKeypadPress={onKeypadPress} />));
    const down = container.querySelector('button[aria-label="Down"]');
    act(() => down.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    act(() => jest.advanceTimersByTime(600));
    act(() => down.dispatchEvent(new Event("pointerup", { bubbles: true })));
    act(() => down.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(onKeypadPress.mock.calls).toEqual([["DOWN"]]);
    // Accessibility/keyboard-generated clicks need not have a pointerdown.
    act(() => down.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(onKeypadPress.mock.calls).toEqual([["DOWN"], ["DOWN"]]);
  } finally {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  }
});

test("key feedback does not schedule React timers while typing", () => {
  jest.useFakeTimers();
  const onKeypadPress = jest.fn();
  const timeout = jest.spyOn(global, "setTimeout");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Keypad onKeypadPress={onKeypadPress} />));

  act(() => container.querySelector('[data-testid="keypad-btn-2"]').click());
  act(() => container.querySelector('[data-testid="keypad-btn-3"]').click());

  expect(onKeypadPress.mock.calls).toEqual([["2"], ["3"]]);
  expect(timeout).not.toHaveBeenCalled();

  act(() => root.unmount());
  container.remove();
  jest.useRealTimers();
});

test("system-keyboard keys do not animate every changed CSS property", () => {
  const source = fs.readFileSync(__filename.replace(".performance.test", ""), "utf8");
  expect(source).not.toContain("transition-all");
});

test.each(["nokia", "sidephone"])("%s physical controls preserve logical keys and twenty rapid alternating inputs", (appearance) => {
  const onKeypadPress = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Keypad variant="launcher" appearance={appearance} onKeypadPress={onKeypadPress} />));
  for (const [label, key] of [["Go to or Delete", "SOFT_LEFT"], ["Settings or Back", "SOFT_RIGHT"], ["Phone or Call", "GREEN"], ["Home", "END"], ["Up", "UP"], ["Left", "LEFT"], ["Select", "SELECT"], ["Right", "RIGHT"], ["Down", "DOWN"]]) {
    act(() => container.querySelector(`button[aria-label="${label}"]`).click());
    expect(onKeypadPress).toHaveBeenLastCalledWith(key);
  }
  onKeypadPress.mockClear();
  for (let i = 0; i < 20; i++) {
    act(() => container.querySelector(`[data-testid="keypad-btn-${i % 2 ? "3" : "2"}"]`).click());
  }
  expect(onKeypadPress.mock.calls.map(([key]) => key).join("")).toBe("23".repeat(10));
  act(() => root.unmount());
  container.remove();
});

test("launcher zero key emits flashlight on long press and zero on short press", () => {
  jest.useFakeTimers();
  const onKeypadPress = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={onKeypadPress} />));
  const zero = container.querySelector('[data-testid="keypad-btn-0"]');

  act(() => zero.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  act(() => jest.advanceTimersByTime(600));
  expect(onKeypadPress).toHaveBeenLastCalledWith("FLASHLIGHT");
  act(() => zero.dispatchEvent(new Event("pointerup", { bubbles: true })));
  act(() => zero.click());
  expect(onKeypadPress).toHaveBeenCalledTimes(1);

  onKeypadPress.mockClear();
  act(() => zero.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  act(() => zero.dispatchEvent(new Event("pointerup", { bubbles: true })));
  act(() => zero.click());
  expect(onKeypadPress).toHaveBeenLastCalledWith("0");

  act(() => root.unmount());
  container.remove();
  jest.useRealTimers();
});

test("launcher hash and end keys expose deliberate long-press intents", () => {
  jest.useFakeTimers();
  const onKeypadPress = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={onKeypadPress} />));

  const hash = container.querySelector('[data-testid="keypad-btn-hash"]');
  act(() => hash.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  act(() => jest.advanceTimersByTime(600));
  expect(onKeypadPress).toHaveBeenLastCalledWith("NOTIFICATION_MODE");
  act(() => hash.dispatchEvent(new Event("pointerup", { bubbles: true })));
  act(() => hash.click());
  expect(onKeypadPress).toHaveBeenCalledTimes(1);

  const end = container.querySelector('[data-testid="keypad-btn-end"]');
  act(() => end.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  act(() => jest.advanceTimersByTime(600));
  expect(onKeypadPress).toHaveBeenLastCalledWith("LOCK_SCREEN");
  act(() => end.dispatchEvent(new Event("pointerup", { bubbles: true })));
  act(() => end.click());
  expect(onKeypadPress).toHaveBeenCalledTimes(2);

  act(() => root.unmount());
  container.remove();
  jest.useRealTimers();
});

test("leaving the WebView cancels pending long presses so accessibility actions cannot stick", () => {
  jest.useFakeTimers();
  const onKeypadPress = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={onKeypadPress} />));

  const end = container.querySelector('[data-testid="keypad-btn-end"]');
  act(() => end.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => jest.advanceTimersByTime(600));

  expect(onKeypadPress).not.toHaveBeenCalledWith("LOCK_SCREEN");

  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  act(() => root.unmount());
  container.remove();
  jest.useRealTimers();
});

test("supports simultaneous multi-touch pointerdown on multiple keys without losing inputs", () => {
  const onKeypadPress = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<Keypad variant="launcher" onKeypadPress={onKeypadPress} />));

  const key2 = container.querySelector('[data-testid="keypad-btn-2"]');
  const key3 = container.querySelector('[data-testid="keypad-btn-3"]');

  // Both fingers land simultaneously (multi-touch)
  act(() => {
    key2.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    key3.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });

  expect(onKeypadPress).toHaveBeenCalledWith("2");
  expect(onKeypadPress).toHaveBeenCalledWith("3");
  expect(onKeypadPress).toHaveBeenCalledTimes(2);

  // Subsequent synthetic click events from browser must be deduplicated
  act(() => {
    key2.dispatchEvent(new Event("pointerup", { bubbles: true }));
    key3.dispatchEvent(new Event("pointerup", { bubbles: true }));
    key2.click();
    key3.click();
  });

  expect(onKeypadPress).toHaveBeenCalledTimes(2);

  act(() => root.unmount());
  container.remove();
});


test('queued touch-generated clicks cannot replay already delivered keypad presses',()=>{
  const host=document.createElement('div');const root=createRoot(host);const press=jest.fn();
  try{
    act(()=>root.render(<Keypad variant="launcher" onKeypadPress={press}/>));const key=host.querySelector('[data-testid=keypad-btn-2]');
    act(()=>{for(let i=0;i<20;i++){key.dispatchEvent(new Event('pointerdown',{bubbles:true}));key.dispatchEvent(new Event('pointerup',{bubbles:true}));}});
    expect(press).toHaveBeenCalledTimes(20);
    act(()=>{for(let i=0;i<20;i++){const click=new MouseEvent('click',{bubbles:true,detail:1});Object.defineProperty(click,'sourceCapabilities',{value:{firesTouchEvents:true}});key.dispatchEvent(click);}});
    expect(press).toHaveBeenCalledTimes(20);
    act(()=>key.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:0})));
    expect(press).toHaveBeenCalledTimes(21);
  }finally{act(()=>root.unmount());}
});
