/*
 * ShopCart: pure cart and pricing logic. It has no DOM and no jQuery, so it can be
 * tested in Node (`node tests/cart.test.js`) or in the browser (tests/index.html).
 * All money is in whole rupees (integers).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ShopCart = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FREE_SHIPPING_FROM = 999;
  const SHIPPING_FEE = 49;

  const COUPONS = {
    SAVE10:   { type: "percent", value: 10, maxDiscount: 500, label: "10% off (max ₹500)" },
    FLAT200:  { type: "flat", value: 200, minSubtotal: 1499, label: "₹200 off orders ₹1499+" },
    FREESHIP: { type: "shipping", label: "Free shipping" }
  };

  function createCart() {
    return { items: [], coupons: [] };
  }

  function addItem(cart, product, qty) {
    const n = qty === undefined ? 1 : qty;
    const line = cart.items.find((l) => l.id === product.id);
    if (line) {
      line.qty += n;
    } else {
      cart.items.push({ id: product.id, name: product.name, price: product.price, qty: n });
    }
    return cart;
  }

  function setQty(cart, id, qty) {
    const line = cart.items.find((l) => l.id === id);
    if (!line) return cart;
    if (qty <= 0) cart.items = cart.items.filter((l) => l.id !== id);
    else line.qty = qty;
    return cart;
  }

  function removeItem(cart, id) {
    cart.items = cart.items.filter((l) => l.id !== id);
    return cart;
  }

  function itemCount(cart) {
    return cart.items.reduce((n, l) => n + l.qty, 0);
  }

  function subtotal(cart) {
    return cart.items.reduce((sum, l) => sum + l.price * l.qty, 0);
  }

  /** Returns {ok, reason?, coupon?}. */
  function applyCoupon(cart, rawCode) {
    const code = String(rawCode || "").trim().toUpperCase();
    const coupon = COUPONS[code];
    if (!code) return { ok: false, reason: "empty_code" };
    if (!coupon) return { ok: false, reason: "unknown_code" };
    if (coupon.minSubtotal && subtotal(cart) < coupon.minSubtotal) {
      return { ok: false, reason: "below_min_subtotal" };
    }
    cart.coupons.push(code);
    return { ok: true, coupon: Object.assign({ code }, coupon) };
  }

  function totals(cart) {
    const sub = subtotal(cart);
    let discount = 0;
    let freeShipping = false;

    cart.coupons.forEach((code) => {
      const c = COUPONS[code];
      if (c.type === "percent") discount += Math.min(Math.round((sub * c.value) / 100), c.maxDiscount);
      if (c.type === "flat") discount += c.value;
      if (c.type === "shipping") freeShipping = true;
    });

    const shipping = sub === 0 || freeShipping || sub >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
    const total = sub - discount + shipping;
    return { subtotal: sub, discount, shipping, total };
  }

  /**
   * Wishlist is an array of product ids. Adds the id if absent, removes it if present.
   * Does not mutate the input. Returns {wishlist, added}.
   */
  function toggleWishlist(wishlist, id) {
    const has = wishlist.includes(id);
    return { wishlist: has ? wishlist.filter((x) => x !== id) : wishlist.concat(id), added: !has };
  }

  /**
   * Back-in-stock requests are an array of product ids. Only out-of-stock products
   * can be requested, once each. Does not mutate the input. Returns {ok, reason?, requests}.
   */
  function requestNotify(requests, product) {
    if (product.stock > 0) return { ok: false, reason: "in_stock", requests };
    if (requests.includes(product.id)) return { ok: false, reason: "already_requested", requests };
    return { ok: true, requests: requests.concat(product.id) };
  }

  return { COUPONS, createCart, addItem, setQty, removeItem, itemCount, subtotal, applyCoupon, totals, toggleWishlist, requestNotify };
});
