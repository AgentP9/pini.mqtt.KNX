'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const generator = path.join(__dirname, '../scripts/build-info.js');

test('Docker and Compose keep normal source builds, with optional metadata verification', () => {
  const dockerfile = fs.readFileSync(path.join(__dirname, '../Dockerfile'), 'utf8');
  const ignore = fs.readFileSync(path.join(__dirname, '../.dockerignore'), 'utf8');
  const compose = fs.readFileSync(path.join(__dirname, '../docker-compose.yml'), 'utf8');
  assert.doesNotMatch(dockerfile, /^COPY \. \.\/?$/m);
  assert.match(dockerfile, /^COPY package\.json package-lock\.json \.\/$/m);
  assert.match(dockerfile, /COPY src\/ \.\/src\//);
  assert.doesNotMatch(dockerfile, /source=\.git/);
  assert.match(dockerfile, /ARG BUILD_SOURCE_REPOSITORY=https:\/\/github\.com\/AgentP9\/pini\.mqtt\.KNX\.git/);
  assert.match(dockerfile, /^ARG BUILD_SOURCE_BRANCH$/m);
  assert.match(dockerfile, /^ARG BUILD_SOURCE_COMMIT$/m);
  assert.match(dockerfile, /ARG BUILD_INFO_STRICT=false/);
  assert.match(dockerfile, /node scripts\/build-info\.js public\/build-info\.json/);
  assert.doesNotMatch(dockerfile, /org\.opencontainers\.image\.revision/);
  assert.match(compose, /build:\s*context: \./);
  assert.match(compose, /BUILD_SOURCE_BRANCH:/);
  assert.match(compose, /BUILD_SOURCE_COMMIT:/);
  assert.doesNotMatch(compose, /pull_policy: never/);
  assert.match(ignore, /^\.git\s*$/m);
  assert.match(ignore, /^\.env\s*$/m);
  assert.match(ignore, /^node_modules\s*$/m);
});

test('partial Docker build tree verifies copied source without requiring omitted docs', (t) => {
  const root = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'build-info-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const build = path.join(root, 'build');
  fs.mkdirSync(repo); fs.mkdirSync(build);
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feature/build-information');
  git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  fs.mkdirSync(path.join(repo, 'src')); fs.mkdirSync(path.join(repo, 'public'));
  fs.writeFileSync(path.join(repo, 'src/app.js'), 'module.exports = true;\n');
  fs.writeFileSync(path.join(repo, 'public/index.html'), '<h1>App</h1>\n');
  fs.writeFileSync(path.join(repo, 'README.md'), 'not copied into image\n');
  git('add', '.'); git('commit', '-qm', 'source');
  fs.mkdirSync(path.join(build, 'src')); fs.mkdirSync(path.join(build, 'public'));
  fs.copyFileSync(path.join(repo, 'src/app.js'), path.join(build, 'src/app.js'));
  fs.copyFileSync(path.join(repo, 'public/index.html'), path.join(build, 'public/index.html'));
  // Simulate the real Portainer build context: no .git directory is supplied.
  assert.equal(fs.existsSync(path.join(build, '.git')), false);
  const output = path.join(build, 'public/build-info.json');
  const commit = git('rev-parse', 'HEAD');
  execFileSync(process.execPath, [generator, output, repo, 'feature/build-information', commit], { cwd: build });
  assert.equal(JSON.parse(fs.readFileSync(output, 'utf8')).commit, git('rev-parse', 'HEAD'));
  fs.writeFileSync(path.join(build, 'src/app.js'), 'module.exports = false;\n');
  assert.throws(() => execFileSync(process.execPath, [generator, output, repo, 'feature/build-information', commit, 'true'],
                                   { cwd: build, stdio: 'pipe' }), /Command failed/);
  assert.equal(fs.existsSync(output),false);
  execFileSync(process.execPath,[generator,output,repo,'feature/build-information',commit],{cwd:build});
  const rejected=JSON.parse(fs.readFileSync(output,'utf8'));
  assert.equal(rejected.status,'unknown');
  assert.equal(rejected.commit,null);
});

test('build metadata rejects a source tree differing from its Git commit', (t) => {
  const repo = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'build-info-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feature/build-information');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src/source.txt'), 'committed source\n');
  git('add', 'src/source.txt');
  git('commit', '-qm', 'test source');
  fs.writeFileSync(path.join(repo, 'src/source.txt'), 'modified source\n');
  assert.throws(() => execFileSync(process.execPath, [generator, path.join(repo, 'build-info.json'), repo,
                                    'feature/build-information', git('rev-parse', 'HEAD'), 'true'],
                                   { cwd: repo, stdio: 'pipe' }), /Command failed/);
  assert.equal(fs.existsSync(path.join(repo, 'build-info.json')), false);
});

test('identical branches are accepted only with an explicit verified branch and commit', (t) => {
  const repo = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'build-info-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feature/build-information');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src/source.txt'), 'actual source\n');
  git('add', 'src/source.txt');
  git('commit', '-qm', 'test source');
  git('branch', 'feature/alias');
  const output = path.join(repo, 'build-info.json');
  const commit = git('rev-parse', 'HEAD');
  execFileSync(process.execPath, [generator, output, repo, 'feature/build-information', commit, 'true'], { cwd: repo });
  assert.equal(JSON.parse(fs.readFileSync(output,'utf8')).branch, 'feature/build-information');
  execFileSync(process.execPath, [generator, output, repo], { cwd: repo });
  assert.equal(JSON.parse(fs.readFileSync(output,'utf8')).branch, null);
});

test('build metadata comes from the checked-out Git branch and commit', (t) => {
  const repo = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'build-info-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feature/build-information');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src/source.txt'), 'actual source\n');
  git('add', 'src/source.txt');
  git('commit', '-qm', 'test source');
  const commit = git('rev-parse', 'HEAD');
  const output = path.join(repo, 'build-info.json');
  const start = Date.now();
  execFileSync(process.execPath, [generator, output, repo, 'feature/build-information', commit], { cwd: repo });
  const info = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.equal(info.status, 'verified');
  assert.equal(info.branch, 'feature/build-information');
  assert.equal(info.commit, commit);
  assert.equal(info.shortSha, commit.slice(0, 12));
  assert.ok(Date.parse(info.builtAt) >= start && Date.parse(info.builtAt) <= Date.now());
  const wrongOutput = path.join(repo, 'invalid-build-info.json');
  for (const [branch, sha] of [
    ['feature/incorrect', commit],
    ['feature/build-information', '0'.repeat(40)],
  ]) {
    assert.throws(() => execFileSync(process.execPath,
      [generator, wrongOutput, repo, branch, sha, 'true'], { cwd: repo, stdio: 'pipe' }), /Command failed/);
    assert.equal(fs.existsSync(wrongOutput), false);
  }
});

test('docs-only branch movement cannot relabel an older build context', (t) => {
  const root = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'build-info-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const build = path.join(root, 'build');
  fs.mkdirSync(repo); fs.mkdirSync(build);
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feature/build-information');
  git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src/app.js'), 'first source\n');
  git('add', '.'); git('commit', '-qm', 'first');
  const sourceCommit = git('rev-parse', 'HEAD');
  fs.mkdirSync(path.join(build, 'src'));
  fs.copyFileSync(path.join(repo, 'src/app.js'), path.join(build, 'src/app.js'));
  fs.writeFileSync(path.join(repo, 'README.md'), 'docs only\n');
  git('add', '.'); git('commit', '-qm', 'docs only');
  const output = path.join(build, 'build-info.json');
  assert.throws(() => execFileSync(process.execPath, [generator, output, repo,
    'feature/build-information', sourceCommit, 'true'], { cwd: build, stdio: 'pipe' }), /Command failed/);
  assert.equal(fs.existsSync(output), false);
});


test('plain Portainer build without Git metadata writes real timestamp and unknown Git fields', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-info-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const output = path.join(dir,'build-info.json');
  const start = Date.now();
  execFileSync(process.execPath, [generator, output], {cwd:dir,env:{...process.env,PATH:''}});
  const info=JSON.parse(fs.readFileSync(output,'utf8'));
  assert.equal(info.status,'unknown');
  assert.equal(info.reason,'metadata-missing');
  assert.equal(info.branch,null);
  assert.equal(info.commit,null);
  assert.equal(info.shortSha,null);
  assert.ok(Date.parse(info.builtAt)>=start && Date.parse(info.builtAt)<=Date.now());
});

test('invalid, unreachable or mismatched metadata is never shown as verified in non-strict mode', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'build-info-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const output=path.join(dir,'build-info.json');
  fs.mkdirSync(path.join(dir,'src'));
  fs.writeFileSync(path.join(dir,'src/app.js'),'source');
  for(const [repo,branch,sha] of [['missing','main','bad'],[path.join(dir,'missing'),'main','a'.repeat(40)]]) {
    execFileSync(process.execPath,[generator,output,repo,branch,sha],{cwd:dir});
    const info=JSON.parse(fs.readFileSync(output,'utf8'));
    assert.equal(info.status,'unknown');
    assert.equal(info.branch,null);
    assert.equal(info.commit,null);
  }
  assert.throws(()=>execFileSync(process.execPath,[generator,output,'','main','','true'],{cwd:dir,stdio:'pipe'}),/Command failed/);
  assert.equal(fs.existsSync(output),false);
});
