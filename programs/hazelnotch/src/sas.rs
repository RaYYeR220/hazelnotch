//! Writing notches through the Solana Attestation Service.
//!
//! The SAS credential lists this program's `attester` PDA as its only
//! authorized signer, so a notch can only exist if this program wrote it.
//! The attestation nonce is the seat address: one notch per seat, derivable by
//! anyone who knows the circle and the member.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};

use crate::constants::{SAS_ATTESTATION_SEED, SAS_IX_CREATE_ATTESTATION, SAS_PROGRAM_ID};

/// Schema layout (SAS type ids): subject VecU8, circle VecU8, turns_kept U16,
/// turns_due U16, paid U64, credit_line U64, upfront_bps U16, defaulted Bool,
/// sealed_at I64.
pub const NOTCH_LAYOUT: [u8; 9] = [13, 13, 1, 1, 3, 3, 1, 10, 8];
pub const NOTCH_FIELDS: [&str; 9] = [
    "subject",
    "circle",
    "turns_kept",
    "turns_due",
    "paid",
    "credit_line",
    "upfront_bps",
    "defaulted",
    "sealed_at",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotchData {
    pub subject: Pubkey,
    pub circle: Pubkey,
    pub turns_kept: u16,
    pub turns_due: u16,
    pub paid: u64,
    pub credit_line: u64,
    pub upfront_bps: u16,
    pub defaulted: bool,
    pub sealed_at: i64,
}

impl NotchData {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(4 + 32 + 4 + 32 + 2 + 2 + 8 + 8 + 2 + 1 + 8);
        out.extend_from_slice(&32u32.to_le_bytes());
        out.extend_from_slice(self.subject.as_ref());
        out.extend_from_slice(&32u32.to_le_bytes());
        out.extend_from_slice(self.circle.as_ref());
        out.extend_from_slice(&self.turns_kept.to_le_bytes());
        out.extend_from_slice(&self.turns_due.to_le_bytes());
        out.extend_from_slice(&self.paid.to_le_bytes());
        out.extend_from_slice(&self.credit_line.to_le_bytes());
        out.extend_from_slice(&self.upfront_bps.to_le_bytes());
        out.push(self.defaulted as u8);
        out.extend_from_slice(&self.sealed_at.to_le_bytes());
        out
    }
}

pub fn attestation_address(credential: &Pubkey, schema: &Pubkey, nonce: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[SAS_ATTESTATION_SEED, credential.as_ref(), schema.as_ref(), nonce.as_ref()],
        &SAS_PROGRAM_ID,
    )
    .0
}

#[allow(clippy::too_many_arguments)]
pub fn create_attestation<'info>(
    sas_program: &AccountInfo<'info>,
    payer: &AccountInfo<'info>,
    attester: &AccountInfo<'info>,
    credential: &AccountInfo<'info>,
    schema: &AccountInfo<'info>,
    attestation: &AccountInfo<'info>,
    system_program: &AccountInfo<'info>,
    nonce: &Pubkey,
    data: &[u8],
    attester_seeds: &[&[u8]],
) -> Result<()> {
    let mut ix_data = Vec::with_capacity(1 + 32 + 4 + data.len() + 8);
    ix_data.push(SAS_IX_CREATE_ATTESTATION);
    ix_data.extend_from_slice(nonce.as_ref());
    ix_data.extend_from_slice(&(data.len() as u32).to_le_bytes());
    ix_data.extend_from_slice(data);
    ix_data.extend_from_slice(&0i64.to_le_bytes()); // never expires

    let ix = Instruction {
        program_id: SAS_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(payer.key(), true),
            AccountMeta::new_readonly(attester.key(), true),
            AccountMeta::new_readonly(credential.key(), false),
            AccountMeta::new_readonly(schema.key(), false),
            AccountMeta::new(attestation.key(), false),
            AccountMeta::new_readonly(system_program.key(), false),
        ],
        data: ix_data,
    };
    invoke_signed(
        &ix,
        &[
            payer.clone(),
            attester.clone(),
            credential.clone(),
            schema.clone(),
            attestation.clone(),
            system_program.clone(),
            sas_program.clone(),
        ],
        &[attester_seeds],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notch_matches_layout_sizes() {
        let n = NotchData {
            subject: Pubkey::new_unique(),
            circle: Pubkey::new_unique(),
            turns_kept: 7,
            turns_due: 8,
            paid: 400_000_000,
            credit_line: 200_000_000,
            upfront_bps: 6_150,
            defaulted: false,
            sealed_at: 1_764_000_000,
        };
        let bytes = n.encode();
        // 36 + 36 + 2 + 2 + 8 + 8 + 2 + 1 + 8
        assert_eq!(bytes.len(), 103);
        assert_eq!(&bytes[0..4], &32u32.to_le_bytes());
        assert_eq!(&bytes[4..36], n.subject.as_ref());
    }
}
