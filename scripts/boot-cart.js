/* boot-cart.js: order.html only, a blocking <script src> at the end of
   <main> (security round: was an inline script, moved out for the CSP).
   Old inline comment follows. */
// R-1: choose empty/filled before the first paint, so the intro and
// the footer don't jump when script.js runs (it re-checks the cart
// and owns the page from then on). Only reads the cart.
(function () {
  try {
    var list = JSON.parse(localStorage.getItem("toke_bakes_cart_v1") || "[]");
    var empty = !Array.isArray(list) || list.length === 0;
    var page = document.querySelector(".cart-page");
    if (!page || page.getAttribute("data-cart-state") !== "loading") return;
    page.setAttribute("data-cart-state", empty ? "empty" : "filled");
    var on = page.querySelector(empty ? "[data-cart-empty]" : "[data-cart-filled]");
    if (on) on.hidden = false;
    if (empty) {
      var popular = document.getElementById("cart-most-loved");
      if (popular) popular.hidden = false;
    }
  } catch (e) {}
})();
