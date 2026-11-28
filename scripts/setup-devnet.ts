// One-time devnet setup: a test dollar mint, the SAS credential + schema that
// notches are written under, and the program config. Idempotent: re-running
// skips whatever already exists.
import { address, getAddressEncoder, getProgramDerivedAddress, type Address } from '@solana/kit';
import { getCreateAccountInstruction, getTransferSolInstruction } from '@solana-program/system';
import { getInitializeMint2Instruction, getMintSize, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import {
  attesterPda,
  configPda,
  createCredentialInstruction,
  createSchemaInstruction,
  credentialPda,
  fetchMaybeConfig,
  getInitConfigInstruction,
  schemaPda,
  send,
  SYSTEM_PROGRAM_ID,
} from '@hazelnotch/sdk';
import { conn, loadOrCreate, loadSigner, solBalance, writeJson } from './lib.ts';
import { homedir } from 'node:os';

const DEVNET_CIRCLE_USDC = address('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const DEFAULT = address('11111111111111111111111111111111');
const USD = 1_000_000n;

const deployer = await loadSigner(`${homedir()}/.config/solana/id.json`);
const admin = await loadSigner('keys/admin.json');
const mintKey = await loadOrCreate('keys/test-usd-mint.json');

async function exists(a: Address) {
  const { value } = await conn.rpc.getAccountInfo(a, { encoding: 'base64' }).send();
  return value !== null;
}

if ((await solBalance(admin.address)) < 0.3) {
  console.log('funding admin');
  await send(conn, deployer, [getTransferSolInstruction({ source: deployer, destination: admin.address, amount: 400_000_000n })]);
}

if (!(await exists(mintKey.address))) {
  const space = BigInt(getMintSize());
  const lamports = await conn.rpc.getMinimumBalanceForRentExemption(space).send();
  await send(conn, admin, [
    getCreateAccountInstruction({ payer: admin, newAccount: mintKey, lamports, space, programAddress: TOKEN_PROGRAM_ADDRESS }),
    getInitializeMint2Instruction({ mint: mintKey.address, decimals: 6, mintAuthority: admin.address }),
  ]);
  console.log('test USD mint', mintKey.address);
}

const attester = await attesterPda();
const credential = await credentialPda(admin.address, 'hazelnotch');
const schema = await schemaPda(credential, 'notch');
if (!(await exists(credential))) {
  await send(conn, admin, [
    createCredentialInstruction({ payer: admin.address, authority: admin.address, credential, name: 'hazelnotch', signers: [attester] }),
  ]);
  console.log('SAS credential', credential);
}
if (!(await exists(schema))) {
  await send(conn, admin, [
    createSchemaInstruction({
      payer: admin.address,
      authority: admin.address,
      credential,
      schema,
      name: 'notch',
      description: 'One seat in a Hazelnotch savings circle: turns kept, paid, credit after, defaulted',
    }),
  ]);
  console.log('SAS schema', schema);
}

const config = await configPda();
const existing = await fetchMaybeConfig(conn.rpc, config);
if (!existing.exists) {
  // Only the program's upgrade authority (the deployer) may create the config.
  const [programData] = await getProgramDerivedAddress({
    programAddress: address('BPFLoaderUpgradeab1e11111111111111111111111'),
    seeds: [getAddressEncoder().encode(address('FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9'))],
  });
  await send(conn, deployer, [
    getInitConfigInstruction({
      admin: deployer,
      programData,
      config,
      attester,
      systemProgram: SYSTEM_PROGRAM_ID,
      args: {
        sasCredential: credential,
        sasSchema: schema,
        sgtGroup: DEFAULT,
        mints: [mintKey.address, DEVNET_CIRCLE_USDC, DEFAULT, DEFAULT],
        feeBps: 100,
        creditRatioBps: 5_000,
        defaultPenaltyBps: 20_000,
        graceSecs: 10n,
        creditCap: 500n * USD,
      },
    }),
  ]);
  console.log('config', config);
}

writeJson('deployments/devnet.json', {
  cluster: 'devnet',
  program: 'FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9',
  config,
  attester,
  admin: admin.address,
  sasProgram: '22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG',
  sasCredential: credential,
  sasSchema: schema,
  testUsdMint: mintKey.address,
  circleUsdc: DEVNET_CIRCLE_USDC,
});
console.log('wrote deployments/devnet.json');
