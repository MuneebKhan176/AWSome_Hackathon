// Exact fixed-point decimal arithmetic using BigInt (zero JS float math).
// Money uses scale 4 (NUMERIC(19,4)); quantities use scale 3 (NUMERIC(18,3)).

const MONEY_SCALE = 4;
const QTY_SCALE = 3;
const MAX_NUMERIC_19_4 = 9999999999999999999n; // 15 integer digits + 4 fractional digits
const MAX_NUMERIC_18_3 = 999999999999999999n; // 15 integer digits + 3 fractional digits

function parseFixed(raw, scale) {
  const s = String(raw).trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) throw new Error(`Invalid decimal value: ${raw}`);
  const neg = Boolean(match[1]);
  const intPart = match[2];
  const fracPart = match[3] || '';
  if (fracPart.length > scale) {
    throw new Error(`Value ${raw} exceeds ${scale} decimal places`);
  }
  const paddedFrac = fracPart.padEnd(scale, '0');
  const magnitude = BigInt(intPart + paddedFrac);
  if (magnitude === 0n) return 0n;
  return neg ? -magnitude : magnitude;
}

function formatFixed(value, scale) {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const factor = 10n ** BigInt(scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, '0');
  return `${neg ? '-' : ''}${intPart}.${fracPart}`;
}

function addMoney(a, b) {
  const sum = parseFixed(a, MONEY_SCALE) + parseFixed(b, MONEY_SCALE);
  if (sum > MAX_NUMERIC_19_4 || sum < -MAX_NUMERIC_19_4) throw new Error('Money amount overflow');
  return formatFixed(sum, MONEY_SCALE);
}

function subMoney(a, b) {
  const diff = parseFixed(a, MONEY_SCALE) - parseFixed(b, MONEY_SCALE);
  if (diff > MAX_NUMERIC_19_4 || diff < -MAX_NUMERIC_19_4) throw new Error('Money amount overflow');
  return formatFixed(diff, MONEY_SCALE);
}

function sumMoney(values) {
  let total = 0n;
  for (const v of values) total += parseFixed(v, MONEY_SCALE);
  if (total > MAX_NUMERIC_19_4 || total < -MAX_NUMERIC_19_4) throw new Error('Money amount overflow');
  return formatFixed(total, MONEY_SCALE);
}

function addQty(a, b) {
  const sum = parseFixed(a, QTY_SCALE) + parseFixed(b, QTY_SCALE);
  if (sum > MAX_NUMERIC_18_3 || sum < -MAX_NUMERIC_18_3) throw new Error('Quantity overflow');
  return formatFixed(sum, QTY_SCALE);
}

function subQty(a, b) {
  const diff = parseFixed(a, QTY_SCALE) - parseFixed(b, QTY_SCALE);
  if (diff > MAX_NUMERIC_18_3 || diff < -MAX_NUMERIC_18_3) throw new Error('Quantity overflow');
  return formatFixed(diff, QTY_SCALE);
}

function compareFixed(a, b, scale) {
  const av = parseFixed(a, scale);
  const bv = parseFixed(b, scale);
  if (av < bv) return -1;
  if (av > bv) return 1;
  return 0;
}

// Multiplies scale-3 quantity by scale-4 unit price (scale 7), rounding half-up to scale 4.
function mulQtyByPrice(qtyStr, priceStr) {
  const qty = parseFixed(qtyStr, QTY_SCALE);
  const price = parseFixed(priceStr, MONEY_SCALE);
  const raw = qty * price;
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const rounded = (abs + 500n) / 1000n;
  if (rounded > MAX_NUMERIC_19_4) throw new Error('Line total overflow');
  return formatFixed(neg && rounded !== 0n ? -rounded : rounded, MONEY_SCALE);
}

// Returns the minimum number of fractional digits needed to represent `raw` accurately.
function significantDecimalPlaces(raw) {
  const s = String(raw).trim();
  const dot = s.indexOf('.');
  if (dot === -1) return 0;
  const frac = s.slice(dot + 1).replace(/0+$/, '');
  return frac.length;
}

module.exports = {
  MONEY_SCALE,
  QTY_SCALE,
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
};
