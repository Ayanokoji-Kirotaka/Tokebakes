/* legacy-redirect.js: menu.html and specials.html forward old links to the
   storefront (security round: was an inline script, moved out for the CSP).
   The target comes from the page's <html> element:
     data-redirect="index.html"        where to go
     data-redirect-view="specials"     optional: sets ?view= on the target
   The page's own query and #hash are kept. A <meta http-equiv="refresh">
   in each page is the fallback without JavaScript. */
(function legacyRedirect() {
  var root = document.documentElement;
  var base = root.getAttribute("data-redirect") || "index.html";
  var view = root.getAttribute("data-redirect-view");
  var search = location.search;
  if (view) {
    try {
      var params = new URLSearchParams(location.search);
      params.set("view", view);
      search = "?" + params.toString();
    } catch (e) {
      search = "?view=" + encodeURIComponent(view);
    }
  }
  location.replace(base + search + location.hash);
})();
