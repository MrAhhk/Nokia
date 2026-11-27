import { nativeThemePalette } from './nativeThemePalette';
test('default leaves native colors intact, light and dark wallpapers use exact contrast pairs',()=>{
  expect(nativeThemePalette({wallpaperId:'default',foreground:'#ffffff'})).toEqual({enabled:false,foreground:'#ffffff',background:'#111111'});
  expect(nativeThemePalette({wallpaperId:'custom',foreground:'#ffffff'})).toEqual({enabled:true,foreground:'#ffffff',background:'#111111'});
  expect(nativeThemePalette({wallpaperId:'n9-autumn',foreground:'#000000'})).toEqual({enabled:true,foreground:'#000000',background:'#f7f7f7'});
});
