//! Pure arithmetic behind every payout. Kept free of account types so the same
//! numbers can be checked in unit tests, the simulator and the SDK.

use crate::constants::BPS;

/// Credit a member has earned: a share of everything they ever paid on time,
/// capped, minus a penalty for every dollar they walked away from.
pub fn credit_line(
    paid_on_time: u64,
    defaulted_amount: u64,
    ratio_bps: u16,
    penalty_bps: u16,
    cap: u64,
) -> u64 {
    let earned = (paid_on_time as u128 * ratio_bps as u128 / BPS as u128).min(cap as u128) as u64;
    let penalty = (defaulted_amount as u128 * penalty_bps as u128 / BPS as u128).min(u64::MAX as u128) as u64;
    earned.saturating_sub(penalty)
}

/// Credit still free to back a new payout.
pub fn available_credit(line: u64, in_use: u64) -> u64 {
    line.saturating_sub(in_use)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Payout {
    /// What the recipient still owes the circle after taking the pot.
    pub remaining_obligation: u64,
    /// Part of that obligation backed by the recipient's own earned credit.
    pub from_credit: u64,
    /// Part backed by cash other people vouched for this seat.
    pub from_vouch: u64,
    /// Part kept in the vault; it pays the recipient's future turns.
    pub holdback: u64,
    /// Goes to the circle reserve.
    pub fee: u64,
    /// Paid to the recipient now.
    pub upfront: u64,
}

/// Split a pot for the recipient of round `round` (0-based) in a circle of
/// `size` seats contributing `contribution` each.
///
/// The recipient keeps owing `(size - 1 - round) * contribution`. Whatever part
/// of that is not backed by earned credit or vouched cash is held back from the
/// pot and auto-pays those future turns, so the members still waiting can never
/// lose more than the recipient's earned credit.
pub fn split_pot(
    pot: u64,
    size: u8,
    round: u8,
    contribution: u64,
    available_credit: u64,
    vouch_free: u64,
    fee_bps: u16,
) -> Option<Payout> {
    let turns_left = (size as u64).checked_sub(1)?.checked_sub(round as u64)?;
    let remaining_obligation = turns_left.checked_mul(contribution)?;
    let fee = (pot as u128 * fee_bps as u128 / BPS as u128) as u64;
    let from_credit = remaining_obligation.min(available_credit);
    let from_vouch = (remaining_obligation - from_credit).min(vouch_free);
    let holdback = remaining_obligation - from_credit - from_vouch;
    // A thin pot (after a default shortfall) can never pay out more than it holds.
    let after_fee = pot.checked_sub(fee)?;
    let holdback = holdback.min(after_fee);
    let upfront = after_fee - holdback;
    Some(Payout { remaining_obligation, from_credit, from_vouch, holdback, fee, upfront })
}

/// How a missing contribution gets covered, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Cover {
    pub from_holdback: u64,
    pub from_vouch: u64,
    pub from_reserve: u64,
    pub shortfall: u64,
}

pub fn cover_missing(missing: u64, holdback: u64, vouch_free: u64, reserve: u64) -> Cover {
    let from_holdback = missing.min(holdback);
    let left = missing - from_holdback;
    let from_vouch = left.min(vouch_free);
    let left = left - from_vouch;
    let from_reserve = left.min(reserve);
    let shortfall = left - from_reserve;
    Cover { from_holdback, from_vouch, from_reserve, shortfall }
}

/// Share of the pot paid out immediately, in basis points.
pub fn upfront_bps(upfront: u64, pot: u64) -> u16 {
    if pot == 0 {
        return 0;
    }
    ((upfront as u128 * BPS as u128) / pot as u128).min(BPS as u128) as u16
}

#[cfg(test)]
mod tests {
    use super::*;

    const C: u64 = 50_000_000; // 50 USDC

    #[test]
    fn first_timer_gets_only_what_they_are_owed_back() {
        // 8 seats, round 0, no credit, no vouches: everything owed is held back.
        let p = split_pot(8 * C, 8, 0, C, 0, 0, 100).unwrap();
        assert_eq!(p.remaining_obligation, 7 * C);
        assert_eq!(p.holdback, 7 * C);
        assert_eq!(p.fee, 4_000_000);
        assert_eq!(p.upfront, 8 * C - 4_000_000 - 7 * C);
    }

    #[test]
    fn earned_credit_moves_pot_up_front() {
        // One prior 8-seat circle paid on time at 50% ratio -> 200 USDC of credit.
        let line = credit_line(8 * C, 0, 5_000, 20_000, u64::MAX);
        assert_eq!(line, 4 * C);
        let p = split_pot(8 * C, 8, 0, C, line, 0, 100).unwrap();
        assert_eq!(p.from_credit, 4 * C);
        assert_eq!(p.holdback, 3 * C);
        assert_eq!(p.upfront, 8 * C - 4_000_000 - 3 * C);
    }

    #[test]
    fn vouches_stack_after_credit() {
        let p = split_pot(8 * C, 8, 0, C, 2 * C, 3 * C, 0).unwrap();
        assert_eq!(p.from_credit, 2 * C);
        assert_eq!(p.from_vouch, 3 * C);
        assert_eq!(p.holdback, 2 * C);
        assert_eq!(p.upfront, 6 * C);
    }

    #[test]
    fn last_round_owes_nothing() {
        let p = split_pot(8 * C, 8, 7, C, 0, 0, 100).unwrap();
        assert_eq!(p.remaining_obligation, 0);
        assert_eq!(p.holdback, 0);
        assert_eq!(p.upfront, 8 * C - 4_000_000);
    }

    #[test]
    fn thin_pot_never_overpays() {
        let p = split_pot(C, 8, 0, C, 0, 0, 0).unwrap();
        assert_eq!(p.holdback, C);
        assert_eq!(p.upfront, 0);
    }

    #[test]
    fn defaults_cost_twice_what_they_took() {
        assert_eq!(credit_line(10 * C, C, 5_000, 20_000, u64::MAX), 3 * C);
        assert_eq!(credit_line(2 * C, 5 * C, 5_000, 20_000, u64::MAX), 0);
    }

    #[test]
    fn cap_applies_before_penalty() {
        assert_eq!(credit_line(100 * C, 0, 5_000, 20_000, 10 * C), 10 * C);
        assert_eq!(credit_line(100 * C, C, 5_000, 20_000, 10 * C), 8 * C);
    }

    #[test]
    fn cover_order_is_holdback_vouch_reserve() {
        let c = cover_missing(C, C / 2, C / 4, C / 8);
        assert_eq!(c, Cover { from_holdback: C / 2, from_vouch: C / 4, from_reserve: C / 8, shortfall: C / 8 });
        let c = cover_missing(C, 2 * C, 0, 0);
        assert_eq!(c.from_holdback, C);
        assert_eq!(c.shortfall, 0);
    }

    #[test]
    fn upfront_share() {
        assert_eq!(upfront_bps(50, 100), 5_000);
        assert_eq!(upfront_bps(0, 0), 0);
    }
}
