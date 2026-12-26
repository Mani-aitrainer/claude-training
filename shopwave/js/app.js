/*
 * ShopWave UI (jQuery). Business logic lives in cart.js; logging in cloudwatch-logger.js.
 * Every user action that matters to the business is logged as a named event.
 * The event catalogue is in docs/event-schema.md.
 */
$(function () {
  "use strict";

  const cfg = window.SHOPWAVE_CONFIG;
  const log = window.ShopLogger;

  const PRODUCTS = [
    { id: "p-101", name: "Wireless Earbuds",      category: "Audio",       price: 1999, stock: 12, emoji: "🎧" },
    { id: "p-102", name: "Bluetooth Speaker",     category: "Audio",       price: 2499, stock: 5,  emoji: "🔊" },
    { id: "p-201", name: "Smart Watch",           category: "Wearables",   price: 3999, stock: 8,  emoji: "⌚" },
    { id: "p-202", name: "Fitness Band",          category: "Wearables",   price: 1299, stock: 0,  emoji: "📿" },
    { id: "p-301", name: "USB-C Charger 65W",     category: "Accessories", price: 899,  stock: 30, emoji: "🔌" },
    { id: "p-302", name: "Laptop Sleeve 14\"",    category: "Accessories", price: 699,  stock: 20, emoji: "💼" },
    { id: "p-303", name: "Phone Stand",           category: "Accessories", price: 299,  stock: 50, emoji: "📱" },
    { id: "p-401", name: "Mechanical Keyboard",   category: "Computing",   price: 4599, stock: 4,  emoji: "⌨️" },
    { id: "p-402", name: "Wireless Mouse",        category: "Computing",   price: 799,  stock: 25, emoji: "🖱️" }
  ];

  const cart = ShopCart.createCart();
  let wishlist = [];
  let notifyRequests = [];
  let activeCategory = "All";
  const rupees = (n) => "₹" + n.toLocaleString("en-IN");

  // ---------- logging status + dev panel ----------
  log.onStatus(({ mode, detail }) => {
    const $s = $("#log-status").removeClass("cloud local fail");
    if (mode === "cloudwatch") $s.addClass("cloud").text("Logs → CloudWatch").attr("title", detail);
    else if (mode === "local") $s.addClass("local").text("Logs → local only").attr("title", detail);
    else if (mode === "error") $s.addClass("fail").text("Logs → retrying").attr("title", detail);
  });
  log.onEvent((e) => {
    const line = `${new Date(e.ts).toLocaleTimeString()}  ${e.level.padEnd(5)} ${e.event}  ${JSON.stringify(e.data)}\n`;
    const $p = $("#log-panel");
    $p.text(($p.text() + line).split("\n").slice(-200).join("\n"));
    $p.scrollTop($p[0].scrollHeight);
  });
  $("#toggle-log-panel").on("click", function () {
    const $p = $("#log-panel");
    $p.prop("hidden", !$p.prop("hidden"));
    $(this).text($p.prop("hidden") ? "Show log events" : "Hide log events");
  });

  // ---------- catalogue ----------
  function renderCategories() {
    const cats = ["All"].concat([...new Set(PRODUCTS.map((p) => p.category))]);
    $("#category-list").empty().append(cats.map((c) =>
      $("<li>").text(c).toggleClass("active", c === activeCategory).attr("data-cat", c)));
  }

  function renderProducts() {
    const q = $("#search").val().trim().toLowerCase();
    const list = PRODUCTS.filter((p) =>
      (activeCategory === "All" || p.category === activeCategory) &&
      (!q || p.name.toLowerCase().includes(q)));

    const $grid = $("#product-grid").empty();
    if (list.length === 0) {
      $grid.append($("<p>").text("No products match your search."));
      return;
    }
    list.forEach((p) => {
      const $card = $("<article class='card'>").attr("data-id", p.id);
      const hearted = wishlist.includes(p.id);
      $card.append($("<button class='icon-btn wishlist'>")
        .text(hearted ? "♥" : "♡")
        .attr("data-id", p.id)
        .attr("aria-pressed", hearted)
        .attr("aria-label", (hearted ? "Remove from wishlist: " : "Add to wishlist: ") + p.name));
      $card.append($("<div class='emoji'>").text(p.emoji));
      $card.append($("<h3>").text(p.name));
      $card.append($("<div class='price'>").text(rupees(p.price)));
      $card.append($("<div class='stock'>").text(p.stock > 0 ? `${p.stock} in stock` : "Out of stock"));
      if (p.stock > 0) {
        $card.append($("<button class='primary add-to-cart'>")
          .text("Add to cart")
          .attr("data-id", p.id)
          .attr("data-price", p.price));
      } else {
        const requested = notifyRequests.includes(p.id);
        $card.append($("<button class='primary notify-me'>")
          .text(requested ? "Request saved" : "Notify me")
          .attr("data-id", p.id)
          .attr("aria-label", (requested ? "Back-in-stock request saved: " : "Notify me when back in stock: ") + p.name)
          .prop("disabled", requested));
      }
      $grid.append($card);
    });
    return list.length;
  }

  $("#category-list").on("click", "li", function () {
    activeCategory = $(this).data("cat");
    renderCategories();
    const shown = renderProducts();
    log.info("category_selected", { category: activeCategory, results: shown || 0 });
  });

  let searchTimer;
  $("#search").on("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const shown = renderProducts() || 0;
      const term = $("#search").val().trim();
      if (term) log.info(shown ? "search" : "search_no_results", { term, results: shown });
    }, 400);
  });

  // ---------- wishlist ----------
  $("#product-grid").on("click", ".wishlist", function () {
    const id = $(this).data("id");
    const r = ShopCart.toggleWishlist(wishlist, id);
    wishlist = r.wishlist;
    renderProducts();
    log.info("wishlist_toggled", { productId: id, added: r.added, wishlistItems: wishlist.length });
  });

  // ---------- back-in-stock requests ----------
  $("#product-grid").on("click", ".notify-me", function () {
    const id = $(this).data("id");
    const r = ShopCart.requestNotify(notifyRequests, PRODUCTS.find((p) => p.id === id));
    if (!r.ok) return;
    notifyRequests = r.requests;
    renderProducts();
    log.info("notify_me_requested", { productId: id });
  });

  // ---------- cart ----------
  $("#product-grid").on("click", ".add-to-cart", function () {
    const id = $(this).data("id");
    const product = PRODUCTS.find((p) => p.id === id);
    const price = Number($(this).attr("data-price"));
    ShopCart.addItem(cart, { id: product.id, name: product.name, price });
    renderCart();
    log.info("add_to_cart", { productId: id, price, cartItems: ShopCart.itemCount(cart) });
  });

  function renderCart() {
    $("#cart-count").text(ShopCart.itemCount(cart));
    const $items = $("#cart-items").empty();
    if (cart.items.length === 0) $items.append($("<p>").text("Your cart is empty."));

    cart.items.forEach((l) => {
      $items.append(
        $("<div class='cart-line'>").append(
          $("<span>").text(l.name),
          $("<input type='number' min='0' class='qty'>").val(l.qty).attr("data-id", l.id),
          $("<span>").text(rupees(l.price * l.qty)),
          $("<button class='icon-btn remove' aria-label='Remove'>").text("🗑").attr("data-id", l.id)
        )
      );
    });

    const t = ShopCart.totals(cart);
    $("#cart-totals").empty().append(
      $("<dt>").text("Subtotal"), $("<dd>").text(rupees(t.subtotal)),
      $("<dt>").text("Discount"), $("<dd>").text("− " + rupees(t.discount)),
      $("<dt>").text("Shipping"), $("<dd>").text(t.shipping ? rupees(t.shipping) : "Free"),
      $("<dt class='grand'>").text("Total"), $("<dd class='grand'>").text(rupees(t.total))
    );
    $("#go-checkout").prop("disabled", cart.items.length === 0);
  }

  $("#cart-items").on("change", ".qty", function () {
    const id = $(this).data("id");
    ShopCart.setQty(cart, id, Number($(this).val()));
    renderCart();
    log.info("cart_qty_changed", { productId: id, qty: Number($(this).val()) });
  });

  $("#cart-items").on("click", ".remove", function () {
    const id = $(this).data("id");
    ShopCart.removeItem(cart, id);
    renderCart();
    log.info("remove_from_cart", { productId: id });
  });

  $("#open-cart").on("click", () => {
    $("#cart-drawer").prop("hidden", false);
    log.info("cart_opened", { cartItems: ShopCart.itemCount(cart), subtotal: ShopCart.subtotal(cart) });
  });
  $("#close-cart").on("click", () => $("#cart-drawer").prop("hidden", true));

  $("#apply-coupon").on("click", function () {
    const code = $("#coupon-code").val();
    const r = ShopCart.applyCoupon(cart, code);
    const $msg = $("#coupon-msg").removeClass("ok error");
    if (r.ok) {
      $msg.addClass("ok").text(`Applied ${r.coupon.code}: ${r.coupon.label}`);
      log.info("coupon_applied", { code: r.coupon.code, subtotal: ShopCart.subtotal(cart) });
    } else {
      const text = { empty_code: "Enter a coupon code.", unknown_code: "That coupon does not exist.",
        below_min_subtotal: "Your cart is below the minimum for this coupon." }[r.reason];
      $msg.addClass("error").text(text);
      log.warn("coupon_failed", { code: String(code).toUpperCase(), reason: r.reason, subtotal: ShopCart.subtotal(cart) });
    }
    renderCart();
  });

  // ---------- checkout ----------
  $("#go-checkout").on("click", () => {
    $("#cart-drawer").prop("hidden", true);
    $("#checkout-error").text("");
    $("#checkout-modal").prop("hidden", false);
    log.info("checkout_opened", { cartItems: ShopCart.itemCount(cart), total: ShopCart.totals(cart).total });
  });
  $("#close-checkout").on("click", () => {
    $("#checkout-modal").prop("hidden", true);
    log.info("checkout_abandoned", { total: ShopCart.totals(cart).total });
  });

  function validate(form) {
    const errors = [];
    if (!form.name.trim()) errors.push("name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.push("email");
    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\D/g, "").slice(-10))) errors.push("phone");
    if (!form.address.trim()) errors.push("address");
    if (!/^\d{6}$/.test(form.pincode)) errors.push("pincode");
    return errors;
  }

  // Pretend delivery partner: rejects some PIN codes, and fails at random in chaos mode.
  function placeOrder(form) {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (form.pincode.startsWith("000")) return reject({ reason: "pincode_not_serviceable" });
        if ($("#chaos-mode").is(":checked") && Math.random() < 0.5) {
          const reasons = ["payment_gateway_timeout", "inventory_service_503", "address_validation_failed"];
          return reject({ reason: reasons[Math.floor(Math.random() * reasons.length)] });
        }
        resolve({ orderId: "SW-" + Date.now().toString(36).toUpperCase() });
      }, 600);
    });
  }

  $("#checkout-form").on("submit", function (ev) {
    ev.preventDefault();
    const form = Object.fromEntries(new FormData(this).entries());
    const t = ShopCart.totals(cart);

    log.info("checkout_started", {
      total: t.total, items: ShopCart.itemCount(cart), payment: form.payment,
      email: form.email, phone: form.phone, pincode: form.pincode
    });

    const errors = validate(form);
    if (errors.length) {
      $("#checkout-error").text("Please check: " + errors.join(", "));
      log.warn("checkout_validation_failed", { fields: errors });
      return;
    }

    const started = performance.now();
    const $btn = $(this).find("button[type=submit]").prop("disabled", true).text("Placing order…");

    placeOrder(form)
      .then(({ orderId }) => {
        log.info("order_placed", {
          orderId, total: t.total, discount: t.discount, coupons: cart.coupons.slice(),
          items: ShopCart.itemCount(cart), payment: form.payment, latencyMs: Math.round(performance.now() - started)
        });
        $("#order-id").text(orderId);
        $("#order-total").text(rupees(t.total));
        $("#gift-preview").html(form.giftMessage ? `Gift note: ${form.giftMessage}` : "");
        $("#checkout-modal").prop("hidden", true);
        $("#confirm-modal").prop("hidden", false);
        cart.items = [];
        cart.coupons = [];
        renderCart();
      })
      .catch((err) => {
        const reason = err && err.reason ? err.reason : "unknown";
        $("#checkout-error").text("We couldn't place your order (" + reason + "). Please try again.");
        log.error("checkout_failed", { reason, total: t.total, latencyMs: Math.round(performance.now() - started) });
      })
      .finally(() => $btn.prop("disabled", false).text("Place order"));
  });

  $("#close-confirm").on("click", () => $("#confirm-modal").prop("hidden", true));

  // ---------- boot ----------
  log.init(cfg);
  renderCategories();
  renderProducts();
  renderCart();
  log.info("page_view", { referrer: document.referrer || null, ua: navigator.userAgent, products: PRODUCTS.length });
});
