export function nativeThemePalette(theme) {
  const white = theme.foreground === '#ffffff';
  return {
    enabled: theme.wallpaperId !== 'default',
    foreground: white ? '#ffffff' : '#000000',
    background: white ? '#111111' : '#f7f7f7',
  };
}
