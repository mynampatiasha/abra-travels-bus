import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/admin_strings.dart';

/// The set-password link of an invitation, with Copy link, WhatsApp and
/// Email (the admin's own email app), all with the message already written.
/// The server's own email goes out as well. Used after inviting or resending
/// a bus owner or a staff member; the link is in no list or export.
Future<void> showInviteShareDialog(
  BuildContext context, {
  required String title,
  required String link,
  required String message,
  required String emailSubject,
  String? emailTo,
  String? phone,
}) {
  return showDialog<void>(
    context: context,
    builder: (dialogContext) {
      final l10n = AbraLocalizations.of(dialogContext);
      final textTheme = Theme.of(dialogContext).textTheme;
      return AlertDialog(
        title: Text(title),
        content: SizedBox(
          width: 520,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                l10n.text(AdminStrings.invLink),
                style: textTheme.labelLarge,
              ),
              const SizedBox(height: AbraSpacing.xs),
              SelectableText(link, key: const Key('invite-link')),
              const SizedBox(height: AbraSpacing.sm),
              Text(
                l10n.text(AdminStrings.invShareWarning),
                key: const Key('invite-link-warning'),
                style: textTheme.bodySmall?.copyWith(
                  color: AbraColors.orangeDark,
                ),
              ),
              const SizedBox(height: AbraSpacing.md),
              AbraShareActions(
                keyPrefix: 'invite',
                message: message,
                phone: phone,
                copyText: link,
                copyLabel: l10n.text(AbraStrings.commonShareCopyLink),
                copiedMessage: l10n.text(AbraStrings.commonShareLinkCopied),
                emailSubject: emailSubject,
                emailTo: emailTo,
              ),
              if (phone == null || phone.isEmpty) ...<Widget>[
                const SizedBox(height: AbraSpacing.xs),
                Text(
                  l10n.text(AdminStrings.invShareNoPhone),
                  style: textTheme.bodySmall,
                ),
              ],
            ],
          ),
        ),
        actions: <Widget>[
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(l10n.text(AdminStrings.importClose)),
          ),
        ],
      );
    },
  );
}
