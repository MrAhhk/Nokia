import { billingOffer } from './billingOffer';

const entry = (key, micros, currencyCode = 'USD') => ({ key, available: true, priceText: '$localized', currencyCode, priceAmountMicros: micros });
test.each([
  ['monthly', 1990000, '$3.99', '$2.00', '50.1%'],
  ['yearly', 4990000, '$47.88', '$42.89', '89.6%'],
  ['lifetime', 5490000, '$30.00', '$24.51', '81.7%'],
])('USD %s campaign uses exact native amount and cent-based savings', (key, micros, referenceText, savingsText, percentText) => {
  expect(billingOffer(entry(key, micros))).toMatchObject({referenceText, savingsText, percentText});
});
test('localized dollar strings, changed native prices, unavailable entries and non-USD currencies cannot show a USD promotion', () => {
  expect(billingOffer({key:'lifetime',available:true,priceText:'$5.55'})).toBeNull();
  expect(billingOffer(entry('lifetime',5550000,'CAD'))).toBeNull();
  expect(billingOffer(entry('lifetime',9990000))).toBeNull();
  expect(billingOffer(entry('lifetime',5550000))).toBeNull(); // not the amount Play charges in the US
  expect(billingOffer({...entry('lifetime',5550000),available:false})).toBeNull();
  expect(billingOffer(null)).toBeNull();
});
