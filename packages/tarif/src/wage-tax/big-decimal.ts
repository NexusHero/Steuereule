/**
 * Exact decimal arithmetic for the generated Programmablaufplan (PAP) of the Lohnsteuer. The BMF writes the PAP
 * pseudocode for `java.math.BigDecimal` and recommends that class against float rounding; this is the part of its
 * API the pseudocode calls, with Java's semantics, on native `bigint`. A value is `unscaled / 10^scale`.
 *
 * Only values are observable: the PAP compares and rounds, it never prints, so `toString` writes the value without
 * trailing zeros and the scale is kept only as the exponent of the representation.
 */
export class BigDecimal {
  /** `java.math.BigDecimal.ROUND_UP`: away from zero. */
  static readonly ROUND_UP = 0
  /** `java.math.BigDecimal.ROUND_DOWN`: toward zero. */
  static readonly ROUND_DOWN = 1

  static readonly ZERO = new BigDecimal(0n, 0)
  static readonly ONE = new BigDecimal(1n, 0)
  static readonly TEN = new BigDecimal(10n, 0)

  private constructor(
    private readonly unscaled: bigint,
    private readonly scale: number,
  ) {}

  /** Like Java `BigDecimal.valueOf(double)`: the value of the number's shortest decimal representation. */
  static valueOf(value: number): BigDecimal {
    if (!Number.isFinite(value)) throw new RangeError(`not a decimal value: ${String(value)}`)
    // A finite number prints as [-]digits[.digits][e±digits]: "1.5e+21", "1e-7", "-0.5".
    const [mantissa, exponent] = String(value).split('e')
    const [whole, fraction] = mantissa!.split('.')
    const digits = BigInt(`${whole}${fraction ?? ''}`)
    const scale = (fraction?.length ?? 0) - Number(exponent ?? 0)
    // A negative scale is a whole number with trailing zeros: written out at scale 0.
    return new BigDecimal(digits * 10n ** BigInt(Math.max(-scale, 0)), Math.max(scale, 0))
  }

  add(other: BigDecimal): BigDecimal {
    const scale = Math.max(this.scale, other.scale)
    return new BigDecimal(this.at(scale) + other.at(scale), scale)
  }

  subtract(other: BigDecimal): BigDecimal {
    const scale = Math.max(this.scale, other.scale)
    return new BigDecimal(this.at(scale) - other.at(scale), scale)
  }

  multiply(other: BigDecimal): BigDecimal {
    return new BigDecimal(this.unscaled * other.unscaled, this.scale + other.scale)
  }

  /**
   * `divide(divisor)`: the exact quotient; throws where it has no finite decimal expansion, as Java does.
   * `divide(divisor, scale, roundingMode)`: the quotient rounded to `scale` digits.
   */
  divide(divisor: BigDecimal, scale?: number, roundingMode?: number): BigDecimal {
    if (divisor.unscaled === 0n) throw new RangeError('division by zero')
    if (scale !== undefined) {
      checkScale(scale)
      checkRoundingMode(roundingMode)
      // this / divisor · 10^scale = (this.unscaled · 10^(scale + divisor.scale)) / (divisor.unscaled · 10^this.scale)
      const exponent = scale + divisor.scale - this.scale
      const numerator = this.unscaled * 10n ** BigInt(Math.max(exponent, 0))
      const denominator = divisor.unscaled * 10n ** BigInt(Math.max(-exponent, 0))
      return new BigDecimal(roundQuotient(numerator, denominator, roundingMode), scale)
    }
    // Exact: the smallest scale at which the quotient is a whole number of units, if there is one.
    const numerator = this.unscaled * 10n ** BigInt(divisor.scale)
    const denominator = divisor.unscaled * 10n ** BigInt(this.scale)
    let rest = abs(denominator) / gcd(abs(numerator), abs(denominator))
    // Each factor 2 or 5 of the reduced denominator needs one more decimal digit (more than the fewest; toString
    // drops the trailing zeros).
    let digits = 0
    while (rest % 2n === 0n) [rest, digits] = [rest / 2n, digits + 1]
    while (rest % 5n === 0n) [rest, digits] = [rest / 5n, digits + 1]
    if (rest !== 1n) throw new RangeError('non-terminating decimal expansion; no exact representable decimal result')
    return new BigDecimal((numerator * 10n ** BigInt(digits)) / denominator, digits)
  }

  setScale(scale: number, roundingMode: number): BigDecimal {
    checkScale(scale)
    checkRoundingMode(roundingMode)
    // Up: exact, the unscaled value times a power of ten. Down: rounded, divided by one.
    const up = 10n ** BigInt(Math.max(scale - this.scale, 0))
    const down = 10n ** BigInt(Math.max(this.scale - scale, 0))
    return new BigDecimal(roundQuotient(this.unscaled * up, down, roundingMode), scale)
  }

  /** -1, 0 or 1; the scale does not count (1.5 equals 1.50). */
  compareTo(other: BigDecimal): -1 | 0 | 1 {
    const scale = Math.max(this.scale, other.scale)
    const difference = this.at(scale) - other.at(scale)
    return difference < 0n ? -1 : difference > 0n ? 1 : 0
  }

  /** Like Java `longValue()`: the whole part, the fraction dropped toward zero. */
  longValue(): number {
    return Number(this.unscaled / 10n ** BigInt(this.scale))
  }

  toNumber(): number {
    return Number(this.toString())
  }

  toString(): string {
    let unscaled = this.unscaled
    let scale = this.scale
    while (scale > 0 && unscaled % 10n === 0n) [unscaled, scale] = [unscaled / 10n, scale - 1]
    const digits = abs(unscaled).toString().padStart(scale + 1, '0')
    const sign = unscaled < 0n ? '-' : ''
    return scale === 0 ? `${sign}${digits}` : `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}`
  }

  /** The unscaled value at a scale at least this one's. */
  private at(scale: number): bigint {
    return this.unscaled * 10n ** BigInt(scale - this.scale)
  }
}

function checkScale(scale: number): void {
  if (!Number.isInteger(scale) || scale < 0) throw new RangeError(`unsupported scale: ${String(scale)}`)
}

function checkRoundingMode(mode: number | undefined): void {
  if (mode !== BigDecimal.ROUND_UP && mode !== BigDecimal.ROUND_DOWN) throw new RangeError(`unsupported rounding mode: ${String(mode)}`)
}

/** numerator / denominator as a whole number, rounded by ROUND_DOWN or ROUND_UP (checked by the caller). */
function roundQuotient(numerator: bigint, denominator: bigint, roundingMode: number | undefined): bigint {
  // bigint division truncates toward zero: that is ROUND_DOWN.
  const quotient = numerator / denominator
  if (roundingMode === BigDecimal.ROUND_DOWN || numerator % denominator === 0n) return quotient
  return (numerator < 0n) === (denominator < 0n) ? quotient + 1n : quotient - 1n
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}
