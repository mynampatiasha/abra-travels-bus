import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../core/async_value_view.dart';
import '../../core/page_refresh.dart';
import '../../core/ui/tonal_button.dart';
import '../../l10n/customer_strings.dart';
import '../booking/controllers/ticket_actions.dart';
import '../booking/controllers/url_launcher_provider.dart';
import '../booking/repositories/booking_repository.dart';
import 'controllers/safety_controllers.dart';
import 'models/tracking_models.dart';
import 'relation_label.dart';

/// Lets family follow the journey: a link with WhatsApp, SMS and copy, who
/// has opened it, and a way to stop at once.
class TripSharingScreen extends ConsumerStatefulWidget {
  const TripSharingScreen({required this.bookingId, super.key});

  final String bookingId;

  @override
  ConsumerState<TripSharingScreen> createState() => _TripSharingScreenState();
}

class _TripSharingScreenState extends ConsumerState<TripSharingScreen> {
  void _toast(String message) => ScaffoldMessenger.of(context)
    ..clearSnackBars()
    ..showSnackBar(
      SnackBar(duration: const Duration(seconds: 2), content: Text(message)),
    );


  /// "I'm travelling from … to …" when the ticket is known, else the plain
  /// "Follow my bus journey live"; both always carry the link.
  String _message(AbraLocalizations l10n, ShareState state) {
    final url = 'https://${state.url}';
    final ticket = ref.read(ticketProvider(widget.bookingId)).value;
    if (ticket != null &&
        ticket.originName.isNotEmpty &&
        ticket.destinationName.isNotEmpty) {
      return l10n.text(CustomerStrings.shareRouteMessage, <String, Object?>{
        'from': ticket.originName,
        'to': ticket.destinationName,
        'url': url,
      });
    }
    return l10n.text(CustomerStrings.shareMessage, <String, Object?>{
      'url': url,
    });
  }

  Future<void> _copy(ShareState state) async {
    final l10n = AbraLocalizations.of(context);
    await ref.read(copyTextProvider)('https://${state.url}');
    if (mounted) _toast(l10n.text(CustomerStrings.shareLinkCopied));
  }

  Future<void> _open(Uri uri) async {
    final l10n = AbraLocalizations.of(context);
    final opened = await ref.read(urlLauncherProvider)(uri);
    if (!opened && mounted) {
      _toast(l10n.text(CustomerStrings.shareOpenFailed));
    }
  }

  Future<void> _stop() async {
    try {
      await ref.read(shareStateProvider(widget.bookingId).notifier).stop();
    } catch (_) {
      if (mounted) {
        _toast(AbraLocalizations.of(context).text(CustomerStrings.shareStopFailed));
      }
    }
  }

  Future<void> _onSharePressed() async {
    // Wait for the saved contacts: while they are still loading they are not "none"
    List<EmergencyContact> contacts;
    try {
      contacts = await ref.read(emergencyContactsProvider.future);
    } on Object {
      contacts = const <EmergencyContact>[];
    }
    if (!mounted) return;
    if (contacts.isEmpty) {
      _showAddContactSheet();
    } else {
      _showPickContactSheet(contacts);
    }
  }

  void _showPickContactSheet(List<EmergencyContact> contacts) {
    final l10n = AbraLocalizations.of(context);
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(AbraSpacing.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                l10n.text(CustomerStrings.shareWithTitle),
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: AbraSpacing.sm),
              ...contacts.map(
                (c) => ListTile(
                  leading: const CircleAvatar(
                    backgroundColor: AbraColors.blueContainer,
                    child: Icon(Icons.person, color: AbraColors.blue),
                  ),
                  title: Text(c.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text('${c.phone} • ${relationLabel(l10n, c.relation)}'),
                  onTap: () {
                    Navigator.of(sheetCtx).pop();
                    ref
                        .read(shareStateProvider(widget.bookingId).notifier)
                        .start(recipientName: c.name, recipientPhone: c.phone);
                  },
                ),
              ),
              const Divider(),
              TextButton.icon(
                icon: const Icon(Icons.add),
                label: Text(l10n.text(CustomerStrings.shareAddNewContact)),
                onPressed: () {
                  Navigator.of(sheetCtx).pop();
                  _showAddContactSheet();
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showAddContactSheet() {
    final l10n = AbraLocalizations.of(context);
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    var relation = 'Mother';

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setModalState) => SafeArea(
          child: Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.of(sheetCtx).viewInsets.bottom + AbraSpacing.md,
              left: AbraSpacing.md,
              right: AbraSpacing.md,
              top: AbraSpacing.md,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  l10n.text(CustomerStrings.shareAddContactTitle),
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: AbraSpacing.md),
                TextField(
                  controller: nameCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.text(CustomerStrings.contactNameLabel),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: AbraSpacing.sm),
                TextField(
                  controller: phoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: InputDecoration(
                    labelText: l10n.text(CustomerStrings.contactPhoneLabel),
                    hintText: l10n.text(CustomerStrings.sharePhoneHint),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: AbraSpacing.sm),
                DropdownButtonFormField<String>(
                  initialValue: relation,
                  decoration: InputDecoration(
                    labelText: l10n.text(CustomerStrings.contactRelationLabel),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    for (final value in relationKeys.keys)
                      DropdownMenuItem(
                        value: value,
                        child: Text(relationLabel(l10n, value)),
                      ),
                  ],
                  onChanged: (val) {
                    if (val != null) setModalState(() => relation = val);
                  },
                ),
                const SizedBox(height: AbraSpacing.md),
                AbraButton(
                  label: l10n.text(CustomerStrings.shareSaveAndShare),
                  expand: true,
                  onPressed: () async {
                    final name = nameCtrl.text.trim();
                    final phone = phoneCtrl.text.trim();
                    if (name.isEmpty || phone.length < 10) {
                      _toast(l10n.text(CustomerStrings.shareContactInvalid));
                      return;
                    }
                    Navigator.of(sheetCtx).pop();
                    await ref.read(emergencyContactsProvider.notifier).add(
                      name: name,
                      phone: phone,
                      relation: relation,
                    );
                    await ref
                        .read(shareStateProvider(widget.bookingId).notifier)
                        .start(recipientName: name, recipientPhone: phone);
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// The sharing state and the ticket of this booking, both at once.
  Future<void> _refresh() => ref.refreshPage(context, [
    shareStateProvider(widget.bookingId),
    ticketProvider(widget.bookingId),
  ]);

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final value = ref.watch(shareStateProvider(widget.bookingId));
    // Loaded with the screen, so "Share live trip" can offer them at once
    ref.watch(emergencyContactsProvider);
    // The ticket gives the route for the shared message (optional)
    ref.watch(ticketProvider(widget.bookingId));
    final state = value.value;
    final gutter = AbraResponsive.gutter(context);
    final now = ref.read(bookingClockProvider)();

    return Scaffold(
      appBar: AbraTopBar(
        onRefresh: _refresh,
        title: l10n.text(CustomerStrings.shareTitle),
        subtitle: l10n.text(CustomerStrings.shareSubtitle),
      ),
      bottomNavigationBar: state == null
          ? null
          : DecoratedBox(
              decoration: const BoxDecoration(
                color: AbraColors.white,
                boxShadow: AbraShadows.raised,
              ),
              child: SafeArea(
                top: false,
                child: Align(
                  heightFactor: 1,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 640),
                    child: Padding(
                      padding: EdgeInsets.fromLTRB(
                        gutter,
                        AbraSpacing.md,
                        gutter,
                        AbraSpacing.md,
                      ),
                      child: state.isActive
                          ? AbraButton(
                              label: l10n.text(CustomerStrings.shareStop),
                              variant: AbraButtonVariant.secondary,
                              expand: true,
                              onPressed: _stop,
                            )
                          : AbraButton(
                              label: l10n.text(CustomerStrings.shareLiveTrip),
                              variant: AbraButtonVariant.primary,
                              expand: true,
                              onPressed: _onSharePressed,
                            ),
                    ),
                  ),
                ),
              ),
            ),
      body: AsyncValueView<ShareState>(
        value: value,
        onRetry: () => ref.invalidate(shareStateProvider(widget.bookingId)),
        data: (context, state) => AbraPullToRefresh(
          onRefresh: _refresh,
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: ListView(
                padding: AbraResponsive.pagePadding(context),
                children: <Widget>[
                  _Banner(state: state),
                  const SizedBox(height: AbraSpacing.md),
                  _LinkCard(
                    state: state,
                    onCopy: () => _copy(state),
                    onOpen: () => _open(Uri.parse('https://${state.url}')),
                    onWhatsapp: () => AbraShare.whatsApp(
                      context,
                      message: _message(l10n, state),
                      opener: ref.read(urlLauncherProvider),
                    ),
                    onEmail: () => AbraShare.email(
                      context,
                      subject: l10n.text(CustomerStrings.shareSubject),
                      body: _message(l10n, state),
                      opener: ref.read(urlLauncherProvider),
                    ),
                    onSms: () => _open(
                      // Not queryParameters: that writes spaces as "+", which
                      // SMS apps show as they are
                      Uri(
                        scheme: 'sms',
                        query: 'body=${Uri.encodeComponent(_message(l10n, state))}',
                      ),
                    ),
                  ),
                  const SizedBox(height: AbraSpacing.md),
                  _PeopleCard(state: state, now: now),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.state});

  final ShareState state;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final on = state.isActive;
    final ends = state.endsAt;
    final time = ends == null ? '' : l10n.formatters.time(ends.toLocal());
    final text = on
        ? state.people.isEmpty
              ? l10n.text(
                  CustomerStrings.shareOnBannerNobody,
                  <String, Object?>{'time': time},
                )
              : l10n.text(CustomerStrings.shareOnBanner, <String, Object?>{
                  'count': state.people.length,
                  'time': time,
                })
        : l10n.text(CustomerStrings.shareOffBanner);
    final foreground = on ? AbraColors.tealDark : const Color(0xFF7A4B00);
    return Semantics(
      liveRegion: true,
      container: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: on ? AbraColors.tealContainer : const Color(0xFFFEF3C7),
          borderRadius: AbraRadius.medium,
        ),
        child: Padding(
          padding: const EdgeInsets.all(AbraSpacing.md),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Icon(
                on ? Icons.share_rounded : Icons.info_outline_rounded,
                size: 20,
                color: foreground,
              ),
              const SizedBox(width: AbraSpacing.sm),
              Expanded(
                child: Text(
                  text,
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: foreground,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _LinkCard extends StatelessWidget {
  const _LinkCard({
    required this.state,
    required this.onCopy,
    required this.onOpen,
    required this.onWhatsapp,
    required this.onEmail,
    required this.onSms,
  });

  final ShareState state;
  final VoidCallback onCopy;
  final VoidCallback onOpen;
  final VoidCallback onWhatsapp;
  final VoidCallback onEmail;
  final VoidCallback onSms;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    final on = state.isActive;
    return AbraCard(
      child: Opacity(
        opacity: on ? 1 : 0.5,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              l10n.text(CustomerStrings.shareLinkTitle),
              style: textTheme.bodySmall,
            ),
            const SizedBox(height: AbraSpacing.xs),
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    state.url ?? 'abra.in/t/…',
                    style: textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                IconButton.filled(
                  tooltip: l10n.text(CustomerStrings.shareCopyLink),
                  style: IconButton.styleFrom(
                    backgroundColor: AbraColors.lightBlue,
                    foregroundColor: AbraColors.blue,
                    minimumSize: const Size.square(AbraSizes.minTouchTarget),
                  ),
                  onPressed: on ? onCopy : null,
                  icon: const Icon(Icons.content_copy_rounded),
                ),
              ],
            ),
            const SizedBox(height: AbraSpacing.sm),
            Wrap(
              spacing: AbraSpacing.sm,
              runSpacing: AbraSpacing.sm,
              children: <Widget>[
                TonalButton(
                  label: l10n.text(CustomerStrings.shareWhatsapp),
                  icon: Icons.chat_rounded,
                  onPressed: on ? onWhatsapp : null,
                ),
                TonalButton(
                  label: l10n.text(CustomerStrings.shareSms),
                  icon: Icons.sms_rounded,
                  onPressed: on ? onSms : null,
                ),
                TonalButton(
                  key: const Key('trip-share-email'),
                  label: l10n.text(AbraStrings.commonShareEmail),
                  icon: Icons.email_outlined,
                  onPressed: on ? onEmail : null,
                ),
                TonalButton(
                  label: l10n.text(CustomerStrings.shareCopyLink),
                  icon: Icons.link_rounded,
                  onPressed: on ? onCopy : null,
                ),
                TonalButton(
                  label: l10n.text(CustomerStrings.shareFamilyView),
                  icon: Icons.open_in_new_rounded,
                  onPressed: on ? onOpen : null,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _PeopleCard extends StatelessWidget {
  const _PeopleCard({required this.state, required this.now});

  final ShareState state;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final textTheme = Theme.of(context).textTheme;
    final people = state.isActive ? state.people : const <SharePerson>[];
    return AbraCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            header: true,
            child: Text(
              l10n.text(CustomerStrings.sharePeople),
              style: textTheme.titleSmall,
            ),
          ),
          const SizedBox(height: AbraSpacing.xs),
          if (people.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: AbraSpacing.sm),
              child: Text(
                l10n.text(CustomerStrings.sharePeopleNone),
                style: textTheme.bodyMedium,
              ),
            ),
          for (final person in people)
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 52),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: <Widget>[
                        Text(person.name, style: textTheme.titleSmall),
                        Text(
                          person.viewedAt == null
                              ? l10n.text(CustomerStrings.sharePersonNotOpened)
                              : l10n.text(
                                  CustomerStrings.sharePersonViewed,
                                  <String, Object?>{
                                    'minutes': now
                                        .difference(person.viewedAt!)
                                        .inMinutes,
                                  },
                                ),
                          style: textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const Icon(Icons.link_rounded, size: 18),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
