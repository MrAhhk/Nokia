import { useLayoutEffect, useRef } from 'react';

// Internal caps follow their actual inset from the outer panel, not 9cqw.
// Geometry is read only on layout/native-inset changes, never on key input.
export default function useScreenEdgeFit(appearance, native) {
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const root=ref.current;
    if (!root || !native || appearance==='sidephone') return;
    const targets=[
      [root.querySelector('.physical-keypad'),[2,3]],
      [root.querySelector('.physical-number:nth-child(10) .physical-key__face'),[3]],
      [root.querySelector('.physical-number:nth-child(12) .physical-key__face'),[2]],
      [root.querySelector('.physical-number:nth-child(10) .physical-key__surface'),[3]],
      [root.querySelector('.physical-number:nth-child(12) .physical-key__surface'),[2]],
    ].filter(([element])=>element);
    const names=['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius'];
    const apply=()=>{
      const radii=window.__nokiaDisplayCorners?.radiiPx || [0,0,0,0];
      const scale=window.devicePixelRatio || 1;
      const updates=targets.map(([element,corners])=>{
        const rect=element.getBoundingClientRect();
        return [element,corners.map(index=>{
          const radius=radii[index]/scale;
          const x=index===2?innerWidth-rect.right:rect.left;
          const y=innerHeight-rect.bottom;
          return [names[index],`${Math.max(0,radius-Math.max(0,x))}px ${Math.max(0,radius-Math.max(0,y))}px`];
        })];
      });
      updates.forEach(([element,styles])=>styles.forEach(([name,value])=>{element.style[name]=value;}));
    };
    apply();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(apply);
    targets.forEach(([element])=>observer?.observe(element));
    window.addEventListener('resize',apply);window.addEventListener('nokia-display-corners-change',apply);
    return ()=>{observer?.disconnect();window.removeEventListener('resize',apply);window.removeEventListener('nokia-display-corners-change',apply);};
  },[appearance,native]);
  return ref;
}
