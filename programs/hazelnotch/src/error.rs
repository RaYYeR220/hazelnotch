use anchor_lang::prelude::*;

#[error_code]
pub enum HazelError {
    #[msg("Only the config admin can do this")]
    NotAdmin,
    #[msg("Fee is above the 5% ceiling")]
    FeeTooHigh,
    #[msg("This mint is not on the stablecoin allowlist")]
    MintNotAllowed,
    #[msg("Circle mints must have 6 decimals")]
    BadDecimals,
    #[msg("A circle needs between 2 and 12 seats")]
    BadSize,
    #[msg("Contribution must be greater than zero")]
    ZeroContribution,
    #[msg("Round period must be at least 10 seconds")]
    PeriodTooShort,
    #[msg("The circle is not accepting members")]
    NotForming,
    #[msg("The circle is full")]
    CircleFull,
    #[msg("The circle is not running")]
    NotActive,
    #[msg("The circle has not finished its last round")]
    NotSettling,
    #[msg("Only the host can start the circle before it is full")]
    NotHost,
    #[msg("Pass every seat and its member record, in join order")]
    SeatListMismatch,
    #[msg("You already paid this round")]
    AlreadyPaid,
    #[msg("Your held-back pot already covers this round")]
    HoldbackCovers,
    #[msg("This seat has defaulted")]
    SeatDefaulted,
    #[msg("The round is still open: someone has not paid and the grace period has not passed")]
    RoundOpen,
    #[msg("Wrong recipient for this round")]
    WrongRecipient,
    #[msg("Vouch amount is zero or above what this seat could ever owe")]
    BadVouch,
    #[msg("You cannot vouch for yourself")]
    SelfVouch,
    #[msg("This seat is already sealed")]
    AlreadySealed,
    #[msg("This vouch is already settled")]
    VouchSettled,
    #[msg("Seats must be sealed before vouches are released")]
    SeatNotSealed,
    #[msg("This circle requires a Seeker Genesis Token")]
    SeekerRequired,
    #[msg("Seeker Genesis Token check failed")]
    BadSeekerToken,
    #[msg("This Seeker Genesis Token already holds a seat in this circle")]
    SeekerTokenUsed,
    #[msg("Attestation account does not match the expected address")]
    BadAttestation,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("The seat's inbox holds less than one turn")]
    InboxShort,
    #[msg("Not the seat's inbox")]
    BadInbox,
    #[msg("Round period is longer than 30 days")]
    PeriodTooLong,
}
