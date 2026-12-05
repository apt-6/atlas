/*
 * Unit tests for ATLAS core logic. Run: node tests/core.test.js
 */
"use strict";

var assert = require("assert");
var core = require("../docs/assets/core.js");

var passed = 0;
var failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("ok   " + name);
  } catch (error) {
    failures.push({ name: name, error: error });
    console.log("FAIL " + name);
  }
}

function sample() {
  return core.parseData({
    generated: "2026-12-06T00:00:00Z",
    categories: [
      { slug: "osint-reconnaissance", label: "OSINT & Reconnaissance", count: 2 },
      { slug: "privacy-anonymity", label: "Privacy & Anonymity", count: 1 }
    ],
    types: [
      { name: "tool", count: 2 },
      { name: "web-platform", count: 1 }
    ],
    rows: [
      ["a", "TorMod", "https://github.com/0x1bd/TorMod", "osint-reconnaissance", "tool", "Route traffic through Tor", "2026-11-23"],
      ["b", "Maltego", "https://www.maltego.com/", "osint-reconnaissance", "web-platform", "Link analysis platform", "2026-11-23"],
      ["c", "OnionShare", "http://onionshare.org/", "privacy-anonymity", "tool", "Share files over Tor", "2026-11-20"]
    ]
  });
}

// ------------------------------------------------------------------- URLs
test("normalises host, path and scheme", function () {
  var result = core.normalizeUrl("HTTPS://Example.COM/Path/");
  assert.strictEqual(result.url, "https://example.com/Path");
  assert.strictEqual(result.key, "example.com/Path");
});

test("adds a scheme to a bare host", function () {
  assert.strictEqual(core.normalizeUrl("example.com/a").url, "https://example.com/a");
});

test("removes tracking parameters", function () {
  var result = core.normalizeUrl("https://example.com/a?utm_source=x&fbclid=y&q=1");
  assert.strictEqual(result.url, "https://example.com/a?q=1");
});

test("sorts remaining query parameters", function () {
  assert.strictEqual(
    core.normalizeUrl("https://example.com/?b=2&a=1").url,
    "https://example.com/?a=1&b=2"
  );
});

test("keeps non-default ports", function () {
  assert.strictEqual(
    core.normalizeUrl("https://example.com:8443/x").url,
    "https://example.com:8443/x"
  );
});

test("dedupe key ignores http versus https", function () {
  var a = core.normalizeUrl("http://example.com/a");
  var b = core.normalizeUrl("https://example.com/a");
  assert.strictEqual(a.key, b.key);
});

test("rejects javascript and data URLs", function () {
  assert.throws(function () {
    core.normalizeUrl("javascript:alert(1)");
  });
  assert.throws(function () {
    core.normalizeUrl("data:text/html,hello");
  });
});

test("rejects local and private hosts", function () {
  ["localhost", "127.0.0.1", "10.0.0.5", "192.168.1.1", "172.20.0.1", "server"].forEach(
    function (host) {
      assert.throws(function () {
        core.normalizeUrl("https://" + host + "/x");
      }, host);
    }
  );
});

test("rejects credentials in the URL", function () {
  assert.throws(function () {
    core.normalizeUrl("https://user:pass@example.com/");
  });
});

test("allows .onion hosts", function () {
  var result = core.normalizeUrl("http://expyuzz4wqqyqhjn.onion/");
  assert.strictEqual(result.onion, true);
  assert.strictEqual(result.url, "http://expyuzz4wqqyqhjn.onion/");
});

// ------------------------------------------------------------------- data
test("parses compact rows into entries", function () {
  var data = sample();
  assert.strictEqual(data.entries.length, 3);
  assert.strictEqual(data.entries[0].catLabel, "OSINT & Reconnaissance");
  assert.strictEqual(data.entries[1].host, "maltego.com");
  assert.strictEqual(data.entries[2].onion, false);
});

test("indexes entries by normalised URL", function () {
  var data = sample();
  var index = core.buildIndex(data.entries);
  assert.ok(index["github.com/0x1bd/TorMod"]);
  assert.strictEqual(index["github.com/0x1bd/TorMod"].title, "TorMod");
});

// ----------------------------------------------------------------- search
test("finds entries by title", function () {
  var data = sample();
  var found = core.queryEntries(data.entries, { q: "tormod" });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].title, "TorMod");
});

test("every token must match", function () {
  var data = sample();
  assert.strictEqual(core.queryEntries(data.entries, { q: "tor maltego" }).length, 0);
});

test("matches description text", function () {
  var data = sample();
  var found = core.queryEntries(data.entries, { q: "files" });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].title, "OnionShare");
});

test("matches the host", function () {
  var data = sample();
  var found = core.queryEntries(data.entries, { q: "maltego.com" });
  assert.strictEqual(found.length, 1);
});

test("filters by category", function () {
  var data = sample();
  var found = core.queryEntries(data.entries, { category: "privacy-anonymity" });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].title, "OnionShare");
});

test("filters by type", function () {
  var data = sample();
  assert.strictEqual(core.queryEntries(data.entries, { type: "web-platform" }).length, 1);
});

test("filters to onion services", function () {
  var data = sample();
  data.entries.push({
    id: "d", title: "Hidden", url: "http://abc.onion/", cat: "privacy-anonymity",
    catLabel: "Privacy & Anonymity", type: "tool", desc: "", date: "", host: "abc.onion",
    onion: true, haystack: "hidden abc.onion"
  });
  var found = core.queryEntries(data.entries, { onionOnly: true });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].title, "Hidden");
});

test("sorts alphabetically on request", function () {
  var data = sample();
  var found = core.queryEntries(data.entries, { sort: "az" });
  assert.deepStrictEqual(
    found.map(function (entry) {
      return entry.title;
    }),
    ["Maltego", "OnionShare", "TorMod"]
  );
});

test("sorts newest first on request", function () {
  var data = sample();
  var found = core.queryEntries(data.entries, { sort: "newest" });
  assert.strictEqual(found[0].date, "2026-11-23");
  assert.strictEqual(found[1].date, "2026-11-23");
  assert.strictEqual(found[found.length - 1].title, "OnionShare");
});

// -------------------------------------------------------------- validation
function context() {
  var data = sample();
  return {
    categories: data.categories,
    types: data.types,
    index: core.buildIndex(data.entries)
  };
}

function validInput(overrides) {
  var input = {
    url: "https://example.org/new-tool",
    title: "New Tool",
    category: "osint-reconnaissance",
    type: "tool",
    description: "Does a useful thing."
  };
  Object.keys(overrides || {}).forEach(function (key) {
    input[key] = overrides[key];
  });
  return input;
}

test("accepts a valid submission", function () {
  var result = core.validateSubmission(validInput(), context());
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.errors, {});
  assert.strictEqual(result.value.url, "https://example.org/new-tool");
});

test("rejects a missing title", function () {
  var result = core.validateSubmission(validInput({ title: "" }), context());
  assert.strictEqual(result.ok, false);
  assert.ok(result.errors.title);
});

test("rejects an invalid URL", function () {
  var result = core.validateSubmission(validInput({ url: "not a url" }), context());
  assert.strictEqual(result.ok, false);
  assert.ok(result.errors.url);
});

test("rejects a URL that already exists", function () {
  var result = core.validateSubmission(
    validInput({ url: "https://github.com/0x1bd/TorMod/?utm_source=x" }),
    context()
  );
  assert.strictEqual(result.ok, false);
  assert.ok(result.errors.url.indexOf("Already listed") === 0, result.errors.url);
});

test("rejects an unknown category", function () {
  var result = core.validateSubmission(validInput({ category: "nope" }), context());
  assert.strictEqual(result.ok, false);
  assert.ok(result.errors.category);
});

test("falls back to the tool type when unknown", function () {
  var result = core.validateSubmission(validInput({ type: "unknown" }), context());
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.value.type, "tool");
});

test("rejects an over-long description", function () {
  var result = core.validateSubmission(
    validInput({ description: new Array(320).join("x") }),
    context()
  );
  assert.strictEqual(result.ok, false);
  assert.ok(result.errors.description);
});

test("builds an issue body with all fields", function () {
  var result = core.validateSubmission(validInput(), context());
  var body = core.issueBody(result.value);
  assert.ok(body.indexOf("### URL") === 0);
  assert.ok(body.indexOf("https://example.org/new-tool") !== -1);
  assert.ok(body.indexOf("### Category") !== -1);
});

test("builds an encoded issue URL with the submission label", function () {
  var result = core.validateSubmission(validInput(), context());
  var url = decodeURIComponent(core.issueUrl(result.value));
  assert.ok(url.indexOf("https://github.com/apt-6/atlas/issues/new?") === 0);
  assert.ok(url.indexOf("labels=submission") !== -1);
  assert.ok(url.indexOf("New Tool") !== -1);
});

test("formats large numbers with separators", function () {
  assert.strictEqual(core.formatNumber(6765), "6,765");
  assert.strictEqual(core.formatNumber(999), "999");
});

// ------------------------------------------------------------------- result
if (failures.length) {
  console.error("\n" + failures.length + " test(s) failed:");
  failures.forEach(function (failure) {
    console.error("  " + failure.name + ": " + failure.error.message);
  });
  process.exit(1);
}
console.log("\n" + passed + " tests passed");
