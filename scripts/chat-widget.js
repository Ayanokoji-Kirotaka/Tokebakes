/* ================== chat-widget.js ================== */
(function initTbChatWidget(global) {
  if (!global || global.__TB_CHAT_WIDGET_BOOTSTRAPPED__) return;
  global.__TB_CHAT_WIDGET_BOOTSTRAPPED__ = true;

  const DEFAULT_CONFIG = {
    // config.js (TB_CONTACT) holds the shop's number for every page.
    whatsappPhoneNumber: (global.TB_CONTACT && global.TB_CONTACT.WHATSAPP) || "",
    storeName: "Toke Bakes",
    replyTimeText: "Typically replies within 10 minutes",
    welcomeMessage: "Hi there. Tell us what you'd like to order.",
    avatarUrl: "images/logos/logo-avatar.webp",
    defaultPrefillTemplate:
      "Hello Toke Bakes, I would like to place an order. Please assist.",
  };

  const state = {
    root: null,
    input: null,
    panel: null,
    toggle: null,
    closeBtn: null,
    sendBtn: null,
    isOpen: false,
    escapeHandler: null,
    prevFocus: null,
    keyboardOffset: 0,
    viewportFrame: 0,
    // Phones: the launcher hides while a page field has focus or the
    // on-screen keyboard looks open, so it never rides up over the keyboard
    // (WebViews such as WhatsApp's resize the layout viewport).
    keyboardLikely: false,
    tallestByWidth: Object.create(null),
    focusFrame: 0,
  };

  const toSafeString = (value, fallback = "") => {
    if (value === null || value === undefined) return fallback;
    const text = String(value).trim();
    return text || fallback;
  };

  const sanitizePhone = (value) => toSafeString(value).replace(/[^\d]/g, "");

  const config = {
    ...DEFAULT_CONFIG,
    ...(global.TB_CHAT_WIDGET_CONFIG || {}),
  };
  config.whatsappPhoneNumber = sanitizePhone(config.whatsappPhoneNumber);

  function ensureStyles() {
    if (document.getElementById("tb-chat-widget-style")) return;
    const style = document.createElement("style");
    style.id = "tb-chat-widget-style";
    style.textContent = `
      .tb-chat-widget-root {
        --tb-chat-bg: var(--background, #ffffff);
        --tb-chat-surface: var(--surface, #f8f6f3);
        --tb-chat-card: color-mix(in srgb, var(--tb-chat-surface) 92%, white);
        --tb-chat-card-strong: color-mix(
          in srgb,
          var(--tb-chat-surface) 96%,
          white
        );
        --tb-chat-input-bg: color-mix(
          in srgb,
          var(--tb-chat-surface) 94%,
          white
        );
        --tb-chat-text: var(--text, #222222);
        --tb-chat-muted: var(--text-light, #666666);
        --tb-chat-placeholder: color-mix(
          in srgb,
          var(--tb-chat-muted) 86%,
          transparent
        );
        --tb-chat-border: var(--border, rgba(0, 0, 0, 0.08));
        --tb-chat-primary: var(--primary, #1ebe5b);
        --tb-chat-shadow: 0 28px 58px rgba(20, 20, 20, 0.22);
        position: fixed;
        right: 1.1rem;
        bottom: 1.1rem;
        z-index: 13000;
        pointer-events: none;
      }
      .tb-chat-widget-button {
        pointer-events: auto;
        width: 3.7rem;
        height: 3.7rem;
        border: 1px solid rgba(255, 255, 255, 0.24);
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background:
          radial-gradient(circle at top, rgba(255, 255, 255, 0.28), transparent 54%),
          linear-gradient(145deg, var(--wa-green-light), var(--wa-green-mid) 68%, var(--wa-green-deep));
        color: var(--on-wa-green);
        box-shadow: var(--tb-chat-shadow);
        cursor: pointer;
        transition:
          transform 220ms ease,
          box-shadow 220ms ease,
          opacity 180ms ease,
          border-color 220ms ease;
        backdrop-filter: blur(10px);
      }
      .tb-chat-widget-button:hover {
        transform: translateY(-4px) scale(1.03);
        border-color: rgba(255, 255, 255, 0.42);
      }
      .tb-chat-widget-button:active {
        transform: translateY(0) scale(0.98);
      }
      .tb-chat-widget-icon {
        width: 1.55rem;
        height: 1.55rem;
      }
      .tb-chat-widget-panel {
        pointer-events: none;
        position: absolute;
        right: 0;
        bottom: 4.45rem;
        width: min(380px, calc(100vw - 1.5rem));
        max-height: min(74vh, 520px, var(--tb-chat-panel-max, 520px));
        background:
          linear-gradient(
            180deg,
            color-mix(in srgb, var(--tb-chat-card) 96%, white),
            var(--tb-chat-card-strong)
          ),
          var(--tb-chat-bg);
        color: var(--tb-chat-text);
        border-radius: 22px;
        border: 1px solid var(--tb-chat-border);
        box-shadow: var(--tb-chat-shadow);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        opacity: 0;
        transform: translate3d(0, 16px, 0) scale(0.96);
        transition:
          transform 260ms cubic-bezier(0.2, 0.9, 0.3, 1),
          opacity 190ms ease;
        backdrop-filter: blur(14px);
      }
      .tb-chat-widget-root.is-open .tb-chat-widget-panel {
        pointer-events: auto;
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
      }
      .tb-chat-widget-head {
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: 0.65rem;
        padding: 0.9rem 0.95rem;
        background:
          linear-gradient(
            135deg,
            color-mix(in srgb, var(--wa-green) 18%, transparent),
            color-mix(in srgb, var(--tb-chat-card) 84%, transparent)
          ),
          var(--tb-chat-card-strong);
        border-bottom: 1px solid var(--tb-chat-border);
      }
      .tb-chat-widget-avatar {
        width: 2.45rem;
        height: 2.45rem;
        border-radius: 999px;
        object-fit: cover;
        border: 1px solid rgba(255, 255, 255, 0.5);
        box-shadow: 0 10px 18px rgba(18, 45, 24, 0.12);
      }
      .tb-chat-widget-title {
        font-size: 0.96rem;
        line-height: 1.2;
        font-weight: 700;
      }
      .tb-chat-widget-reply {
        margin-top: 0.1rem;
        color: var(--tb-chat-muted);
        font-size: 0.74rem;
      }
      .tb-chat-widget-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        margin: -0.4rem -0.45rem -0.4rem 0;
        padding: 0;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: var(--tb-chat-muted);
        font-size: 1rem;
        cursor: pointer;
      }
      .tb-chat-widget-close-icon {
        width: 0.8rem;
        height: 1.05rem;
        fill: currentColor;
      }
      .tb-chat-widget-close:hover {
        color: var(--tb-chat-text);
        background: color-mix(in srgb, var(--tb-chat-primary) 10%, transparent);
      }
      .tb-chat-widget-head,
      .tb-chat-widget-compose {
        flex-shrink: 0;
      }
      .tb-chat-widget-body {
        padding: 1rem 0.95rem 0.8rem;
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
      }
      .tb-chat-widget-bubble {
        display: inline-block;
        max-width: 88%;
        border-radius: 16px 16px 16px 4px;
        padding: 0.72rem 0.8rem;
        font-size: 0.86rem;
        line-height: 1.4;
        background:
          linear-gradient(
            135deg,
            color-mix(in srgb, var(--tb-chat-card) 94%, white),
            var(--tb-chat-card)
          ),
          var(--tb-chat-surface);
        color: var(--tb-chat-text);
        border: 1px solid var(--tb-chat-border);
        box-shadow: 0 10px 20px rgba(20, 20, 20, 0.06);
      }
      .tb-chat-widget-compose {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 0.5rem;
        padding: 0.78rem 0.95rem 0.95rem;
      }
      .tb-chat-widget-input {
        width: 100%;
        border: 1px solid var(--tb-chat-border);
        border-radius: 14px;
        background: var(--tb-chat-input-bg);
        color: var(--tb-chat-text);
        padding: 0.72rem 0.8rem;
        font: inherit;
        caret-color: var(--tb-chat-primary);
      }
      .tb-chat-widget-input::placeholder {
        color: var(--tb-chat-placeholder);
        opacity: 1;
      }
      .tb-chat-widget-input:focus {
        outline: none;
        border-color: color-mix(in srgb, var(--tb-chat-primary) 44%, var(--tb-chat-border));
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--wa-green) 16%, transparent);
      }
      .tb-chat-widget-send {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        text-decoration: none;
        font-family: inherit;
        border: none;
        border-radius: 14px;
        min-width: 3.4rem;
        padding: 0 0.95rem;
        font-size: 0.84rem;
        font-weight: 700;
        background: linear-gradient(135deg, var(--wa-green), var(--wa-green-strong));
        color: var(--on-wa-green);
        cursor: pointer;
        box-shadow: 0 12px 22px color-mix(in srgb, var(--wa-green-strong) 24%, transparent);
      }
      .tb-chat-widget-root.is-open .tb-chat-widget-button {
        opacity: 0;
        pointer-events: none;
      }
      .tb-chat-widget-panel:focus {
        outline: none;
      }
      .tb-chat-widget-root.is-launcher-hidden:not(.is-open) .tb-chat-widget-button,
      html.tb-cart-card-open .tb-chat-widget-root:not(.is-open) .tb-chat-widget-button,
      html.tb-toast-open .tb-chat-widget-root:not(.is-open) .tb-chat-widget-button {
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transition: opacity 120ms ease, visibility 0s linear 120ms;
      }
      @media (max-width: 640px) {
        .tb-chat-widget-root {
          right: 0.75rem;
          bottom: 0.75rem;
        }
        .tb-chat-widget-panel {
          bottom: 4.1rem;
          width: min(360px, calc(100vw - 1rem));
          max-height: min(76vh, 560px, var(--tb-chat-panel-max, 560px));
        }
      }
      /* On-screen keyboard open: the root is lifted above the keyboard by
         --tb-chat-kb-offset (set from visualViewport), the panel drops onto
         the hidden launcher's space and is capped to the visible height. */
      .tb-chat-widget-root.is-keyboard-open {
        transform: translate3d(0, calc(-1 * var(--tb-chat-kb-offset, 0px)), 0);
      }
      .tb-chat-widget-root.is-keyboard-open .tb-chat-widget-panel {
        bottom: 0;
        max-height: var(--tb-chat-panel-max, min(74vh, 520px));
      }
      /* Short visible area (landscape): keep header (with Close) and the
         input row, drop the welcome bubble and tighten spacing. */
      .tb-chat-widget-root.is-keyboard-compact .tb-chat-widget-body,
      .tb-chat-widget-root.is-keyboard-compact .tb-chat-widget-reply {
        display: none;
      }
      .tb-chat-widget-root.is-keyboard-compact .tb-chat-widget-head {
        padding: 0.4rem 0.95rem;
      }
      .tb-chat-widget-root.is-keyboard-compact .tb-chat-widget-avatar {
        width: 1.8rem;
        height: 1.8rem;
      }
      .tb-chat-widget-root.is-keyboard-compact .tb-chat-widget-compose {
        padding: 0.5rem 0.95rem;
      }
      @media (prefers-reduced-motion: reduce) {
        .tb-chat-widget-button,
        .tb-chat-widget-panel {
          transition: none;
          transform: none;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function buildWidgetMarkup() {
    const root = document.createElement("section");
    root.id = "tb-chat-widget-root";
    root.className = "tb-chat-widget-root";
    root.setAttribute("aria-label", "Customer chat widget");

    root.innerHTML = `
      <button type="button" class="tb-chat-widget-button" aria-label="Open WhatsApp chat">
        <svg viewBox="0 0 32 32" class="tb-chat-widget-icon" aria-hidden="true">
          <path fill="currentColor" d="M19.11 17.21c-.28-.14-1.65-.82-1.9-.91-.25-.09-.43-.14-.61.14-.18.28-.7.91-.86 1.1-.16.19-.31.21-.58.07-.28-.14-1.17-.43-2.24-1.37-.83-.74-1.39-1.66-1.56-1.94-.16-.28-.02-.43.12-.57.12-.12.28-.31.42-.46.14-.16.19-.28.28-.46.09-.19.05-.35-.02-.49-.07-.14-.61-1.47-.84-2.01-.22-.53-.44-.46-.61-.47h-.52c-.19 0-.49.07-.75.35-.26.28-.98.96-.98 2.34 0 1.38 1 2.72 1.14 2.91.14.19 1.97 3 4.78 4.21.67.29 1.2.46 1.61.58.68.22 1.3.19 1.79.12.55-.08 1.65-.67 1.88-1.32.23-.65.23-1.2.16-1.32-.07-.12-.25-.19-.53-.33z"></path>
          <path fill="currentColor" d="M16 3C8.82 3 3 8.72 3 15.78c0 2.27.6 4.48 1.74 6.43L3 29l6.98-1.8A13.08 13.08 0 0 0 16 28.56c7.18 0 13-5.72 13-12.78S23.18 3 16 3zm0 23.2a10.6 10.6 0 0 1-5.39-1.47l-.39-.23-4.14 1.07 1.1-4.02-.25-.41A10.3 10.3 0 0 1 5.4 15.8C5.4 10.02 10.11 5.33 16 5.33s10.6 4.69 10.6 10.47c0 5.77-4.71 10.4-10.6 10.4z"></path>
        </svg>
      </button>
      <div class="tb-chat-widget-panel" role="dialog" aria-modal="false" aria-label="Chat with ${toSafeString(
        config.storeName
      )}" aria-hidden="true" tabindex="-1" inert>
        <header class="tb-chat-widget-head">
          <img src="${toSafeString(config.avatarUrl)}" class="tb-chat-widget-avatar" width="40" height="40" alt="${toSafeString(
            config.storeName
          )} logo" />
          <div>
            <div class="tb-chat-widget-title">${toSafeString(config.storeName)}</div>
            <p class="tb-chat-widget-reply">${toSafeString(config.replyTimeText)}</p>
          </div>
          <button type="button" class="tb-chat-widget-close" aria-label="Close chat"><svg class="tb-chat-widget-close-icon" viewBox="0 0 384 512" aria-hidden="true" focusable="false"><use href="#tb-i-xmark"></use></svg></button>
        </header>
        <div class="tb-chat-widget-body">
          <p class="tb-chat-widget-bubble">${toSafeString(config.welcomeMessage)}</p>
        </div>
        <div class="tb-chat-widget-compose">
          <input type="text" class="tb-chat-widget-input" maxlength="320" placeholder="Type your message..." aria-label="Type your message" />
          <a class="tb-chat-widget-send" aria-label="Send message">Send</a>
        </div>
      </div>
    `;

    return root;
  }

  function getFocusableElements() {
    if (!state.panel) return [];
    return Array.from(
      state.panel.querySelectorAll(
        "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex='-1'])"
      )
    );
  }

  // The panel is position: fixed, i.e. pinned to the layout viewport, which
  // does not shrink when an on-screen keyboard opens (Chrome 108+, Safari,
  // most others): only the visual viewport does. Measure how far the root's
  // natural bottom edge sits below the visible area and lift it by that much.
  // Where the browser resizes the layout viewport instead (Android WebViews,
  // e.g. WhatsApp's), the overlap measures 0 and nothing moves; either way
  // the panel's height is capped to what is visible.
  const COMPACT_PANEL_MAX_PX = 300;
  const MIN_PANEL_MAX_PX = 96;
  const KEYBOARD_HEIGHT_RATIO = 0.75;
  const EDITABLE_INPUT_SKIP =
    /^(checkbox|radio|button|submit|reset|range|file|color|image|hidden)$/i;

  const isTouchPhone = () => {
    try {
      return global.matchMedia("(hover: none) and (pointer: coarse)").matches;
    } catch {
      return false;
    }
  };

  function isEditableField(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    if (el.disabled || el.readOnly) return false;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") return !EDITABLE_INPUT_SKIP.test(el.type || "text");
    return false;
  }

  function refreshLauncherHidden() {
    state.focusFrame = 0;
    if (!state.root) return;
    const active = document.activeElement;
    const fieldFocused =
      isEditableField(active) && !state.root.contains(active);
    state.root.classList.toggle(
      "is-launcher-hidden",
      isTouchPhone() && (fieldFocused || state.keyboardLikely)
    );
  }

  function scheduleLauncherRefresh() {
    // focusout fires before the next field's focusin: look a frame later so
    // moving between fields doesn't flash the launcher.
    if (state.focusFrame) return;
    state.focusFrame = requestAnimationFrame(refreshLauncherHidden);
  }

  // Keyboard heuristic: the visible height (zoom removed) drops well below
  // the tallest seen at this width. Width keys it per orientation.
  function updateKeyboardLikely() {
    const vv = global.visualViewport;
    const height = vv ? vv.height * (vv.scale || 1) : global.innerHeight;
    const widthKey = String(global.innerWidth);
    const tallest = Math.max(state.tallestByWidth[widthKey] || 0, height);
    state.tallestByWidth[widthKey] = tallest;
    state.keyboardLikely = height < tallest * KEYBOARD_HEIGHT_RATIO;
  }

  function clearKeyboardLift() {
    state.keyboardOffset = 0;
    if (!state.root) return;
    state.root.classList.remove("is-keyboard-open");
    state.root.style.removeProperty("--tb-chat-kb-offset");
  }

  function resetKeyboardOffset() {
    clearKeyboardLift();
    if (!state.root) return;
    state.root.classList.remove("is-keyboard-compact");
    state.root.style.removeProperty("--tb-chat-panel-max");
  }

  function setPanelMax(panelMax) {
    state.root.style.setProperty("--tb-chat-panel-max", `${panelMax}px`);
    state.root.classList.toggle(
      "is-keyboard-compact",
      panelMax < COMPACT_PANEL_MAX_PX
    );
  }

  function applyKeyboardOffset() {
    const vv = global.visualViewport;
    if (!vv || !state.root || !state.panel || !state.isOpen) return;

    const rootStyle = global.getComputedStyle(state.root);
    const gap = parseFloat(rootStyle.bottom) || 0;
    const visibleTop = vv.offsetTop;
    const visibleBottom = vv.offsetTop + vv.height;
    // The rect includes the current lift; add it back for the natural edge.
    const naturalBottom =
      state.root.getBoundingClientRect().bottom + state.keyboardOffset;
    const overlap = Math.round(naturalBottom - (visibleBottom - gap));

    if (overlap < 2 && state.keyboardLikely) {
      // Resized WebView with the keyboard up: nothing to lift, but drop the
      // panel onto the hidden launcher's space, as when lifted.
      clearKeyboardLift();
      state.root.classList.add("is-keyboard-open");
      setPanelMax(
        Math.max(
          MIN_PANEL_MAX_PX,
          Math.floor(visibleBottom - visibleTop - gap * 2)
        )
      );
      return;
    }

    if (overlap < 2) {
      // Nothing hidden behind a keyboard, but the visible area may still be
      // short (landscape, small window): keep the panel's top on screen.
      clearKeyboardLift();
      const panelBottomOffset =
        parseFloat(global.getComputedStyle(state.panel).bottom) || 0;
      const panelBottom = naturalBottom - panelBottomOffset;
      setPanelMax(
        Math.max(MIN_PANEL_MAX_PX, Math.floor(panelBottom - visibleTop - gap))
      );
      return;
    }

    state.keyboardOffset = overlap;
    state.root.style.setProperty("--tb-chat-kb-offset", `${overlap}px`);
    state.root.classList.add("is-keyboard-open");
    setPanelMax(
      Math.max(
        MIN_PANEL_MAX_PX,
        Math.floor(visibleBottom - visibleTop - gap * 2)
      )
    );
  }

  function onViewportFrame() {
    state.viewportFrame = 0;
    updateKeyboardLikely();
    refreshLauncherHidden();
    applyKeyboardOffset();
  }

  function scheduleViewportUpdate() {
    if (state.viewportFrame) return;
    state.viewportFrame = requestAnimationFrame(onViewportFrame);
  }
  const scheduleKeyboardOffset = scheduleViewportUpdate;

  // Bound once at mount; the widget lives for the whole visit (SPA
  // navigation keeps it), so there is nothing to unbind.
  function bindPageTracking() {
    const vv = global.visualViewport;
    if (vv) {
      vv.addEventListener("resize", scheduleViewportUpdate);
      vv.addEventListener("scroll", scheduleViewportUpdate);
    } else {
      global.addEventListener("resize", scheduleViewportUpdate);
    }
    document.addEventListener("focusin", scheduleLauncherRefresh);
    document.addEventListener("focusout", scheduleLauncherRefresh);
    updateKeyboardLikely();
  }

  function onInputFocus() {
    if (global.visualViewport) {
      scheduleKeyboardOffset();
      return;
    }
    // No visualViewport: wait for the keyboard animation, then ask the
    // browser to bring the input into view.
    setTimeout(() => {
      if (!state.isOpen || document.activeElement !== state.input) return;
      try {
        state.input.scrollIntoView({ block: "nearest", inline: "nearest" });
      } catch {}
    }, 300);
  }

  function closePanel() {
    if (!state.root || !state.panel || !state.isOpen) return;
    state.isOpen = false;
    if (state.viewportFrame) {
      cancelAnimationFrame(state.viewportFrame);
      state.viewportFrame = 0;
    }
    resetKeyboardOffset();
    state.root.classList.remove("is-open");
    state.panel.setAttribute("aria-hidden", "true");
    // R-1: closed panel can't take focus either (Lighthouse aria-hidden-focus).
    state.panel.setAttribute("inert", "");
    if (state.escapeHandler) {
      document.removeEventListener("keydown", state.escapeHandler);
      state.escapeHandler = null;
    }
    if (state.prevFocus && typeof state.prevFocus.focus === "function") {
      try {
        state.prevFocus.focus({ preventScroll: true });
      } catch {}
    }
  }

  function openPanel() {
    if (!state.root || !state.panel || state.isOpen) return;
    state.isOpen = true;
    state.prevFocus = document.activeElement;
    state.root.classList.add("is-open");
    state.panel.removeAttribute("inert");
    state.panel.setAttribute("aria-hidden", "false");
    scheduleKeyboardOffset();
    // Phones: focus the dialog, not the box. Focusing the box pops the
    // keyboard while the panel animates in (the jump); it opens on a tap.
    const focusTarget = isTouchPhone() ? state.panel : state.input;
    if (focusTarget) {
      setTimeout(() => {
        if (!state.isOpen) return;
        try {
          focusTarget.focus({ preventScroll: true });
          if (focusTarget === state.input) state.input.select();
        } catch {}
      }, 60);
    }

    state.escapeHandler = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePanel();
        return;
      }
      if (event.key !== "Tab" || !state.isOpen) return;
      const focusable = getFocusableElements();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", state.escapeHandler);
  }

  // Send is a real <a> whose href always holds the current wa.me URL, so the
  // tap itself opens WhatsApp and mobile browsers don't treat it as a popup.
  function updateSendHref() {
    if (!state.sendBtn) return;
    if (!config.whatsappPhoneNumber) {
      state.sendBtn.removeAttribute("href");
      return;
    }
    const typedText = toSafeString(state.input?.value);
    const messageText = typedText || toSafeString(config.defaultPrefillTemplate);
    const encoded = encodeURIComponent(messageText || config.defaultPrefillTemplate);
    state.sendBtn.setAttribute(
      "href",
      `https://wa.me/${config.whatsappPhoneNumber}?text=${encoded}`
    );
  }

  function onSendClick(event) {
    if (!state.sendBtn?.getAttribute("href")) {
      event.preventDefault();
      return;
    }
    // The browser reads href after listeners run, so reset it asynchronously.
    if (state.input) state.input.value = "";
    closePanel();
    setTimeout(updateSendHref, 0);
  }

  function mountWidget() {
    if (state.root || document.getElementById("tb-chat-widget-root")) return;
    ensureStyles();
    state.root = buildWidgetMarkup();
    state.panel = state.root.querySelector(".tb-chat-widget-panel");
    state.toggle = state.root.querySelector(".tb-chat-widget-button");
    state.closeBtn = state.root.querySelector(".tb-chat-widget-close");
    state.sendBtn = state.root.querySelector(".tb-chat-widget-send");
    state.input = state.root.querySelector(".tb-chat-widget-input");

    if (!state.toggle || !state.panel || !state.input || !state.sendBtn) return;

    state.toggle.addEventListener("click", () => openPanel());
    state.closeBtn?.addEventListener("click", () => closePanel());
    updateSendHref();
    state.input.addEventListener("input", updateSendHref);
    state.input.addEventListener("focus", onInputFocus);
    state.sendBtn.addEventListener("click", onSendClick);
    state.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        // Trusted keydown = user activation, so the anchor click may navigate.
        updateSendHref();
        state.sendBtn.click();
      }
    });

    document.body.appendChild(state.root);
    bindPageTracking();
    refreshLauncherHidden();
  }

  function init(customConfig = {}) {
    Object.assign(config, customConfig || {});
    config.whatsappPhoneNumber = sanitizePhone(config.whatsappPhoneNumber);
    updateSendHref();
    if (global.__TB_CHAT_WIDGET_INIT__) return;
    global.__TB_CHAT_WIDGET_INIT__ = true;

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountWidget, { once: true });
      return;
    }
    mountWidget();
  }

  global.TBChatWidget = {
    init,
    open: openPanel,
    close: closePanel,
    getConfig: () => ({ ...config }),
  };

  init();
})(window);
