use anchor_lang::prelude::*;

use crate::constants::MAX_SEATS;
use crate::math;

/// Protocol settings and the Solana Attestation Service handles notches are
/// written under.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// SAS credential whose authorized signer is this program's attester PDA.
    pub sas_credential: Pubkey,
    /// SAS schema every notch is written against.
    pub sas_schema: Pubkey,
    /// Token group of the Seeker Genesis Token collection (default = no gate).
    pub sgt_group: Pubkey,
    pub mints: [Pubkey; 4],
    pub fee_bps: u16,
    /// Share of on-time payments that turns into credit.
    pub credit_ratio_bps: u16,
    /// Credit removed per defaulted dollar.
    pub default_penalty_bps: u16,
    pub grace_secs: i64,
    pub credit_cap: u64,
    pub circles_created: u64,
    pub notches_written: u64,
    pub bump: u8,
    pub attester_bump: u8,
}

impl Config {
    pub fn allows_mint(&self, mint: &Pubkey) -> bool {
        *mint != Pubkey::default() && self.mints.iter().any(|m| m == mint)
    }

    pub fn credit_line(&self, member: &Member) -> u64 {
        math::credit_line(
            member.paid_on_time,
            member.defaulted_amount,
            self.credit_ratio_bps,
            self.default_penalty_bps,
            self.credit_cap,
        )
    }

    pub fn available_credit(&self, member: &Member) -> u64 {
        math::available_credit(self.credit_line(member), member.credit_in_use)
    }
}

/// One record per wallet: the canonical history every payout is priced from.
/// Notches (SAS attestations) are its portable, third-party-readable export.
#[account]
#[derive(InitSpace)]
pub struct Member {
    pub wallet: Pubkey,
    pub circles_joined: u32,
    pub circles_completed: u32,
    pub turns_kept: u32,
    pub turns_late: u32,
    pub turns_missed: u32,
    pub paid_on_time: u64,
    pub paid_total: u64,
    pub defaults: u32,
    pub defaulted_amount: u64,
    pub vouches_given: u32,
    pub vouches_burned: u32,
    /// Credit currently backing payouts in circles still running.
    pub credit_in_use: u64,
    pub notches: u32,
    pub last_notch: Pubkey,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum CircleStatus {
    Forming,
    Active,
    Settling,
    Closed,
}

#[account]
#[derive(InitSpace)]
pub struct Circle {
    pub host: Pubkey,
    pub id: u64,
    pub name: [u8; 32],
    pub mint: Pubkey,
    pub token_program: Pubkey,
    pub vault: Pubkey,
    pub contribution: u64,
    pub size: u8,
    pub joined: u8,
    pub period_secs: i64,
    pub status: CircleStatus,
    pub round: u8,
    pub round_deadline: i64,
    pub created_at: i64,
    pub started_at: i64,
    pub require_seeker: bool,
    /// Member wallets in join order.
    pub members: [Pubkey; MAX_SEATS],
    /// Member wallets in payout order (set at start: most trusted first).
    pub order: [Pubkey; MAX_SEATS],
    /// Seeker Genesis Token mints already seated (one person, one seat).
    pub sgt_mints: [Pubkey; MAX_SEATS],
    /// Contributions received for the current round.
    pub round_collected: u64,
    pub reserve: u64,
    /// Reserve at the moment the last round closed; shared at seal time.
    pub reserve_at_settle: u64,
    pub honest_at_settle: u8,
    pub vouch_total: u64,
    pub paid_out_total: u64,
    pub holdback_total: u64,
    pub covered_total: u64,
    pub shortfall_total: u64,
    pub defaults: u8,
    pub sealed: u8,
    pub vouches_open: u16,
    pub bump: u8,
}

impl Circle {
    pub fn join_index(&self, wallet: &Pubkey) -> Option<usize> {
        self.members[..self.joined as usize].iter().position(|m| m == wallet)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum SeatStatus {
    Waiting,
    Received,
    Defaulted,
    Sealed,
}

#[account]
#[derive(InitSpace)]
pub struct Seat {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub join_index: u8,
    /// Payout round (255 until the circle starts).
    pub turn: u8,
    pub status: SeatStatus,
    /// Defaulted at some point (stays true after sealing).
    pub defaulted: bool,
    /// Bit r set: the contribution for round r is in.
    pub paid_mask: u16,
    /// Bit r set: it came in after the deadline.
    pub late_mask: u16,
    /// Bit r set: it never came in and was covered for this seat.
    pub missed_mask: u16,
    /// Held back from this seat's pot; pays its remaining turns.
    pub holdback: u64,
    /// Own credit backing this seat's payout (released at seal).
    pub credit_used: u64,
    /// Cash other people vouched for this seat.
    pub vouch_in: u64,
    /// Vouched cash spent covering this seat.
    pub vouch_used: u64,
    pub pot: u64,
    pub received: u64,
    pub paid_total: u64,
    pub paid_on_time: u64,
    /// Contributions this seat skipped after taking the pot (the loss it caused).
    pub defaulted_amount: u64,
    pub sgt_mint: Pubkey,
    pub notch: Pubkey,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum VouchStatus {
    Pledged,
    Released,
}

/// Cash someone puts behind a member's seat. It stands in for the member's
/// future turns if they walk, and comes back when the circle ends.
#[account]
#[derive(InitSpace)]
pub struct Vouch {
    pub circle: Pubkey,
    pub voucher: Pubkey,
    pub vouchee: Pubkey,
    pub amount: u64,
    pub returned: u64,
    pub status: VouchStatus,
    pub created_at: i64,
    pub bump: u8,
}
