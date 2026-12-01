import 'package:shared_localization/shared_localization.dart';

import '../../l10n/customer_strings.dart';

/// The relationships offered when a contact is added. The saved value stays in
/// English (the server stores it); only what the customer reads is translated.
const relationKeys = <String, String>{
  'Mother': CustomerStrings.relationMother,
  'Father': CustomerStrings.relationFather,
  'Spouse': CustomerStrings.relationSpouse,
  'Brother': CustomerStrings.relationBrother,
  'Sister': CustomerStrings.relationSister,
  'Friend': CustomerStrings.relationFriend,
  'Other': CustomerStrings.relationOther,
};

/// A relationship the customer typed themselves is shown as typed.
String relationLabel(AbraLocalizations l10n, String relation) {
  final key = relationKeys[relation];
  return key == null ? relation : l10n.text(key);
}
