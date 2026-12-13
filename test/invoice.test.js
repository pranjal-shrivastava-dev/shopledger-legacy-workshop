const test = require('node:test');
const assert = require('node:assert/strict');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');

test('order #1001 uses the same HSN rates as checkout', () => {
  const items = [
    { name: 'Assam CTC Masala Chai 250g', hsn: '0902', price: 140, qty: 2 },
    { name: 'Unpolished Toor Dal 1kg', hsn: '0713', price: 165, qty: 2 }
  ];
  const checkout = pricing.computeTotals(items, '');
  const bill = invoice.computeInvoiceFigures({ id: 1001, items, coupon: '' });

  assert.deepEqual(bill.rows.map(row => [row.gstPercent, row.lineTax]),
    [[18, 50.4], [5, 16.5]]);
  assert.equal(bill.tax, 66.9);
  assert.equal(bill.total, 676.9);
  assert.equal(bill.total, checkout.total);
});

test('explicit rates override HSN and unknown HSN uses the default', () => {
  const items = [0, 0.12, 12].map(gstRate => ({
    hsn: '0713', price: 100, qty: 1, gstRate
  }));
  items.push({ hsn: '9999', price: 100, qty: 1 });
  const bill = invoice.computeInvoiceFigures({ items });
  assert.deepEqual(bill.rows.map(row => row.gstPercent), [0, 12, 12, 18]);
});
