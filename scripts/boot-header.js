/* boot-header.js: the header links at first paint. A blocking <script src>
   right after </header> on every public page (security round: was an
   inline script, moved out for the CSP). Old inline comment follows. */
// Header links at first paint (no wait for script.js): the links as
// TBHeaderNav last drew them (toke_bakes_header_links_v1, script.js).
// No saved copy (first visit): the space is held and they fade in
// once script.js knows them. Text via textContent; same-site links only.
(function drawSavedHeaderLinks() {
  try {
    var root = document.documentElement;
    var header = document.getElementById("site-header");
    if (!header) return;
    var wide = window.innerWidth > 768;
    var saved = JSON.parse(localStorage.getItem("toke_bakes_header_links_v1") || "null");
    var links = saved && Object.prototype.toString.call(saved.links) === "[object Array]" ? saved.links : null;
    // PC: the layout header links need from the list's width (as
    // TBHeaderNav measure() decides it, less exactly).
    var layoutFor = function (natural) {
      return window.innerWidth >= (Number(natural) || 430) + 660 ? "inline" : "row";
    };
    if (!links) {
      root.setAttribute("data-header-links", "pending");
      var pendingNav = header.querySelector("[data-header-cats]");
      var pendingList = header.querySelector("[data-header-cats-list]");
      if (wide && pendingNav && pendingList) {
        // A placeholder pill the size of a typical menu holds the space.
        var skel = document.createElement("li");
        skel.className = "header-cats-skel";
        skel.setAttribute("aria-hidden", "true");
        pendingList.appendChild(skel);
        pendingNav.hidden = false;
        root.setAttribute("data-header-cats", layoutFor(0));
      }
      return;
    }
    var safe = /^(\/(?!\/)[^\s]*|[A-Za-z0-9_-]+\.html([?#][^\s]*)?)$/;
    links = links.filter(function (l) {
      return l && typeof l.key === "string" && typeof l.label === "string" &&
        typeof l.href === "string" && safe.test(l.href);
    }).slice(0, 24);
    if (!links.length) return;
    var current = "";
    var page = window.location.pathname.split("/").pop();
    if (page === "" || page === "index.html" || page === "index") {
      var p = new URLSearchParams(window.location.search);
      var view = String(p.get("view") || "").trim().toLowerCase();
      var cat = String(p.get("category") || "").toLowerCase();
      try { cat = cat.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
      cat = cat.replace(/\s+/g, " ").trim();
      if (view === "specials") current = "view:specials";
      else if (!view && cat) current = "category:" + cat;
    }
    var signature = links.map(function (l) { return l.key + "=" + l.label; }).join("|");
    var fill = function (list, className) {
      if (!list) return;
      for (var i = 0; i < links.length; i++) {
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.className = className;
        a.href = links[i].href;
        a.setAttribute("data-nav-key", links[i].key);
        a.textContent = links[i].label;
        if (current && links[i].key === current) {
          a.classList.add("is-active");
          a.setAttribute("aria-current", "page");
        }
        li.appendChild(a);
        list.appendChild(li);
      }
      list.setAttribute("data-nav-signature", signature);
    };
    fill(header.querySelector("[data-header-cats-list]"), "header-cats-link");
    fill(header.querySelector("[data-header-menu-list]"), "header-menu-link");
    var nav = header.querySelector("[data-header-cats]");
    var toggle = header.querySelector("[data-header-menu-toggle]");
    if (nav) nav.hidden = false;
    if (toggle) toggle.hidden = false;
    if (wide) {
      var sameWidth = Math.abs(Number(saved.vw) - window.innerWidth) <= 1;
      var layout = sameWidth && (saved.layout === "row" || saved.layout === "inline")
        ? saved.layout
        : layoutFor(saved.natural);
      root.setAttribute("data-header-cats", layout);
    }
  } catch (e) {}
})();

// My orders button at first paint (scripts/my-orders.js keeps the list in
// toke_bakes_my_orders_v1): shown once this device has a request or an
// order; the dot when one of them says something the customer hasn't
// seen yet (entry.sig !== entry.seen). Storage blocked: stays hidden.
(function drawMyOrdersButton() {
  try {
    var data = JSON.parse(localStorage.getItem("toke_bakes_my_orders_v1") || "null");
    var entries = data && Object.prototype.toString.call(data.entries) === "[object Array]" ? data.entries : [];
    if (!entries.length) return;
    var unseen = false;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e && typeof e.sig === "string" && e.seen !== e.sig) unseen = true;
    }
    var links = document.querySelectorAll("[data-my-orders-link]");
    for (var j = 0; j < links.length; j++) {
      links[j].hidden = false;
      if (unseen) {
        links[j].setAttribute("data-unseen", "");
        links[j].setAttribute("aria-label", "My orders, new update");
      }
    }
  } catch (e) {}
})();
