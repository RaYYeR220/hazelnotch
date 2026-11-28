import { address } from '@solana/kit';
import devnet from './devnet.json';

export const deployment = {
  cluster: 'devnet' as const,
  program: address(devnet.program),
  config: address(devnet.config),
  attester: address(devnet.attester),
  sasProgram: address(devnet.sasProgram),
  sasCredential: address(devnet.sasCredential),
  sasSchema: address(devnet.sasSchema),
  testUsdMint: address(devnet.testUsdMint),
};

export const PUBLIC_RPC = process.env.NEXT_PUBLIC_RPC_URL ?? 'https://rpc.magicblock.app/devnet';
export const PUBLIC_WS = process.env.NEXT_PUBLIC_WS_URL ?? 'wss://rpc.magicblock.app/devnet';

export const explorer = {
  tx: (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
  account: (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`,
};
