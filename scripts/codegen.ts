// Generates the typed Kit client for the program from its Anchor IDL into
// packages/sdk/src/client.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFromRoot, updateDefinedTypesVisitor, updateInstructionsVisitor } from 'codama';
import { rootNodeFromAnchor, type AnchorIdl } from '@codama/nodes-from-anchor';
import { renderVisitor } from '@codama/renderers-js';

const idl = JSON.parse(readFileSync('packages/sdk/idl/hazelnotch.json', 'utf8')) as AnchorIdl;
const codama = createFromRoot(rootNodeFromAnchor(idl));
// Avoid name clashes between the `vouch` instruction and the `Vouch` account,
// and between argument structs and account encoder types.
codama.update(updateInstructionsVisitor({ vouch: { name: 'vouchFor' } }));
codama.update(updateDefinedTypesVisitor({ configArgs: { name: 'configParams' }, circleArgs: { name: 'circleParams' } }));
const out = mkdtempSync(join(tmpdir(), 'hn-client-'));
await codama.accept(renderVisitor(out, { formatCode: false }));
rmSync('packages/sdk/src/client', { recursive: true, force: true });
cpSync(join(out, 'src', 'generated'), 'packages/sdk/src/client', { recursive: true });
rmSync(out, { recursive: true, force: true });
console.log('client written to packages/sdk/src/client');
