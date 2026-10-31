/*
 * What a customer pays for a booking. The one place for the tax and the fee: the server decides,
 * the app only shows an estimate with the same numbers. A change here is a change everywhere.
 */

/** GST on the base fare, in percent, until the admin saves the Payout and fees settings. */
export const GST_PERCENT = 5;

/** A flat fee for each booking, in paise (Rs 49), until the admin saves the Payout and fees settings. Not taxed. */
export const CONVENIENCE_FEE_PAISE = 4900;

export interface FareBreakup {
  baseFarePaise: number;
  gstPaise: number;
  convenienceFeePaise: number;
  discountPaise: number;
  /** base + GST + fee - discount. */
  amountPaise: number;
}

/**
 * The tax and the fee a customer is charged. They come from the Payout and fees settings the admin
 * saved; until those exist, GST_PERCENT and CONVENIENCE_FEE_PAISE above are used.
 */
export interface FeeRates {
  gstPercent: number;
  convenienceFeePaise: number;
}

export const DEFAULT_FEE_RATES: FeeRates = { gstPercent: GST_PERCENT, convenienceFeePaise: CONVENIENCE_FEE_PAISE };

/** GST on the base fare, to the nearest paisa (half up). The rate may have decimals (5.5), so it is worked in basis points. */
export function gstOf(baseFarePaise: number, gstPercent: number = GST_PERCENT): number {
  return Math.floor((baseFarePaise * Math.round(gstPercent * 100) + 5_000) / 10_000);
}

/** The discount never goes above the base fare, so the total is never below the tax and the fee. */
export function computeFare(baseFarePaise: number, discountPaise = 0, rates: FeeRates = DEFAULT_FEE_RATES): FareBreakup {
  const discount = Math.max(0, Math.min(discountPaise, baseFarePaise));
  const gstPaise = gstOf(baseFarePaise, rates.gstPercent);
  const convenienceFeePaise = baseFarePaise === 0 ? 0 : rates.convenienceFeePaise;
  return {
    baseFarePaise,
    gstPaise,
    convenienceFeePaise,
    discountPaise: discount,
    amountPaise: baseFarePaise + gstPaise + convenienceFeePaise - discount,
  };
}
