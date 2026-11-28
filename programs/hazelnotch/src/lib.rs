//! Hazelnotch — savings circles where every kept turn becomes credit.
//!
//! A circle of `size` members each pays `contribution` per round and one member
//! takes the pot each round. The classic failure of a rotating circle is the
//! member who takes the pot early and stops paying. Here the program holds back
//! whatever part of the recipient's remaining obligation is not backed by
//! credit they earned in earlier circles (or by cash someone vouched for them),
//! and that holdback pays their future turns. Every seat ends with a notch: a
//! Solana Attestation Service record signed by this program, which is both the
//! member's portable history and the credit the next circle prices from.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

pub mod constants;
pub mod error;
pub mod math;
pub mod sas;
pub mod seeker;
pub mod state;

use constants::*;
use error::HazelError;
use state::*;

declare_id!("FrWB9jjBG8oyi2ksqy2vaGmGHGRKkysszZZrHMM21eY9");

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct ConfigArgs {
    pub sas_credential: Pubkey,
    pub sas_schema: Pubkey,
    pub sgt_group: Pubkey,
    pub mints: [Pubkey; 4],
    pub fee_bps: u16,
    pub credit_ratio_bps: u16,
    pub default_penalty_bps: u16,
    pub grace_secs: i64,
    pub credit_cap: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct CircleArgs {
    pub id: u64,
    pub name: [u8; 32],
    pub contribution: u64,
    pub size: u8,
    pub period_secs: i64,
    pub require_seeker: bool,
}

#[program]
pub mod hazelnotch {
    use super::*;

    pub fn init_config(ctx: Context<InitConfig>, args: ConfigArgs) -> Result<()> {
        require!(args.fee_bps <= MAX_FEE_BPS, HazelError::FeeTooHigh);
        check_upgrade_authority(&ctx.accounts.program_data, &ctx.accounts.admin.key())?;
        let cfg = &mut ctx.accounts.config;
        cfg.admin = ctx.accounts.admin.key();
        apply_config(cfg, &args);
        cfg.circles_created = 0;
        cfg.notches_written = 0;
        cfg.bump = ctx.bumps.config;
        cfg.attester_bump = ctx.bumps.attester;
        Ok(())
    }

    pub fn update_config(ctx: Context<UpdateConfig>, args: ConfigArgs) -> Result<()> {
        require!(args.fee_bps <= MAX_FEE_BPS, HazelError::FeeTooHigh);
        apply_config(&mut ctx.accounts.config, &args);
        Ok(())
    }

    pub fn create_circle(ctx: Context<CreateCircle>, args: CircleArgs) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        let mint = &ctx.accounts.mint;
        require!(cfg.allows_mint(&mint.key()), HazelError::MintNotAllowed);
        require!(mint.decimals == STABLE_DECIMALS, HazelError::BadDecimals);
        require!(
            args.size >= MIN_SEATS && args.size as usize <= MAX_SEATS,
            HazelError::BadSize
        );
        require!(args.contribution > 0, HazelError::ZeroContribution);
        require!(args.period_secs >= 10, HazelError::PeriodTooShort);
        require!(args.period_secs <= MAX_PERIOD_SECS, HazelError::PeriodTooLong);
        if args.require_seeker {
            require!(cfg.sgt_group != Pubkey::default(), HazelError::SeekerRequired);
        }

        let now = Clock::get()?.unix_timestamp;
        let c = &mut ctx.accounts.circle;
        c.host = ctx.accounts.host.key();
        c.id = args.id;
        c.name = args.name;
        c.mint = mint.key();
        c.token_program = ctx.accounts.token_program.key();
        c.vault = ctx.accounts.vault.key();
        c.contribution = args.contribution;
        c.size = args.size;
        c.joined = 0;
        c.period_secs = args.period_secs;
        c.status = CircleStatus::Forming;
        c.round = 0;
        c.round_deadline = 0;
        c.created_at = now;
        c.started_at = 0;
        c.require_seeker = args.require_seeker;
        c.members = [Pubkey::default(); MAX_SEATS];
        c.order = [Pubkey::default(); MAX_SEATS];
        c.sgt_mints = [Pubkey::default(); MAX_SEATS];
        c.bump = ctx.bumps.circle;
        cfg.circles_created = cfg.circles_created.checked_add(1).ok_or(HazelError::Overflow)?;

        emit!(CircleCreated {
            circle: c.key(),
            host: c.host,
            mint: c.mint,
            contribution: c.contribution,
            size: c.size,
            period_secs: c.period_secs,
        });
        Ok(())
    }

    pub fn join_circle(ctx: Context<JoinCircle>) -> Result<()> {
        let wallet = ctx.accounts.member.key();
        let cfg = &ctx.accounts.config;
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Forming, HazelError::NotForming);
        require!(c.joined < c.size, HazelError::CircleFull);

        let mut sgt_mint = Pubkey::default();
        if c.require_seeker {
            let (Some(mint_ai), Some(acct_ai)) = (&ctx.accounts.sgt_mint, &ctx.accounts.sgt_account) else {
                return err!(HazelError::SeekerRequired);
            };
            seeker::verify_sgt(mint_ai, acct_ai, &wallet, &cfg.sgt_group)?;
            sgt_mint = mint_ai.key();
            require!(
                !c.sgt_mints[..c.joined as usize].contains(&sgt_mint),
                HazelError::SeekerTokenUsed
            );
        }

        let idx = c.joined as usize;
        c.members[idx] = wallet;
        c.sgt_mints[idx] = sgt_mint;
        c.joined += 1;

        let m = &mut ctx.accounts.member_record;
        if m.wallet == Pubkey::default() {
            m.wallet = wallet;
            m.bump = ctx.bumps.member_record;
        }
        m.circles_joined = m.circles_joined.saturating_add(1);

        let s = &mut ctx.accounts.seat;
        s.circle = c.key();
        s.member = wallet;
        s.join_index = idx as u8;
        s.turn = u8::MAX;
        s.status = SeatStatus::Waiting;
        s.sgt_mint = sgt_mint;
        s.bump = ctx.bumps.seat;

        emit!(MemberJoined {
            circle: c.key(),
            member: wallet,
            join_index: idx as u8,
            credit_available: cfg.available_credit(m),
            seeker: sgt_mint != Pubkey::default(),
        });
        Ok(())
    }

    /// Put cash behind someone's seat before the circle starts. It counts like
    /// credit when their payout is priced, covers their turns if they walk,
    /// and comes back when the circle ends.
    pub fn vouch(ctx: Context<VouchFor>, amount: u64) -> Result<()> {
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Forming, HazelError::NotForming);
        let seat = &mut ctx.accounts.seat;
        require_keys_neq!(seat.member, ctx.accounts.voucher.key(), HazelError::SelfVouch);
        let max = c.contribution.checked_mul(c.size as u64 - 1).ok_or(HazelError::Overflow)?;
        let new_total = seat.vouch_in.checked_add(amount).ok_or(HazelError::Overflow)?;
        require!(amount > 0 && new_total <= max, HazelError::BadVouch);

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.voucher_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.voucher.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        seat.vouch_in = new_total;
        c.vouch_total = c.vouch_total.checked_add(amount).ok_or(HazelError::Overflow)?;
        c.vouches_open = c.vouches_open.checked_add(1).ok_or(HazelError::Overflow)?;

        let v = &mut ctx.accounts.vouch;
        v.circle = c.key();
        v.voucher = ctx.accounts.voucher.key();
        v.vouchee = seat.member;
        v.amount = amount;
        v.returned = 0;
        v.status = VouchStatus::Pledged;
        v.created_at = Clock::get()?.unix_timestamp;
        v.bump = ctx.bumps.vouch;

        let vm = &mut ctx.accounts.voucher_record;
        if vm.wallet == Pubkey::default() {
            vm.wallet = ctx.accounts.voucher.key();
            vm.bump = ctx.bumps.voucher_record;
        }
        vm.vouches_given = vm.vouches_given.saturating_add(1);

        emit!(Vouched { circle: c.key(), voucher: v.voucher, vouchee: v.vouchee, amount });
        Ok(())
    }

    /// Fix the payout order and open round 0. The most trusted seat (earned
    /// credit plus vouched cash) goes first. Anyone can start a full circle;
    /// the host can start early with the members who joined.
    ///
    /// remaining_accounts: for every seat in join order, `[seat, member_record]`.
    pub fn start_circle<'info>(ctx: Context<'info, StartCircle<'info>>) -> Result<()> {
        let cfg = &ctx.accounts.config;
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Forming, HazelError::NotForming);
        if c.joined < c.size {
            require_keys_eq!(ctx.accounts.caller.key(), c.host, HazelError::NotHost);
            require!(c.joined >= MIN_SEATS, HazelError::BadSize);
            c.size = c.joined;
        }
        let n = c.joined as usize;
        let ra = ctx.remaining_accounts;
        require!(ra.len() == 2 * n, HazelError::SeatListMismatch);

        let circle_key = c.key();
        let mut seats: Vec<Account<'info, Seat>> = Vec::with_capacity(n);
        let mut scores: Vec<(u64, usize)> = Vec::with_capacity(n);
        for i in 0..n {
            let seat: Account<'info, Seat> = Account::try_from(&ra[2 * i])?;
            let member: Account<'info, Member> = Account::try_from(&ra[2 * i + 1])?;
            require_keys_eq!(seat.circle, circle_key, HazelError::SeatListMismatch);
            require_keys_eq!(seat.member, c.members[i], HazelError::SeatListMismatch);
            require_keys_eq!(member.wallet, c.members[i], HazelError::SeatListMismatch);
            let (expected, _) =
                Pubkey::find_program_address(&[SEED_MEMBER, c.members[i].as_ref()], &crate::ID);
            require_keys_eq!(member.key(), expected, HazelError::SeatListMismatch);
            require!(ra[2 * i].is_writable, HazelError::SeatListMismatch);
            let score = cfg.available_credit(&member).saturating_add(seat.vouch_in);
            scores.push((score, i));
            seats.push(seat);
        }
        // Highest trust first; join order breaks ties.
        scores.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        for (turn, (_, i)) in scores.iter().enumerate() {
            c.order[turn] = c.members[*i];
            seats[*i].turn = turn as u8;
        }
        for s in seats.iter() {
            s.exit(&crate::ID)?;
        }

        let now = Clock::get()?.unix_timestamp;
        c.status = CircleStatus::Active;
        c.round = 0;
        c.started_at = now;
        c.round_deadline = now + c.period_secs;
        c.round_collected = 0;

        emit!(CircleStarted { circle: circle_key, size: c.size, order: c.order, first_deadline: c.round_deadline });
        Ok(())
    }

    pub fn contribute(ctx: Context<Contribute>) -> Result<()> {
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Active, HazelError::NotActive);
        let s = &mut ctx.accounts.seat;
        require!(s.status != SeatStatus::Defaulted, HazelError::SeatDefaulted);
        let bit = 1u16 << c.round;
        require!(s.paid_mask & bit == 0, HazelError::AlreadyPaid);
        require!(s.holdback < c.contribution, HazelError::HoldbackCovers);

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.member_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.member.to_account_info(),
                },
            ),
            c.contribution,
            ctx.accounts.mint.decimals,
        )?;

        let now = Clock::get()?.unix_timestamp;
        let on_time = now <= c.round_deadline;
        s.paid_mask |= bit;
        s.paid_total = s.paid_total.checked_add(c.contribution).ok_or(HazelError::Overflow)?;
        if on_time {
            s.paid_on_time = s.paid_on_time.checked_add(c.contribution).ok_or(HazelError::Overflow)?;
        } else {
            s.late_mask |= bit;
        }
        c.round_collected = c.round_collected.checked_add(c.contribution).ok_or(HazelError::Overflow)?;

        emit!(Contributed {
            circle: c.key(),
            member: s.member,
            round: c.round,
            amount: c.contribution,
            on_time,
        });
        Ok(())
    }

    /// Close the current round and pay its recipient. Permissionless: anyone
    /// can turn the crank once every seat is paid (or covered by its holdback),
    /// or once the grace period after the deadline has passed.
    ///
    /// remaining_accounts: every seat, in join order (writable).
    pub fn close_round<'info>(ctx: Context<'info, CloseRound<'info>>) -> Result<()> {
        let cfg = &ctx.accounts.config;
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Active, HazelError::NotActive);
        let n = c.size as usize;
        let ra = ctx.remaining_accounts;
        require!(ra.len() == n, HazelError::SeatListMismatch);
        let circle_key = c.key();
        let round = c.round;
        let bit = 1u16 << round;
        let contribution = c.contribution;
        let now = Clock::get()?.unix_timestamp;
        let past_grace = now > c.round_deadline.saturating_add(cfg.grace_secs);

        let recipient = c.order[round as usize];
        let mut seats: Vec<Account<'info, Seat>> = Vec::with_capacity(n);
        for (i, ai) in ra.iter().enumerate() {
            let seat: Account<'info, Seat> = Account::try_from(ai)?;
            require_keys_eq!(seat.circle, circle_key, HazelError::SeatListMismatch);
            require_keys_eq!(seat.member, c.members[i], HazelError::SeatListMismatch);
            require!(ai.is_writable, HazelError::SeatListMismatch);
            seats.push(seat);
        }

        // Nothing moves while an honest member is still inside the window.
        let blocking = seats.iter().any(|s| {
            s.paid_mask & bit == 0
                && s.holdback < contribution
                && s.status != SeatStatus::Defaulted
        });
        require!(!blocking || past_grace, HazelError::RoundOpen);

        for s in seats.iter_mut() {
            if s.paid_mask & bit != 0 {
                continue;
            }
            if s.holdback >= contribution && s.status != SeatStatus::Defaulted {
                // The held-back pot pays this turn, on time.
                s.holdback -= contribution;
                s.paid_mask |= bit;
                s.paid_total += contribution;
                s.paid_on_time += contribution;
                c.holdback_total = c.holdback_total.saturating_sub(contribution);
                c.round_collected += contribution;
                emit!(Contributed { circle: circle_key, member: s.member, round, amount: contribution, on_time: true });
                continue;
            }
            if s.member == recipient && s.status == SeatStatus::Waiting {
                // The recipient's own turn this round comes out of their own
                // pot: they take one turn less. Late, not a default.
                s.paid_mask |= bit;
                s.late_mask |= bit;
                s.paid_total += contribution;
                continue;
            }
            // Missed: cover from what this seat left behind, then its vouchers,
            // then the reserve. Whatever is left is a real shortfall.
            let vouch_free = s.vouch_in - s.vouch_used;
            let cover = math::cover_missing(contribution, s.holdback, vouch_free, c.reserve);
            s.holdback -= cover.from_holdback;
            c.holdback_total = c.holdback_total.saturating_sub(cover.from_holdback);
            s.vouch_used += cover.from_vouch;
            c.reserve -= cover.from_reserve;
            let covered = contribution - cover.shortfall;
            c.round_collected += covered;
            c.covered_total += covered;
            c.shortfall_total += cover.shortfall;
            s.missed_mask |= bit;
            s.defaulted_amount += contribution;
            if s.status != SeatStatus::Defaulted {
                s.status = SeatStatus::Defaulted;
                s.defaulted = true;
                c.defaults += 1;
            }
            emit!(TurnCovered {
                circle: circle_key,
                member: s.member,
                round,
                from_holdback: cover.from_holdback,
                from_vouch: cover.from_vouch,
                from_reserve: cover.from_reserve,
                shortfall: cover.shortfall,
            });
        }

        // Pay this round's recipient.
        let ri = c.join_index(&recipient).ok_or(HazelError::WrongRecipient)?;
        require_keys_eq!(ctx.accounts.recipient_record.wallet, recipient, HazelError::WrongRecipient);
        require_keys_eq!(ctx.accounts.recipient_token.owner, recipient, HazelError::WrongRecipient);

        let pot = c.round_collected;
        let seat = &mut seats[ri];
        seat.pot = pot;
        if seat.status == SeatStatus::Defaulted {
            // A seat that walked before its turn forfeits the pot to the circle.
            c.reserve += pot;
            emit!(PotWithheld { circle: circle_key, member: recipient, round, pot });
        } else {
            let member = &mut ctx.accounts.recipient_record;
            let available = cfg.available_credit(member);
            let vouch_free = seat.vouch_in - seat.vouch_used;
            let p = math::split_pot(pot, c.size, round, contribution, available, vouch_free, cfg.fee_bps)
                .ok_or(HazelError::Overflow)?;
            c.reserve += p.fee;
            seat.holdback += p.holdback;
            c.holdback_total += p.holdback;
            seat.credit_used = p.from_credit;
            member.credit_in_use = member.credit_in_use.checked_add(p.from_credit).ok_or(HazelError::Overflow)?;
            seat.received = p.upfront;
            seat.status = SeatStatus::Received;
            c.paid_out_total += p.upfront;

            if p.upfront > 0 {
                let host = c.host;
                let id = c.id.to_le_bytes();
                let bump = [c.bump];
                let seeds: &[&[u8]] = &[SEED_CIRCLE, host.as_ref(), &id, &bump];
                token_interface::transfer_checked(
                    CpiContext::new_with_signer(
                        ctx.accounts.token_program.key(),
                        TransferChecked {
                            from: ctx.accounts.vault.to_account_info(),
                            mint: ctx.accounts.mint.to_account_info(),
                            to: ctx.accounts.recipient_token.to_account_info(),
                            authority: c.to_account_info(),
                        },
                        &[seeds],
                    ),
                    p.upfront,
                    ctx.accounts.mint.decimals,
                )?;
            }
            emit!(PotPaid {
                circle: circle_key,
                member: recipient,
                round,
                pot,
                upfront: p.upfront,
                holdback: p.holdback,
                fee: p.fee,
                from_credit: p.from_credit,
                from_vouch: p.from_vouch,
                upfront_bps: math::upfront_bps(p.upfront, pot),
            });
        }

        for s in seats.iter() {
            s.exit(&crate::ID)?;
        }

        c.round_collected = 0;
        c.round += 1;
        if c.round as usize == n {
            c.status = CircleStatus::Settling;
            c.reserve_at_settle = c.reserve;
            c.honest_at_settle = seats.iter().filter(|s| !s.defaulted).count() as u8;
            emit!(CircleSettling { circle: circle_key, reserve: c.reserve, shortfall: c.shortfall_total });
        } else {
            c.round_deadline = now + c.period_secs;
        }
        Ok(())
    }

    /// Settle one seat: hand back anything left in its holdback plus its share
    /// of the reserve and fold the circle into the member's record. Money never
    /// waits on the attestation: the notch is written by `write_notch`.
    pub fn seal_seat(ctx: Context<SealSeat>) -> Result<()> {
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Settling, HazelError::NotSettling);
        let s = &mut ctx.accounts.seat;
        require!(s.status != SeatStatus::Sealed, HazelError::AlreadySealed);
        check_token_account(&ctx.accounts.member_token, &c.mint, &s.member, &c.token_program)?;

        let mut refund = s.holdback;
        if !s.defaulted && c.honest_at_settle > 0 {
            let share = c.reserve_at_settle / c.honest_at_settle as u64;
            let share = share.min(c.reserve);
            c.reserve -= share;
            refund += share;
        }
        c.holdback_total = c.holdback_total.saturating_sub(s.holdback);
        s.holdback = 0;
        if refund > 0 {
            let host = c.host;
            let id = c.id.to_le_bytes();
            let bump = [c.bump];
            let seeds: &[&[u8]] = &[SEED_CIRCLE, host.as_ref(), &id, &bump];
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.member_token.to_account_info(),
                        authority: c.to_account_info(),
                    },
                    &[seeds],
                ),
                refund,
                STABLE_DECIMALS,
            )?;
        }

        let cfg = &ctx.accounts.config;
        let m = &mut ctx.accounts.member_record;
        let kept = (s.paid_mask & !s.late_mask & !s.missed_mask).count_ones();
        let late = (s.late_mask & !s.missed_mask).count_ones();
        let missed = s.missed_mask.count_ones();
        m.credit_in_use = m.credit_in_use.saturating_sub(s.credit_used);
        m.turns_kept = m.turns_kept.saturating_add(kept);
        m.turns_late = m.turns_late.saturating_add(late);
        m.turns_missed = m.turns_missed.saturating_add(missed);
        m.paid_on_time = m.paid_on_time.saturating_add(s.paid_on_time);
        m.paid_total = m.paid_total.saturating_add(s.paid_total);
        if s.defaulted {
            m.defaults = m.defaults.saturating_add(1);
            m.defaulted_amount = m.defaulted_amount.saturating_add(s.defaulted_amount);
        } else {
            m.circles_completed = m.circles_completed.saturating_add(1);
        }

        s.status = SeatStatus::Sealed;
        s.notch = sas::attestation_address(&cfg.sas_credential, &cfg.sas_schema, &s.key());
        c.sealed += 1;
        if c.sealed == c.size && c.vouches_open == 0 {
            c.status = CircleStatus::Closed;
        }
        emit!(SeatSealed { circle: c.key(), member: s.member, refund, credit_line: cfg.credit_line(m) });
        Ok(())
    }

    /// Write a sealed seat's notch through the Solana Attestation Service.
    /// Permissionless and separate from `seal_seat`, so funds never depend on
    /// the attestation; SAS itself refuses a second notch for the same seat.
    pub fn write_notch(ctx: Context<WriteNotch>) -> Result<()> {
        let c = &ctx.accounts.circle;
        let s = &ctx.accounts.seat;
        require!(s.status == SeatStatus::Sealed, HazelError::SeatNotSealed);
        let cfg = &mut ctx.accounts.config;
        let expected = sas::attestation_address(&cfg.sas_credential, &cfg.sas_schema, &s.key());
        require_keys_eq!(ctx.accounts.attestation.key(), expected, HazelError::BadAttestation);

        let m = &mut ctx.accounts.member_record;
        let kept = (s.paid_mask & !s.late_mask & !s.missed_mask).count_ones();
        let line = cfg.credit_line(m);
        let notch = sas::NotchData {
            subject: s.member,
            circle: c.key(),
            turns_kept: kept as u16,
            turns_due: c.size as u16,
            paid: s.paid_total,
            credit_line: line,
            upfront_bps: math::upfront_bps(s.received, s.pot),
            defaulted: s.defaulted,
            sealed_at: Clock::get()?.unix_timestamp,
        };
        let attester_bump = [cfg.attester_bump];
        let attester_seeds: &[&[u8]] = &[SEED_ATTESTER, &attester_bump];
        sas::create_attestation(
            &ctx.accounts.sas_program.to_account_info(),
            &ctx.accounts.payer.to_account_info(),
            &ctx.accounts.attester.to_account_info(),
            &ctx.accounts.credential.to_account_info(),
            &ctx.accounts.schema.to_account_info(),
            &ctx.accounts.attestation.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            &s.key(),
            &notch.encode(),
            attester_seeds,
        )?;

        m.notches = m.notches.saturating_add(1);
        m.last_notch = expected;
        cfg.notches_written = cfg.notches_written.saturating_add(1);
        emit!(NotchCut {
            circle: c.key(),
            member: s.member,
            notch: expected,
            turns_kept: kept as u16,
            turns_due: c.size as u16,
            defaulted: s.defaulted,
            credit_line: line,
        });
        Ok(())
    }

    /// Give a vouch back while the circle is still forming: the host can do it
    /// any time, anyone can once the circle has sat unstarted for three days.
    /// Vouched cash can never be stranded by a circle that never starts.
    pub fn refund_forming_vouch(ctx: Context<RefundFormingVouch>) -> Result<()> {
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Forming, HazelError::NotForming);
        let now = Clock::get()?.unix_timestamp;
        let expired = now > c.created_at.saturating_add(FORMING_TTL_SECS);
        require!(ctx.accounts.caller.key() == c.host || expired, HazelError::NotHost);
        let v = &mut ctx.accounts.vouch;
        require!(v.status == VouchStatus::Pledged, HazelError::VouchSettled);

        let host = c.host;
        let id = c.id.to_le_bytes();
        let bump = [c.bump];
        let seeds: &[&[u8]] = &[SEED_CIRCLE, host.as_ref(), &id, &bump];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.voucher_token.to_account_info(),
                    authority: c.to_account_info(),
                },
                &[seeds],
            ),
            v.amount,
            STABLE_DECIMALS,
        )?;
        let seat = &mut ctx.accounts.seat;
        seat.vouch_in = seat.vouch_in.saturating_sub(v.amount);
        c.vouch_total = c.vouch_total.saturating_sub(v.amount);
        c.vouches_open = c.vouches_open.saturating_sub(1);
        v.returned = v.amount;
        v.status = VouchStatus::Released;
        emit!(VouchReleased { circle: c.key(), voucher: v.voucher, vouchee: v.vouchee, amount: v.amount, returned: v.amount });
        Ok(())
    }

    /// Pay this round's turn from the seat's inbox: a token account owned by
    /// the seat PDA that anyone can send to from any wallet, exchange or
    /// payment app — a parent paying a student's turn by email, for example.
    /// Permissionless: whoever cranks it only moves exactly one turn from the
    /// inbox into the vault. Anything above one turn stays as prepaid turns.
    pub fn pay_from_inbox(ctx: Context<PayFromInbox>) -> Result<()> {
        let c = &mut ctx.accounts.circle;
        require!(c.status == CircleStatus::Active, HazelError::NotActive);
        let s = &mut ctx.accounts.seat;
        require!(s.status != SeatStatus::Defaulted, HazelError::SeatDefaulted);
        let bit = 1u16 << c.round;
        require!(s.paid_mask & bit == 0, HazelError::AlreadyPaid);
        require!(s.holdback < c.contribution, HazelError::HoldbackCovers);
        let seat_key = s.key();
        check_inbox(&ctx.accounts.inbox, &c.mint, &seat_key, &c.token_program)?;
        let balance = {
            let d = ctx.accounts.inbox.try_borrow_data()?;
            u64::from_le_bytes(d[64..72].try_into().unwrap())
        };
        require!(balance >= c.contribution, HazelError::InboxShort);

        let circle_key = c.key();
        let member = s.member;
        let bump = [s.bump];
        let seeds: &[&[u8]] = &[SEED_SEAT, circle_key.as_ref(), member.as_ref(), &bump];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.inbox.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: s.to_account_info(),
                },
                &[seeds],
            ),
            c.contribution,
            STABLE_DECIMALS,
        )?;

        let now = Clock::get()?.unix_timestamp;
        let on_time = now <= c.round_deadline;
        s.paid_mask |= bit;
        s.paid_total = s.paid_total.checked_add(c.contribution).ok_or(HazelError::Overflow)?;
        if on_time {
            s.paid_on_time = s.paid_on_time.checked_add(c.contribution).ok_or(HazelError::Overflow)?;
        } else {
            s.late_mask |= bit;
        }
        c.round_collected = c.round_collected.checked_add(c.contribution).ok_or(HazelError::Overflow)?;

        emit!(PaidFromInbox { circle: circle_key, member, round: c.round, amount: c.contribution, on_time, left: balance - c.contribution });
        Ok(())
    }

    /// The seat holder takes back whatever is sitting in their inbox.
    pub fn withdraw_inbox(ctx: Context<WithdrawInbox>, amount: u64) -> Result<()> {
        let c = &ctx.accounts.circle;
        let s = &ctx.accounts.seat;
        check_inbox(&ctx.accounts.inbox, &c.mint, &s.key(), &c.token_program)?;
        let circle_key = c.key();
        let member = s.member;
        let bump = [s.bump];
        let seeds: &[&[u8]] = &[SEED_SEAT, circle_key.as_ref(), member.as_ref(), &bump];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.inbox.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.member_token.to_account_info(),
                    authority: s.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            STABLE_DECIMALS,
        )?;
        Ok(())
    }

    /// Return a voucher's cash once the seat they backed is sealed, minus
    /// whatever it had to cover.
    pub fn release_vouch(ctx: Context<ReleaseVouch>) -> Result<()> {
        let c = &mut ctx.accounts.circle;
        require!(
            c.status == CircleStatus::Settling || c.status == CircleStatus::Closed,
            HazelError::NotSettling
        );
        let s = &ctx.accounts.seat;
        require!(s.status == SeatStatus::Sealed, HazelError::SeatNotSealed);
        let v = &mut ctx.accounts.vouch;
        require!(v.status == VouchStatus::Pledged, HazelError::VouchSettled);

        // Losses are shared across everyone who vouched for this seat, pro rata.
        let returned = if s.vouch_in == 0 {
            0
        } else {
            (v.amount as u128 * (s.vouch_in - s.vouch_used) as u128 / s.vouch_in as u128) as u64
        };
        if returned > 0 {
            let host = c.host;
            let id = c.id.to_le_bytes();
            let bump = [c.bump];
            let seeds: &[&[u8]] = &[SEED_CIRCLE, host.as_ref(), &id, &bump];
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.voucher_token.to_account_info(),
                        authority: c.to_account_info(),
                    },
                    &[seeds],
                ),
                returned,
                ctx.accounts.mint.decimals,
            )?;
        }
        v.returned = returned;
        v.status = VouchStatus::Released;
        if returned < v.amount {
            let vm = &mut ctx.accounts.voucher_record;
            vm.vouches_burned = vm.vouches_burned.saturating_add(1);
        }
        c.vouches_open = c.vouches_open.saturating_sub(1);
        if c.sealed == c.size && c.vouches_open == 0 {
            c.status = CircleStatus::Closed;
        }
        emit!(VouchReleased { circle: c.key(), voucher: v.voucher, vouchee: v.vouchee, amount: v.amount, returned });
        Ok(())
    }
}

/// The config can only be created by the program's upgrade authority, read
/// straight from the upgradeable loader's ProgramData account.
fn check_upgrade_authority(program_data: &AccountInfo, admin: &Pubkey) -> Result<()> {
    let (expected, _) = Pubkey::find_program_address(&[crate::ID.as_ref()], &UPGRADEABLE_LOADER_ID);
    require_keys_eq!(program_data.key(), expected, HazelError::NotAdmin);
    require_keys_eq!(*program_data.owner, UPGRADEABLE_LOADER_ID, HazelError::NotAdmin);
    let d = program_data.try_borrow_data()?;
    // UpgradeableLoaderState::ProgramData = tag u32 (3), slot u64, Option<Pubkey>
    require!(d.len() >= 45 && d[0..4] == 3u32.to_le_bytes() && d[12] == 1, HazelError::NotAdmin);
    require_keys_eq!(Pubkey::new_from_array(d[13..45].try_into().unwrap()), *admin, HazelError::NotAdmin);
    Ok(())
}

/// The seat's inbox: a token account for the circle mint whose owner is the
/// seat PDA itself.
fn check_inbox(ai: &AccountInfo, mint: &Pubkey, seat: &Pubkey, token_program: &Pubkey) -> Result<()> {
    require_keys_eq!(*ai.owner, *token_program, HazelError::BadInbox);
    let data = ai.try_borrow_data()?;
    require!(data.len() >= 165, HazelError::BadInbox);
    require_keys_eq!(Pubkey::new_from_array(data[0..32].try_into().unwrap()), *mint, HazelError::BadInbox);
    require_keys_eq!(Pubkey::new_from_array(data[32..64].try_into().unwrap()), *seat, HazelError::BadInbox);
    Ok(())
}

/// Checks a raw SPL / Token-2022 account: owned by `token_program`, holding
/// `mint`, belonging to `holder`.
fn check_token_account(ai: &AccountInfo, mint: &Pubkey, holder: &Pubkey, token_program: &Pubkey) -> Result<()> {
    require_keys_eq!(*ai.owner, *token_program, HazelError::WrongRecipient);
    let data = ai.try_borrow_data()?;
    require!(data.len() >= 165, HazelError::WrongRecipient);
    require_keys_eq!(Pubkey::new_from_array(data[0..32].try_into().unwrap()), *mint, HazelError::WrongRecipient);
    require_keys_eq!(Pubkey::new_from_array(data[32..64].try_into().unwrap()), *holder, HazelError::WrongRecipient);
    Ok(())
}

fn apply_config(cfg: &mut Config, a: &ConfigArgs) {
    cfg.sas_credential = a.sas_credential;
    cfg.sas_schema = a.sas_schema;
    cfg.sgt_group = a.sgt_group;
    cfg.mints = a.mints;
    cfg.fee_bps = a.fee_bps;
    cfg.credit_ratio_bps = a.credit_ratio_bps;
    cfg.default_penalty_bps = a.default_penalty_bps;
    cfg.grace_secs = a.grace_secs;
    cfg.credit_cap = a.credit_cap;
}

// ───────────────────────────── accounts ─────────────────────────────

#[derive(Accounts)]
pub struct InitConfig<'info> {
    /// Must be the program's upgrade authority, so nobody can claim the
    /// config between deploy and setup.
    #[account(mut)]
    pub admin: Signer<'info>,
    /// CHECK: this program's ProgramData account; address, owner and upgrade
    /// authority are checked in the handler.
    pub program_data: UncheckedAccount<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [SEED_CONFIG], bump)]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: signer-only PDA; the SAS credential lists it as authorized signer.
    #[account(seeds = [SEED_ATTESTER], bump)]
    pub attester: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [SEED_CONFIG], bump = config.bump, has_one = admin @ HazelError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
}

#[derive(Accounts)]
#[instruction(args: CircleArgs)]
pub struct CreateCircle<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(mut, seeds = [SEED_CONFIG], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        init,
        payer = host,
        space = 8 + Circle::INIT_SPACE,
        seeds = [SEED_CIRCLE, host.key().as_ref(), &args.id.to_le_bytes()],
        bump
    )]
    pub circle: Box<Account<'info, Circle>>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = host,
        associated_token::mint = mint,
        associated_token::authority = circle,
        associated_token::token_program = token_program
    )]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinCircle<'info> {
    #[account(mut)]
    pub member: Signer<'info>,
    #[account(seeds = [SEED_CONFIG], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        init,
        payer = member,
        space = 8 + Seat::INIT_SPACE,
        seeds = [SEED_SEAT, circle.key().as_ref(), member.key().as_ref()],
        bump
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(
        init_if_needed,
        payer = member,
        space = 8 + Member::INIT_SPACE,
        seeds = [SEED_MEMBER, member.key().as_ref()],
        bump
    )]
    pub member_record: Box<Account<'info, Member>>,
    /// CHECK: Seeker Genesis Token mint, verified in `seeker::verify_sgt`.
    pub sgt_mint: Option<UncheckedAccount<'info>>,
    /// CHECK: the member's SGT token account, verified in `seeker::verify_sgt`.
    pub sgt_account: Option<UncheckedAccount<'info>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct VouchFor<'info> {
    #[account(mut)]
    pub voucher: Signer<'info>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        mut,
        seeds = [SEED_SEAT, circle.key().as_ref(), seat.member.as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(
        init,
        payer = voucher,
        space = 8 + Vouch::INIT_SPACE,
        seeds = [SEED_VOUCH, circle.key().as_ref(), voucher.key().as_ref(), seat.member.as_ref()],
        bump
    )]
    pub vouch: Box<Account<'info, Vouch>>,
    #[account(
        init_if_needed,
        payer = voucher,
        space = 8 + Member::INIT_SPACE,
        seeds = [SEED_MEMBER, voucher.key().as_ref()],
        bump
    )]
    pub voucher_record: Box<Account<'info, Member>>,
    #[account(mut, token::mint = mint, token::authority = voucher, token::token_program = token_program)]
    pub voucher_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = circle.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = circle.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = circle.token_program)]
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct StartCircle<'info> {
    pub caller: Signer<'info>,
    #[account(seeds = [SEED_CONFIG], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
}

#[derive(Accounts)]
pub struct Contribute<'info> {
    pub member: Signer<'info>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        mut,
        seeds = [SEED_SEAT, circle.key().as_ref(), member.key().as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(mut, token::mint = mint, token::authority = member, token::token_program = token_program)]
    pub member_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = circle.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = circle.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = circle.token_program)]
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct CloseRound<'info> {
    pub cranker: Signer<'info>,
    #[account(seeds = [SEED_CONFIG], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        mut,
        seeds = [SEED_MEMBER, recipient_record.wallet.as_ref()],
        bump = recipient_record.bump
    )]
    pub recipient_record: Box<Account<'info, Member>>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub recipient_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = circle.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = circle.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = circle.token_program)]
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct SealSeat<'info> {
    pub payer: Signer<'info>,
    #[account(seeds = [SEED_CONFIG], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        mut,
        seeds = [SEED_SEAT, circle.key().as_ref(), seat.member.as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(
        mut,
        seeds = [SEED_MEMBER, seat.member.as_ref()],
        bump = member_record.bump
    )]
    pub member_record: Box<Account<'info, Member>>,
    /// CHECK: the member's token account for the circle mint; owner, mint and
    /// holder are checked in the handler.
    #[account(mut)]
    pub member_token: UncheckedAccount<'info>,
    /// CHECK: the circle vault (address pinned).
    #[account(mut, address = circle.vault)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: the circle mint (address pinned).
    #[account(address = circle.mint)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: the circle's token program (address pinned).
    #[account(address = circle.token_program)]
    pub token_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct WriteNotch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [SEED_CONFIG], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        seeds = [SEED_SEAT, circle.key().as_ref(), seat.member.as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(
        mut,
        seeds = [SEED_MEMBER, seat.member.as_ref()],
        bump = member_record.bump
    )]
    pub member_record: Box<Account<'info, Member>>,
    /// CHECK: signer-only PDA that SAS recognises as the notch writer.
    #[account(seeds = [SEED_ATTESTER], bump = config.attester_bump)]
    pub attester: UncheckedAccount<'info>,
    /// CHECK: must be the configured SAS credential; SAS validates its contents.
    #[account(address = config.sas_credential)]
    pub credential: UncheckedAccount<'info>,
    /// CHECK: must be the configured SAS schema; SAS validates its contents.
    #[account(address = config.sas_schema)]
    pub schema: UncheckedAccount<'info>,
    /// CHECK: address checked against the SAS PDA derivation in the handler.
    #[account(mut)]
    pub attestation: UncheckedAccount<'info>,
    /// CHECK: the Solana Attestation Service program.
    #[account(address = SAS_PROGRAM_ID)]
    pub sas_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RefundFormingVouch<'info> {
    pub caller: Signer<'info>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        mut,
        seeds = [SEED_SEAT, circle.key().as_ref(), vouch.vouchee.as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(
        mut,
        seeds = [SEED_VOUCH, circle.key().as_ref(), vouch.voucher.as_ref(), vouch.vouchee.as_ref()],
        bump = vouch.bump,
        has_one = circle
    )]
    pub vouch: Box<Account<'info, Vouch>>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = vouch.voucher,
        token::token_program = token_program
    )]
    pub voucher_token: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: the circle vault (address pinned).
    #[account(mut, address = circle.vault)]
    pub vault: UncheckedAccount<'info>,
    #[account(address = circle.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = circle.token_program)]
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct PayFromInbox<'info> {
    pub cranker: Signer<'info>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        mut,
        seeds = [SEED_SEAT, circle.key().as_ref(), seat.member.as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    /// CHECK: token account owned by the seat PDA, checked in the handler.
    #[account(mut)]
    pub inbox: UncheckedAccount<'info>,
    /// CHECK: the circle vault (address pinned).
    #[account(mut, address = circle.vault)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: the circle mint (address pinned).
    #[account(address = circle.mint)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: the circle's token program (address pinned).
    #[account(address = circle.token_program)]
    pub token_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct WithdrawInbox<'info> {
    pub member: Signer<'info>,
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        seeds = [SEED_SEAT, circle.key().as_ref(), member.key().as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    /// CHECK: token account owned by the seat PDA, checked in the handler.
    #[account(mut)]
    pub inbox: UncheckedAccount<'info>,
    #[account(mut, token::mint = mint, token::authority = member, token::token_program = token_program)]
    pub member_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = circle.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = circle.token_program)]
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct ReleaseVouch<'info> {
    pub cranker: Signer<'info>,
    #[account(mut)]
    pub circle: Box<Account<'info, Circle>>,
    #[account(
        seeds = [SEED_SEAT, circle.key().as_ref(), vouch.vouchee.as_ref()],
        bump = seat.bump,
        has_one = circle
    )]
    pub seat: Box<Account<'info, Seat>>,
    #[account(
        mut,
        seeds = [SEED_VOUCH, circle.key().as_ref(), vouch.voucher.as_ref(), vouch.vouchee.as_ref()],
        bump = vouch.bump,
        has_one = circle
    )]
    pub vouch: Box<Account<'info, Vouch>>,
    #[account(
        mut,
        seeds = [SEED_MEMBER, vouch.voucher.as_ref()],
        bump = voucher_record.bump
    )]
    pub voucher_record: Box<Account<'info, Member>>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = vouch.voucher,
        token::token_program = token_program
    )]
    pub voucher_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = circle.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = circle.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(address = circle.token_program)]
    pub token_program: Interface<'info, TokenInterface>,
}

// ───────────────────────────── events ─────────────────────────────

#[event]
pub struct CircleCreated {
    pub circle: Pubkey,
    pub host: Pubkey,
    pub mint: Pubkey,
    pub contribution: u64,
    pub size: u8,
    pub period_secs: i64,
}

#[event]
pub struct MemberJoined {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub join_index: u8,
    pub credit_available: u64,
    pub seeker: bool,
}

#[event]
pub struct Vouched {
    pub circle: Pubkey,
    pub voucher: Pubkey,
    pub vouchee: Pubkey,
    pub amount: u64,
}

#[event]
pub struct CircleStarted {
    pub circle: Pubkey,
    pub size: u8,
    pub order: [Pubkey; MAX_SEATS],
    pub first_deadline: i64,
}

#[event]
pub struct Contributed {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub round: u8,
    pub amount: u64,
    pub on_time: bool,
}

#[event]
pub struct TurnCovered {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub round: u8,
    pub from_holdback: u64,
    pub from_vouch: u64,
    pub from_reserve: u64,
    pub shortfall: u64,
}

#[event]
pub struct PotPaid {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub round: u8,
    pub pot: u64,
    pub upfront: u64,
    pub holdback: u64,
    pub fee: u64,
    pub from_credit: u64,
    pub from_vouch: u64,
    pub upfront_bps: u16,
}

#[event]
pub struct PotWithheld {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub round: u8,
    pub pot: u64,
}

#[event]
pub struct CircleSettling {
    pub circle: Pubkey,
    pub reserve: u64,
    pub shortfall: u64,
}

#[event]
pub struct NotchCut {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub notch: Pubkey,
    pub turns_kept: u16,
    pub turns_due: u16,
    pub defaulted: bool,
    pub credit_line: u64,
}

#[event]
pub struct SeatSealed {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub refund: u64,
    pub credit_line: u64,
}

#[event]
pub struct PaidFromInbox {
    pub circle: Pubkey,
    pub member: Pubkey,
    pub round: u8,
    pub amount: u64,
    pub on_time: bool,
    pub left: u64,
}

#[event]
pub struct VouchReleased {
    pub circle: Pubkey,
    pub voucher: Pubkey,
    pub vouchee: Pubkey,
    pub amount: u64,
    pub returned: u64,
}
