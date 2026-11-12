import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Screen from './Screen';
global.IS_REACT_ACT_ENVIRONMENT = true;

test.each(['menu', 'contacts', 'settings'])('%s rail uses displayed rows without activating a row and keeps fixed chrome outside scroll', view => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const open = jest.fn(), jump = jest.fn();
  const menuItems = [{ id: 'a', name: 'An', label: 'An' }, { id: 'd', name: 'Đạt', label: 'Đạt', switchOn: true }];
  try {
    act(() => root.render(<Screen currentView={view} menuItems={menuItems} selectedIndex={0} deviceStatus={{}}
      currentTime={new Date()} searchQuery="a" searchActive onAppClick={open} onSettingClick={open} onContactClick={open} onListJump={jump} />));
    act(() => container.querySelector('[aria-label="Next alphabet section"]').click());
    expect(jump).toHaveBeenCalledWith(1);
    expect(open).not.toHaveBeenCalled();
    const list = container.querySelector('.lcd-list');
    expect(list.querySelector('.lcd-list-header')).toBeNull();
    expect(list.querySelector('.lcd-list-softkeys')).toBeNull();
    expect(list.querySelector('[data-alphabet-rail]')).toBeNull();
    expect(list.querySelectorAll('[data-alphabet-row]').length).toBe(2);
    if (view === 'settings') expect(container.querySelector('[role=switch]').getAttribute('aria-checked')).toBe('true');
    if (view === 'menu') expect(container.querySelector('.alphabet-section-heading').textContent).toBe('A');
  } finally { act(() => root.unmount()); }
});


test('a rail jump is not overwritten by the selected-row auto scroll',()=>{
  jest.useFakeTimers();
  const container=document.createElement('div');document.body.appendChild(container);const root=createRoot(container);
  const items=['An','Bob','Cat','Dan'].map(name=>({id:name,name}));
  function Host(){const [index,setIndex]=useState(0);return <Screen currentView="settings" menuItems={items} selectedIndex={index} currentTime={new Date()} deviceStatus={{}} onListJump={setIndex}/>;}
  try{
    act(()=>root.render(<Host/>));act(()=>jest.advanceTimersByTime(20));
    const list=container.querySelector('.lcd-list');const scroll=jest.fn();list.scrollTo=scroll;
    Object.defineProperties(list,{clientHeight:{configurable:true,value:80},scrollHeight:{configurable:true,value:400},offsetTop:{configurable:true,value:0}});
    list.getBoundingClientRect=()=>({top:0});
    [...list.querySelectorAll('[data-alphabet-row]')].forEach((row,index)=>{
      row.getBoundingClientRect=()=>({top:index*40});
      Object.defineProperties(row,{offsetTop:{configurable:true,value:index*40},clientHeight:{configurable:true,value:40}});
    });
    act(()=>container.querySelector('[aria-label="Next alphabet section"]').click());
    act(()=>jest.advanceTimersByTime(20));
    expect(scroll.mock.calls).toEqual([[{top:40,behavior:'smooth'}]]);
  }finally{act(()=>root.unmount());container.remove();jest.useRealTimers();}
});
