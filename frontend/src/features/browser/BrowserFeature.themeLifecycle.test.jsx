import { act } from 'react';
import { createRoot } from 'react-dom/client';
import BrowserFeature from './BrowserFeature';
import { ThemeContext } from '../customization/ThemeProvider';
import * as native from '../../lib/launcherApps';
global.IS_REACT_ACT_ENVIRONMENT = true;
test('backgrounding retires a delayed palette start; foreground restarts once with current bounds',async()=>{
  const frames=[];const visibility=jest.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  jest.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>{frames.push(cb);return frames.length;});
  jest.spyOn(window,'cancelAnimationFrame').mockImplementation(()=>{});
  let complete;
  const sync=jest.spyOn(native,'syncMiniscreenNativeTheme').mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;})).mockResolvedValue({applied:true});
  const start=jest.spyOn(native,'startBuiltInBrowser').mockResolvedValue({native:true});
  jest.spyOn(native,'stopBuiltInBrowser').mockResolvedValue({stopped:true});
  jest.spyOn(native,'addBrowserStateListener').mockResolvedValue({remove:()=>{}});
  const host=document.createElement('div'),root=createRoot(host);
  try{
    await act(async()=>root.render(<ThemeContext.Provider value={{committed:{wallpaperId:'photo',foreground:'#ffffff'}}}><BrowserFeature onExit={()=>{}}/></ThemeContext.Provider>));
    await act(async()=>{frames.splice(0).forEach(fn=>fn());});
    expect(sync).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('hidden');act(()=>document.dispatchEvent(new Event('visibilitychange')));
    await act(async()=>complete({applied:true}));
    expect(start).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');act(()=>document.dispatchEvent(new Event('visibilitychange')));
    await act(async()=>{frames.splice(0).forEach(fn=>fn());});
    expect(start).toHaveBeenCalledTimes(1);
  } finally {act(()=>root.unmount());jest.restoreAllMocks();}
});
