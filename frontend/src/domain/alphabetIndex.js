// Pure display rules: the index always refers to the supplied, already-loaded list.
export const getAlphabetLabel = item =>
  item?.displayName || item?.name || item?.label || item?.title || item?.packageName || '';

export const foldAlphabetLabel = label => String(label ?? '').trim()
  .replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

export const getAlphabetSection = label => {
  const first = foldAlphabetLabel(label).charAt(0);
  return /^[A-Z]$/.test(first) ? first : '#';
};

const sectionOrder = key => key === 'top' ? -1 : key === '#' ? 26 : key.charCodeAt(0) - 65;

export const buildAlphabetIndex = (items = [], getLabel = getAlphabetLabel) => {
  const firstRows = new Map();
  items.forEach((item, index) => {
    const key = item?.alphabetSection === 'top' ? 'top' : getAlphabetSection(getLabel(item));
    if (!firstRows.has(key)) firstRows.set(key, { key, label: key === 'top' ? 'Top' : key, index });
  });
  return [...firstRows.values()].sort((a, b) => sectionOrder(a.key) - sectionOrder(b.key));
};

export const sortAlphabetically = (items = [], getLabel = getAlphabetLabel) => [...items].sort((a, b) => {
  const aTop = a?.alphabetSection === 'top';
  const bTop = b?.alphabetSection === 'top';
  if (aTop || bTop) return aTop === bTop ? 0 : aTop ? -1 : 1;
  const left = getLabel(a), right = getLabel(b);
  return sectionOrder(getAlphabetSection(left)) - sectionOrder(getAlphabetSection(right)) ||
    foldAlphabetLabel(left).localeCompare(foldAlphabetLabel(right), 'en', { numeric: true });
});
