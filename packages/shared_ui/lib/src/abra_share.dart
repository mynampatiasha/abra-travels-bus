import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:url_launcher/url_launcher.dart';

/// Opens an address (a `https://wa.me/…` chat or a `mailto:` email) and says
/// whether something opened it.
typedef AbraUrlOpener = Future<bool> Function(Uri uri);

/// The addresses that open WhatsApp or the email app with a message already
/// written. Nothing is sent by the system: the person presses Send.
abstract final class AbraShareLinks {
  /// The number in the form wa.me takes (country code and digits, no `+`),
  /// or null when there is none. A 10-digit Indian mobile gets `91` in front,
  /// as everywhere else in the apps; `+91 98765 43210`, `09876543210` and
  /// `919876543210` all become `919876543210`.
  static String? whatsAppNumber(String? phone) {
    if (phone == null) return null;
    var digits = phone.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return null;
    if (digits.length == 11 && digits.startsWith('0')) {
      digits = digits.substring(1);
    }
    if (digits.length == 10 && RegExp(r'^[6-9]').hasMatch(digits)) {
      return '91$digits';
    }
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }

  /// `https://wa.me/<number>?text=<message>`; without a number
  /// `https://wa.me/?text=<message>`, where the person chooses the chat.
  static Uri whatsApp(String message, {String? phone}) {
    final number = whatsAppNumber(phone);
    return Uri.parse(
      'https://wa.me/${number ?? ''}?text=${Uri.encodeComponent(message)}',
    );
  }

  /// `mailto:<to>?subject=…&body=…`, with spaces as `%20` (not `+`), which
  /// every email app reads the same way.
  static Uri email({
    required String subject,
    required String body,
    String? to,
  }) {
    final address = (to ?? '').trim();
    return Uri.parse(
      'mailto:${Uri.encodeComponent(address).replaceAll('%40', '@')}'
      '?subject=${Uri.encodeComponent(subject)}'
      '&body=${Uri.encodeComponent(body)}',
    );
  }
}

/// Copy, WhatsApp and email, the same way in every app. When WhatsApp or the
/// email app cannot open, the message is copied instead and the person is
/// told so, so nothing is lost.
abstract final class AbraShare {
  /// What opens the addresses. A test replaces it to see what would have been
  /// opened (or to make opening fail).
  static AbraUrlOpener opener = _launch;

  static Future<bool> _launch(Uri uri) async {
    try {
      return await launchUrl(
        uri,
        mode: LaunchMode.externalApplication,
        // On the web the chat opens in a new tab and the app stays open
        webOnlyWindowName: kIsWeb && uri.scheme != 'mailto' ? '_blank' : null,
      );
    } on Object {
      return false;
    }
  }

  static void _say(BuildContext context, String message) {
    ScaffoldMessenger.maybeOf(context)
      ?..clearSnackBars()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  /// Puts [text] on the clipboard and shows [confirmation] (default "Copied").
  static Future<void> copy(
    BuildContext context,
    String text, {
    String? confirmation,
  }) async {
    final said =
        confirmation ??
        AbraLocalizations.of(context).text(AbraStrings.commonShareCopied);
    await Clipboard.setData(ClipboardData(text: text));
    if (context.mounted) _say(context, said);
  }

  static Future<bool> _open(
    BuildContext context,
    Uri uri,
    String message,
    String fallbackKey,
    AbraUrlOpener? override,
  ) async {
    final fallback = AbraLocalizations.of(context).text(fallbackKey);
    bool opened;
    try {
      opened = await (override ?? opener)(uri);
    } on Object {
      opened = false;
    }
    if (!opened) {
      await Clipboard.setData(ClipboardData(text: message));
      if (context.mounted) _say(context, fallback);
    }
    return opened;
  }

  /// Opens WhatsApp with [message] written; with [phone], that person's chat.
  static Future<bool> whatsApp(
    BuildContext context, {
    required String message,
    String? phone,
    AbraUrlOpener? opener,
  }) => _open(
    context,
    AbraShareLinks.whatsApp(message, phone: phone),
    message,
    AbraStrings.commonShareWhatsAppFallback,
    opener,
  );

  /// Opens the person's own email app with [subject] and [body] written.
  static Future<bool> email(
    BuildContext context, {
    required String subject,
    required String body,
    String? to,
    AbraUrlOpener? opener,
  }) => _open(
    context,
    AbraShareLinks.email(subject: subject, body: body, to: to),
    body,
    AbraStrings.commonShareEmailFallback,
    opener,
  );
}

/// The WhatsApp colour, used for the button's text and icon.
const Color _whatsAppGreen = Color(0xFF128C7E);

/// A row of share buttons: Copy (when [copyText] is given), WhatsApp, and
/// Email (when [emailSubject] is given). Every button is at least 48 px high
/// and has a spoken label. [compact] shows icon buttons with tooltips, for
/// small cards.
class AbraShareActions extends StatelessWidget {
  const AbraShareActions({
    required this.message,
    this.phone,
    this.copyText,
    this.copyLabel,
    this.copiedMessage,
    this.emailSubject,
    this.emailBody,
    this.emailTo,
    this.opener,
    this.compact = false,
    this.keyPrefix = 'share',
    super.key,
  });

  /// The WhatsApp message (and the email body unless [emailBody] is given).
  final String message;

  /// The WhatsApp number to open the chat of; null lets the person choose.
  final String? phone;

  /// What Copy puts on the clipboard; null hides Copy.
  final String? copyText;
  final String? copyLabel;
  final String? copiedMessage;

  /// The email subject; null hides Email.
  final String? emailSubject;
  final String? emailBody;
  final String? emailTo;

  /// Replaces [AbraShare.opener] (an app that has its own launcher).
  final AbraUrlOpener? opener;
  final bool compact;

  /// Keys of the buttons: `<prefix>-copy`, `<prefix>-whatsapp`, `<prefix>-email`.
  final String keyPrefix;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final buttons = <Widget>[
      if (copyText != null)
        _button(
          context,
          key: Key('$keyPrefix-copy'),
          icon: Icons.content_copy_rounded,
          label: copyLabel ?? l10n.text(AbraStrings.commonShareCopy),
          hint: copyLabel ?? l10n.text(AbraStrings.commonShareCopy),
          onPressed: () =>
              AbraShare.copy(context, copyText!, confirmation: copiedMessage),
        ),
      _button(
        context,
        key: Key('$keyPrefix-whatsapp'),
        icon: Icons.chat_rounded,
        label: l10n.text(AbraStrings.commonShareWhatsApp),
        hint: l10n.text(AbraStrings.commonShareWhatsAppHint),
        color: _whatsAppGreen,
        onPressed: () => AbraShare.whatsApp(
          context,
          message: message,
          phone: phone,
          opener: opener,
        ),
      ),
      if (emailSubject != null)
        _button(
          context,
          key: Key('$keyPrefix-email'),
          icon: Icons.email_outlined,
          label: l10n.text(AbraStrings.commonShareEmail),
          hint: l10n.text(AbraStrings.commonShareEmailHint),
          onPressed: () => AbraShare.email(
            context,
            subject: emailSubject!,
            body: emailBody ?? message,
            to: emailTo,
            opener: opener,
          ),
        ),
    ];
    return Wrap(
      spacing: AbraSpacing.xs,
      runSpacing: AbraSpacing.xs,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: buttons,
    );
  }

  Widget _button(
    BuildContext context, {
    required Key key,
    required IconData icon,
    required String label,
    required String hint,
    required VoidCallback onPressed,
    Color? color,
  }) {
    const minimum = Size(AbraSizes.minTouchTarget, AbraSizes.minTouchTarget);
    if (compact) {
      return IconButton(
        key: key,
        tooltip: hint,
        constraints: BoxConstraints.tight(minimum),
        color: color,
        icon: Icon(icon, semanticLabel: hint),
        onPressed: onPressed,
      );
    }
    return Semantics(
      button: true,
      label: hint,
      excludeSemantics: true,
      child: OutlinedButton.icon(
        key: key,
        style: OutlinedButton.styleFrom(
          minimumSize: minimum,
          foregroundColor: color,
        ),
        icon: Icon(icon, size: 18),
        label: Text(label),
        onPressed: onPressed,
      ),
    );
  }
}
