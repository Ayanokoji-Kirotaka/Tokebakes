/* boot-heading.js: index.html only, a blocking <script src> right after
   <h2 id="catalogue-heading"> (security round: was an inline script, moved
   out for the CSP). Old inline comment follows. */
// A list URL never shows "All products" while script.js loads:
// the deals / results heading, the category's saved name
// (toke_bakes_categories_cache_v1), or a bar the size of the
// heading until the name is known (TBStorefront swaps it in).
// Same order as getListHeading() in script.js.
(function presetCatalogueHeading() {
  try {
    var h = document.getElementById("catalogue-heading");
    var p = new URLSearchParams(window.location.search);
    var view = String(p.get("view") || "").trim().toLowerCase();
    var cat = String(p.get("category") || "");
    var q = String(p.get("q") || "").trim();
    if (view === "specials") { h.textContent = "Deals"; return; }
    if (!view && cat.trim()) {
      var fold = function (v) {
        var t = String(v == null ? "" : v).toLowerCase();
        try { t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
        return t.replace(/\s+/g, " ").trim();
      };
      var key = fold(cat);
      var cached = JSON.parse(localStorage.getItem("toke_bakes_categories_cache_v1") || "null");
      var rows = cached && Object.prototype.toString.call(cached.data) === "[object Array]" ? cached.data : [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && fold(rows[i].slug) === key && String(rows[i].name || "").trim()) {
          h.textContent = String(rows[i].name).trim().slice(0, 60);
          return;
        }
      }
      var bar = document.createElement("span");
      bar.className = "tb-skel storefront-heading-skel";
      bar.setAttribute("aria-hidden", "true");
      bar.textContent = "Loading";
      h.textContent = "";
      h.appendChild(bar);
      h.setAttribute("aria-busy", "true");
      return;
    }
    if (q) h.textContent = "Results for '" + q + "'";
  } catch (e) {
  } finally {
    document.documentElement.removeAttribute("data-heading-pending");
  }
})();
