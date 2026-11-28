//! Seeker Genesis Token check: one Seeker, one seat.
//!
//! The SGT is a Token-2022 mint carrying a TokenGroupMember extension that
//! points at the Seeker collection group. We read the extension straight from
//! the mint's TLV data and the holder straight from the token account, so no
//! off-chain service is trusted.

use anchor_lang::prelude::*;

use crate::constants::{EXT_TOKEN_GROUP_MEMBER, TOKEN_2022_PROGRAM_ID};
use crate::error::HazelError;

const MINT_BASE_LEN: usize = 82;
const ACCOUNT_LEN: usize = 165;
const ACCOUNT_TYPE_MINT: u8 = 1;

/// Returns the group a Token-2022 mint belongs to, if it has a TokenGroupMember
/// extension.
pub fn group_of_mint(data: &[u8]) -> Option<Pubkey> {
    if data.len() <= ACCOUNT_LEN || data[ACCOUNT_LEN] != ACCOUNT_TYPE_MINT {
        return None;
    }
    // Bytes between the base mint and the account-type byte are zero padding.
    if data[MINT_BASE_LEN..ACCOUNT_LEN].iter().any(|b| *b != 0) {
        return None;
    }
    let mut offset = ACCOUNT_LEN + 1;
    while offset + 4 <= data.len() {
        let ty = u16::from_le_bytes([data[offset], data[offset + 1]]);
        let len = u16::from_le_bytes([data[offset + 2], data[offset + 3]]) as usize;
        let start = offset + 4;
        let end = start.checked_add(len)?;
        if end > data.len() {
            return None;
        }
        if ty == 0 {
            return None;
        }
        if ty == EXT_TOKEN_GROUP_MEMBER {
            // TokenGroupMember { mint: Pubkey, group: Pubkey, member_number: u64 }
            if len < 72 {
                return None;
            }
            let group: [u8; 32] = data[start + 32..start + 64].try_into().ok()?;
            return Some(Pubkey::new_from_array(group));
        }
        offset = end;
    }
    None
}

/// Verifies `holder` owns exactly one token of `sgt_mint` and that the mint is
/// a member of `expected_group`.
pub fn verify_sgt(
    sgt_mint: &AccountInfo,
    sgt_account: &AccountInfo,
    holder: &Pubkey,
    expected_group: &Pubkey,
) -> Result<()> {
    require!(*expected_group != Pubkey::default(), HazelError::BadSeekerToken);
    require_keys_eq!(*sgt_mint.owner, TOKEN_2022_PROGRAM_ID, HazelError::BadSeekerToken);
    require_keys_eq!(*sgt_account.owner, TOKEN_2022_PROGRAM_ID, HazelError::BadSeekerToken);

    let mint_data = sgt_mint.try_borrow_data()?;
    let group = group_of_mint(&mint_data).ok_or(HazelError::BadSeekerToken)?;
    require_keys_eq!(group, *expected_group, HazelError::BadSeekerToken);

    let acct = sgt_account.try_borrow_data()?;
    require!(acct.len() >= ACCOUNT_LEN, HazelError::BadSeekerToken);
    let mint = Pubkey::new_from_array(acct[0..32].try_into().unwrap());
    let owner = Pubkey::new_from_array(acct[32..64].try_into().unwrap());
    let amount = u64::from_le_bytes(acct[64..72].try_into().unwrap());
    require_keys_eq!(mint, sgt_mint.key(), HazelError::BadSeekerToken);
    require_keys_eq!(owner, *holder, HazelError::BadSeekerToken);
    require!(amount == 1, HazelError::BadSeekerToken);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mint_with_group(group: &Pubkey) -> Vec<u8> {
        let mut d = vec![0u8; ACCOUNT_LEN + 1];
        d[ACCOUNT_LEN] = ACCOUNT_TYPE_MINT;
        // an unrelated extension first (MetadataPointer, 64 bytes)
        d.extend_from_slice(&18u16.to_le_bytes());
        d.extend_from_slice(&64u16.to_le_bytes());
        d.extend_from_slice(&[7u8; 64]);
        // TokenGroupMember
        d.extend_from_slice(&EXT_TOKEN_GROUP_MEMBER.to_le_bytes());
        d.extend_from_slice(&72u16.to_le_bytes());
        d.extend_from_slice(&[1u8; 32]);
        d.extend_from_slice(group.as_ref());
        d.extend_from_slice(&42u64.to_le_bytes());
        d
    }

    #[test]
    fn finds_group_behind_other_extensions() {
        let g = Pubkey::new_unique();
        assert_eq!(group_of_mint(&mint_with_group(&g)), Some(g));
    }

    #[test]
    fn rejects_plain_mint_and_truncated_tlv() {
        assert_eq!(group_of_mint(&[0u8; 82]), None);
        let g = Pubkey::new_unique();
        let mut d = mint_with_group(&g);
        d.truncate(d.len() - 10);
        assert_eq!(group_of_mint(&d), None);
    }
}
