mod common;

use common::*;
use hazelnotch::constants::*;
use hazelnotch::state::{CircleStatus, SeatStatus, VouchStatus};
use solana_address::Address;
use solana_keypair::Keypair;
use solana_signer::Signer;

const C: u64 = 50 * USD;

fn members(env: &mut Env, n: usize, funds: u64) -> Vec<Keypair> {
    (0..n)
        .map(|_| {
            let k = env.user();
            env.fund(&k.pubkey(), funds);
            k
        })
        .collect()
}

/// A first circle: nobody has credit, so every early recipient's remaining
/// turns are held back and paid automatically. Nobody can walk with the pot.
#[test]
fn first_circle_holds_back_what_is_still_owed() {
    let mut env = Env::new();
    let ms = members(&mut env, 4, 1_000 * USD);
    let host = &ms[0];
    let circle = env.create_circle(host, C, 4, 60, false).unwrap();
    for m in &ms {
        env.join(&circle, m).unwrap();
    }
    let cu = env.start(&circle, host).unwrap();
    println!("start_circle CU: {cu}");
    let c = env.circle(&circle);
    assert_eq!(c.status, CircleStatus::Active);
    // No credit anywhere: join order is payout order.
    for (i, m) in ms.iter().enumerate() {
        assert_eq!(ap(&m.pubkey()), c.order[i]);
    }

    // Round 0: everybody pays, the first recipient gets 200 - 2 fee - 150 held back.
    for m in &ms {
        env.contribute(&circle, m).unwrap();
    }
    Env::expect_err(env.contribute(&circle, &ms[1]), "AlreadyPaid");
    let before = env.balance(&env.ata(&ms[0].pubkey()));
    let cu = env.close_round(&circle, &ms[2]).unwrap();
    println!("close_round CU: {cu}");
    let got = env.balance(&env.ata(&ms[0].pubkey())) - before;
    assert_eq!(got, 4 * C - 2 * USD - 3 * C);
    let s0 = env.seat(&circle, &ms[0].pubkey());
    assert_eq!(s0.holdback, 3 * C);
    assert_eq!(s0.status, SeatStatus::Received);

    // Round 1: seat 0 cannot pay again by hand; its holdback covers the turn.
    Env::expect_err(env.contribute(&circle, &ms[0]), "HoldbackCovers");
    for m in &ms[1..] {
        env.contribute(&circle, m).unwrap();
    }
    env.close_round(&circle, &ms[3]).unwrap();
    assert_eq!(env.seat(&circle, &ms[0].pubkey()).holdback, 2 * C);

    env.run_rounds(&circle, &ms.iter().collect::<Vec<_>>(), &[], &ms[1]);
    let c = env.circle(&circle);
    assert_eq!(c.status, CircleStatus::Settling);
    assert_eq!(c.shortfall_total, 0);
    assert_eq!(c.defaults, 0);
    // Last recipient owes nothing more, so takes the whole pot minus the fee.
    let last = env.seat(&circle, &ms[3].pubkey());
    assert_eq!(last.received, 4 * C - 2 * USD);
    assert_eq!(last.holdback, 0);

    // Seal: each seat gets its share of the reserve and a notch written by SAS.
    let before = env.balance(&env.ata(&ms[1].pubkey()));
    let cu = env.seal(&circle, &ms[1].pubkey(), &ms[1]).unwrap();
    println!("seal_seat CU: {cu}");
    assert_eq!(env.balance(&env.ata(&ms[1].pubkey())) - before, 2 * USD);
    for m in [&ms[0], &ms[2], &ms[3]] {
        env.seal(&circle, &m.pubkey(), &ms[1]).unwrap();
    }
    // Closed circles refuse any further sealing.
    Env::expect_err(env.seal(&circle, &ms[0].pubkey(), &ms[1]), "NotSettling");
    assert_eq!(env.circle(&circle).status, CircleStatus::Closed);
    assert_eq!(env.balance(&a(&env.circle(&circle).vault)), 0, "vault fully paid out");

    // The notch lives in the SAS program, signed by our attester PDA.
    let notch = env.svm.get_account(&env.notch_key(&circle, &ms[0].pubkey())).unwrap();
    assert_eq!(notch.owner, sas_id());
    let data = &notch.data;
    // disc(1) nonce(32) credential(32) schema(32) data_len(4) data… signer(32)
    assert_eq!(&data[1..33], env.seat_key(&circle, &ms[0].pubkey()).as_ref());
    assert_eq!(&data[33..65], env.credential.as_ref());
    assert_eq!(&data[65..97], env.schema.as_ref());
    let len = u32::from_le_bytes(data[97..101].try_into().unwrap()) as usize;
    assert_eq!(len, 103);
    let body = &data[101..101 + len];
    assert_eq!(&body[4..36], ms[0].pubkey().as_ref());
    assert_eq!(&body[40..72], circle.as_ref());
    assert_eq!(u16::from_le_bytes(body[72..74].try_into().unwrap()), 4, "turns kept");
    assert_eq!(u64::from_le_bytes(body[76..84].try_into().unwrap()), 4 * C, "paid");
    assert_eq!(u64::from_le_bytes(body[84..92].try_into().unwrap()), 2 * C, "credit line after");
    assert_eq!(body[94], 0, "not defaulted");
    assert_eq!(&data[101 + len..101 + len + 32], env.attester.as_ref(), "signed by the program");

    let rec = env.member(&ms[0].pubkey());
    assert_eq!(rec.circles_completed, 1);
    assert_eq!(rec.turns_kept, 4);
    assert_eq!(rec.paid_on_time, 4 * C);
    assert_eq!(rec.credit_in_use, 0);
    assert_eq!(rec.notches, 1);
    assert_eq!(env.config().notches_written, 4);
}

/// The second circle prices from the first: veterans go first and get more of
/// the pot up front; a newcomer goes last.
#[test]
fn notches_move_the_pot_up_front() {
    let mut env = Env::new();
    let vets = members(&mut env, 4, 2_000 * USD);
    let host = &vets[0];
    let first = env.create_circle(host, C, 4, 60, false).unwrap();
    for m in &vets {
        env.join(&first, m).unwrap();
    }
    env.start(&first, host).unwrap();
    env.run_rounds(&first, &vets.iter().collect::<Vec<_>>(), &[], host);
    env.seal_all(&first, host);

    let newcomer = members(&mut env, 1, 2_000 * USD).pop().unwrap();
    let second = env.create_circle(host, C, 5, 60, false).unwrap();
    env.join(&second, &newcomer).unwrap(); // joins first, still goes last
    for m in &vets {
        env.join(&second, m).unwrap();
    }
    env.start(&second, host).unwrap();
    let c = env.circle(&second);
    assert_eq!(c.order[4], ap(&newcomer.pubkey()), "no notches, last turn");
    assert_eq!(c.order[0], ap(&vets[0].pubkey()));

    let mut all: Vec<&Keypair> = vets.iter().collect();
    all.push(&newcomer);
    for m in &all {
        env.contribute(&second, m).unwrap();
    }
    let before = env.balance(&env.ata(&vets[0].pubkey()));
    env.close_round(&second, host).unwrap();
    let got = env.balance(&env.ata(&vets[0].pubkey())) - before;
    // pot 250, fee 2.5, owes 200, credit 100 -> holdback 100 -> 147.5 up front
    // (a first-timer in the same seat would get 47.5).
    assert_eq!(got, 5 * C - 2_500_000 - 2 * C);
    let s = env.seat(&second, &vets[0].pubkey());
    assert_eq!(s.credit_used, 2 * C);
    assert_eq!(env.member(&vets[0].pubkey()).credit_in_use, 2 * C);

    env.run_rounds(&second, &all, &[], host);
    env.seal_all(&second, host);
    let rec = env.member(&vets[0].pubkey());
    assert_eq!(rec.credit_in_use, 0, "credit released at seal");
    assert_eq!(rec.circles_completed, 2);
    assert_eq!(rec.notches, 2);
}

/// Someone walks after taking the pot. Their vouched cash covers the turns
/// they skip, honest members still get full pots, the default is written into
/// their notch and the voucher loses what they pledged.
#[test]
fn a_walk_is_covered_and_recorded() {
    let mut env = Env::new();
    let ms = members(&mut env, 3, 1_000 * USD);
    let voucher = members(&mut env, 1, 1_000 * USD).pop().unwrap();
    let host = &ms[0];
    let walker = &ms[2];
    let circle = env.create_circle(host, C, 3, 60, false).unwrap();
    for m in &ms {
        env.join(&circle, m).unwrap();
    }
    Env::expect_err(env.vouch(&circle, walker, &walker.pubkey(), C), "SelfVouch");
    Env::expect_err(env.vouch(&circle, &voucher, &walker.pubkey(), 3 * C), "BadVouch");
    env.vouch(&circle, &voucher, &walker.pubkey(), 2 * C).unwrap();
    env.start(&circle, host).unwrap();
    let c = env.circle(&circle);
    assert_eq!(c.order[0], ap(&walker.pubkey()), "vouched cash puts them first");

    for m in &ms {
        env.contribute(&circle, m).unwrap();
    }
    let before = env.balance(&env.ata(&walker.pubkey()));
    env.close_round(&circle, host).unwrap();
    // owes 100, fully backed by the vouch: 150 - 1.5 fee up front, nothing held back.
    assert_eq!(env.balance(&env.ata(&walker.pubkey())) - before, 3 * C - 1_500_000);

    // Round 1: the walker never pays. The crank must wait for the grace period.
    env.contribute(&circle, &ms[0]).unwrap();
    env.contribute(&circle, &ms[1]).unwrap();
    Env::expect_err(env.close_round(&circle, host), "RoundOpen");
    env.advance(60 + 31);
    let before = env.balance(&env.ata(&ms[0].pubkey()));
    env.close_round(&circle, host).unwrap();
    let paid = env.balance(&env.ata(&ms[0].pubkey())) - before;
    // ms[0] takes round 1 and still owes round 2 (50) with no credit -> held
    // back. The pot is whole because the walker's vouch covered their turn.
    assert_eq!(paid, 3 * C - 1_500_000 - C);
    let w = env.seat(&circle, &walker.pubkey());
    assert_eq!(w.status, SeatStatus::Defaulted);
    assert_eq!(w.vouch_used, C);

    env.run_rounds(&circle, &ms.iter().collect::<Vec<_>>(), &[walker.pubkey()], host);
    let c = env.circle(&circle);
    assert_eq!(c.shortfall_total, 0, "honest members lost nothing");
    assert_eq!(c.defaults, 1);
    Env::expect_err(env.release_vouch(&circle, &voucher.pubkey(), &walker.pubkey(), host), "SeatNotSealed");

    env.seal_all(&circle, host);
    let rec = env.member(&walker.pubkey());
    assert_eq!(rec.defaults, 1);
    assert_eq!(rec.defaulted_amount, 2 * C);
    assert_eq!(rec.paid_on_time, C);
    assert_eq!(rec.circles_completed, 0);
    let cfg = env.config();
    assert_eq!(cfg.credit_line(&rec), 0, "walking costs twice what was taken");
    let notch = env.svm.get_account(&env.notch_key(&circle, &walker.pubkey())).unwrap();
    assert_eq!(notch.data[101 + 94], 1, "default written into the notch");

    let before = env.balance(&env.ata(&voucher.pubkey()));
    env.release_vouch(&circle, &voucher.pubkey(), &walker.pubkey(), host).unwrap();
    assert_eq!(env.balance(&env.ata(&voucher.pubkey())), before, "the vouch paid for the walk");
    let v = env.vouch_acc(&circle, &voucher.pubkey(), &walker.pubkey());
    assert_eq!(v.status, VouchStatus::Released);
    assert_eq!(env.member(&voucher.pubkey()).vouches_burned, 1);
    assert_eq!(env.circle(&circle).status, CircleStatus::Closed);
}

/// A vouch that is never touched comes back in full.
#[test]
fn unused_vouch_comes_back() {
    let mut env = Env::new();
    let ms = members(&mut env, 3, 1_000 * USD);
    let voucher = members(&mut env, 1, 1_000 * USD).pop().unwrap();
    let circle = env.create_circle(&ms[0], C, 3, 60, false).unwrap();
    for m in &ms {
        env.join(&circle, m).unwrap();
    }
    env.vouch(&circle, &voucher, &ms[1].pubkey(), C).unwrap();
    env.start(&circle, &ms[0]).unwrap();
    env.run_rounds(&circle, &ms.iter().collect::<Vec<_>>(), &[], &ms[0]);
    env.seal_all(&circle, &ms[0]);
    let before = env.balance(&env.ata(&voucher.pubkey()));
    env.release_vouch(&circle, &voucher.pubkey(), &ms[1].pubkey(), &ms[0]).unwrap();
    assert_eq!(env.balance(&env.ata(&voucher.pubkey())) - before, C);
    assert_eq!(env.member(&voucher.pubkey()).vouches_burned, 0);
}

#[test]
fn guards() {
    let mut env = Env::new();
    let ms = members(&mut env, 3, 1_000 * USD);
    let host = &ms[0];

    // Only allowlisted 6-decimal stablecoins.
    let other = Address::new_unique();
    let saved = env.mint;
    env.mint = other;
    env.make_mint(other, 6);
    Env::expect_err(env.create_circle(host, C, 3, 60, false), "MintNotAllowed");
    env.mint = saved;
    Env::expect_err(env.create_circle(host, C, 1, 60, false), "BadSize");
    Env::expect_err(env.create_circle(host, C, 13, 60, false), "BadSize");
    Env::expect_err(env.create_circle(host, 0, 3, 60, false), "ZeroContribution");
    Env::expect_err(env.create_circle(host, C, 3, 5, false), "PeriodTooShort");
    Env::expect_err(env.create_circle(host, C, 3, 31 * 24 * 3600, false), "PeriodTooLong");
    Env::expect_err(env.create_circle(host, C, 3, 60, true), "SeekerRequired");

    // Fees are capped at 5%.
    let mut args = env.config_args(Address::default());
    args.fee_bps = 900;
    Env::expect_err(env.update_config(args), "FeeTooHigh");

    let circle = env.create_circle(host, C, 3, 60, false).unwrap();
    env.join(&circle, &ms[1]).unwrap();
    Env::expect_err(env.start(&circle, &ms[1]), "NotHost");
    Env::expect_err(env.contribute(&circle, &ms[1]), "NotActive");
    env.join(&circle, &ms[0]).unwrap();
    // Host can start early with two members; size shrinks to fit.
    env.start(&circle, host).unwrap();
    assert_eq!(env.circle(&circle).size, 2);
    Env::expect_err(env.join(&circle, &ms[2]), "NotForming");
}

/// One Seeker, one seat: the program reads the Seeker Genesis Token's group
/// straight from the Token-2022 mint.
#[test]
fn seeker_gate() {
    let mut env = Env::new();
    let group = Address::new_unique();
    let args = env.config_args(group);
    env.update_config(args).unwrap();
    let ms = members(&mut env, 3, 1_000 * USD);
    let circle = env.create_circle(&ms[0], C, 3, 60, true).unwrap();

    let t22 = addr("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
    let make_sgt = |env: &mut Env, owner: &Address, group: &Address| -> (Address, Address) {
        let mint = Address::new_unique();
        let mut d = vec![0u8; 166];
        d[45] = 1;
        d[165] = 1; // account type: mint
        d.extend_from_slice(&23u16.to_le_bytes());
        d.extend_from_slice(&72u16.to_le_bytes());
        d.extend_from_slice(mint.as_ref());
        d.extend_from_slice(group.as_ref());
        d.extend_from_slice(&7u64.to_le_bytes());
        env.svm
            .set_account(mint, solana_account::Account { lamports: 3_000_000, data: d, owner: t22, executable: false, rent_epoch: 0 })
            .unwrap();
        let acct = Address::new_unique();
        let mut d = vec![0u8; 165];
        d[0..32].copy_from_slice(mint.as_ref());
        d[32..64].copy_from_slice(owner.as_ref());
        d[64..72].copy_from_slice(&1u64.to_le_bytes());
        d[108] = 1;
        env.svm
            .set_account(acct, solana_account::Account { lamports: 2_100_000, data: d, owner: t22, executable: false, rent_epoch: 0 })
            .unwrap();
        (mint, acct)
    };

    Env::expect_err(env.join(&circle, &ms[0]), "SeekerRequired");
    let fake = make_sgt(&mut env, &ms[0].pubkey(), &Address::new_unique());
    Env::expect_err(env.join_with(&circle, &ms[0], Some(fake)), "BadSeekerToken");
    let real = make_sgt(&mut env, &ms[0].pubkey(), &group);
    env.join_with(&circle, &ms[0], Some(real)).unwrap();
    assert!(env.seat(&circle, &ms[0].pubkey()).sgt_mint == ap(&real.0));
    // Someone else presenting a token they do not hold is refused.
    Env::expect_err(env.join_with(&circle, &ms[1], Some(real)), "BadSeekerToken");
    let second = make_sgt(&mut env, &ms[1].pubkey(), &group);
    env.join_with(&circle, &ms[1], Some(second)).unwrap();
    // The first token moved to a third wallet still cannot take a second seat.
    let moved = Address::new_unique();
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(real.0.as_ref());
    d[32..64].copy_from_slice(ms[2].pubkey().as_ref());
    d[64..72].copy_from_slice(&1u64.to_le_bytes());
    d[108] = 1;
    env.svm
        .set_account(moved, solana_account::Account { lamports: 2_100_000, data: d, owner: t22, executable: false, rent_epoch: 0 })
        .unwrap();
    Env::expect_err(env.join_with(&circle, &ms[2], Some((real.0, moved))), "SeekerTokenUsed");
}

/// Anyone can pay a member's turn by sending to the seat's inbox — a token
/// account owned by the seat PDA. The crank moves exactly one turn per round.
#[test]
fn turns_paid_from_the_seat_inbox() {
    let mut env = Env::new();
    let ms = members(&mut env, 3, 1_000 * USD);
    let circle = env.create_circle(&ms[0], C, 3, 60, false).unwrap();
    for m in &ms {
        env.join(&circle, m).unwrap();
    }
    env.start(&circle, &ms[0]).unwrap();

    // A relative sends 2.5 turns to ms[2]'s seat inbox from somewhere else.
    let seat = env.seat_key(&circle, &ms[2].pubkey());
    let inbox = env.fund_owner(&seat, 2 * C + C / 2);
    assert_eq!(inbox, env.inbox(&circle, &ms[2].pubkey()));

    // A token account owned by someone else is not this seat's inbox.
    let stranger = env.fund(&ms[1].pubkey(), 1_000 * USD);
    Env::expect_err(env.pay_from_inbox(&circle, &ms[2].pubkey(), stranger, &ms[0]), "BadInbox");

    for m in &ms[..2] {
        env.contribute(&circle, m).unwrap();
    }
    env.pay_from_inbox(&circle, &ms[2].pubkey(), inbox, &ms[0]).unwrap();
    Env::expect_err(env.pay_from_inbox(&circle, &ms[2].pubkey(), inbox, &ms[0]), "AlreadyPaid");
    assert_eq!(env.balance(&inbox), C + C / 2);
    let s = env.seat(&circle, &ms[2].pubkey());
    assert_eq!(s.paid_on_time, C);
    env.close_round(&circle, &ms[0]).unwrap();

    // Round 2: prepaid from the same inbox.
    for m in &ms[..2] {
        let s = env.seat(&circle, &m.pubkey());
        if s.holdback < C {
            env.contribute(&circle, m).unwrap();
        }
    }
    env.pay_from_inbox(&circle, &ms[2].pubkey(), inbox, &ms[1]).unwrap();
    env.close_round(&circle, &ms[0]).unwrap();

    // Round 3: only half a turn left in the inbox.
    Env::expect_err(env.pay_from_inbox(&circle, &ms[2].pubkey(), inbox, &ms[0]), "InboxShort");

    // The seat holder can take the remainder back; nobody else can.
    Env::expect_err(env.withdraw_inbox(&circle, &ms[1], C / 2), "");
    let before = env.balance(&env.ata(&ms[2].pubkey()));
    env.withdraw_inbox(&circle, &ms[2], C / 2).unwrap();
    assert_eq!(env.balance(&env.ata(&ms[2].pubkey())) - before, C / 2);
    assert_eq!(env.balance(&inbox), 0);
}

/// A recipient who misses their own round only takes one turn less: their pot
/// pays their own turn. Nobody else is short and it is not a default.
#[test]
fn missing_your_own_turn_costs_one_turn_not_the_pot() {
    let mut env = Env::new();
    let ms = members(&mut env, 3, 1_000 * USD);
    let circle = env.create_circle(&ms[0], C, 3, 60, false).unwrap();
    for m in &ms {
        env.join(&circle, m).unwrap();
    }
    env.start(&circle, &ms[0]).unwrap();
    // Round 1 belongs to ms[0]; only the others pay.
    env.contribute(&circle, &ms[1]).unwrap();
    env.contribute(&circle, &ms[2]).unwrap();
    Env::expect_err(env.close_round(&circle, &ms[1]), "RoundOpen");
    env.advance(60 + 31);
    let before = env.balance(&env.ata(&ms[0].pubkey()));
    env.close_round(&circle, &ms[1]).unwrap();
    let s = env.seat(&circle, &ms[0].pubkey());
    assert!(!s.defaulted, "missing your own turn is not a walk");
    assert_eq!(s.status, SeatStatus::Received);
    assert_eq!(s.pot, 2 * C, "the pot is two turns: their own came out of it");
    // pot 100, fee 1, still owes 100 with no credit -> held back 99 (all it can)
    assert_eq!(env.balance(&env.ata(&ms[0].pubkey())) - before, s.received);
    let c = env.circle(&circle);
    assert_eq!(c.shortfall_total, 0);
    assert_eq!(c.defaults, 0);
}

/// Vouched cash can always come back from a circle that never starts: the host
/// any time, anyone after three days.
#[test]
fn vouch_comes_back_from_a_circle_that_never_starts() {
    let mut env = Env::new();
    let ms = members(&mut env, 2, 1_000 * USD);
    let voucher = members(&mut env, 1, 1_000 * USD).pop().unwrap();
    let stranger = env.user();
    let circle = env.create_circle(&ms[0], C, 3, 60, false).unwrap();
    env.join(&circle, &ms[1]).unwrap();
    env.vouch(&circle, &voucher, &ms[1].pubkey(), C).unwrap();
    let before = env.balance(&env.ata(&voucher.pubkey()));
    Env::expect_err(env.refund_forming_vouch(&circle, &voucher.pubkey(), &ms[1].pubkey(), &stranger), "NotHost");
    env.advance(3 * 24 * 3600 + 1);
    env.refund_forming_vouch(&circle, &voucher.pubkey(), &ms[1].pubkey(), &stranger).unwrap();
    assert_eq!(env.balance(&env.ata(&voucher.pubkey())) - before, C);
    assert_eq!(env.seat(&circle, &ms[1].pubkey()).vouch_in, 0);
    assert_eq!(env.circle(&circle).vouches_open, 0);
    Env::expect_err(env.refund_forming_vouch(&circle, &voucher.pubkey(), &ms[1].pubkey(), &ms[0]), "VouchSettled");
}

/// Sealing moves the money; the notch is written separately. A failed or
/// missing attestation can never hold anyone's refund hostage.
#[test]
fn a_notch_failure_never_locks_funds() {
    let mut env = Env::new();
    let ms = members(&mut env, 2, 1_000 * USD);
    let circle = env.create_circle(&ms[0], C, 2, 60, false).unwrap();
    for m in &ms {
        env.join(&circle, m).unwrap();
    }
    env.start(&circle, &ms[0]).unwrap();
    env.run_rounds(&circle, &ms.iter().collect::<Vec<_>>(), &[], &ms[0]);
    Env::expect_err(env.write_notch(&circle, &ms[0].pubkey(), &ms[0], env.schema), "SeatNotSealed");
    for m in &ms {
        env.seal_only(&circle, &m.pubkey(), &ms[1]).unwrap();
    }
    assert_eq!(env.circle(&circle).status, CircleStatus::Closed);
    assert_eq!(env.balance(&a(&env.circle(&circle).vault)), 0, "every dollar out before any notch exists");
    // A wrong schema is refused, the right one works, and only once.
    Env::expect_err(env.write_notch(&circle, &ms[0].pubkey(), &ms[0], Address::new_unique()), "");
    env.write_notch(&circle, &ms[0].pubkey(), &ms[0], env.schema).unwrap();
    assert!(env.write_notch(&circle, &ms[0].pubkey(), &ms[1], env.schema).is_err());
    assert_eq!(env.member(&ms[0].pubkey()).notches, 1);
    assert_eq!(env.config().notches_written, 1);
}
