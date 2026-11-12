import {act} from 'react';
import {createRoot} from 'react-dom/client';
import useScreenEdgeFit from './useScreenEdgeFit';

test('nested corners follow actual independent X/Y insets and clean up on unmount',()=>{
  const previous=window.__nokiaDisplayCorners;
  const ratio=Object.getOwnPropertyDescriptor(window,'devicePixelRatio');
  Object.defineProperty(window,'devicePixelRatio',{configurable:true,value:3});
  window.__nokiaDisplayCorners={radiiPx:[102,102,102,102]};
  const rect=jest.spyOn(Element.prototype,'getBoundingClientRect').mockReturnValue({left:10,right:innerWidth-10,bottom:innerHeight-6});
  const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
  function Fixture(){const ref=useScreenEdgeFit('nokia',true);return <div ref={ref}><div className="physical-keypad"/></div>;}
  try {
    act(()=>root.render(<Fixture/>));
    const tray=host.querySelector('.physical-keypad');
    expect(tray.style.borderBottomLeftRadius).toBe('24px 28px');
    expect(tray.style.borderBottomRightRadius).toBe('24px 28px');
    window.__nokiaDisplayCorners={radiiPx:[0,0,0,0]};
    act(()=>window.dispatchEvent(new Event('nokia-display-corners-change')));
    expect(tray.style.borderBottomLeftRadius).toBe('0px 0px');
    act(()=>root.unmount());rect.mockClear();
    window.dispatchEvent(new Event('nokia-display-corners-change'));
    expect(rect).not.toHaveBeenCalled();
  } finally {
    rect.mockRestore();host.remove();window.__nokiaDisplayCorners=previous;
    if(ratio)Object.defineProperty(window,'devicePixelRatio',ratio);
  }
});
