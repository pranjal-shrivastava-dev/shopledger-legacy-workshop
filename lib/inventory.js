var config = require('../config');

function find(products, id) {
  for (var i = 0; i < products.length; i++) {
    if (products[i].id == id) return products[i];
  }
  return null;
}

exports.find = find;

// Use the same server-side catalog and quantity rules for preview and checkout.
exports.resolveItems = function (products, lines) {
  if (!Array.isArray(lines)) return { error: 'Expected an item list' };
  var items = [];
  for (var row of lines) {
    var p = row && find(products, row.id);
    if (!p) return { error: 'Unknown product' };
    var qty = row.qty;
    if (typeof qty === 'string' && /^\d+$/.test(qty)) qty = Number(qty);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      return { error: 'Quantity must be a positive whole number' };
    }
    items.push({ id: p.id, sku: p.sku, name: p.name, hsn: p.hsn,
      gstRate: p.gstRate, price: p.price, qty: qty });
  }
  return { items: items };
};

// Vikram (2021-06): sellable stock excludes units held for wholesale quotes
function getSellableStock(product) {
  if (!product) return 0;
  var reserved = Number(product.reserved || 0);
  return Math.max(0, Number(product.stock || 0) - reserved);
}

exports.getSellableStock = getSellableStock;

// returns {ok: true} or {ok: false, msg: '...'}
exports.check = function (products, items) {
  var demand = new Map();
  for (var i = 0; i < items.length; i++) {
    var p = find(products, items[i].id);
    if (!p) return { ok: false, msg: 'Unknown product ' + items[i].id };

    var sellable = getSellableStock(p);
    var qty = items[i].qty;
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      return { ok: false, msg: 'Invalid quantity' };
    }
    var requested = (demand.get(p.id) || 0) + qty;
    demand.set(p.id, requested);
    if (requested > sellable) {
      return {
        ok: false,
        msg: p.name + ' has insufficient stock (' + sellable + ' sellable available)'
      };
    }
  }
  return { ok: true };
};

// Deducts committed order quantities from physical stock
exports.reserve = function (products, items) {
  for (var i = 0; i < items.length; i++) {
    var p = find(products, items[i].id);
    if (p) {
      p.stock -= Number(items[i].qty);
    }
  }
};

// Undo the sale without touching wholesale reservations.
exports.release = function (products, items) {
  for (var i = 0; i < items.length; i++) {
    var p = find(products, items[i].id);
    if (p) p.stock = Number(p.stock) + Number(items[i].qty);
  }
};

exports.summarize = function (products) {
  var totalSkus = products.length;
  var outOfStockCount = 0;
  var lowStockCount = 0;
  var totalValuation = 0;

  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    var sellable = getSellableStock(p);
    var reorder = p.reorderLevel || config.inventory.defaultReorderLevel;

    totalValuation += Number(p.stock || 0) * Number(p.price || 0);
    if (sellable === 0) {
      outOfStockCount++;
    } else if (sellable <= reorder) {
      lowStockCount++;
    }
  }

  return {
    totalSkus: totalSkus,
    outOfStockCount: outOfStockCount,
    lowStockCount: lowStockCount,
    totalValuation: Math.round(totalValuation * 100) / 100
  };
};
