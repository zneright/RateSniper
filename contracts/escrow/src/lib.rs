#![no_std]

//! Holds a sender's deposit until their exchange rate arrives.
//!
//! Money leaves in two ways only: back to the sender, or to the payout wallet fixed when the
//! contract was made. Nobody can change that wallet, the operator or the code.

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token, Address, BytesN, Env};

// Storage is rented. A record past its rent isn't lost: the next call that needs it restores it.
const DAY: u32 = 17_280; // ledgers, 5 seconds each
const KEEP: u32 = 30 * DAY;
const RENEW: u32 = 7 * DAY;

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    // by owner too, so nobody can take an id before its sender uses it
    Deposit(Address, BytesN<32>),
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub operator: Address,
    pub payout: Address,
    pub token: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Deposit {
    pub left: i128,
    // parts used so far. A snipe has one, a monthly plan has one a month
    pub parts: u32,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    AlreadyUsed = 2,
    NotFound = 3,
    NothingLeft = 4,
    // this part was already used, or an earlier one wasn't
    WrongPart = 5,
    NotEnough = 6,
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
pub struct Released {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: BytesN<32>,
    pub part: u32,
    pub amount: i128,
}

#[contractevent]
pub struct Returned {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: BytesN<32>,
    pub amount: i128,
}

#[contract]
pub struct Escrow;

#[contractimpl]
impl Escrow {
    pub fn __constructor(env: Env, operator: Address, payout: Address, token: Address) {
        env.storage().instance().set(&Key::Config, &Config { operator, payout, token });
    }

    pub fn config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }

    /// The sender puts money in. An id works once, even after its money is gone.
    pub fn deposit(env: Env, owner: Address, id: BytesN<32>, amount: i128) {
        owner.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let key = Key::Deposit(owner.clone(), id.clone());
        if env.storage().persistent().has(&key) {
            panic_with_error!(&env, Error::AlreadyUsed);
        }
        save(&env, &key, &Deposit { left: amount, parts: 0 });
        token(&env).transfer(&owner, env.current_contract_address(), &amount);
        Deposited { owner, id, amount }.publish(&env);
    }

    /// The rate arrived: the operator moves one part to the payout wallet.
    pub fn release(env: Env, owner: Address, id: BytesN<32>, part: u32, amount: i128) {
        let to = Self::config(env.clone()).payout;
        use_part(&env, &owner, &id, part, amount, &to);
        Released { owner, id, part, amount }.publish(&env);
    }

    /// The sender cancelled in the app, or the payout can't be made: the operator sends one
    /// part back to them.
    pub fn refund(env: Env, owner: Address, id: BytesN<32>, part: u32, amount: i128) {
        use_part(&env, &owner, &id, part, amount, &owner);
        Returned { owner, id, amount }.publish(&env);
    }

    /// The sender takes back everything that's still here. Needs nobody else.
    pub fn withdraw(env: Env, owner: Address, id: BytesN<32>) -> i128 {
        owner.require_auth();
        let key = Key::Deposit(owner.clone(), id.clone());
        let mut deposit = load(&env, &key);
        let amount = deposit.left;
        if amount == 0 {
            panic_with_error!(&env, Error::NothingLeft);
        }
        deposit.left = 0;
        save(&env, &key, &deposit);
        token(&env).transfer(&env.current_contract_address(), &owner, &amount);
        Returned { owner, id, amount }.publish(&env);
        amount
    }

    pub fn get(env: Env, owner: Address, id: BytesN<32>) -> Option<Deposit> {
        env.storage().persistent().get(&Key::Deposit(owner, id))
    }
}

fn token(env: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(env, &Escrow::config(env.clone()).token)
}

fn load(env: &Env, key: &Key) -> Deposit {
    match env.storage().persistent().get(key) {
        Some(deposit) => deposit,
        None => panic_with_error!(env, Error::NotFound),
    }
}

fn save(env: &Env, key: &Key, deposit: &Deposit) {
    env.storage().persistent().set(key, deposit);
    env.storage().persistent().extend_ttl(key, RENEW, KEEP);
}

// Parts are used in order and once each, by a release or a refund. So a repeated request can't
// pay twice, and a part that was paid out can't be refunded as well.
fn use_part(env: &Env, owner: &Address, id: &BytesN<32>, part: u32, amount: i128, to: &Address) {
    Escrow::config(env.clone()).operator.require_auth();
    // the contract's own rent is on us, not on the senders
    env.storage().instance().extend_ttl(RENEW, KEEP);
    if amount <= 0 {
        panic_with_error!(env, Error::BadAmount);
    }
    let key = Key::Deposit(owner.clone(), id.clone());
    let mut deposit = load(env, &key);
    if deposit.parts != part {
        panic_with_error!(env, Error::WrongPart);
    }
    if deposit.left < amount {
        panic_with_error!(env, Error::NotEnough);
    }
    deposit.left -= amount;
    deposit.parts += 1;
    save(env, &key, &deposit);
    token(env).transfer(&env.current_contract_address(), to, &amount);
}

#[cfg(test)]
mod test;
