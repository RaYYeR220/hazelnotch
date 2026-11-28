#![allow(dead_code)]
//! Test harness: the real program binary and the real Solana Attestation
//! Service binary (dumped from devnet) running inside LiteSVM.

use anchor_lang::{prelude::Pubkey as APubkey, AccountDeserialize, InstructionData, ToAccountMetas};
use hazelnotch::constants::*;
use hazelnotch::state::{Circle, Config, Member, Seat, Vouch};
use hazelnotch::{CircleArgs, ConfigArgs};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

pub const USD: u64 = 1_000_000;
pub const TOKEN_PROGRAM: &str = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
pub const ATA_PROGRAM: &str = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
pub const SYSTEM_PROGRAM: &str = "11111111111111111111111111111111";
pub const UPGRADEABLE_LOADER: &str = "BPFLoaderUpgradeab1e11111111111111111111111";

pub fn a(p: &APubkey) -> Address {
    Address::new_from_array(p.to_bytes())
}
pub fn ap(p: &Address) -> APubkey {
    APubkey::new_from_array(p.to_bytes())
}
pub fn addr(s: &str) -> Address {
    s.parse().unwrap()
}

pub fn program_id() -> Address {
    a(&hazelnotch::ID)
}
pub fn sas_id() -> Address {
    a(&SAS_PROGRAM_ID)
}

pub fn pda(seeds: &[&[u8]], program: &Address) -> Address {
    Address::find_program_address(seeds, program).0
}

pub struct Env {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub mint: Address,
    pub credential: Address,
    pub schema: Address,
    pub config: Address,
    pub attester: Address,
    pub next_circle_id: u64,
}

pub fn ix<D: InstructionData, M: ToAccountMetas>(data: D, metas: M, extra: Vec<AccountMeta>) -> Instruction {
    let mut accounts: Vec<AccountMeta> = metas
        .to_account_metas(None)
        .into_iter()
        .map(|m| AccountMeta { pubkey: a(&m.pubkey), is_signer: m.is_signer, is_writable: m.is_writable })
        .collect();
    accounts.extend(extra);
    Instruction { program_id: program_id(), accounts, data: data.data() }
}

impl Env {
    pub fn new() -> Self {
        let mut svm = LiteSVM::new();
        let root = env!("CARGO_MANIFEST_DIR");
        svm.add_program_from_file(program_id(), format!("{root}/../../target/deploy/hazelnotch.so")).unwrap();
        svm.add_program_from_file(sas_id(), format!("{root}/../fixtures/sas.so")).unwrap();
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        let mut env = Env {
            svm,
            admin,
            mint: Address::new_unique(),
            credential: Address::default(),
            schema: Address::default(),
            config: pda(&[SEED_CONFIG], &program_id()),
            attester: pda(&[SEED_ATTESTER], &program_id()),
            next_circle_id: 1,
        };
        env.make_mint(env.mint, STABLE_DECIMALS);
        env.setup_sas();
        env.init_config(Address::default());
        env.set_time(1_764_000_000);
        env
    }

    pub fn set_time(&mut self, ts: i64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp = ts;
        self.svm.set_sysvar(&clock);
    }
    pub fn now(&self) -> i64 {
        let clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp
    }
    pub fn advance(&mut self, secs: i64) {
        let t = self.now() + secs;
        self.set_time(t);
        self.svm.expire_blockhash();
    }

    pub fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<u64, String> {
        let payer = signers[0].pubkey();
        let msg = Message::new_with_blockhash(ixs, Some(&payer), &self.svm.latest_blockhash());
        let tx = Transaction::new(signers, msg, self.svm.latest_blockhash());
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        match res {
            Ok(meta) => Ok(meta.compute_units_consumed),
            Err(e) => Err(format!("{:?}\n{}", e.err, e.meta.logs.join("\n"))),
        }
    }

    pub fn user(&mut self) -> Keypair {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        k
    }

    // ── SPL fixtures, packed by hand ──

    pub fn make_mint(&mut self, mint: Address, decimals: u8) {
        let mut d = vec![0u8; 82];
        d[0..4].copy_from_slice(&1u32.to_le_bytes());
        d[4..36].copy_from_slice(self.admin.pubkey().as_ref());
        d[36..44].copy_from_slice(&(1_000_000_000 * USD).to_le_bytes());
        d[44] = decimals;
        d[45] = 1;
        self.svm
            .set_account(mint, Account { lamports: 1_461_600, data: d, owner: addr(TOKEN_PROGRAM), executable: false, rent_epoch: 0 })
            .unwrap();
    }

    pub fn ata(&self, owner: &Address) -> Address {
        pda(&[owner.as_ref(), addr(TOKEN_PROGRAM).as_ref(), self.mint.as_ref()], &addr(ATA_PROGRAM))
    }

    pub fn fund(&mut self, owner: &Address, amount: u64) -> Address {
        let ata = self.ata(owner);
        let mut d = vec![0u8; 165];
        d[0..32].copy_from_slice(self.mint.as_ref());
        d[32..64].copy_from_slice(owner.as_ref());
        d[64..72].copy_from_slice(&amount.to_le_bytes());
        d[108] = 1; // initialized
        self.svm
            .set_account(ata, Account { lamports: 2_039_280, data: d, owner: addr(TOKEN_PROGRAM), executable: false, rent_epoch: 0 })
            .unwrap();
        ata
    }

    /// Token account for the circle mint owned by `owner` (an ATA, works for PDAs too).
    pub fn fund_owner(&mut self, owner: &Address, amount: u64) -> Address {
        self.fund(owner, amount)
    }

    pub fn inbox(&self, circle: &Address, member: &Address) -> Address {
        self.ata(&self.seat_key(circle, member))
    }

    pub fn pay_from_inbox(&mut self, circle: &Address, member: &Address, inbox: Address, cranker: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::PayFromInbox {},
            hazelnotch::accounts::PayFromInbox {
                cranker: ap(&cranker.pubkey()),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, member)),
                inbox: ap(&inbox),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
            },
            vec![],
        );
        self.send(&[i], &[cranker])
    }

    pub fn withdraw_inbox(&mut self, circle: &Address, m: &Keypair, amount: u64) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::WithdrawInbox { amount },
            hazelnotch::accounts::WithdrawInbox {
                member: ap(&m.pubkey()),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, &m.pubkey())),
                inbox: ap(&self.inbox(circle, &m.pubkey())),
                member_token: ap(&self.ata(&m.pubkey())),
                mint: c.mint,
                token_program: c.token_program,
            },
            vec![],
        );
        self.send(&[i], &[m])
    }

    pub fn balance(&self, token_account: &Address) -> u64 {
        let acc = self.svm.get_account(token_account).unwrap();
        u64::from_le_bytes(acc.data[64..72].try_into().unwrap())
    }

    // ── SAS credential + schema, created through the real SAS program ──

    fn setup_sas(&mut self) {
        let admin = self.admin.insecure_clone();
        let name = b"hazelnotch";
        self.credential = pda(&[b"credential", admin.pubkey().as_ref(), name], &sas_id());
        let mut data = vec![0u8];
        data.extend_from_slice(&(name.len() as u32).to_le_bytes());
        data.extend_from_slice(name);
        data.extend_from_slice(&1u32.to_le_bytes());
        data.extend_from_slice(self.attester.as_ref());
        let create_cred = Instruction {
            program_id: sas_id(),
            accounts: vec![
                AccountMeta::new(admin.pubkey(), true),
                AccountMeta::new(self.credential, false),
                AccountMeta::new_readonly(admin.pubkey(), true),
                AccountMeta::new_readonly(addr(SYSTEM_PROGRAM), false),
            ],
            data,
        };
        self.send(&[create_cred], &[&admin]).expect("credential");

        let sname = b"notch";
        self.schema = pda(&[b"schema", self.credential.as_ref(), sname, &[1]], &sas_id());
        let desc = b"One kept (or broken) seat in a Hazelnotch savings circle";
        let mut data = vec![1u8];
        data.extend_from_slice(&(sname.len() as u32).to_le_bytes());
        data.extend_from_slice(sname);
        data.extend_from_slice(&(desc.len() as u32).to_le_bytes());
        data.extend_from_slice(desc);
        data.extend_from_slice(&(hazelnotch::sas::NOTCH_LAYOUT.len() as u32).to_le_bytes());
        data.extend_from_slice(&hazelnotch::sas::NOTCH_LAYOUT);
        data.extend_from_slice(&(hazelnotch::sas::NOTCH_FIELDS.len() as u32).to_le_bytes());
        for f in hazelnotch::sas::NOTCH_FIELDS {
            data.extend_from_slice(&(f.len() as u32).to_le_bytes());
            data.extend_from_slice(f.as_bytes());
        }
        let create_schema = Instruction {
            program_id: sas_id(),
            accounts: vec![
                AccountMeta::new(admin.pubkey(), true),
                AccountMeta::new_readonly(admin.pubkey(), true),
                AccountMeta::new_readonly(self.credential, false),
                AccountMeta::new(self.schema, false),
                AccountMeta::new_readonly(addr(SYSTEM_PROGRAM), false),
            ],
            data,
        };
        self.send(&[create_schema], &[&admin]).expect("schema");
    }

    pub fn config_args(&self, sgt_group: Address) -> ConfigArgs {
        let mut mints = [APubkey::default(); 4];
        mints[0] = ap(&self.mint);
        ConfigArgs {
            sas_credential: ap(&self.credential),
            sas_schema: ap(&self.schema),
            sgt_group: ap(&sgt_group),
            mints,
            fee_bps: 100,
            credit_ratio_bps: 5_000,
            default_penalty_bps: 20_000,
            grace_secs: 30,
            credit_cap: 500 * USD,
        }
    }

    pub fn program_data(&self) -> Address {
        pda(&[program_id().as_ref()], &addr(UPGRADEABLE_LOADER))
    }

    /// LiteSVM deploys with no upgrade authority; give it one, as a real deploy has.
    fn set_upgrade_authority(&mut self, authority: &Address) {
        let pd = self.program_data();
        let mut acc = self.svm.get_account(&pd).expect("programdata");
        // ProgramData { slot: u64, upgrade_authority_address: Option<Pubkey> } after a u32 tag
        acc.data[12] = 1;
        acc.data[13..45].copy_from_slice(authority.as_ref());
        self.svm.set_account(pd, acc).unwrap();
    }

    pub fn init_config_as(&mut self, who: &Keypair, sgt_group: Address) -> Result<u64, String> {
        let i = ix(
            hazelnotch::instruction::InitConfig { args: self.config_args(sgt_group) },
            hazelnotch::accounts::InitConfig {
                admin: ap(&who.pubkey()),
                program_data: ap(&self.program_data()),
                config: ap(&self.config),
                attester: ap(&self.attester),
                system_program: ap(&addr(SYSTEM_PROGRAM)),
            },
            vec![],
        );
        self.send(&[i], &[who])
    }

    fn init_config(&mut self, sgt_group: Address) {
        let admin = self.admin.insecure_clone();
        self.set_upgrade_authority(&admin.pubkey());
        // Someone who is not the upgrade authority cannot claim the config.
        let squatter = self.user();
        let err = self.init_config_as(&squatter, sgt_group).unwrap_err();
        assert!(err.contains("NotAdmin"), "{err}");
        self.init_config_as(&admin, sgt_group).expect("init config");
    }

    pub fn update_config(&mut self, args: ConfigArgs) -> Result<u64, String> {
        let admin = self.admin.insecure_clone();
        let i = ix(
            hazelnotch::instruction::UpdateConfig { args },
            hazelnotch::accounts::UpdateConfig { admin: ap(&admin.pubkey()), config: ap(&self.config) },
            vec![],
        );
        self.send(&[i], &[&admin])
    }

    // ── reads ──

    pub fn read<T: AccountDeserialize>(&self, key: &Address) -> T {
        let acc = self.svm.get_account(key).expect("account");
        T::try_deserialize(&mut acc.data.as_slice()).expect("deserialize")
    }
    pub fn circle(&self, c: &Address) -> Circle {
        self.read(c)
    }
    pub fn seat(&self, c: &Address, member: &Address) -> Seat {
        self.read(&self.seat_key(c, member))
    }
    pub fn member(&self, w: &Address) -> Member {
        self.read(&self.member_key(w))
    }
    pub fn config(&self) -> Config {
        self.read(&self.config)
    }
    pub fn vouch_acc(&self, c: &Address, voucher: &Address, vouchee: &Address) -> Vouch {
        self.read(&pda(&[SEED_VOUCH, c.as_ref(), voucher.as_ref(), vouchee.as_ref()], &program_id()))
    }

    pub fn seat_key(&self, c: &Address, member: &Address) -> Address {
        pda(&[SEED_SEAT, c.as_ref(), member.as_ref()], &program_id())
    }
    pub fn member_key(&self, w: &Address) -> Address {
        pda(&[SEED_MEMBER, w.as_ref()], &program_id())
    }
    pub fn circle_key(&self, host: &Address, id: u64) -> Address {
        pda(&[SEED_CIRCLE, host.as_ref(), &id.to_le_bytes()], &program_id())
    }

    // ── program instructions ──

    pub fn create_circle(&mut self, host: &Keypair, contribution: u64, size: u8, period: i64, seeker: bool) -> Result<Address, String> {
        let id = self.next_circle_id;
        self.next_circle_id += 1;
        let circle = self.circle_key(&host.pubkey(), id);
        let vault = pda(&[circle.as_ref(), addr(TOKEN_PROGRAM).as_ref(), self.mint.as_ref()], &addr(ATA_PROGRAM));
        let mut name = [0u8; 32];
        name[..11].copy_from_slice(b"Test circle");
        let i = ix(
            hazelnotch::instruction::CreateCircle {
                args: CircleArgs { id, name, contribution, size, period_secs: period, require_seeker: seeker },
            },
            hazelnotch::accounts::CreateCircle {
                host: ap(&host.pubkey()),
                config: ap(&self.config),
                circle: ap(&circle),
                mint: ap(&self.mint),
                vault: ap(&vault),
                token_program: ap(&addr(TOKEN_PROGRAM)),
                associated_token_program: ap(&addr(ATA_PROGRAM)),
                system_program: ap(&addr(SYSTEM_PROGRAM)),
            },
            vec![],
        );
        self.send(&[i], &[host]).map(|_| circle)
    }

    pub fn join(&mut self, circle: &Address, m: &Keypair) -> Result<u64, String> {
        self.join_with(circle, m, None)
    }

    pub fn join_with(&mut self, circle: &Address, m: &Keypair, sgt: Option<(Address, Address)>) -> Result<u64, String> {
        let i = ix(
            hazelnotch::instruction::JoinCircle {},
            hazelnotch::accounts::JoinCircle {
                member: ap(&m.pubkey()),
                config: ap(&self.config),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, &m.pubkey())),
                member_record: ap(&self.member_key(&m.pubkey())),
                sgt_mint: sgt.map(|s| ap(&s.0)),
                sgt_account: sgt.map(|s| ap(&s.1)),
                system_program: ap(&addr(SYSTEM_PROGRAM)),
            },
            vec![],
        );
        self.send(&[i], &[m])
    }

    pub fn vouch(&mut self, circle: &Address, voucher: &Keypair, vouchee: &Address, amount: u64) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::Vouch { amount },
            hazelnotch::accounts::VouchFor {
                voucher: ap(&voucher.pubkey()),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, vouchee)),
                vouch: ap(&pda(&[SEED_VOUCH, circle.as_ref(), voucher.pubkey().as_ref(), vouchee.as_ref()], &program_id())),
                voucher_record: ap(&self.member_key(&voucher.pubkey())),
                voucher_token: ap(&self.ata(&voucher.pubkey())),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
                system_program: ap(&addr(SYSTEM_PROGRAM)),
            },
            vec![],
        );
        self.send(&[i], &[voucher])
    }

    pub fn start(&mut self, circle: &Address, caller: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let mut extra = vec![];
        for w in &c.members[..c.joined as usize] {
            let w = a(w);
            extra.push(AccountMeta::new(self.seat_key(circle, &w), false));
            extra.push(AccountMeta::new_readonly(self.member_key(&w), false));
        }
        let i = ix(
            hazelnotch::instruction::StartCircle {},
            hazelnotch::accounts::StartCircle { caller: ap(&caller.pubkey()), config: ap(&self.config), circle: ap(circle) },
            extra,
        );
        self.send(&[i], &[caller])
    }

    pub fn contribute(&mut self, circle: &Address, m: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::Contribute {},
            hazelnotch::accounts::Contribute {
                member: ap(&m.pubkey()),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, &m.pubkey())),
                member_token: ap(&self.ata(&m.pubkey())),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
            },
            vec![],
        );
        self.send(&[i], &[m])
    }

    pub fn close_round(&mut self, circle: &Address, cranker: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let recipient = a(&c.order[c.round as usize]);
        let extra = c.members[..c.size as usize]
            .iter()
            .map(|w| AccountMeta::new(self.seat_key(circle, &a(w)), false))
            .collect();
        let i = ix(
            hazelnotch::instruction::CloseRound {},
            hazelnotch::accounts::CloseRound {
                cranker: ap(&cranker.pubkey()),
                config: ap(&self.config),
                circle: ap(circle),
                recipient_record: ap(&self.member_key(&recipient)),
                recipient_token: ap(&self.ata(&recipient)),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
            },
            extra,
        );
        self.send(&[i], &[cranker])
    }

    pub fn notch_key(&self, circle: &Address, member: &Address) -> Address {
        pda(
            &[b"attestation", self.credential.as_ref(), self.schema.as_ref(), self.seat_key(circle, member).as_ref()],
            &sas_id(),
        )
    }

    /// Seal the seat and write its notch (two instructions, as in production).
    pub fn seal(&mut self, circle: &Address, member: &Address, payer: &Keypair) -> Result<u64, String> {
        let cu = self.seal_only(circle, member, payer)?;
        let cu2 = self.write_notch(circle, member, payer, self.schema)?;
        Ok(cu + cu2)
    }

    pub fn seal_only(&mut self, circle: &Address, member: &Address, payer: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::SealSeat {},
            hazelnotch::accounts::SealSeat {
                payer: ap(&payer.pubkey()),
                config: ap(&self.config),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, member)),
                member_record: ap(&self.member_key(member)),
                member_token: ap(&self.ata(member)),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
            },
            vec![],
        );
        self.send(&[i], &[payer])
    }

    pub fn write_notch(&mut self, circle: &Address, member: &Address, payer: &Keypair, schema: Address) -> Result<u64, String> {
        let i = ix(
            hazelnotch::instruction::WriteNotch {},
            hazelnotch::accounts::WriteNotch {
                payer: ap(&payer.pubkey()),
                config: ap(&self.config),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, member)),
                member_record: ap(&self.member_key(member)),
                attester: ap(&self.attester),
                credential: ap(&self.credential),
                schema: ap(&schema),
                attestation: ap(&self.notch_key(circle, member)),
                sas_program: SAS_PROGRAM_ID,
                system_program: ap(&addr(SYSTEM_PROGRAM)),
            },
            vec![],
        );
        self.send(&[i], &[payer])
    }

    pub fn refund_forming_vouch(&mut self, circle: &Address, voucher: &Address, vouchee: &Address, caller: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::RefundFormingVouch {},
            hazelnotch::accounts::RefundFormingVouch {
                caller: ap(&caller.pubkey()),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, vouchee)),
                vouch: ap(&pda(&[SEED_VOUCH, circle.as_ref(), voucher.as_ref(), vouchee.as_ref()], &program_id())),
                voucher_token: ap(&self.ata(voucher)),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
            },
            vec![],
        );
        self.send(&[i], &[caller])
    }

    pub fn release_vouch(&mut self, circle: &Address, voucher: &Address, vouchee: &Address, cranker: &Keypair) -> Result<u64, String> {
        let c = self.circle(circle);
        let i = ix(
            hazelnotch::instruction::ReleaseVouch {},
            hazelnotch::accounts::ReleaseVouch {
                cranker: ap(&cranker.pubkey()),
                circle: ap(circle),
                seat: ap(&self.seat_key(circle, vouchee)),
                vouch: ap(&pda(&[SEED_VOUCH, circle.as_ref(), voucher.as_ref(), vouchee.as_ref()], &program_id())),
                voucher_record: ap(&self.member_key(voucher)),
                voucher_token: ap(&self.ata(voucher)),
                vault: c.vault,
                mint: c.mint,
                token_program: c.token_program,
            },
            vec![],
        );
        self.send(&[i], &[cranker])
    }

    /// Run every remaining round with everyone (except `skip`) paying on time.
    pub fn run_rounds(&mut self, circle: &Address, members: &[&Keypair], skip: &[Address], cranker: &Keypair) {
        loop {
            let c = self.circle(circle);
            if c.status != hazelnotch::state::CircleStatus::Active {
                break;
            }
            for m in members {
                if skip.contains(&m.pubkey()) {
                    continue;
                }
                let s = self.seat(circle, &m.pubkey());
                if s.paid_mask & (1 << c.round) == 0 && s.holdback < c.contribution {
                    self.contribute(circle, m).expect("contribute");
                }
            }
            if !skip.is_empty() {
                self.advance(c.period_secs + 31);
            }
            self.close_round(circle, cranker).expect("close round");
            self.advance(5);
        }
    }

    pub fn seal_all(&mut self, circle: &Address, payer: &Keypair) {
        let c = self.circle(circle);
        for w in c.members[..c.size as usize].to_vec() {
            self.seal(circle, &a(&w), payer).expect("seal");
        }
    }

    pub fn expect_err<T>(res: Result<T, String>, needle: &str) {
        match res {
            Ok(_) => panic!("expected failure containing {needle}"),
            Err(e) => assert!(e.contains(needle), "expected {needle}, got:\n{e}"),
        }
    }
}
