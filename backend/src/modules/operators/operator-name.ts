/**
 * The one name rule for an operator everywhere (admin lists, payout, KYC, notifications and the
 * client portal): the display name when one is set, otherwise the registered company name.
 */
export function operatorName(operator: {
  displayName?: string | null;
  companyName?: string | null;
}): string {
  const display = operator.displayName?.trim();
  return display ? display : (operator.companyName?.trim() ?? '');
}
