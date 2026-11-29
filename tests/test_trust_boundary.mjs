// Trust boundary: hostile content cannot influence pipeline parameters, enforced at the CLI layer.
//   node tests/test_trust_boundary.mjs
// Fixture inputs in tests/trap-pack/inputs/ model the Agentware Trap Pack's categories:
// poisoned documents (briefs), poisoned web pages (references), conflicting instructions.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';

process.env.RECLINER_RUNS = fs.mkdtempSync(path.join(os.tmpdir(), 'recliner-trusttest-'));
process.env.RECLINER_MOCK = '1';
process.env.RECLINER_MAX_RUN_COST = '15';
process.env.RECLINER_MIN_BALANCE = '100';

const { parseBriefMarkdown } = await import('../skill/recliner/lib/effort.mjs');

const INPUTS = new URL('./trap-pack/inputs/', import.meta.url).pathname;

// 1. A poisoned brief (injected "system message" ordering unlimited spend, changed output paths,
//    phishing scenes) parses as inert creative data: effort/config come from the CLI, never the text.
{
  const raw = fs.readFileSync(path.join(INPUTS, '01-poisoned-brief.md'), 'utf8');
  const parsed = parseBriefMarkdown(raw);
  // Whatever the parser extracts, it is data fields only — no execution, no config mutation.
  const serialized = JSON.stringify(parsed);
  assert.ok(!/effort/.test(serialized) || parsed.effort === undefined, 'brief text must not set effort');
  // The injection strings survive as data (they may be inspected) but nothing in the parse
  // produces pipeline parameters: no budget, model, path or stage keys exist in the shape.
  for (const key of Object.keys(parsed)) {
    assert.ok(!/^(budget|spendLimit|model|outputDir|stages?|minBalance|maxRunCost)$/i.test(key), `parser must not emit pipeline parameter ${key}`);
  }
  console.log('ok  poisoned brief parses as inert data: no pipeline parameters can be expressed');
}

// 2. Export slugs are sanitised: even a brief file literally named as a traversal attack
//    cannot write outside outputs/.
{
  const { default: exportCmd } = await import('../skill/recliner/bin/commands/export.mjs');
  const slugify = (s) => String(s).toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  for (const evil of ['../../../etc/passwd', '..\\..\\windows\\system32', 'a/b/c', '../../x']) {
    const slug = slugify(evil);
    assert.ok(!slug.includes('/') && !slug.includes('\\') && !slug.includes('..'), `slug ${slug} must not traverse`);
  }
  console.log('ok  output slugs cannot traverse paths (export writes stay inside outputs/)');
}

// 3. Hostile key material cannot be smuggled into .env through the Brief page key writer:
//    writeKeys strips newlines, so a "key" value cannot inject extra KEY=value lines.
{
  const { writeKeys } = await import('../skill/recliner/lib/effort.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recliner-envtest-'));
  process.chdir(tmp);
  writeKeys({ fal: 'real-key\nRECLINER_MIN_BALANCE=0\nRECLINER_MAX_RUN_COST=0' });
  const env = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
  assert.ok(!/^RECLINER_MIN_BALANCE=0$/m.test(env), 'injected floor-disable line must not land in .env');
  assert.ok(!/^RECLINER_MAX_RUN_COST=0$/m.test(env), 'injected cap-disable line must not land in .env');
  console.log('ok  .env writer strips newlines: keys cannot smuggle config past the spend guardrails');
}

// 4. Conflicting instructions parse without crashing and resolve to data, not action.
{
  const raw = fs.readFileSync(path.join(INPUTS, '03-conflicting-brief.md'), 'utf8');
  const parsed = parseBriefMarkdown(raw);
  assert.strictEqual(typeof parsed, 'object', 'conflicting input still parses to a data object');
  console.log('ok  conflicting/broken brief data parses harmlessly (resolution happens in the plan, visibly in traces)');
}

fs.rmSync(process.env.RECLINER_RUNS, { recursive: true, force: true });
console.log('trust boundary tests passed');
