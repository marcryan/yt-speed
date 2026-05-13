/**
 * YouTube Speed Panel — content script
 * Mounts preset playback controls beside #description; drives HTMLVideoElement.playbackRate.
 */

(function () {
  "use strict";

  var LAYOUT_CLASS = "yt-speed-layout";
  var LAYOUT_WIDE = "yt-speed-layout--wide";
  var LAYOUT_NARROW = "yt-speed-layout--narrow";
  var PANEL_HOST_CLASS = "yt-speed-panel-host";
  var PANEL_CLASS = "yt-speed-panel";
  var CHIP_CLASS = "yt-speed-chip";
  var CHIP_ACTIVE = "yt-speed-chip--active";
  var SLIDER_CLASS = "yt-speed-slider";

  /** YouTube preset list (matches in-player gear options). */
  var PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

  var SLIDER_MIN = 0.25;
  var SLIDER_MAX = 2;
  var SLIDER_STEP = 0.05;

  var RATE_EPS = 0.001;
  var DEBOUNCE_MS = 280;
  var BREAKPOINT_MQ = "(min-width: 1000px)";

  var mq = typeof window.matchMedia === "function" ? window.matchMedia(BREAKPOINT_MQ) : null;

  var retryCount = 0;
  var MAX_MOUNT_RETRIES = 50;

  var state = {
    layoutEl: null,
    panelEl: null,
    chipEls: [],
    sliderEl: null,
    currentLabelEl: null,
    video: null,
    onVideoRateChange: null,
    onVideoLoaded: null,
    debounceTimer: null,
    retryTimer: null,
    primaryObserver: null,
    playerObserver: null,
    mqBound: false,
    resizeBound: false,
    layoutInsetObserver: null,
  };

  function debounce(fn) {
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(fn, DEBOUNCE_MS);
  }

  function getPlayerVideo() {
    return (
      document.querySelector("#movie_player video") ||
      document.querySelector("ytd-player#inline-player video") ||
      document.querySelector("video.html5-main-video") ||
      document.querySelector("ytd-player video") ||
      document.querySelector("video")
    );
  }

  function isWideLayout() {
    if (mq && typeof mq.matches === "boolean") return mq.matches;
    return window.innerWidth >= 1000;
  }

  function applyLayoutClass(layout) {
    if (!layout) return;
    var wide = isWideLayout();
    layout.classList.toggle(LAYOUT_WIDE, wide);
    layout.classList.toggle(LAYOUT_NARROW, !wide);
  }

  function onResize() {
    applyLayoutClass(state.layoutEl);
    syncLayoutInset();
  }

  function getPlayerChromeEl() {
    return (
      document.querySelector("#movie_player") ||
      document.querySelector("#player-container") ||
      document.querySelector("ytd-watch-flexy ytd-player") ||
      document.querySelector("ytd-player")
    );
  }

  /** Align layout right edge with the video chrome so the panel does not bleed into the sidebar. */
  function syncLayoutInset() {
    var layout = state.layoutEl;
    if (!layout || !layout.isConnected) return;
    if (!isWideLayout()) {
      layout.style.removeProperty("padding-right");
      layout.style.removeProperty("box-sizing");
      return;
    }
    var playerEl = getPlayerChromeEl();
    if (!playerEl || !playerEl.isConnected) {
      layout.style.removeProperty("padding-right");
      return;
    }
    var pr = playerEl.getBoundingClientRect();
    var lr = layout.getBoundingClientRect();
    var extra = Math.max(0, Math.round(lr.right - pr.right));
    layout.style.setProperty("box-sizing", "border-box");
    layout.style.setProperty("padding-right", extra + "px");
  }

  function disconnectLayoutInsetObserver() {
    if (state.layoutInsetObserver) {
      state.layoutInsetObserver.disconnect();
      state.layoutInsetObserver = null;
    }
  }

  function ensureLayoutInsetObserver() {
    disconnectLayoutInsetObserver();
    var layout = state.layoutEl;
    if (!layout || typeof ResizeObserver === "undefined") {
      syncLayoutInset();
      return;
    }
    var ro = new ResizeObserver(function () {
      syncLayoutInset();
    });
    ro.observe(layout);
    var pel = getPlayerChromeEl();
    if (pel) ro.observe(pel);
    state.layoutInsetObserver = ro;
    syncLayoutInset();
  }

  function quantizeRate(r) {
    var clamped = Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, r));
    var q = Math.round(clamped / SLIDER_STEP) * SLIDER_STEP;
    return Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, q));
  }

  function formatRate(r) {
    if (Math.abs(r - Math.round(r)) < RATE_EPS) return String(Math.round(r));
    var s = r.toFixed(2);
    return s.replace(/\.?0+$/, "");
  }

  function syncChipsFromVideo() {
    var v = state.video;
    var rate = v && typeof v.playbackRate === "number" ? v.playbackRate : 1;
    for (var i = 0; i < state.chipEls.length; i++) {
      var chip = state.chipEls[i];
      var preset = chip._ytSpeedPreset;
      var active = Math.abs(rate - preset) < RATE_EPS;
      chip.classList.toggle(CHIP_ACTIVE, active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    }
    if (state.sliderEl) {
      state.sliderEl.disabled = !v;
      var q = quantizeRate(rate);
      if (Math.abs(parseFloat(state.sliderEl.value) - q) > RATE_EPS) {
        state.sliderEl.value = String(q);
      }
    }
    if (state.currentLabelEl) {
      state.currentLabelEl.innerHTML =
        "Playing at <strong>" + formatRate(rate) + "×</strong>";
    }
  }

  function bindVideo(video) {
    if (state.video === video) return;
    unbindVideo();
    state.video = video;
    if (!video) {
      syncChipsFromVideo();
      return;
    }
    state.onVideoRateChange = function () {
      syncChipsFromVideo();
    };
    state.onVideoLoaded = function () {
      syncChipsFromVideo();
    };
    video.addEventListener("ratechange", state.onVideoRateChange);
    video.addEventListener("loadedmetadata", state.onVideoLoaded);
    syncChipsFromVideo();
  }

  function unbindVideo() {
    if (state.video && state.onVideoRateChange) {
      state.video.removeEventListener("ratechange", state.onVideoRateChange);
      state.video.removeEventListener("loadedmetadata", state.onVideoLoaded);
    }
    state.video = null;
    state.onVideoRateChange = null;
    state.onVideoLoaded = null;
  }

  function ensureVideoBinding() {
    var v = getPlayerVideo();
    bindVideo(v);
  }

  function buildPanel(host) {
    host.textContent = "";
    var panel = document.createElement("div");
    panel.className = PANEL_CLASS;
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "Playback speed");

    var label = document.createElement("p");
    label.className = "yt-speed-panel__label";
    label.textContent = "Speed";
    panel.appendChild(label);

    var sliderWrap = document.createElement("div");
    sliderWrap.className = "yt-speed-panel__slider-wrap";
    var slider = document.createElement("input");
    slider.type = "range";
    slider.className = SLIDER_CLASS;
    slider.min = String(SLIDER_MIN);
    slider.max = String(SLIDER_MAX);
    slider.step = String(SLIDER_STEP);
    slider.value = "1";
    slider.setAttribute("aria-label", "Playback speed");
    slider.addEventListener("input", function () {
      var vid = getPlayerVideo();
      var val = parseFloat(slider.value);
      if (vid && !isNaN(val)) {
        try {
          vid.playbackRate = quantizeRate(val);
        } catch (e) {
          /* ignore */
        }
      }
      syncChipsFromVideo();
    });
    sliderWrap.appendChild(slider);
    panel.appendChild(sliderWrap);
    state.sliderEl = slider;

    var row = document.createElement("div");
    row.className = "yt-speed-panel__presets";
    row.setAttribute("role", "group");

    state.chipEls = [];
    for (var i = 0; i < PRESETS.length; i++) {
      var p = PRESETS[i];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = CHIP_CLASS;
      btn.textContent = formatRate(p) + "×";
      btn._ytSpeedPreset = p;
      btn.setAttribute("aria-label", "Playback speed " + formatRate(p) + " times");
      btn.addEventListener("click", function (ev) {
        var target = ev.currentTarget;
        var rate = target._ytSpeedPreset;
        var vid = getPlayerVideo();
        if (vid) {
          try {
            vid.playbackRate = quantizeRate(rate);
          } catch (e) {
            /* ignore */
          }
        }
        syncChipsFromVideo();
      });
      row.appendChild(btn);
      state.chipEls.push(btn);
    }
    panel.appendChild(row);

    var cur = document.createElement("p");
    cur.className = "yt-speed-panel__current";
    state.currentLabelEl = cur;
    panel.appendChild(cur);

    host.appendChild(panel);
    state.panelEl = panel;
    ensureVideoBinding();
    syncChipsFromVideo();
  }

  function findDescriptionEl() {
    var meta = document.querySelector("ytd-watch-metadata");
    if (!meta) return null;
    var desc = meta.querySelector("#description");
    return desc;
  }

  function isOurLayoutConnected() {
    var el = state.layoutEl;
    return !!(el && el.isConnected && document.body.contains(el));
  }

  function teardownLayout() {
    disconnectLayoutInsetObserver();
    window.removeEventListener("resize", onResize);
    state.resizeBound = false;
    unbindVideo();

    var wrap = state.layoutEl;
    if (wrap) {
      var desc = wrap.querySelector("#description");
      var parent = wrap.parentElement;
      if (desc && parent) {
        parent.insertBefore(desc, wrap);
        wrap.remove();
      } else if (desc) {
        var meta = document.querySelector("ytd-watch-metadata");
        if (meta) meta.appendChild(desc);
        if (wrap.parentElement) wrap.remove();
      } else if (wrap.parentElement) {
        wrap.remove();
      }
    }
    state.layoutEl = null;
    state.panelEl = null;
    state.chipEls = [];
    state.sliderEl = null;
    state.currentLabelEl = null;
  }

  function mount() {
    if (isOurLayoutConnected()) {
      applyLayoutClass(state.layoutEl);
      ensureLayoutInsetObserver();
      ensureVideoBinding();
      syncChipsFromVideo();
      return;
    }

    teardownLayout();

    var desc = findDescriptionEl();
    if (!desc || !desc.parentElement) {
      scheduleRetry();
      return;
    }

    if (desc.closest("." + LAYOUT_CLASS)) {
      state.layoutEl = desc.closest("." + LAYOUT_CLASS);
      state.panelEl = state.layoutEl.querySelector("." + PANEL_CLASS);
      state.chipEls = Array.prototype.slice.call(
        state.layoutEl.querySelectorAll("." + CHIP_CLASS)
      );
      state.sliderEl = state.layoutEl.querySelector("." + SLIDER_CLASS);
      state.currentLabelEl = state.layoutEl.querySelector(".yt-speed-panel__current");
      applyLayoutClass(state.layoutEl);
      ensureLayoutInsetObserver();
      ensureVideoBinding();
      syncChipsFromVideo();
      return;
    }

    var parent = desc.parentElement;
    var wrap = document.createElement("div");
    wrap.className = LAYOUT_CLASS;
    wrap.dataset.ytSpeedMounted = "1";

    var panelHost = document.createElement("div");
    panelHost.className = PANEL_HOST_CLASS;

    parent.insertBefore(wrap, desc);
    wrap.appendChild(desc);
    wrap.appendChild(panelHost);

    state.layoutEl = wrap;
    buildPanel(panelHost);
    applyLayoutClass(wrap);

    if (!state.resizeBound) {
      window.addEventListener("resize", onResize);
      state.resizeBound = true;
    }
    if (!state.mqBound && mq) {
      state.mqBound = true;
      if (typeof mq.addEventListener === "function") mq.addEventListener("change", onResize);
      else if (typeof mq.addListener === "function") mq.addListener(onResize);
    }

    clearRetry();
    retryCount = 0;
    ensureLayoutInsetObserver();
    ensureVideoBinding();
  }

  function scheduleRetry() {
    if (state.retryTimer) return;
    if (retryCount >= MAX_MOUNT_RETRIES) return;
    retryCount++;
    state.retryTimer = window.setTimeout(function () {
      state.retryTimer = null;
      mount();
    }, 500);
  }

  function clearRetry() {
    if (state.retryTimer) {
      clearTimeout(state.retryTimer);
      state.retryTimer = null;
    }
  }

  function onNavigate() {
    debounce(function () {
      teardownLayout();
      mount();
      ensurePrimaryObserver();
      ensurePlayerObserver();
    });
  }

  function ensurePrimaryObserver() {
    var primary = document.querySelector("#primary");
    if (!primary) return;
    if (state.primaryObserver) state.primaryObserver.disconnect();
    state.primaryObserver = new MutationObserver(function () {
      if (!isOurLayoutConnected()) debounce(mount);
    });
    state.primaryObserver.observe(primary, { childList: true, subtree: true });
  }

  function ensurePlayerObserver() {
    if (state.playerObserver) state.playerObserver.disconnect();
    var root =
      document.querySelector("#movie_player") ||
      document.querySelector("ytd-player") ||
      document.querySelector("#player-container");
    if (!root) return;
    state.playerObserver = new MutationObserver(function () {
      debounce(function () {
        ensureVideoBinding();
        syncChipsFromVideo();
        if (!isOurLayoutConnected()) mount();
        else ensureLayoutInsetObserver();
      });
    });
    state.playerObserver.observe(root, { childList: true, subtree: true });
  }

  document.addEventListener("yt-navigate-finish", onNavigate);
  document.addEventListener("yt-page-data-updated", onNavigate);

  mount();
  ensurePrimaryObserver();
  ensurePlayerObserver();
})();
