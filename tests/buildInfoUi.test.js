'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const shell = fs.readFileSync(path.join(__dirname, '../public/app-shell.js'), 'utf8');

async function render(info, failure = false) {
  let ready, requested;
  const nodes = [];
  const document = {
    documentElement: { setAttribute() {} },
    body: { appendChild(node) { nodes.push(node); } },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    createElement(tagName) { return { tagName, textContent: '', setAttribute() {} }; },
    addEventListener(event, callback) { if (event === 'DOMContentLoaded') ready = callback; },
  };
  vm.runInNewContext(shell, {
    document,
    localStorage: { getItem() { return null; } },
    window: { matchMedia() { return { matches: false }; }, addEventListener() {} },
    navigator: { userAgent: 'Test', maxTouchPoints: 0 },
    fetch(url, options) {
      requested = { url, options };
      return failure ? Promise.reject(Error('offline')) : Promise.resolve({ok: true,json:()=>Promise.resolve(info)});
    },
  });
  ready();
  await new Promise(setImmediate);
  assert.equal(requested.url, '/build-info.json');
  assert.equal(requested.options.cache, 'no-store');
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].innerHTML, undefined);
  return nodes[0].textContent;
}

const sha='deadbeefcafe'+'0'.repeat(28);
const date='2026-11-24T12:00:00.000Z';
test('shared shell shows verified branch, SHA and build time as text', async () => {
  const text=await render({status:'verified',branch:'feature/build-information',commit:sha,shortSha:sha.slice(0,12),builtAt:date});
  assert.match(text,/feature\/build-information/);
  assert.match(text,/deadbeefcafe/);
  assert.match(text,/2026/);
});
test('unknown metadata shows a timestamp but no invented Git revision', async () => {
  const text=await render({status:'unknown',branch:'main',commit:sha,shortSha:sha.slice(0,12),builtAt:date});
  assert.match(text,/Git-Stand unbekannt/);
  assert.match(text,/2026/);
  assert.doesNotMatch(text,/main|deadbeef/);
});
test('malformed or unavailable metadata never hides the unknown build status', async () => {
  assert.match(await render({status:'verified',branch:'main',commit:sha,shortSha:'bad',builtAt:date}),/Git-Stand unbekannt/);
  assert.match(await render(null,true),/Git-Stand unbekannt/);
});

test('build metadata bypasses PWA and HTTP caching', () => {
  const sw = fs.readFileSync(path.join(__dirname,'../public/sw.js'),'utf8');
  const server = fs.readFileSync(path.join(__dirname,'../src/webServer.js'),'utf8');
  assert.match(sw,/url\.pathname===['"]\/build-info\.json['"]/);
  assert.match(server,/build-info\.json[^\n]*Cache-Control[^\n]*no-store/);
});
