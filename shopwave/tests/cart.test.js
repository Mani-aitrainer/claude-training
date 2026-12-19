/*
 * Starter tests for js/cart.js. They run in two places:
 *   Node:    node tests/cart.test.js
 *   Browser: open tests/index.html
 * The tester subagent adds more cases here.
 */
(function (root) {
  "use strict";
  const ShopCart = typeof module === "object" ? require("../js/cart.js") : root.ShopCart;
  const results = [];

  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
  }
  function eq(actual, expected, msg) {
    if (actual !== expected) throw new Error(`${msg || "expected"}: ${expected}, got ${actual}`);
  }

  const earbuds = { id: "p-101", name: "Wireless Earbuds", price: 1999 };
  const stand   = { id: "p-303", name: "Phone Stand", price: 299 };

  test("empty cart totals are zero", () => {
    const t = ShopCart.totals(ShopCart.createCart());
    eq(t.total, 0, "total");
    eq(t.shipping, 0, "shipping");
  });

  test("adding the same product twice increases qty", () => {
    const c = ShopCart.createCart();
    ShopCart.addItem(c, earbuds);
    ShopCart.addItem(c, earbuds);
    eq(c.items.length, 1, "lines");
    eq(ShopCart.itemCount(c), 2, "count");
  });

  test("shipping fee applies below ₹999", () => {
    const c = ShopCart.addItem(ShopCart.createCart(), stand);
    eq(ShopCart.totals(c).shipping, 49, "shipping");
    eq(ShopCart.totals(c).total, 348, "total");
  });

  test("SAVE10 gives 10% off", () => {
    const c = ShopCart.addItem(ShopCart.createCart(), earbuds);
    eq(ShopCart.applyCoupon(c, "save10").ok, true, "applied");
    eq(ShopCart.totals(c).discount, 200, "discount");
  });

  test("unknown coupon is rejected", () => {
    const c = ShopCart.addItem(ShopCart.createCart(), earbuds);
    eq(ShopCart.applyCoupon(c, "BOGUS").reason, "unknown_code", "reason");
  });

  test("FLAT200 needs ₹1499 subtotal", () => {
    const c = ShopCart.addItem(ShopCart.createCart(), stand);
    eq(ShopCart.applyCoupon(c, "FLAT200").reason, "below_min_subtotal", "reason");
  });

  test("toggleWishlist adds then removes a product", () => {
    const a = ShopCart.toggleWishlist([], "p-101");
    eq(a.added, true, "added");
    eq(a.wishlist.length, 1, "length after add");
    const b = ShopCart.toggleWishlist(a.wishlist, "p-101");
    eq(b.added, false, "added on second toggle");
    eq(b.wishlist.length, 0, "length after remove");
  });

  test("toggleWishlist does not mutate the input list", () => {
    const list = ["p-303"];
    ShopCart.toggleWishlist(list, "p-101");
    eq(list.length, 1, "original length");
  });

  // ---- report ----
  const failed = results.filter((r) => !r.ok);
  const lines = results.map((r) => `${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : "  → " + r.error}`);
  lines.push(`\n${results.length - failed.length}/${results.length} passed`);

  if (typeof module === "object") {
    console.log(lines.join("\n"));
    process.exitCode = failed.length ? 1 : 0;
  } else {
    root.TEST_REPORT = lines.join("\n");
  }
})(typeof self !== "undefined" ? self : this);
