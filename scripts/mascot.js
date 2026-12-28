/* ================== mascot.js ==================
   Sprinkle, an original cupcake helper, drawn as an inline SVG.
   Shared by the admin tour (admin-tour.js, loaded in admin-panel.html) and
   the storefront order form (order-form.js, loaded on demand by script.js).
   Colours live in styles/mascot.css (CSS custom properties, so every theme
   recolours it). Expressions: wave, point, think, cheer, and for the order
   tracking page (track.js): bake (stirring, steam), ride (on the way),
   love (heart eyes), sad (cancelled / not found).

   window.TBMascot.draw(expression) -> <svg class="tb-mascot tb-mascot--x">
   ================================================= */
(function initTbMascot(global) {
  if (!global || global.TBMascot) return;
  const doc = global.document;
  const SVG_NS = "http://www.w3.org/2000/svg";

  function svgNode(tag, attrs = {}) {
    const node = doc.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, String(value)));
    return node;
  }

  function draw(expression = "point") {
    const svg = svgNode("svg", {
      viewBox: "0 0 80 88",
      class: `tb-mascot tb-mascot--${expression}`,
      "aria-hidden": "true",
      focusable: "false",
    });
    const add = (tag, attrs) => svg.appendChild(svgNode(tag, attrs));
    // arms (behind the cup)
    const arms = {
      wave: ["M18 58 Q10 56 8 50", "M62 56 Q72 46 70 34"],
      point: ["M18 58 Q10 60 8 66", "M62 56 Q72 54 78 50"],
      think: ["M18 58 Q10 60 8 66", "M62 58 Q60 64 50 66"],
      cheer: ["M18 54 Q8 44 10 32", "M62 54 Q72 44 70 32"],
      bake: ["M18 58 Q10 56 8 50", "M62 56 Q70 50 72 42"],
      ride: ["M18 58 Q10 60 8 66", "M62 56 Q72 54 78 50"],
      love: ["M18 54 Q8 44 10 32", "M62 54 Q72 44 70 32"],
      sad: ["M18 58 Q12 64 12 72", "M62 58 Q68 64 68 72"],
    }[expression] || ["M18 58 Q10 60 8 66", "M62 58 Q70 60 72 66"];
    arms.forEach((d, index) => {
      const arm = svgNode("path", { d, class: "tb-mascot-arm" });
      if (index === 1 && expression === "wave") arm.classList.add("tb-mascot-wave");
      svg.appendChild(arm);
    });
    const hands = {
      wave: [[8, 50], [70, 34]],
      point: [[8, 66], [78, 50]],
      think: [[8, 66], [50, 66]],
      cheer: [[10, 32], [70, 32]],
      bake: [[8, 50], [72, 42]],
      ride: [[8, 66], [78, 50]],
      love: [[10, 32], [70, 32]],
      sad: [[12, 72], [68, 72]],
    }[expression] || [[8, 66], [72, 66]];
    hands.forEach(([cx, cy], index) => {
      const hand = svgNode("circle", { cx, cy, r: 3.2, class: "tb-mascot-hand" });
      if (index === 1 && expression === "wave") hand.classList.add("tb-mascot-wave");
      svg.appendChild(hand);
    });
    // props
    if (expression === "bake") {
      add("path", { d: "M72 42 L77 29", class: "tb-mascot-spoon" });
      add("ellipse", { cx: 78, cy: 26.5, rx: 2.6, ry: 3.4, class: "tb-mascot-spoon-bowl" });
      ["M20 10 Q17 6 20 2", "M28 8 Q25 4 28 0"].forEach((d) => add("path", { d, class: "tb-mascot-steam" }));
    }
    if (expression === "ride") {
      ["M0 40 H9", "M-2 50 H7", "M1 60 H10"].forEach((d) => add("path", { d, class: "tb-mascot-motion" }));
    }
    // cup (wrapper)
    add("path", { d: "M17 46 H63 L57 80 Q56 84 52 84 H28 Q24 84 23 80 Z", class: "tb-mascot-cup" });
    ["M29 48 L31 82", "M40 48 V83", "M51 48 L49 82"].forEach((d) => add("path", { d, class: "tb-mascot-pleat" }));
    // frosting swirl
    add("path", {
      d: "M12 47 Q8 38 17 35 Q15 25 27 24 Q30 13 42 16 Q54 13 55 25 Q67 27 63 37 Q72 41 67 48 Z",
      class: "tb-mascot-frosting",
    });
    add("path", { d: "M20 36 Q34 40 52 33", class: "tb-mascot-swirl" });
    add("path", { d: "M28 26 Q40 30 50 24", class: "tb-mascot-swirl" });
    // sprinkles
    [
      [24, 41, 20], [34, 33, -30], [46, 38, 60], [56, 41, -15], [38, 21, 10], [30, 44, 75],
    ].forEach(([x, y, rotate], index) =>
      add("rect", {
        x: x - 2.5, y: y - 1, width: 5, height: 2, rx: 1,
        transform: `rotate(${rotate} ${x} ${y})`,
        class: `tb-mascot-sprinkle tb-mascot-sprinkle--${index % 3}`,
      }),
    );
    // cherry
    add("path", { d: "M42 13 Q44 6 50 4", class: "tb-mascot-stem" });
    add("circle", { cx: 41, cy: 14, r: 5, class: "tb-mascot-cherry" });
    add("circle", { cx: 39.5, cy: 12.5, r: 1.4, class: "tb-mascot-shine" });
    // face on the cup
    if (expression === "love") {
      const heart = (x, y) =>
        `M${x} ${y + 2.6} C${x - 4.6} ${y - 0.6} ${x - 2.6} ${y - 4.6} ${x} ${y - 2} C${x + 2.6} ${y - 4.6} ${x + 4.6} ${y - 0.6} ${x} ${y + 2.6} Z`;
      add("path", { d: heart(33, 60), class: "tb-mascot-heart" });
      add("path", { d: heart(47, 60), class: "tb-mascot-heart" });
      add("path", { d: "M33 66 Q40 75 47 66 Z", class: "tb-mascot-mouth-open" });
    } else if (expression === "cheer") {
      add("path", { d: "M30 60 Q33 56 36 60", class: "tb-mascot-eye-line" });
      add("path", { d: "M44 60 Q47 56 50 60", class: "tb-mascot-eye-line" });
      add("path", { d: "M33 66 Q40 75 47 66 Z", class: "tb-mascot-mouth-open" });
    } else {
      const lookUp = expression === "think" ? -1.5 : expression === "sad" ? 1 : 0;
      add("circle", { cx: 33, cy: 60 + lookUp, r: 2.6, class: "tb-mascot-eye" });
      add("circle", { cx: 47, cy: 60 + lookUp, r: 2.6, class: "tb-mascot-eye" });
      add("circle", { cx: 34, cy: 59 + lookUp, r: 0.9, class: "tb-mascot-shine" });
      add("circle", { cx: 48, cy: 59 + lookUp, r: 0.9, class: "tb-mascot-shine" });
      add("path", {
        d:
          expression === "think"
            ? "M37 68 Q40 66 43 68"
            : expression === "sad"
              ? "M35 71 Q40 66 45 71"
              : "M35 66 Q40 71 45 66",
        class: "tb-mascot-mouth",
      });
      if (expression === "sad") add("ellipse", { cx: 30.5, cy: 66, rx: 1.4, ry: 2.2, class: "tb-mascot-tear" });
    }
    add("ellipse", { cx: 28, cy: 66, rx: 3.4, ry: 2, class: "tb-mascot-cheek" });
    add("ellipse", { cx: 52, cy: 66, rx: 3.4, ry: 2, class: "tb-mascot-cheek" });
    return svg;
  }

  global.TBMascot = Object.freeze({ draw });
})(typeof window !== "undefined" ? window : null);
