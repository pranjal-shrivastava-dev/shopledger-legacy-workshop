var tax = require('./tax');
var coupons = require('./coupons');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

exports.round2 = round2;

exports.subtotal = function (items) {
  var s = 0;
  for (var i = 0; i < items.length; i++) {
    s += Number(items[i].price) * Number(items[i].qty);
  }
  return round2(s);
};

exports.discount = function (subtotal, code) {
  return coupons.calculateDiscount(subtotal, code);
};

// Allocate whole paise first, then assign leftover paise by largest remainder.
function allocateDiscount(items, discount) {
  var shares = items.map(function () { return 0; });
  if (!discount) return shares;
  var weights = items.map(function (item) {
    return BigInt(Math.round(round2(item.price * item.qty) * 100));
  });
  var total = weights.reduce(function (a, b) { return a + b; }, 0n);
  if (!total) return shares;
  var paise = BigInt(Math.round(discount * 100));
  var remaining = Number(paise);
  var ranked = weights.map(function (weight, index) {
    var numerator = weight * paise;
    shares[index] = Number(numerator / total);
    remaining -= shares[index];
    return { index: index, remainder: numerator % total };
  });
  ranked.sort(function (a, b) {
    return Number(b.remainder - a.remainder) || a.index - b.index;
  });
  for (var i = 0; i < remaining; i++) shares[ranked[i].index]++;
  return shares.map(function (amount) { return amount / 100; });
}

// Updated Jul 2021 (Vikram):
// 1. Apportion cart-level coupon discount across line items proportionally
// 2. Apply item-specific HSN GST slab (5%, 12%, 18%) on post-discount taxable value
exports.computeTotals = function (items, code) {
  var sub = exports.subtotal(items);
  var disc = exports.discount(sub, code);
  var discounts = allocateDiscount(items, disc);

  var totalTax = 0;
  var lineBreakdowns = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var lineGross = round2(Number(it.price) * Number(it.qty));
    var lineDiscount = discounts[i];
    var lineTaxable = round2(lineGross - lineDiscount);
    var rate = tax.getRateForItem(it);
    var lineTax = round2(lineTaxable * rate);

    totalTax = round2(totalTax + lineTax);
    lineBreakdowns.push({
      id: it.id,
      name: it.name,
      hsn: it.hsn || '',
      gstPercent: Math.round(rate * 100),
      gross: lineGross,
      discount: lineDiscount,
      taxable: lineTaxable,
      tax: lineTax,
      net: round2(lineTaxable + lineTax)
    });
  }

  var taxable = round2(sub - disc);
  var split = tax.splitCgstSgst(totalTax);

  return {
    subtotal: round2(sub),
    discount: round2(disc),
    taxable: taxable,
    tax: round2(totalTax),
    cgst: split.cgst,
    sgst: split.sgst,
    total: round2(taxable + totalTax),
    lines: lineBreakdowns
  };
};
