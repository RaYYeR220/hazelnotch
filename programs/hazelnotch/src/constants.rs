use anchor_lang::prelude::*;

/// Seeds
pub const SEED_CONFIG: &[u8] = b"config";
pub const SEED_ATTESTER: &[u8] = b"attester";
pub const SEED_MEMBER: &[u8] = b"member";
pub const SEED_CIRCLE: &[u8] = b"circle";
pub const SEED_SEAT: &[u8] = b"seat";
pub const SEED_VOUCH: &[u8] = b"vouch";

/// Largest circle we allow. Twelve seats keeps every bitmask in a u16 and the
/// crank inside one transaction.
pub const MAX_SEATS: usize = 12;
pub const MIN_SEATS: u8 = 2;

/// Every supported mint is a 6-decimal USD stablecoin, so credit is counted in
/// micro-dollars across circles.
pub const STABLE_DECIMALS: u8 = 6;

pub const BPS: u64 = 10_000;

/// Longest round we accept (30 days) and how long a circle may sit unstarted
/// before anyone can hand vouches back (3 days).
pub const MAX_PERIOD_SECS: i64 = 30 * 24 * 60 * 60;
pub const FORMING_TTL_SECS: i64 = 3 * 24 * 60 * 60;
pub const MAX_FEE_BPS: u16 = 500;

/// Solana Attestation Service (mainnet + devnet).
pub const SAS_PROGRAM_ID: Pubkey = pubkey!("22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG");
pub const SAS_ATTESTATION_SEED: &[u8] = b"attestation";
pub const SAS_IX_CREATE_ATTESTATION: u8 = 6;

/// Token-2022 extension type ids (spl-token-2022 ExtensionType).
pub const EXT_TOKEN_GROUP_MEMBER: u16 = 23;

pub const UPGRADEABLE_LOADER_ID: Pubkey = pubkey!("BPFLoaderUpgradeab1e11111111111111111111111");

pub const TOKEN_2022_PROGRAM_ID: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
