// A narrowly scoped publication of the user-authorized local game to a NEW empty repository.
// This module is called only by tools/release.mjs source --new-repo.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_REPO = '809481855-source/xiaobing-sanguo-latest';
const EXACT = new Set(['.gitattributes', '.gitignore', 'AGENTS.md', 'README.md', 'audio-credits.txt', 'package.json', 'package-lock.json', 'tsconfig.json', '打开游戏.html']);
const DIRS = ['.agents/skills/', 'assets/', 'docs/', 'src/', 'tests/', 'tools/', 'web/', 'wechat/'];
const secretName = /(^|\/)(?:\.env(?:\..*)?|project\.private\.config\.json|credentials?(?:\..*)?|.*\.(?:pem|key|p12|pfx|jsonl))$/i;
const secretContent = /(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{40,}|sk-proj-[A-Za-z0-9_-]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(exe, args, { cwd = ROOT, capture = false, env = process.env } = {}) {
  const result = spawnSync(exe, args, { cwd, env, encoding: 'utf8', shell: process.platform === 'win32' && exe === npm, maxBuffer: 128 * 1024 * 1024, stdio: capture ? 'pipe' : 'inherit' });
  if (result.error) throw result.error;
  return result;
}
function git(args, opts = {}) {
  const result = run('git', args, { ...opts, capture: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${(result.stderr || '').trim().slice(0, 1000)}`);
  return result.stdout;
}
function listSources() {
  const text = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  const names = new Set(text.split('\0').filter(Boolean));
  if (existsSync(join(ROOT, '打开游戏.html'))) names.add('打开游戏.html');
  return [...names].filter(path => (EXACT.has(path) || DIRS.some(prefix => path.startsWith(prefix))) && !secretName.test(path) && existsSync(join(ROOT, path)))
    .sort((a, b) => a.localeCompare(b, 'en'));
}
function capture(root, stage) {
  const files = listSources(), hashes = new Map();
  for (const path of files) {
    const source = resolve(root, path), dest = resolve(stage, path);
    if (!source.startsWith(root + '/') && !source.startsWith(root + '\\')) throw new Error(`Path outside project: ${path}`);
    const info = lstatSync(source);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Not a regular source file: ${path}`);
    if (info.size > 95 * 1024 * 1024) throw new Error(`File exceeds safe GitHub limit: ${path}`);
    const bytes = readFileSync(source);
    const after = statSync(source);
    if (after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw new Error(`File changed while reading: ${path}`);
    if (bytes.length <= 4 * 1024 * 1024 && !bytes.subarray(0, 8192).includes(0) && secretContent.test(bytes.toString('utf8'))) throw new Error(`Possible credential in ${path}; publication stopped`);
    mkdirSync(dirname(dest), { recursive: true }); copyFileSync(source, dest);
    if (digest(readFileSync(dest)) !== digest(bytes)) throw new Error(`Copy verification failed: ${path}`);
    hashes.set(path, digest(bytes));
  }
  return hashes;
}
function ensureCurrent(hashes) {
  const now = listSources();
  if (now.length !== hashes.size || now.some(path => !hashes.has(path))) throw new Error('Project file list changed during validation; publication stopped');
  for (const [path, expected] of hashes) if (digest(readFileSync(join(ROOT, path))) !== expected) throw new Error(`Project changed during validation: ${path}`);
}
function checked(cmd, args, cwd) {
  const result = run(cmd, args, { cwd, capture: true });
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${(result.stdout + '\n' + result.stderr).trim().slice(-4500)}`);
  console.log((result.stdout || '').trim().split('\n').slice(-5).join('\n'));
}
function validate(stage, allowMissing) {
  checked(npm, ['run', 'typecheck'], stage);
  const t = run(npm, ['test'], { cwd: stage, capture: true });
  const output = `${t.stdout || ''}\n${t.stderr || ''}`;
  console.log(output.trim().split('\n').slice(-24).join('\n'));
  if (t.status !== 0) {
    const tail = output.split('✖ failing tests:')[1] || '';
    const failures = [...tail.matchAll(/test at ([^\r\n]+?):\d+:\d+/g)].map(m => m[1].replaceAll('\\', '/')).sort();
    const expected = ['tests/battle-backgrounds.test.ts', 'tests/extra-backgrounds.test.ts'];
    const failCount = Number((output.match(/ℹ fail\s+(\d+)/) || [])[1]);
    const accepted = failCount === 2 && JSON.stringify(failures) === JSON.stringify(expected) ||
      failCount === 1 && JSON.stringify(failures) === JSON.stringify([expected[0]]) && /缺少 assets[\\/]battle[\\/]backgrounds[\\/]extra-backgrounds\.json/.test(output);
    if (!allowMissing || !accepted ||
        existsSync(join(stage, 'assets/login/login-psd.png')) || existsSync(join(stage, 'assets/battle/backgrounds/extra-backgrounds.json'))) {
      throw new Error('Full test suite has failures beyond the two expressly accepted missing references; publication stopped');
    }
    console.log('用户允许的两项例外：登录参考PNG与地图来源清单缺失。测试并非全绿，未伪造文件。');
  }
  mkdirSync(join(stage, 'dist'), { recursive: true });
  const build = run(npm, ['run', 'build'], { cwd: stage, capture: true });
  if (build.status !== 0) {
    const output = `${build.stdout || ''}\n${build.stderr || ''}`;
    if (!/WeChat package exceeds size limits/.test(output)) throw new Error(`Build failed:\n${output.trim().slice(-4500)}`);
    console.log('微信分包超过上限；按发布约定另行校验Web构建，微信小游戏未达发布条件。');
    checked(process.execPath, ['tools/build.mjs', '--web-only'], stage);
  } else console.log((build.stdout || '').trim().split('\n').slice(-8).join('\n'));
}

export async function sourceNewRepository(options, api) {
  if (options.newRepo !== EXPECTED_REPO) throw new Error('This snapshot command is restricted to the user-authorized new repository');
  if (!options.message || options.skipCheck || !options.ignoreMissingReference) throw new Error('Require --message and explicit --ignore-missing-reference; --skip-check is prohibited');
  if (options.files.length) throw new Error('Snapshot uses a reviewed fixed source allowlist; do not combine --files');
  const repoResult = run('gh', ['api', 'repos/' + EXPECTED_REPO], { capture: true });
  if (repoResult.status !== 0) throw new Error('GitHub repository check failed: ' + (repoResult.stderr || '').trim().slice(0, 1000));
  const repo = JSON.parse(repoResult.stdout);
  if (repo.private || repo.full_name !== EXPECTED_REPO) throw new Error('Target must be the exact public repository');
  const url = `ssh://git@ssh.github.com:443/${EXPECTED_REPO}.git`;
  const initial = git(['-c', 'http.version=HTTP/1.1', '-c', 'http.connectTimeout=10', 'ls-remote', url]);
  if (initial.trim()) throw new Error('Target repository is not empty; refuse to overwrite any remote history');
  mkdirSync(join(ROOT, 'temp', 'release'), { recursive: true });
  const stage = mkdtempSync(join(ROOT, 'temp', 'release', 'new-public-source-'));
  console.log(`Snapshot staging: ${stage}\nExcluded: preview/, output/, temp/, private config, credentials, PSD and generated build output.`);
  const hashes = capture(ROOT, stage);
  console.log(`Copied ${hashes.size} explicitly selected files; verifying tests and build before any push.`);
  symlinkSync(join(ROOT, 'node_modules'), join(stage, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  validate(stage, options.ignoreMissingReference);
  ensureCurrent(hashes);
  git(['init', '--initial-branch=master'], { cwd: stage });
  const pathspec = join(ROOT, 'temp', 'release', `snapshot-paths-${Date.now()}.nul`);
  writeFileSync(pathspec, Buffer.from([...hashes.keys()].join('\0') + '\0', 'utf8'));
  git(['add', '-f', `--pathspec-from-file=${pathspec}`, '--pathspec-file-nul'], { cwd: stage });
  git(['commit', '-m', options.message], { cwd: stage });
  const commit = git(['rev-parse', 'HEAD'], { cwd: stage }).trim();
  ensureCurrent(hashes);
  const beforePush = git(['-c', 'http.version=HTTP/1.1', '-c', 'http.connectTimeout=10', 'ls-remote', url]);
  if (beforePush.trim()) throw new Error('Target acquired remote history during validation; refuse to overwrite');
  console.log(`Pushing verified snapshot ${commit.slice(0, 7)} to new public repository (no force).`);
  try {
    git(['-c', 'http.version=HTTP/1.1', '-c', 'http.connectTimeout=10', 'push', url, 'HEAD:refs/heads/master'], { cwd: stage });
  } catch (error) {
    const current = git(['-c', 'http.version=HTTP/1.1', '-c', 'http.connectTimeout=10', 'ls-remote', url, 'refs/heads/master']).trim().split(/\s+/)[0];
    if (current !== commit) throw error;
  }
  const remote = git(['-c', 'http.version=HTTP/1.1', '-c', 'http.connectTimeout=10', 'ls-remote', url, 'refs/heads/master']).trim().split(/\s+/)[0];
  if (remote !== commit) throw new Error(`Remote verification mismatch: ${remote}`);
  console.log(`SOURCE_PUSH_VERIFIED ${commit}\nhttps://github.com/${EXPECTED_REPO}/tree/${commit}`);
}
