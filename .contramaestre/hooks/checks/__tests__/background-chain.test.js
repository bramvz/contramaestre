'use strict';

/**
 * Guards against background agents starting each other: a dispatched agent
 * runs the same Stop checks when it ends, so without a guard each agent
 * dispatches the next one.
 *
 * Plain console.log PASS/FAIL like the sibling scripts; run directly with
 * `node <this file>`. Exits non-zero if any assertion fails.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BackgroundDispatcher = require('../../lib/BackgroundDispatcher');
const adrReview = require('../adr-review');
const docsReview = require('../docs-review');

let dispatches = 0;
BackgroundDispatcher.prototype.dispatch = () => {
  dispatches++;
  return { ok: true, pid: 1 };
};

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'background-chain-'));
function write(file, content) {
  const full = path.join(repo, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}
function git(...args) {
  const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.com'];
  const result = spawnSync('git', [...identity, ...args], { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`);
}

write('.gitignore', '.contramaestre/\n');
write('src/a.js', 'old\n');
write('docs/a.md', 'doc\n');
write(
  '.contramaestre/config/adrTriggers.json',
  JSON.stringify({
    stopBehavior: 'background',
    adrLocations: { perFileGlob: 'docs/adr/[0-9]*.md' },
    substantiality: { triggerPaths: ['src/**'] },
  }),
);
write(
  '.contramaestre/config/mustConsiderUpdatingDocs.json',
  JSON.stringify({ stopBehavior: 'background', patterns: ['src/'] }),
);
git('init', '-q');
git('add', '.gitignore', 'src/a.js', 'docs/a.md');
git('commit', '-q', '-m', 'initial');
write('src/a.js', 'new\n');

let failures = 0;
function check(name, stopCheck, originSession, expected) {
  if (originSession) process.env.CLAUDE_HOOK_SENTINEL_SESSION = originSession;
  else delete process.env.CLAUDE_HOOK_SENTINEL_SESSION;
  dispatches = 0;
  stopCheck({ session_id: name, cwd: repo }, { projectDir: repo });
  const ok = dispatches === expected;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${dispatches} expected=${expected}`);
  if (!ok) failures++;
}

check('adr-review dispatches from a normal session', adrReview, null, 1);
check('adr-review stays silent in a background agent', adrReview, 'origin', 0);
check('docs-review dispatches from a normal session', docsReview, null, 1);
check('docs-review stays silent in a background agent', docsReview, 'origin', 0);

fs.rmSync(repo, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
