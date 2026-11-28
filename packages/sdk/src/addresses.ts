import {
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  getU64Encoder,
  getUtf8Encoder,
  type Address,
} from '@solana/kit';
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { HAZELNOTCH_PROGRAM_ADDRESS } from './client/index.ts';

export const PROGRAM_ID = HAZELNOTCH_PROGRAM_ADDRESS as Address;
export const SAS_PROGRAM_ID = address('22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG');
export const SYSTEM_PROGRAM_ID = address('11111111111111111111111111111111');
export const TOKEN_2022_PROGRAM_ID = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
export { TOKEN_PROGRAM_ADDRESS };

/** Seeker Genesis Token collection group (Solana Mobile). */
export const SGT_GROUP = address('GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te');

const utf8 = getUtf8Encoder();
const addr = getAddressEncoder();

type Seeds = Parameters<typeof getProgramDerivedAddress>[0]['seeds'];

async function pda(seeds: Seeds, program: Address = PROGRAM_ID): Promise<Address> {
  const [a] = await getProgramDerivedAddress({ programAddress: program, seeds });
  return a;
}

export const configPda = () => pda([utf8.encode('config')]);
export const attesterPda = () => pda([utf8.encode('attester')]);
export const memberPda = (wallet: Address) => pda([utf8.encode('member'), addr.encode(wallet)]);
export const circlePda = (host: Address, id: bigint) =>
  pda([utf8.encode('circle'), addr.encode(host), getU64Encoder().encode(id)]);
export const seatPda = (circle: Address, member: Address) =>
  pda([utf8.encode('seat'), addr.encode(circle), addr.encode(member)]);
export const vouchPda = (circle: Address, voucher: Address, vouchee: Address) =>
  pda([utf8.encode('vouch'), addr.encode(circle), addr.encode(voucher), addr.encode(vouchee)]);

export async function tokenAccount(owner: Address, mint: Address, tokenProgram: Address = TOKEN_PROGRAM_ADDRESS): Promise<Address> {
  const [ata] = await findAssociatedTokenPda({ owner, mint, tokenProgram });
  return ata;
}

// ── Solana Attestation Service ──

export const credentialPda = (authority: Address, name: string) =>
  pda([utf8.encode('credential'), addr.encode(authority), utf8.encode(name)], SAS_PROGRAM_ID);
export const schemaPda = (credential: Address, name: string, version = 1) =>
  pda([utf8.encode('schema'), addr.encode(credential), utf8.encode(name), new Uint8Array([version])], SAS_PROGRAM_ID);
/** A notch's address: one per seat, derivable by anyone. */
export const notchPda = (credential: Address, schema: Address, seat: Address) =>
  pda([utf8.encode('attestation'), addr.encode(credential), addr.encode(schema), addr.encode(seat)], SAS_PROGRAM_ID);
