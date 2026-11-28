// Program error messages. The generated client strips them from production bundles, so the app keeps
// its own copy (programs/hazelnotch/src/error.rs, codes start at 6000).
const MESSAGES = [
  'Only the config admin can do this',
  'Fee is above the 5% ceiling',
  'This mint is not on the stablecoin allowlist',
  'Circle mints must have 6 decimals',
  'A circle needs between 2 and 12 seats',
  'Contribution must be greater than zero',
  'Round period must be at least 10 seconds',
  'The circle is not accepting members',
  'The circle is full',
  'The circle is not running',
  'The circle has not finished its last round',
  'Only the host can start the circle before it is full',
  'Pass every seat and its member record, in join order',
  'You already paid this round',
  'Your held-back pot already covers this round',
  'This seat has defaulted',
  'The round is still open: someone has not paid and the grace period has not passed',
  'Wrong recipient for this round',
  'Vouch amount is zero or above what this seat could ever owe',
  'You cannot vouch for yourself',
  'This seat is already sealed',
  'This vouch is already settled',
  'Seats must be sealed before vouches are released',
  'This circle requires a Seeker Genesis Token',
  'Seeker Genesis Token check failed',
  'This Seeker Genesis Token already holds a seat in this circle',
  'Attestation account does not match the expected address',
  'Arithmetic overflow',
]

export function programErrorMessage(code: number): string | null {
  return code >= 6000 && code < 6000 + MESSAGES.length ? MESSAGES[code - 6000] : null
}

/** Turns a transaction error (`{ InstructionError: [i, { Custom: n }] }` and friends) into a sentence. */
export function describeTransactionError(err: unknown, logs?: readonly string[] | null): string {
  const custom = findCustomCode(err)
  if (custom !== null) {
    return programErrorMessage(custom) ?? `Program error ${custom}`
  }
  if (logs?.some((line) => line.includes('insufficient funds'))) {
    return 'Not enough test dollars for this. Top up from the home screen.'
  }
  if (err && typeof err === 'object' && 'InstructionError' in err) {
    const [, inner] = (err as { InstructionError: [number, unknown] }).InstructionError
    return `Transaction failed: ${typeof inner === 'string' ? inner : JSON.stringify(inner, bigintSafe)}`
  }
  if (typeof err === 'string') return `Transaction failed: ${err}`
  return `Transaction failed: ${JSON.stringify(err, bigintSafe)}`
}

function findCustomCode(err: unknown): number | null {
  if (!err || typeof err !== 'object' || !('InstructionError' in err)) return null
  const [, inner] = (err as { InstructionError: [number, unknown] }).InstructionError
  if (inner && typeof inner === 'object' && 'Custom' in inner) {
    return Number((inner as { Custom: number | bigint }).Custom)
  }
  return null
}

const bigintSafe = (_: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)
