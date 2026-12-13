use super::*;
use soroban_sdk::testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{Error as SdkError, InvokeError};

struct World<'a> {
    env: Env,
    escrow: EscrowClient<'a>,
    token: token::TokenClient<'a>,
    operator: Address,
    payout: Address,
    ana: Address,
    ben: Address,
}

fn world<'a>() -> World<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let [operator, payout, ana, ben, issuer] = core::array::from_fn(|_| Address::generate(&env));
    let sac = env.register_stellar_asset_contract_v2(issuer).address();
    let mint = token::StellarAssetClient::new(&env, &sac);
    mint.mint(&ana, &1_000);
    mint.mint(&ben, &1_000);
    let id = env.register(Escrow, (&operator, &payout, &sac));
    World {
        escrow: EscrowClient::new(&env, &id),
        token: token::TokenClient::new(&env, &sac),
        env,
        operator,
        payout,
        ana,
        ben,
    }
}

impl World<'_> {
    fn id(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }
    fn held(&self) -> i128 {
        self.token.balance(&self.escrow.address)
    }
    // from here on only `who` signs, and only this one call
    fn only<A: soroban_sdk::IntoVal<Env, soroban_sdk::Vec<soroban_sdk::Val>>>(&self, who: &Address, fn_name: &str, args: A) {
        self.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.escrow.address,
                fn_name,
                args: args.into_val(&self.env),
                sub_invokes: &[],
            },
        }]);
    }
}

fn is<T: core::fmt::Debug, E: core::fmt::Debug>(got: Result<Result<T, E>, Result<SdkError, InvokeError>>, want: Error) {
    assert_eq!(got.unwrap_err().unwrap(), SdkError::from_contract_error(want as u32));
}

#[test]
fn a_snipe_pays_out() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    assert_eq!((w.token.balance(&w.ana), w.held()), (600, 400));
    w.escrow.release(&w.ana, &w.id(1), &0, &400);
    assert_eq!((w.token.balance(&w.payout), w.held()), (400, 0));
    assert_eq!(w.escrow.get(&w.ana, &w.id(1)), Some(Deposit { left: 0, parts: 1 }));
}

#[test]
fn the_owner_takes_it_back_alone() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    w.only(&w.ana, "withdraw", (&w.ana, w.id(1)));
    assert_eq!(w.escrow.withdraw(&w.ana, &w.id(1)), 400);
    assert_eq!((w.token.balance(&w.ana), w.held()), (1_000, 0));
}

#[test]
fn a_cancel_goes_to_the_owner() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    w.only(&w.operator, "refund", (&w.ana, w.id(1), 0u32, 400i128));
    w.escrow.refund(&w.ana, &w.id(1), &0, &400);
    assert_eq!((w.token.balance(&w.ana), w.token.balance(&w.operator)), (1_000, 0));
}

#[test]
fn nobody_else_can_move_it() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    for who in [&w.ben, &w.payout] {
        w.only(who, "withdraw", (&w.ana, w.id(1)));
        assert!(w.escrow.try_withdraw(&w.ana, &w.id(1)).is_err());
        w.only(who, "refund", (&w.ana, w.id(1), 0u32, 400i128));
        assert!(w.escrow.try_refund(&w.ana, &w.id(1), &0, &400).is_err());
        w.only(who, "release", (&w.ana, w.id(1), 0u32, 400i128));
        assert!(w.escrow.try_release(&w.ana, &w.id(1), &0, &400).is_err());
    }
    // not even its owner can send it to the payout wallet, or the operator act as the owner
    w.only(&w.ana, "release", (&w.ana, w.id(1), 0u32, 400i128));
    assert!(w.escrow.try_release(&w.ana, &w.id(1), &0, &400).is_err());
    w.only(&w.operator, "withdraw", (&w.ana, w.id(1)));
    assert!(w.escrow.try_withdraw(&w.ana, &w.id(1)).is_err());
    w.env.set_auths(&[]);
    assert!(w.escrow.try_withdraw(&w.ana, &w.id(1)).is_err());
    assert_eq!(w.held(), 400);
}

#[test]
fn nobody_deposits_for_someone_else() {
    let w = world();
    w.only(&w.ben, "deposit", (&w.ana, w.id(1), 400i128));
    assert!(w.escrow.try_deposit(&w.ana, &w.id(1), &400).is_err());
    assert_eq!((w.token.balance(&w.ana), w.held()), (1_000, 0));
}

#[test]
fn nothing_leaves_twice() {
    let w = world();
    // Ben's money is in the same pot and has to stay there
    w.escrow.deposit(&w.ben, &w.id(9), &500);
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    w.escrow.release(&w.ana, &w.id(1), &0, &400);
    is(w.escrow.try_release(&w.ana, &w.id(1), &0, &400), Error::WrongPart);
    is(w.escrow.try_release(&w.ana, &w.id(1), &1, &1), Error::NotEnough);
    is(w.escrow.try_withdraw(&w.ana, &w.id(1)), Error::NothingLeft);
    is(w.escrow.try_refund(&w.ana, &w.id(1), &0, &400), Error::WrongPart);
    is(w.escrow.try_refund(&w.ana, &w.id(1), &1, &1), Error::NotEnough);

    w.escrow.deposit(&w.ana, &w.id(2), &300);
    w.escrow.withdraw(&w.ana, &w.id(2));
    is(w.escrow.try_release(&w.ana, &w.id(2), &0, &300), Error::NotEnough);
    is(w.escrow.try_withdraw(&w.ana, &w.id(2)), Error::NothingLeft);
    is(w.escrow.try_refund(&w.ana, &w.id(2), &0, &300), Error::NotEnough);

    w.escrow.deposit(&w.ana, &w.id(3), &200);
    w.escrow.refund(&w.ana, &w.id(3), &0, &200);
    is(w.escrow.try_release(&w.ana, &w.id(3), &0, &200), Error::WrongPart);
    is(w.escrow.try_release(&w.ana, &w.id(3), &1, &200), Error::NotEnough);
    is(w.escrow.try_withdraw(&w.ana, &w.id(3)), Error::NothingLeft);
    assert_eq!(w.held(), 500);
}

#[test]
fn a_plan_pays_month_by_month() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &301);
    w.escrow.release(&w.ana, &w.id(1), &0, &100);
    is(w.escrow.try_release(&w.ana, &w.id(1), &0, &100), Error::WrongPart);
    is(w.escrow.try_release(&w.ana, &w.id(1), &2, &100), Error::WrongPart);
    w.escrow.release(&w.ana, &w.id(1), &1, &100);
    is(w.escrow.try_release(&w.ana, &w.id(1), &2, &102), Error::NotEnough);
    assert_eq!(w.escrow.withdraw(&w.ana, &w.id(1)), 101);
    assert_eq!((w.token.balance(&w.payout), w.token.balance(&w.ana), w.held()), (200, 800, 0));
}

#[test]
fn cancelling_a_month_returns_that_month_only() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &300);
    w.escrow.release(&w.ana, &w.id(1), &0, &100);
    w.escrow.refund(&w.ana, &w.id(1), &1, &100);
    assert_eq!((w.token.balance(&w.ana), w.held()), (800, 100));
    w.escrow.release(&w.ana, &w.id(1), &2, &100);
    assert_eq!((w.token.balance(&w.payout), w.held()), (200, 0));
}

#[test]
fn an_id_works_once_and_cannot_be_taken() {
    let w = world();
    // Ben uses Ana's id first, which changes nothing for her
    w.escrow.deposit(&w.ben, &w.id(1), &1);
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    is(w.escrow.try_deposit(&w.ana, &w.id(1), &1), Error::AlreadyUsed);
    w.escrow.withdraw(&w.ana, &w.id(1));
    is(w.escrow.try_deposit(&w.ana, &w.id(1), &1), Error::AlreadyUsed);
    assert_eq!(w.held(), 1);
}

#[test]
fn bad_amounts_are_refused() {
    let w = world();
    for n in [0, -1, i128::MIN] {
        is(w.escrow.try_deposit(&w.ana, &w.id(1), &n), Error::BadAmount);
    }
    assert!(w.escrow.try_deposit(&w.ana, &w.id(1), &i128::MAX).is_err());
    assert_eq!(w.escrow.get(&w.ana, &w.id(1)), None);
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    for n in [0, -1, i128::MIN] {
        is(w.escrow.try_release(&w.ana, &w.id(1), &0, &n), Error::BadAmount);
        is(w.escrow.try_refund(&w.ana, &w.id(1), &0, &n), Error::BadAmount);
    }
    is(w.escrow.try_release(&w.ana, &w.id(1), &0, &401), Error::NotEnough);
    is(w.escrow.try_release(&w.ana, &w.id(1), &0, &i128::MAX), Error::NotEnough);
    is(w.escrow.try_withdraw(&w.ana, &w.id(7)), Error::NotFound);
    is(w.escrow.try_release(&w.ana, &w.id(7), &0, &1), Error::NotFound);
    assert_eq!(w.held(), 400);
}

#[test]
fn it_waits_for_months() {
    let w = world();
    w.escrow.deposit(&w.ana, &w.id(1), &400);
    w.env.ledger().with_mut(|l| l.sequence_number += 400 * DAY);
    assert_eq!(w.escrow.withdraw(&w.ana, &w.id(1)), 400);
    // a spent id stays spent
    w.env.ledger().with_mut(|l| l.sequence_number += 400 * DAY);
    is(w.escrow.try_deposit(&w.ana, &w.id(1), &400), Error::AlreadyUsed);
}

// Thousands of random calls in random order: every coin is always accounted for.
#[test]
fn random_calls_never_lose_money() {
    let mut seed: u64 = 0x5eed;
    let mut rand = |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    for _ in 0..40 {
        let w = world();
        w.env.cost_estimate().budget().reset_unlimited();
        for _ in 0..80 {
            let owner = if rand(2) == 0 { &w.ana } else { &w.ben };
            let (id, part, amount) = (w.id(rand(4) as u8), rand(3) as u32, rand(300) as i128 - 20);
            match rand(4) {
                0 => drop(w.escrow.try_deposit(owner, &id, &amount)),
                1 => drop(w.escrow.try_release(owner, &id, &part, &amount)),
                2 => drop(w.escrow.try_withdraw(owner, &id)),
                _ => drop(w.escrow.try_refund(owner, &id, &part, &amount)),
            }
            let owed: i128 = [&w.ana, &w.ben]
                .iter()
                .flat_map(|o| (0..4).map(|n| w.escrow.get(o, &w.id(n)).map_or(0, |d| d.left)))
                .sum();
            assert_eq!(w.held(), owed);
            assert_eq!(
                w.held() + w.token.balance(&w.ana) + w.token.balance(&w.ben) + w.token.balance(&w.payout),
                2_000
            );
        }
    }
}
