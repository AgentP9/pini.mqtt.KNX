'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const inputs = ['package.json', 'package-lock.json', 'src', 'public', 'config', 'scripts/build-info.js'];

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  }).trim();
}

// Git SHA-1 blob identity, without requiring Git to hash the local context.
function contextBlobs() {
  const files = new Map();
  function visit(file) {
    if (file === 'public/build-info.json' || !fs.existsSync(file)) return;
    const stat = fs.lstatSync(file);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(file)) visit(path.posix.join(file, child));
    } else {
      if (!stat.isFile()) throw Error('Unsupported source input');
      const data = fs.readFileSync(file);
      const hash = crypto.createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex');
      files.set(file, hash);
    }
  }
  for (const file of inputs) visit(file);
  if (!files.size) throw Error('No application source files');
  return files;
}

function verify(repository, branch, commit) {
  git(['check-ref-format', 'refs/heads/' + branch]);
  const files = contextBlobs();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-info-git-'));
  try {
    const bare = path.join(temp, 'source.git');
    git(['init', '--bare', '--quiet', bare]);
    const fromBare = (...args) => git(['--git-dir', bare, ...args]);
    // Use only the explicitly requested branch; identical trees elsewhere are
    // irrelevant. Never infer the checkout branch from matching files alone.
    fromBare('fetch', '--depth=1', '--no-tags', '--quiet', '--', repository,
      'refs/heads/' + branch + ':refs/heads/verified-build-source');
    const actual = fromBare('rev-parse', 'refs/heads/verified-build-source');
    if (actual !== commit) throw Error('Branch tip does not match the supplied commit');
    const rows = fromBare('ls-tree', '-r', '-z', actual, '--', ...inputs).split('\0').filter(Boolean);
    const tracked = new Map(rows.map(row => {
      const match = row.match(/^100644 blob ([0-9a-f]{40})\t(.+)$/);
      if (!match) throw Error('Unsupported remote source input');
      return [match[2], match[1]];
    }).filter(([file]) => file !== 'public/build-info.json'));
    if (tracked.size !== files.size || [...files].some(([file, hash]) => tracked.get(file) !== hash)) {
      throw Error('Source files do not match the supplied commit');
    }
    return { status: 'verified', branch, commit, shortSha: commit.slice(0, 12) };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function generate(output, repository, branch, commit, strict = false) {
  const builtAt = new Date().toISOString();
  let info = { status: 'unknown', branch: null, commit: null, shortSha: null, reason: 'metadata-missing', builtAt };
  if (repository && branch && /^[0-9a-f]{40}$/.test(commit || '')) {
    try {
      info = { ...verify(repository, branch, commit), builtAt };
    } catch {
      // Do not leak credentials in Git diagnostic output. A failed check must
      // never turn claimed metadata into a verified commit.
      info.reason = 'verification-failed';
    }
  } else if (branch || commit) {
    info.reason = 'metadata-invalid';
  }
  if (info.status !== 'verified') {
    if (strict) {
      // Never retain an earlier successful artifact if a strict rebuild fails.
      fs.rmSync(output, { force: true });
      throw Error('Build provenance unavailable: ' + info.reason);
    }
    console.warn('[build-info] Git metadata unknown: ' + info.reason);
  }
  fs.writeFileSync(output, JSON.stringify(info) + '\n');
  return info;
}

if (require.main === module) {
  const [output, repository, branch, commit, strict] = process.argv.slice(2);
  if (!output) throw Error('Build info output path is required');
  generate(output, repository, branch, commit, strict === 'true');
}
module.exports = { generate };
