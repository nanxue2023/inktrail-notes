import test from "node:test";
import assert from "node:assert/strict";
import {markdown, storageKey, publicUrl} from "../extension/model.js";
import {readFileSync} from "node:fs";

const href = "https://example.test/guides/go?id=3";

test("tracking and anchors do not split notes, article IDs and hash routes do", async () => {
  const key = await storageKey(href);
  assert.match(key, /^page:[a-f0-9]{64}$/);
  assert.equal(key, await storageKey(href + "&utm_medium=email#section2"));
  assert.equal(key, await storageKey(href + "&fbclid=42"));
  assert.notEqual(key, await storageKey(href + "2"));
  assert.notEqual(key, await storageKey(href + "#/article/4"));
});

test("the optional source omits authentication, query and fragment", () => {
  const url = "https://demo:example@example.test/guides/go?secret=value#test";
  assert.equal(publicUrl(url), "https://example.test/guides/go");
  const doc = {title:"Go", href:url, notes:[], article:"Test"};
  assert.doesNotMatch(markdown(doc), /example/);
  assert.match(markdown({...doc,source:true}), /<https:\/\/example.test\/guides\/go>/);
});

test("export quotes excerpts and separates untrusted Markdown from the prompt", () => {
  const doc = {title:"Title\n# heading", href, notes:[
    {quote:"line 1\nline 2", body:"![image](https://example.test)"},
    {quote:"x_y = '```'", isCode:true}
  ]};
  const result = markdown(doc);
  assert.ok(result.includes("> line 1\n> line 2"));
  assert.ok(result.includes("> ````\n> x_y = '```'\n> ````"));
  assert.doesNotMatch(result, /!\[image\]|^# heading|讨论请求/m);
  assert.match(markdown({...doc,prompt:true}), /讨论请求/);
});

test("the distribution has no permanent host access, remote code or network API", () => {
  const read = path => readFileSync(new URL("../extension/" + path, import.meta.url), "utf8");
  const manifest = JSON.parse(read("manifest.json"));
  assert.deepEqual(manifest.permissions.sort(), ["activeTab","scripting","sidePanel","storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/);
  for (const file of ["panel.js","model.js","worker.js","bridge.js","reader.js"]) {
    assert.doesNotMatch(read(file), /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|eval)\s*\(/);
  }
});
