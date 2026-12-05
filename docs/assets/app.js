/*
 * app.js — DOM layer for ATLAS. All logic lives in core.js and is unit tested.
 */
(function () {
  "use strict";

  var core = window.AtlasCore;
  var DATA_URL = "data/links.json";
  var PAGE = 40;
  var SORTS = ["relevance", "curated", "az", "newest", "host"];

  var els = {};
  var state = {
    data: null,
    entries: [],
    categories: [],
    types: [],
    index: Object.create(null),
    filtered: [],
    shown: 0,
    tokens: [],
    filters: { q: "", category: "", type: "", sort: "curated", onion: false }
  };

  function $(id) {
    return document.getElementById(id);
  }

  function cacheElements() {
    [
      "q", "q-clear", "search-form", "search-note", "hero-updated",
      "stat-entries", "stat-categories", "stat-types",
      "cat-list", "cat-reset", "type-filter", "sort", "onion-only", "onion-field",
      "result", "active-filters", "entries", "empty", "empty-reset",
      "loading", "load-wrap", "load-more", "load-note", "sentinel",
      "build-meta", "source-link", "toast",
      "submit", "submit-open", "submit-open-2", "submit-form",
      "f-url", "f-title", "f-category", "f-type", "f-desc",
      "e-url", "e-title", "e-category", "e-desc", "dup-note",
      "submit-go", "submit-cancel", "submit-done", "submit-link", "submit-back"
    ].forEach(function (id) {
      els[id] = $(id);
    });
  }

  function formatDate(value, options) {
    if (!value) return "";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-US", options || { year: "numeric", month: "short", day: "numeric" });
  }

  // --------------------------------------------------------------- data load
  function load() {
    els.loading.hidden = false;
    els.result.textContent = "Loading the index\u2026";

    fetch(DATA_URL, { cache: "no-cache" })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (payload) {
        var data = core.parseData(payload);
        state.data = data;
        state.entries = data.entries;
        state.categories = data.categories;
        state.types = data.types;
        state.index = core.buildIndex(data.entries);

        hydrateStats(payload);
        buildCategoryList();
        buildTypeOptions();
        populateSubmitForm();
        readParams();
        if (!state.entries.some(function (entry) { return entry.onion; })) {
          state.filters.onion = false;
          els["onion-only"].checked = false;
          els["onion-field"].hidden = true;
        }
        els.loading.hidden = true;
        apply();

        if (window.location.hash === "#submit") openSubmit();
      })
      .catch(function (error) {
        if (window.console && console.error) console.error(error);
        els.loading.hidden = true;
        els.result.textContent = "The index could not be loaded.";
        els.empty.hidden = false;
        els.empty.querySelector(".empty-title").textContent = "The index could not be loaded.";
        els.empty.querySelector("p:last-child").textContent =
          "Check your connection and reload the page.";
      });
  }

  function hydrateStats(payload) {
    var count = payload.rows ? payload.rows.length : 0;
    els["stat-entries"].textContent = core.formatNumber(count);
    els["stat-categories"].textContent = core.formatNumber(payload.categories ? payload.categories.length : 0);
    els["stat-types"].textContent = core.formatNumber(payload.types ? payload.types.length : 0);

    var month = formatDate(payload.generated, { month: "short", year: "numeric" });
    if (month) els["hero-updated"].textContent = "updated " + month;

    els.q.placeholder = "Search " + core.formatNumber(count) + " entries \u2014 try \u201cransomware\u201d, \u201ctor\u201d, \u201cmaltego\u201d";
    els.loading.querySelector("p").textContent = "Loading " + core.formatNumber(count) + " entries\u2026";

    var build = "Build " + (formatDate(payload.generated) || "unknown") + " \u00b7 " + core.formatNumber(count) + " entries";
    var commit = payload.upstream && payload.upstream.commit;
    if (commit) build += " \u00b7 " + commit.slice(0, 7);
    els["build-meta"].textContent = build;

    if (payload.upstream && payload.upstream.repo) {
      els["source-link"].href = payload.upstream.repo;
    }
  }

  // ------------------------------------------------------------------ filters
  function buildCategoryList() {
    var fragment = document.createDocumentFragment();
    var total = state.entries.length;

    var all = document.createElement("li");
    all.appendChild(categoryButton("", "All categories", total));
    fragment.appendChild(all);

    state.categories.forEach(function (category) {
      var item = document.createElement("li");
      item.appendChild(categoryButton(category.slug, category.label, category.count));
      fragment.appendChild(item);
    });

    els["cat-list"].replaceChildren(fragment);
  }

  function categoryButton(slug, label, count) {
    var button = document.createElement("button");
    button.type = "button";
    button.dataset.cat = slug;
    button.setAttribute("aria-pressed", "false");

    var name = document.createElement("span");
    name.textContent = label;
    var value = document.createElement("span");
    value.className = "count";
    value.textContent = core.formatNumber(count);

    button.append(name, value);
    return button;
  }

  function buildTypeOptions() {
    var fragment = document.createDocumentFragment();
    var all = document.createElement("option");
    all.value = "";
    all.textContent = "All types";
    fragment.appendChild(all);

    state.types.forEach(function (type) {
      var option = document.createElement("option");
      option.value = type.name;
      option.textContent = type.name + " (" + core.formatNumber(type.count) + ")";
      fragment.appendChild(option);
    });

    els["type-filter"].replaceChildren(fragment);
  }

  // ------------------------------------------------------------------ params
  function readParams() {
    var params = new URLSearchParams(window.location.search);
    var filters = state.filters;
    var category = params.get("cat") || "";
    var type = params.get("type") || "";
    var sort = params.get("sort") || "curated";

    filters.q = params.get("q") || "";
    filters.category = state.categories.some(function (item) {
      return item.slug === category;
    }) ? category : "";
    filters.type = state.types.some(function (item) {
      return item.name === type;
    }) ? type : "";
    filters.sort = SORTS.indexOf(sort) !== -1 ? sort : "curated";
    filters.onion = params.get("onion") === "1";

    els.q.value = filters.q;
    els["q-clear"].hidden = !filters.q;
    els["type-filter"].value = filters.type;
    els.sort.value = filters.sort;
    els["onion-only"].checked = filters.onion;
  }

  function syncParams() {
    var filters = state.filters;
    var params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.category) params.set("cat", filters.category);
    if (filters.type) params.set("type", filters.type);
    if (filters.sort !== "curated") params.set("sort", filters.sort);
    if (filters.onion) params.set("onion", "1");

    var query = params.toString();
    window.history.replaceState(null, "", query ? "?" + query : window.location.pathname);
  }

  // ------------------------------------------------------------------ render
  function apply() {
    state.tokens = core.tokenize(state.filters.q);
    state.filtered = core.queryEntries(state.entries, {
      q: state.filters.q,
      category: state.filters.category,
      type: state.filters.type,
      onionOnly: state.filters.onion,
      sort: state.filters.sort
    });
    state.shown = Math.min(PAGE, state.filtered.length);
    renderEntries(true);
    updateResult();
    updateCategoryState();
    updateActiveFilters();
    syncParams();
  }

  function renderEntries(reset) {
    if (reset) {
      els.entries.replaceChildren();
      state.shown = Math.min(PAGE, state.filtered.length);
    }
    var start = els.entries.childElementCount;
    if (start >= state.shown) return;

    var fragment = document.createDocumentFragment();
    for (var index = start; index < state.shown; index += 1) {
      fragment.appendChild(entryNode(state.filtered[index], index));
    }
    els.entries.appendChild(fragment);
  }

  function pad(number) {
    return String(number).padStart(3, "0");
  }

  function entryNode(entry, index) {
    var item = document.createElement("li");
    item.className = "entry";

    var number = document.createElement("span");
    number.className = "num";
    number.textContent = pad(index + 1);
    number.setAttribute("aria-hidden", "true");

    var body = document.createElement("div");
    body.className = "entry-body";

    var top = document.createElement("div");
    top.className = "entry-top";

    var link = document.createElement("a");
    link.className = "entry-title";
    link.href = entry.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer nofollow";
    appendHighlighted(link, entry.title, state.tokens, true);
    top.appendChild(link);

    if (entry.host) {
      var host = document.createElement("span");
      host.className = "host";
      host.textContent = entry.host;
      top.appendChild(host);
    }
    if (entry.onion) {
      var onion = document.createElement("span");
      onion.className = "onion-badge";
      onion.textContent = "onion";
      top.appendChild(onion);
    }

    var description = document.createElement("p");
    description.className = "desc";
    appendHighlighted(description, entry.desc || "No description provided.", state.tokens, false);

    var meta = document.createElement("div");
    meta.className = "meta";

    var category = document.createElement("button");
    category.type = "button";
    category.className = "tag cat";
    category.dataset.cat = entry.cat;
    category.textContent = entry.catLabel;
    category.title = "Filter by category";

    var type = document.createElement("button");
    type.type = "button";
    type.className = "tag";
    type.dataset.type = entry.type;
    type.textContent = entry.type;
    type.title = "Filter by type";

    meta.append(category, type);

    if (entry.date) {
      var reviewed = document.createElement("time");
      reviewed.dateTime = entry.date;
      reviewed.textContent = "reviewed " + entry.date;
      meta.appendChild(reviewed);
    }

    body.append(top, description, meta);

    var actions = document.createElement("div");
    actions.className = "entry-actions";

    var copy = document.createElement("button");
    copy.type = "button";
    copy.className = "copy-btn";
    copy.dataset.copy = entry.url;
    copy.textContent = "Copy";
    copy.setAttribute("aria-label", "Copy link to " + entry.title);
    actions.appendChild(copy);

    var visit = document.createElement("a");
    visit.className = "visit";
    visit.href = entry.url;
    visit.target = "_blank";
    visit.rel = "noopener noreferrer nofollow";
    visit.textContent = "open \u2197";
    visit.setAttribute("aria-label", "Open " + entry.title + " in a new tab");
    actions.appendChild(visit);

    item.append(number, body, actions);
    return item;
  }

  function appendHighlighted(element, text, tokens, strong) {
    if (!tokens || !tokens.length) {
      element.textContent = text;
      return;
    }

    var lower = text.toLowerCase();
    var ranges = [];
    tokens.forEach(function (token) {
      var from = lower.indexOf(token);
      while (from !== -1) {
        ranges.push([from, from + token.length]);
        from = lower.indexOf(token, from + token.length);
      }
    });
    if (!ranges.length) {
      element.textContent = text;
      return;
    }

    ranges.sort(function (left, right) {
      return left[0] - right[0] || right[1] - left[1];
    });
    var merged = [];
    ranges.forEach(function (range) {
      var last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range.slice());
    });

    var cursor = 0;
    merged.forEach(function (range) {
      if (range[0] > cursor) {
        element.appendChild(document.createTextNode(text.slice(cursor, range[0])));
      }
      var mark = document.createElement(strong ? "strong" : "mark");
      mark.textContent = text.slice(range[0], range[1]);
      if (strong) mark.style.fontWeight = "700";
      element.appendChild(mark);
      cursor = range[1];
    });
    if (cursor < text.length) {
      element.appendChild(document.createTextNode(text.slice(cursor)));
    }
  }

  function updateResult() {
    var total = state.entries.length;
    var count = state.filtered.length;
    var shown = els.entries.childElementCount;

    if (!count) {
      els.result.textContent = "0 entries \u00b7 no matches";
    } else {
      var text = core.formatNumber(count) + (count === 1 ? " entry" : " entries");
      if (count !== total) text += " of " + core.formatNumber(total);
      text += " \u00b7 showing " + core.formatNumber(shown);
      els.result.textContent = text;
    }

    els.empty.hidden = count !== 0;
    els["load-wrap"].hidden = count === 0 || shown >= count;
    els["load-note"].textContent = count
      ? core.formatNumber(shown) + " of " + core.formatNumber(count)
      : "";
  }

  function updateCategoryState() {
    Array.prototype.forEach.call(els["cat-list"].querySelectorAll("button"), function (button) {
      var active = button.dataset.cat === state.filters.category;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function updateActiveFilters() {
    var filters = state.filters;
    var chips = [];

    function addChip(label, value, clear) {
      var chip = document.createElement("span");
      chip.className = "chip";
      var text = document.createElement("span");
      text.innerHTML = "";
      var bold = document.createElement("b");
      bold.textContent = label + ":";
      text.append(bold, document.createTextNode(" " + value));
      var button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-label", "Remove " + label + " filter");
      button.textContent = "\u00d7";
      button.addEventListener("click", clear);
      chip.append(text, button);
      chips.push(chip);
    }

    if (filters.q) {
      addChip("search", filters.q, function () {
        filters.q = "";
        els.q.value = "";
        els["q-clear"].hidden = true;
        apply();
      });
    }
    if (filters.category) {
      var category = state.categories.filter(function (item) {
        return item.slug === filters.category;
      })[0];
      addChip("category", category ? category.label : filters.category, function () {
        filters.category = "";
        apply();
      });
    }
    if (filters.type) {
      addChip("type", filters.type, function () {
        filters.type = "";
        els["type-filter"].value = "";
        apply();
      });
    }
    if (filters.onion) {
      addChip("onion", "only", function () {
        filters.onion = false;
        els["onion-only"].checked = false;
        apply();
      });
    }

    els["active-filters"].replaceChildren.apply(els["active-filters"], chips);
    els["active-filters"].hidden = chips.length === 0;
  }

  // ------------------------------------------------------------------ events
  function bindEvents() {
    var searchTimer = null;
    els.q.addEventListener("input", function () {
      var value = els.q.value;
      els["q-clear"].hidden = !value;
      clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () {
        state.filters.q = value;
        apply();
      }, 110);
    });

    els["search-form"].addEventListener("submit", function (event) {
      event.preventDefault();
      clearTimeout(searchTimer);
      state.filters.q = els.q.value;
      apply();
    });

    els["q-clear"].addEventListener("click", function () {
      els.q.value = "";
      els["q-clear"].hidden = true;
      state.filters.q = "";
      apply();
      els.q.focus();
    });

    els["cat-list"].addEventListener("click", function (event) {
      var button = event.target.closest("button[data-cat]");
      if (!button) return;
      var value = button.dataset.cat;
      state.filters.category = state.filters.category === value ? "" : value;
      apply();
    });

    els["cat-reset"].addEventListener("click", function () {
      state.filters.category = "";
      apply();
    });

    els["type-filter"].addEventListener("change", function () {
      state.filters.type = els["type-filter"].value;
      apply();
    });

    els.sort.addEventListener("change", function () {
      state.filters.sort = els.sort.value;
      apply();
    });

    els["onion-only"].addEventListener("change", function () {
      state.filters.onion = els["onion-only"].checked;
      apply();
    });

    els["empty-reset"].addEventListener("click", function () {
      state.filters.q = "";
      state.filters.category = "";
      state.filters.type = "";
      state.filters.onion = false;
      state.filters.sort = "curated";
      els.q.value = "";
      els["q-clear"].hidden = true;
      els["type-filter"].value = "";
      els.sort.value = "curated";
      els["onion-only"].checked = false;
      apply();
    });

    els["load-more"].addEventListener("click", function () {
      state.shown = Math.min(state.shown + PAGE, state.filtered.length);
      renderEntries(false);
      updateResult();
    });

    els.entries.addEventListener("click", function (event) {
      var copy = event.target.closest("button[data-copy]");
      if (copy) {
        copyText(copy.dataset.copy);
        return;
      }
      var category = event.target.closest("button[data-cat]");
      if (category) {
        state.filters.category = category.dataset.cat;
        apply();
        scrollToDirectory();
        return;
      }
      var type = event.target.closest("button[data-type]");
      if (type) {
        state.filters.type = type.dataset.type;
        els["type-filter"].value = type.dataset.type;
        apply();
        scrollToDirectory();
      }
    });

    document.addEventListener("keydown", function (event) {
      var target = event.target;
      var editing = target && (
        target.tagName === "INPUT" || target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" || target.isContentEditable
      );

      if (event.key === "/" && !editing) {
        event.preventDefault();
        els.q.focus();
      } else if (event.key === "Escape" && target === els.q && els.q.value) {
        els.q.value = "";
        els["q-clear"].hidden = true;
        state.filters.q = "";
        apply();
      }
    });

    window.addEventListener("popstate", function () {
      readParams();
      apply();
    });

    var observer = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) {
        state.shown = Math.min(state.shown + PAGE, state.filtered.length);
        renderEntries(false);
        updateResult();
      }
    }, { rootMargin: "600px 0px" });
    observer.observe(els.sentinel);

    bindSubmit();
  }

  function scrollToDirectory() {
    var directory = document.getElementById("directory");
    if (directory) directory.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // --------------------------------------------------------------- clipboard
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () {
        toast("Link copied");
      }, function () {
        fallbackCopy(text);
      });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      toast("Link copied");
    } catch (error) {
      toast("Copy failed");
    }
    area.remove();
  }

  var toastTimer = null;
  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      els.toast.classList.remove("is-visible");
    }, 1700);
  }

  // ------------------------------------------------------------------ submit
  function populateSubmitForm() {
    var categories = document.createDocumentFragment();
    var placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choose a category";
    categories.appendChild(placeholder);
    state.categories.forEach(function (category) {
      var option = document.createElement("option");
      option.value = category.slug;
      option.textContent = category.label;
      categories.appendChild(option);
    });
    els["f-category"].replaceChildren(categories);

    var types = document.createDocumentFragment();
    state.types.forEach(function (type) {
      var option = document.createElement("option");
      option.value = type.name;
      option.textContent = type.name;
      types.appendChild(option);
    });
    els["f-type"].replaceChildren(types);
    els["f-type"].value = "tool";
  }

  function openSubmit() {
    if (!state.data) {
      toast("Still loading the index\u2026");
      return;
    }
    resetSubmit();
    els.submit.showModal();
    els["f-url"].focus();
  }

  function resetSubmit() {
    els["submit-form"].reset();
    els["f-type"].value = "tool";
    els["dup-note"].textContent = "";
    els["dup-note"].className = "form-note";
    clearErrors();
    els["submit-form"].hidden = false;
    els["submit-done"].hidden = true;
    els["submit-link"].href = "#";
  }

  function clearErrors() {
    var fields = { url: "url", title: "title", category: "category", description: "desc" };
    Object.keys(fields).forEach(function (key) {
      els["e-" + fields[key]].textContent = "";
      var field = els["f-" + fields[key]].closest(".form-field");
      if (field) field.classList.remove("is-invalid");
    });
  }

  function showErrors(errors) {
    var fields = { url: "url", title: "title", category: "category", description: "desc" };
    Object.keys(errors).forEach(function (key) {
      var message = els["e-" + (fields[key] || key)];
      var input = els["f-" + (fields[key] || key)];
      if (!message || !input) return;
      message.textContent = errors[key];
      var field = input.closest(".form-field");
      if (field) field.classList.add("is-invalid");
    });
  }

  function bindSubmit() {
    els["submit-open"].addEventListener("click", openSubmit);
    els["submit-open-2"].addEventListener("click", openSubmit);
    els["submit-cancel"].addEventListener("click", function () {
      els.submit.close();
    });
    els["submit-back"].addEventListener("click", function () {
      els["submit-done"].hidden = true;
      els["submit-form"].hidden = false;
      els["f-url"].focus();
    });
    els.submit.addEventListener("click", function (event) {
      if (event.target === els.submit) els.submit.close();
    });

    els["f-url"].addEventListener("input", function () {
      var note = els["dup-note"];
      var value = els["f-url"].value.trim();
      note.className = "form-note";
      note.textContent = "";
      if (!value) return;
      try {
        var normalized = core.normalizeUrl(value);
        var existing = state.index[normalized.key];
        if (existing) {
          note.classList.add("is-error");
          note.textContent = "Already listed as \u201c" + existing.title + "\u201d.";
        } else {
          note.textContent = "Will be listed as " + normalized.url;
        }
      } catch (error) {
        note.classList.add("is-muted");
        note.textContent = error.message;
      }
    });

    els["submit-form"].addEventListener("submit", function (event) {
      event.preventDefault();
      clearErrors();
      els["dup-note"].textContent = "";
      els["dup-note"].className = "form-note";

      var result = core.validateSubmission({
        url: els["f-url"].value,
        title: els["f-title"].value,
        category: els["f-category"].value,
        type: els["f-type"].value,
        description: els["f-desc"].value
      }, {
        categories: state.categories,
        types: state.types,
        index: state.index
      });

      if (!result.ok) {
        showErrors(result.errors);
        var first = els["submit-form"].querySelector(".form-field.is-invalid input, .form-field.is-invalid select, .form-field.is-invalid textarea");
        if (first) first.focus();
        return;
      }

      var url = core.issueUrl(result.value);
      els["submit-link"].href = url;
      var opened = window.open(url, "_blank", "noopener");
      els["submit-form"].hidden = true;
      els["submit-done"].hidden = false;
      toast(opened ? "Opening GitHub\u2026" : "Use the button below to continue");
    });
  }

  // -------------------------------------------------------------------- boot
  function init() {
    cacheElements();
    bindEvents();
    load();
  }

  init();
})();
