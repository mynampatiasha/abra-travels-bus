import 'package:shared_localization/shared_localization.dart';

import '../../l10n/customer_strings.dart';

/// The codes the server sends, in the customer's language. A code this version
/// does not know is shown as the server sent it.
const ticketCategoryKeys = <String, String>{
  'BOOKING': CustomerStrings.supportCategoryBooking,
  'PAYMENT': CustomerStrings.supportCategoryPayment,
  'REFUND': CustomerStrings.supportCategoryRefund,
  'SAFETY': CustomerStrings.supportCategorySafety,
  'APP': CustomerStrings.supportCategoryApp,
};

const _statusKeys = <String, String>{
  'OPEN': CustomerStrings.supportStatusOpen,
  'IN_PROGRESS': CustomerStrings.supportStatusInProgress,
  'RESOLVED': CustomerStrings.supportStatusResolved,
  'CLOSED': CustomerStrings.supportStatusClosed,
};

const _priorityKeys = <String, String>{
  'LOW': CustomerStrings.supportPriorityLow,
  'MEDIUM': CustomerStrings.supportPriorityMedium,
  'HIGH': CustomerStrings.supportPriorityHigh,
  'URGENT': CustomerStrings.supportPriorityUrgent,
};

String _label(AbraLocalizations l10n, Map<String, String> keys, String code) {
  final key = keys[code];
  return key == null ? code.replaceAll('_', ' ') : l10n.text(key);
}

String ticketCategoryLabel(AbraLocalizations l10n, String code) =>
    _label(l10n, ticketCategoryKeys, code);

String ticketStatusLabel(AbraLocalizations l10n, String code) =>
    _label(l10n, _statusKeys, code);

String ticketPriorityLabel(AbraLocalizations l10n, String code) =>
    _label(l10n, _priorityKeys, code);
