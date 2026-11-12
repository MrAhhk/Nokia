import { buildAlphabetIndex, foldAlphabetLabel, getAlphabetSection, sortAlphabetically } from './alphabetIndex';
import { orderDrawerApps, rankSearchResults } from './launcherMenus';

test('folds accented Latin labels and Vietnamese Đ without treating symbols as letters', () => {
  expect(foldAlphabetLabel('  Điện thoại ')).toBe('DIEN THOAI');
  expect(getAlphabetSection('École')).toBe('E');
  expect(getAlphabetSection('Åsa')).toBe('A');
  expect(getAlphabetSection('đồng')).toBe('D');
  expect(getAlphabetSection('12 Tasks')).toBe('#');
  expect(getAlphabetSection('🙂')).toBe('#');
  expect(getAlphabetSection('')).toBe('#');
});

test('indices reference actual supplied row positions, skip empty letters and preserve Top', () => {
  const items = [{ name: 'Phone', alphabetSection: 'top' }, { name: 'Camera', alphabetSection: 'top' },
    { name: 'Zalo' }, { name: 'Đạt' }, { name: 'Ánh' }, { name: 'An' }, { name: '123' }];
  expect(buildAlphabetIndex(items)).toEqual([
    { key: 'top', label: 'Top', index: 0 }, { key: 'A', label: 'A', index: 4 },
    { key: 'D', label: 'D', index: 3 }, { key: 'Z', label: 'Z', index: 2 }, { key: '#', label: '#', index: 6 },
  ]);
});

test('sort returns original objects, keeps Top utility order, folds accents and places # last', () => {
  const items = [{ name: 'Zalo' }, { name: 'Phone', alphabetSection: 'top' }, { name: '#alarm' },
    { name: 'Camera', alphabetSection: 'top' }, { name: 'Đạt' }, { name: 'Ánh' }];
  const original = [...items];
  expect(sortAlphabetically(items)).toEqual([items[1], items[3], items[5], items[4], items[0], items[2]]);
  expect(items).toEqual(original);
});

test('filtered index contains only current results, with indices into ranked search order', () => {
  const items = [{ name: 'Alpha', packageName: 'org.zebra' }, { name: 'Zebra' }, { name: 'Gamma' }];
  const matches = rankSearchResults(items, 'zebra');
  expect(matches.map(item => item.name)).toEqual(['Zebra', 'Alpha']);
  expect(buildAlphabetIndex(matches)).toEqual([{ key: 'A', label: 'A', index: 1 }, { key: 'Z', label: 'Z', index: 0 }]);
  expect(buildAlphabetIndex([])).toEqual([]);
});

test('drawer marks all preserved essentials including built-in Contacts, then sorts the remainder', () => {
  const phone = { id: 'phone', name: 'Phone' };
  const items = [phone, { id: 'z', name: 'Zalo' }, { id: 'a', name: 'Ánh' }, { id: 'n', name: '123' }];
  const ordered = orderDrawerApps(items);
  expect(ordered.map(item => item.displayName || item.name)).toEqual(['Phone', 'Contacts', 'Ánh', 'Zalo', '123']);
  expect(ordered.slice(0, 2).every(item => item.alphabetSection === 'top')).toBe(true);
  expect(phone.alphabetSection).toBeUndefined();
  expect(buildAlphabetIndex(ordered).map(section => section.label)).toEqual(['Top', 'A', 'Z', '#']);
});
