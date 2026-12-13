const test = require('node:test');
const assert = require('node:assert/strict');
const dates = require('../lib/dates');
const orders = require('../lib/orders');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');
const store = require('../lib/store');
const ledger = require('../lib/ledger');
const sample = require('../data/db.json');

test('original eight orders reconcile, including coupon caps and flat discounts', () => {
  const db = { orders: sample.orders.filter(o => o.id >= 1001 && o.id <= 1008) };
  assert.equal(db.orders.length, 8);
  for (const o of db.orders) {
    const bill = invoice.computeInvoiceFigures(o);
    for (const key of ['subtotal', 'tax', 'discount', 'total']) {
      assert.equal(bill[key], o[key], o.id + ' ' + key);
    }
    assert.ok(!invoice.render(o).includes('class="warn-box"'));
  }
  assert.equal(reports.getGstReconciliation(db).mismatchCount, 0);
});

test('date sorting, inclusive endpoints, fiscal and calendar boundaries', () => {
  const db = {orders: sample.orders.filter(o => o.id <= 1008)};
  const ids = filters => orders.list(db, filters).map(o => o.id);
  assert.deepEqual(ids({from:'2022-01-30',to:'2022-02-02'}), [1005,1004]);
  assert.deepEqual(ids({from:'28/12/2021',to:'2022-01-05'}), [1002,1001]);
  assert.equal(ids()[0], 1008);
  assert.equal(dates.getFiscalYear('31/03/2022'), 'FY21-22');
  assert.equal(dates.getFiscalYear('2022-04-01'), 'FY22-23');
});

test('payments are numeric, precise and rejected before mutation if invalid', () => {
  const db = {customers:[{id:1,totalBilled:2000,totalSettled:1200}],nextSettlementId:1};
  const pay = x => ledger.recordSettlement(db,1,x);
  assert.equal(pay('50').customer.balance,750);
  assert.equal(pay(0.25).customer.balance,749.75);
  const before = structuredClone(db);
  for (const bad of ['','abc',true,0,-1,'1.001',Infinity]) assert.equal(pay(bad).ok,false);
  assert.deepEqual(db,before);
});

test('HTTP checkout, invoice, cancellation, and repayment using an isolated store', async t => {
  let db = structuredClone(sample);
  db.products[0].stock = 5;
  db.products[0].reserved = 2;
  db.customers = [{ id:1, name:'Demo', creditLimit:10000, totalBilled:2000,totalSettled:1200 }];
  t.mock.method(store,'read',()=>structuredClone(db));
  t.mock.method(store,'write',next=>{db=structuredClone(next);});
  const server = require('../server').listen(0,'127.0.0.1');
  await require('node:events').once(server,'listening');
  t.after(()=>server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  async function post(path, data, status) {
    const res = await fetch(base+'/api/'+path, {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
    });
    assert.equal(res.status,status,path);
    return res.json();
  }
  const line = qty => ({id:1,qty});
  const before = structuredClone(db);
  for (const invalid of [
    {status:'cancelled'}, {status:'invalid'}, {paymentMode:'unknown'},
    {paymentMode:42}, {customerId:999999}, {customerId:true}, {customerId:0},
    {customerId:'abc'}, {paymentMode:'khata', status:'cancelled', customerId:1}
  ]) {
    await post('orders',{items:[line(1)], ...invalid},400);
    assert.deepEqual(db,before);
  }
  await post('orders',{items:[line(2),line(2)]},409);
  for (const path of ['orders','pricing/preview']) {
    for (const qty of [0,-1,1.5,'3x']) await post(path,{items:[line(qty)]},400);
  }
  assert.deepEqual(db,before);
  const cart = {items:[line(3)],coupon:'SAVE10',customerId:1,paymentMode:'khata'};
  const preview = await post('pricing/preview',cart,200);
  const order = await post('orders',cart,201);
  assert.equal(order.total,preview.totals.total);
  assert.equal(db.products[0].stock,2);
  assert.equal(db.customers[0].totalBilled,2000+order.total);
  const html = await (await fetch(base+'/orders/'+order.id+'/invoice')).text();
  assert.ok(html.includes('₹'+order.total.toFixed(2)));
  assert.ok(!html.includes('class="warn-box"'));
  await post('orders/'+order.id+'/cancel',{},200);
  await post('orders/'+order.id+'/cancel',{},400);
  assert.deepEqual(db.products,before.products);
  assert.equal(db.customers[0].totalBilled,2000);
  await post('customers/1/settle',{amount:'50'},201);
  assert.equal(db.customers[0].balance,750);
});

test('coupon allocations reconcile to the paise across mixed carts', () => {
  const pricing = require('../lib/pricing');
  const products = sample.products.filter(p => p.stock > (p.reserved || 0));
  let checked = 0;
  for (const a of products) for (const b of products) for (const c of products) {
    if (!(a.id < b.id && b.id < c.id)) continue;
    const items = [a,b,c].map(p => ({...p, qty:1}));
    for (const coupon of ['FLAT50','SAVE10','WELCOME','WHOLESALE15']) {
      const bill = pricing.computeTotals(items,coupon);
      if (!bill.discount) continue;
      checked++;
      for (const [key, expected] of [['discount',bill.discount],['net',bill.total]]) {
        const sum = bill.lines.reduce((total,row) => total + Math.round(row[key]*100),0);
        assert.equal(sum,Math.round(expected*100));
      }
    }
  }
  assert.ok(checked > 0);
});
