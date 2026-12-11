const test = require('node:test');
const assert = require('node:assert');
const {
  parseFixed,
  formatFixed,
  addMoney,
  subMoney,
  sumMoney,
  addQty,
  subQty,
  compareFixed,
  mulQtyByPrice,
  significantDecimalPlaces,
} = require('../src/platform/math/decimal');

test('exact BigInt money addition avoids IEEE-754 drift', () => {
  assert.equal(addMoney('0.1', '0.2'), '0.3000');
  assert.equal(sumMoney(['19.99', '0.01', '100.005']), '120.0050');
  assert.equal(subMoney('100.0000', '33.3333'), '66.6667');
});

test('multiplies scale-3 quantity by scale-4 price with half-up rounding', () => {
  assert.equal(mulQtyByPrice('2.500', '100.0000'), '250.0000');
  // 0.333 * 10.0005 = 3.3301665 -> 3.3302
  assert.equal(mulQtyByPrice('0.333', '10.0005'), '3.3302');
  // 0.001 * 5.0000 = 0.0050 -> 0.0050
  assert.equal(mulQtyByPrice('0.001', '5.0000'), '0.0050');
  // 0.005 * 1.0001 = 0.0050005 -> half-up at 5th decimal (0) -> 0.0050
  assert.equal(mulQtyByPrice('0.005', '1.0001'), '0.0050');
  // 0.001 * 0.0500 = 0.0000500 -> 500n -> (500n + 500n)/1000n = 1n -> 0.0001
  assert.equal(mulQtyByPrice('0.001', '0.0500'), '0.0001');
  // 0.001 * 0.0499 = 0.0000499 -> 499n -> 0.0000
  assert.equal(mulQtyByPrice('0.001', '0.0499'), '0.0000');
});

test('significantDecimalPlaces detects unit precision violations', () => {
  assert.equal(significantDecimalPlaces('5'), 0);
  assert.equal(significantDecimalPlaces('5.000'), 0);
  assert.equal(significantDecimalPlaces('5.500'), 1);
  assert.equal(significantDecimalPlaces('1.234'), 3);
});

test('parseFixed, formatFixed, and compareFixed work consistently', () => {
  assert.equal(formatFixed(parseFixed('42.5', 3), 3), '42.500');
  assert.equal(compareFixed('10.00', '10', 4), 0);
  assert.equal(compareFixed('9.9999', '10', 4), -1);
  assert.equal(compareFixed('10.0001', '10', 4), 1);
});

test('exact BigInt quantity math avoids float drift', () => {
  assert.equal(addQty('0.100', '0.200'), '0.300');
  assert.equal(subQty('10.000', '1.250'), '8.750');
  assert.equal(subQty('1.000', '2.500'), '-1.500');
});
