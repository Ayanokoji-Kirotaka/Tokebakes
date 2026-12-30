/* boot-flash.js: the announcement bar before the first paint. A blocking
   <script src> placed right before <header id="site-header"> on every
   public page (security round: was an inline script, moved out for the
   CSP). It inserts the bar where the script tag is (document.currentScript
   works for blocking external scripts), so the bar is in place before the
   header paints and nothing shifts. Old inline comment follows. */
// Announcement bar before the first paint (R-1 follow-up): drawn from
// what script.js showed last (toke_bakes_flash_bar_early), so it no
// longer pushes the page down when script.js runs. script.js re-checks
// the settings and replaces this bar (or removes it). Text via
// textContent only. Keep identical on every public page.
(function () {
  try {
    var s = JSON.parse(localStorage.getItem("toke_bakes_flash_bar_early") || "null");
    if (!s || typeof s.text !== "string" || !s.text) return;
    if (typeof s.endsAt === "number" && s.endsAt <= Date.now()) return;
    if (localStorage.getItem("toke_bakes_flash_bar_dismissed_v2") === s.hash) return;
    var bar = document.createElement("div");
    bar.id = "tb-flash-bar";
    bar.className = "flash-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Announcement");
    var p = document.createElement("p");
    p.className = "flash-bar__text";
    if (s.link) {
      var a = document.createElement("a");
      a.className = "flash-bar__link";
      a.setAttribute("href", String(s.link));
      if (/^https:\/\//i.test(s.link)) a.setAttribute("rel", "noopener");
      var la = document.createElement("span");
      la.className = "flash-bar__label";
      la.textContent = s.text;
      a.appendChild(la);
      p.appendChild(a);
    } else {
      var lp = document.createElement("span");
      lp.className = "flash-bar__label";
      lp.textContent = s.text;
      p.appendChild(lp);
    }
    bar.appendChild(p);
    var b = document.createElement("button");
    b.type = "button";
    b.className = "flash-bar__close";
    b.setAttribute("aria-label", "Dismiss announcement");
    b.innerHTML = '<svg class="tb-icon tb-icon--w75" aria-hidden="true" focusable="false"><use href="#tb-i-xmark"></use></svg>';
    b.addEventListener("click", function () {
      try {
        localStorage.setItem("toke_bakes_flash_bar_dismissed_v2", s.hash);
        localStorage.removeItem("toke_bakes_flash_bar_early");
      } catch (e) {}
      bar.remove();
    });
    bar.appendChild(b);
    var me = document.currentScript;
    me.parentNode.insertBefore(bar, me);
  } catch (e) {}
})();
