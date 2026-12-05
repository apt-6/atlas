/*
 * core.js — pure logic for the ATLAS directory.
 *
 * No DOM, no network. Unit tested in Node (tests/core.test.js). This module
 * owns URL normalisation, duplicate detection, search, filtering and
 * submission validation so the UI stays a thin rendering layer.
 */
(function (root) {
  "use strict";

  var TRACKING = {
    utm_source: 1, utm_medium: 1, utm_campaign: 1, utm_term: 1, utm_content: 1,
    utm_id: 1, fbclid: 1, gclid: 1, dclid: 1, msclkid: 1, mc_cid: 1, mc_eid: 1,
    ref: 1, ref_src: 1, igshid: 1, yclid: 1, srsltid: 1
  };

  var CATEGORY_ORDER = [
    "cryptocurrency-financial-intelligence",
    "dark-web-monitoring-leak-intelligence",
    "identity-breach-intelligence",
    "onion-search-discovery",
    "osint-reconnaissance",
    "phishing-fraud-intelligence",
    "privacy-anonymity",
    "ransomware-threat-actor-tracking",
    "resource-lists-directories",
    "threat-intelligence-platforms"
  ];

  var ISSUE_BASE = "https://github.com/apt-6/atlas/issues/new";

  // ------------------------------------------------------------------- URLs
  function isPrivateHost(host) {
    if (!host) return true;
    if (host === "localhost" || /\.(localhost|local|internal|home\.arpa)$/.test(host)) return true;
    if (host === "0.0.0.0" || host === "::1" || host === "[::1]") return true;
    var v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (v4) {
      var a = Number(v4[1]);
      var b = Number(v4[2]);
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 169 && b === 254) return true;
    }
    if (host.indexOf(".") === -1) return true;
    return false;
  }

  function quote(value) {
    return encodeURIComponent(value).replace(/%20/g, "+");
  }

  function normalizeUrl(raw) {
    var value = String(raw == null ? "" : raw).trim();
    if (!value) throw new Error("Enter a URL.");
    if (/\s/.test(value)) throw new Error("A URL cannot contain spaces.");
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) value = "https://" + value;

    var url;
    try {
      url = new URL(value);
    } catch (error) {
      throw new Error("That does not look like a valid URL.");
    }

    var scheme = url.protocol.replace(/:$/, "").toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      throw new Error("Only http and https links are allowed.");
    }
    var host = (url.hostname || "").toLowerCase();
    if (!host) throw new Error("The URL needs a host name.");
    if (url.username || url.password) throw new Error("Remove the credentials from the URL.");
    if (isPrivateHost(host)) throw new Error("Local and private addresses are not accepted.");

    var authority = host + (url.port ? ":" + url.port : "");
    var path = url.pathname || "/";
    if (path !== "/") path = path.replace(/\/+$/, "");

    var pairs = [];
    url.searchParams.forEach(function (value, name) {
      if (!TRACKING[name.toLowerCase()]) pairs.push([name, value]);
    });
    pairs.sort(function (left, right) {
      if (left[0] !== right[0]) return left[0] < right[0] ? -1 : 1;
      if (left[1] !== right[1]) return left[1] < right[1] ? -1 : 1;
      return 0;
    });
    var query = pairs
      .map(function (pair) {
        return quote(pair[0]) + "=" + quote(pair[1]);
      })
      .join("&");

    return {
      url: scheme + "://" + authority + path + (query ? "?" + query : ""),
      key: authority + path + (query ? "?" + query : ""),
      host: authority,
      onion: /\.onion$/.test(host)
    };
  }

  // ------------------------------------------------------------------- data
  function parseData(payload) {
    var categories = (payload.categories || []).map(function (category) {
      return {
        slug: category.slug,
        label: category.label,
        count: category.count || 0
      };
    });
    var bySlug = {};
    categories.forEach(function (category) {
      bySlug[category.slug] = category;
    });

    var types = (payload.types || []).map(function (type) {
      return { name: type.name, count: type.count || 0 };
    });

    var entries = (payload.rows || []).map(function (row) {
      var host = "";
      var onion = false;
      var key = "";
      try {
        var parsed = normalizeUrl(row[2]);
        host = parsed.host.replace(/^www\./, "");
        onion = parsed.onion;
        key = parsed.key;
      } catch (error) {
        host = "";
      }
      var category = bySlug[row[3]];
      return {
        id: row[0],
        title: row[1],
        url: row[2],
        key: key,
        cat: row[3],
        catLabel: category ? category.label : row[3],
        type: row[4],
        desc: row[5],
        date: row[6],
        host: host,
        onion: onion,
        haystack: (
          row[1] + " " + row[5] + " " + host + " " +
          (category ? category.label : row[3]) + " " + row[4]
        ).toLowerCase()
      };
    });

    return {
      entries: entries,
      categories: categories,
      types: types,
      generated: payload.generated || "",
      upstream: payload.upstream || {}
    };
  }

  function buildIndex(entries) {
    var index = Object.create(null);
    entries.forEach(function (entry) {
      var key = entry.key;
      if (!key) {
        try {
          key = normalizeUrl(entry.url).key;
        } catch (error) {
          return;
        }
      }
      if (!index[key]) index[key] = entry;
    });
    return index;
  }

  // ----------------------------------------------------------------- search
  function tokenize(query) {
    return String(query || "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8);
  }

  function scoreEntry(entry, tokens) {
    var title = entry.title.toLowerCase();
    var host = entry.host;
    var description = entry.desc.toLowerCase();
    var category = entry.catLabel.toLowerCase();
    var type = entry.type.toLowerCase();
    var score = 0;

    for (var index = 0; index < tokens.length; index += 1) {
      var token = tokens[index];
      var inTitle = title.indexOf(token);
      var inHost = token === "onion" && entry.onion ? 0 : host.indexOf(token);
      var inDescription = description.indexOf(token);
      var inCategory = category.indexOf(token);
      var inType = type.indexOf(token);

      if (
        inTitle === -1 && inHost === -1 && inDescription === -1 &&
        inCategory === -1 && inType === -1
      ) {
        return -1;
      }

      if (inTitle === 0) score += 12;
      else if (inTitle > 0) score += 8;
      if (inHost >= 0) score += 6;
      if (inCategory >= 0) score += 3;
      if (inType >= 0) score += 3;
      if (inDescription >= 0) score += 2;
    }
    return score;
  }

  function compareText(left, right) {
    return left.localeCompare(right, "en", { sensitivity: "base" });
  }

  function queryEntries(entries, options) {
    options = options || {};
    var category = options.category || "";
    var type = options.type || "";
    var onionOnly = Boolean(options.onionOnly);
    var tokens = tokenize(options.q);
    var sort = options.sort || "curated";
    if (tokens.length && sort === "curated") sort = "relevance";

    var matches = [];
    for (var index = 0; index < entries.length; index += 1) {
      var entry = entries[index];
      if (category && entry.cat !== category) continue;
      if (type && entry.type !== type) continue;
      if (onionOnly && !entry.onion) continue;

      var score = 0;
      if (tokens.length) {
        score = scoreEntry(entry, tokens);
        if (score < 0) continue;
      }
      matches.push({ entry: entry, score: score });
    }

    if (sort === "relevance") {
      matches.sort(function (left, right) {
        return right.score - left.score || compareText(left.entry.title, right.entry.title);
      });
    } else if (sort === "az") {
      matches.sort(function (left, right) {
        return compareText(left.entry.title, right.entry.title);
      });
    } else if (sort === "newest") {
      matches.sort(function (left, right) {
        return (
          (right.entry.date || "").localeCompare(left.entry.date || "") ||
          compareText(left.entry.title, right.entry.title)
        );
      });
    } else if (sort === "host") {
      matches.sort(function (left, right) {
        return (
          compareText(left.entry.host, right.entry.host) ||
          compareText(left.entry.title, right.entry.title)
        );
      });
    }

    return matches.map(function (match) {
      return match.entry;
    });
  }

  // ------------------------------------------------------------- submission
  function validateSubmission(input, context) {
    input = input || {};
    context = context || {};
    var categories = context.categories || [];
    var types = context.types || [];
    var index = context.index || {};
    var errors = {};

    var title = String(input.title == null ? "" : input.title).trim().replace(/\s+/g, " ");
    if (title.length < 2) errors.title = "Add a title (at least 2 characters).";
    else if (title.length > 120) errors.title = "Keep the title under 120 characters.";

    var normalized = null;
    try {
      normalized = normalizeUrl(input.url);
    } catch (error) {
      errors.url = error.message;
    }

    if (normalized && index[normalized.key]) {
      errors.url = "Already listed as \u201c" + index[normalized.key].title + "\u201d.";
    }

    var category = String(input.category || "");
    var knownCategory = categories.some(function (item) {
      return item.slug === category;
    });
    if (!knownCategory) errors.category = "Choose a category.";

    var type = String(input.type || "tool");
    var knownType = types.some(function (item) {
      return item.name === type;
    });
    if (!knownType) type = "tool";

    var description = String(input.description == null ? "" : input.description)
      .trim()
      .replace(/\s+/g, " ");
    if (description.length > 300) errors.description = "Keep the description under 300 characters.";

    var ok = Object.keys(errors).length === 0;
    return {
      ok: ok,
      errors: errors,
      value: normalized
        ? {
            title: title,
            url: normalized.url,
            key: normalized.key,
            category: category,
            type: type,
            description: description
          }
        : null
    };
  }

  function issueBody(value) {
    return [
      "### URL",
      value.url,
      "",
      "### Title",
      value.title,
      "",
      "### Category",
      value.category,
      "",
      "### Type",
      value.type,
      "",
      "### Description",
      value.description || "—",
      "",
      "<!-- atlas-submission -->"
    ].join("\n");
  }

  function issueUrl(value) {
    var params = [
      "labels=submission",
      "title=" + encodeURIComponent("[Submit] " + value.title),
      "body=" + encodeURIComponent(issueBody(value))
    ];
    return ISSUE_BASE + "?" + params.join("&");
  }

  function formatNumber(value) {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  var api = {
    TRACKING: TRACKING,
    CATEGORY_ORDER: CATEGORY_ORDER,
    normalizeUrl: normalizeUrl,
    parseData: parseData,
    buildIndex: buildIndex,
    tokenize: tokenize,
    scoreEntry: scoreEntry,
    queryEntries: queryEntries,
    validateSubmission: validateSubmission,
    issueBody: issueBody,
    issueUrl: issueUrl,
    formatNumber: formatNumber,
    isPrivateHost: isPrivateHost
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  root.AtlasCore = api;
})(typeof window !== "undefined" ? window : globalThis);
