import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_permissions/shared_permissions.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/browser_files.dart';
import '../../routing/admin_routes.dart';
import 'dashboard_detail_overlay.dart';
import 'insights_api.dart';

/// Dashboard (master plan D.1): number cards, what needs attention, bookings
/// over time, booking status, top routes and operators, latest activity.
/// Every value comes from GET /admin/dashboard.
///
/// Tapping a number card or an attention row opens an overlay on top of the
/// dashboard (see dashboard_detail_overlay.dart) instead of leaving the page;
/// the overlay has an "Open full page" button for real navigation.
///
/// The page title and subtitle are NOT repeated here: the shell's top bar
/// (AdminShell > AbraTopBar) already shows them.
class AdminDashboardPage extends ConsumerStatefulWidget {
  const AdminDashboardPage({super.key});

  @override
  ConsumerState<AdminDashboardPage> createState() => _AdminDashboardPageState();
}

class _AdminDashboardPageState extends ConsumerState<AdminDashboardPage> {
  String _range = '7d';
  late final bool _allowed = ref
      .read(accessProvider)
      .can(PermissionKeys.bookingsRead);
  late Future<DashboardData> _future = _load();

  /// Roles without bookings.read still land here: a plain note, and no server call.
  Future<DashboardData> _load() => _allowed
      ? ref.read(insightsApiProvider).dashboard(_range)
      : Future<DashboardData>.error(_NoAccess());

  void _setRange(String range) => setState(() {
    _range = range;
    _future = _load();
  });

  /// Pull-to-refresh (mobile) keeps the chosen range.
  Future<void> _refresh() async {
    setState(() => _future = _load());
    try {
      await _future;
    } on Object {
      // The error is shown by the FutureBuilder below.
    }
  }

  Future<void> _export() async {
    try {
      final bytes = await ref.read(insightsApiProvider).dashboardCsv(_range);
      downloadBytesFile('dashboard-$_range.csv', bytes, mimeType: 'text/csv');
    } on Object catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(problemText(error))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    final narrow = MediaQuery.sizeOf(context).width < 600;
    return Scaffold(
      backgroundColor: tone.background,
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.all(narrow ? AbraSpacing.md : AbraSpacing.xl),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1600),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: AbraSpacing.md,
                    runSpacing: AbraSpacing.sm,
                    children: <Widget>[
                      Wrap(
                        spacing: AbraSpacing.sm,
                        runSpacing: AbraSpacing.sm,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          for (final r in const <(String, String)>[
                            ('today', 'Today'),
                            ('7d', '7 days'),
                            ('30d', '30 days'),
                          ])
                            ChoiceChip(
                              key: Key('range-${r.$1}'),
                              showCheckmark: false,
                              label: Text(r.$2),
                              selected: _range == r.$1,
                              selectedColor: AbraColors.blue,
                              backgroundColor: tone.surface,
                              side: BorderSide(
                                color: _range == r.$1
                                    ? AbraColors.blue
                                    : tone.border,
                              ),
                              labelStyle: TextStyle(
                                fontWeight: FontWeight.w700,
                                color: _range == r.$1
                                    ? Colors.white
                                    : tone.body,
                              ),
                              onSelected: (_) => _setRange(r.$1),
                            ),
                        ],
                      ),
                      OutlinedButton.icon(
                        key: const Key('dashboard-export'),
                        onPressed: _export,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: tone.body,
                          side: BorderSide(color: tone.border),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        icon: const Icon(Icons.download, size: 18),
                        label: const Text('Export'),
                      ),
                    ],
                  ),
                  const SizedBox(height: AbraSpacing.lg),
                  FutureBuilder<DashboardData>(
                    future: _future,
                    builder: (context, snapshot) {
                      if (snapshot.error is _NoAccess) {
                        return _Panel(
                          child: _Message(
                            icon: Icons.lock_outline,
                            text: '${snapshot.error}',
                          ),
                        );
                      }
                      if (snapshot.hasError) {
                        return _Panel(
                          child: Column(
                            children: <Widget>[
                              _Message(
                                icon: Icons.cloud_off_outlined,
                                text: problemText(snapshot.error!),
                              ),
                              const SizedBox(height: 12),
                              FilledButton(
                                onPressed: () => _setRange(_range),
                                child: const Text('Try again'),
                              ),
                            ],
                          ),
                        );
                      }
                      if (snapshot.connectionState != ConnectionState.done ||
                          !snapshot.hasData) {
                        return const _Skeleton();
                      }
                      return _Body(data: snapshot.data!);
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NoAccess implements Exception {
  @override
  String toString() =>
      'Your role does not include the dashboard numbers. Use the menu to open your pages.';
}

// ---------------------------------------------------------------------------
// Look and feel
// ---------------------------------------------------------------------------

/// Colours that follow the light/dark theme chosen in the top bar.
class _Tone {
  const _Tone(this.isDark);

  factory _Tone.of(BuildContext context) =>
      _Tone(Theme.of(context).brightness == Brightness.dark);

  final bool isDark;

  Color get background =>
      isDark ? const Color(0xFF0B1620) : const Color(0xFFF3F5F7);
  Color get surface => isDark ? const Color(0xFF13222F) : Colors.white;
  Color get surfaceAlt =>
      isDark ? const Color(0xFF0F1C27) : const Color(0xFFF8FAFC);
  Color get border =>
      isDark ? const Color(0xFF2A3E50) : const Color(0xFFE2E8F0);
  Color get title => isDark ? Colors.white : AbraColors.navy;
  Color get body => isDark ? const Color(0xFFD3E2EE) : AbraColors.textPrimary;
  Color get muted => isDark ? const Color(0xFF9FB6C9) : AbraColors.textSecondary;
}

const Color _green = Color(0xFF16A34A);
const Color _red = Color(0xFFDC2626);
const Color _amber = Color(0xFFF59E0B);

Color _tint(Color color, double opacity) =>
    color.withAlpha((opacity * 255).round());

/// Icon and accent colour of a number card, chosen from its key and label.
({IconData icon, Color color}) _look(NumberCard card) {
  final text = '${card.key} ${card.label}'.toLowerCase();
  bool has(String s) => text.contains(s);
  if (has('refund')) {
    return (icon: Icons.currency_exchange_outlined, color: _amber);
  }
  if (has('commission')) {
    return (icon: Icons.percent_outlined, color: const Color(0xFF0D9488));
  }
  if (has('cancel')) {
    return (icon: Icons.cancel_outlined, color: _red);
  }
  if (has('revenue') || has('sales') || has('gross') || has('payment')) {
    return (icon: Icons.payments_outlined, color: _green);
  }
  if (has('booking')) {
    return (icon: Icons.confirmation_number_outlined, color: AbraColors.blue);
  }
  if (has('operator')) {
    return (
      icon: Icons.business_center_outlined,
      color: const Color(0xFF7C3AED),
    );
  }
  if (has('trip')) {
    return (icon: Icons.event_note_outlined, color: const Color(0xFF0D9488));
  }
  if (has('bus')) {
    return (
      icon: Icons.directions_bus_outlined,
      color: const Color(0xFF0EA5E9),
    );
  }
  if (has('customer') || has('user') || has('traveller')) {
    return (icon: Icons.people_outline, color: const Color(0xFFEC4899));
  }
  if (has('occupancy') || has('seat')) {
    return (icon: Icons.layers_outlined, color: const Color(0xFF6366F1));
  }
  return switch (card.unit) {
    'paise' => (icon: Icons.payments_outlined, color: _green),
    'percent' => (icon: Icons.percent_outlined, color: const Color(0xFF6366F1)),
    _ => (icon: Icons.analytics_outlined, color: AbraColors.blue),
  };
}

Color _statusColor(String status) {
  final s = status.toLowerCase();
  if (s.contains('confirm') ||
      s.contains('complete') ||
      s.contains('paid') ||
      s.contains('success')) {
    return _green;
  }
  if (s.contains('cancel') || s.contains('fail') || s.contains('reject')) {
    return _red;
  }
  if (s.contains('pend') ||
      s.contains('hold') ||
      s.contains('wait') ||
      s.contains('process') ||
      s.contains('refund')) {
    return _amber;
  }
  return AbraColors.blue;
}

String _when(String iso) {
  final at = DateTime.tryParse(iso)?.toLocal();
  if (at == null) {
    return '';
  }
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(at.day)}/${two(at.month)} ${two(at.hour)}:${two(at.minute)}';
}

String _dayLabel(String day) {
  final date = DateTime.tryParse(day);
  if (date == null) {
    return day.length > 6 ? day.substring(day.length - 5) : day;
  }
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(date.day)}/${two(date.month)}';
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

class _Body extends StatelessWidget {
  const _Body({required this.data});

  final DashboardData data;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        final width = box.maxWidth;
        final wide = width >= 860;
        final columns = width < 520 ? 1 : (width < 860 ? 2 : (width < 1180 ? 3 : 4));
        const gap = 14.0;
        final cardWidth = (width - (columns - 1) * gap) / columns;

        Widget pair(Widget a, Widget b) => wide
            ? Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(child: a),
                  const SizedBox(width: 16),
                  Expanded(child: b),
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[a, const SizedBox(height: 16), b],
              );

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Wrap(
              spacing: gap,
              runSpacing: gap,
              children: <Widget>[
                for (final card in data.cards)
                  SizedBox(
                    width: cardWidth,
                    child: _CardTile(card: card),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            _AttentionPanel(items: data.attention),
            const SizedBox(height: 16),
            pair(
              _Panel(
                title: 'Bookings over time',
                child: _BarChart(
                  points: data.byDay,
                  value: (p) => p.bookings,
                  topLabel: (p) => '${p.bookings}',
                  tooltip: (p) => '${p.day}: ${p.bookings} bookings',
                  color: AbraColors.blue,
                ),
              ),
              _Panel(
                title: 'Revenue and commission',
                child: _BarChart(
                  points: data.byDay,
                  value: (p) => p.grossPaise,
                  inner: (p) => p.commissionPaise,
                  topLabel: (p) => rupeesText(p.grossPaise),
                  tooltip: (p) =>
                      '${p.day}: ${rupeesText(p.grossPaise)} revenue · ${rupeesText(p.commissionPaise)} commission',
                  color: _green,
                  innerColor: const Color(0xFF0D9488),
                  legend: const <(String, Color)>[
                    ('Revenue', _green),
                    ('Commission', Color(0xFF0D9488)),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            _Panel(
              title: 'Booking status',
              child: data.status.isEmpty
                  ? const _EmptyNote('No bookings in this period.')
                  : Wrap(
                      spacing: 10,
                      runSpacing: 10,
                      children: <Widget>[
                        for (final s in data.status)
                          _StatusPill(
                            label: '${s['status']}',
                            count: '${s['count']}',
                          ),
                      ],
                    ),
            ),
            const SizedBox(height: 16),
            pair(
              _Panel(
                title: 'Top routes by bookings',
                child: _RankedList(
                  rows: data.topRoutes,
                  nameKey: 'route',
                  onTap: (_) =>
                      context.go('${AdminRoutes.reports}?type=routes'),
                ),
              ),
              _Panel(
                title: 'Top operators by sales',
                child: _RankedList(
                  rows: data.topOperators,
                  nameKey: 'operator',
                  onTap: (_) =>
                      context.go('${AdminRoutes.reports}?type=operators'),
                ),
              ),
            ),
            const SizedBox(height: 16),
            _Panel(
              title: 'Latest activity',
              trailing: TextButton(
                onPressed: () => context.go(AdminRoutes.audit),
                child: const Text('View full audit log'),
              ),
              child: _ActivityList(rows: data.activity),
            ),
          ],
        );
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Number cards
// ---------------------------------------------------------------------------

class _CardTile extends StatefulWidget {
  const _CardTile({required this.card});

  final NumberCard card;

  @override
  State<_CardTile> createState() => _CardTileState();
}

class _CardTileState extends State<_CardTile> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    final card = widget.card;
    final look = _look(card);
    final change = card.changePercent;
    final up = (change ?? 0) >= 0;
    final changeColor = up ? _green : _red;
    final changeText = change == null
        ? null
        : '${up ? '+' : ''}$change${card.unit == 'percent' ? ' pts' : '%'}';
    final note = <String>[
      if (change != null) 'vs previous',
      if (card.note.isNotEmpty) card.note,
    ].join(' · ');

    return MouseRegion(
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        decoration: BoxDecoration(
          color: tone.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: _hover ? look.color : tone.border),
          boxShadow: _hover
              ? <BoxShadow>[
                  BoxShadow(
                    color: _tint(look.color, 0.18),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                  ),
                ]
              : const <BoxShadow>[],
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            key: Key('card-${card.key}'),
            borderRadius: BorderRadius.circular(16),
            onTap: () => showDashboardDetail(
              context,
              title: card.label,
              goTo: card.goTo,
              icon: look.icon,
              accent: look.color,
              headline: card.valueText,
              caption: <String>[
                if (changeText != null) '$changeText vs previous',
                if (card.note.isNotEmpty) card.note,
              ].join(' · '),
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: _tint(look.color, 0.14),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(look.icon, size: 22, color: look.color),
                      ),
                      const Spacer(),
                      if (changeText != null)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: _tint(changeColor, 0.12),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(
                                up
                                    ? Icons.trending_up_rounded
                                    : Icons.trending_down_rounded,
                                size: 14,
                                color: changeColor,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                changeText,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                  color: changeColor,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Text(
                    card.label,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: tone.muted,
                    ),
                  ),
                  const SizedBox(height: 4),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Text(
                      card.valueText,
                      style: TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                        color: tone.title,
                        height: 1.1,
                      ),
                    ),
                  ),
                  if (note.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      note,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12, color: tone.muted),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Row(
                    children: <Widget>[
                      Text(
                        'View details',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: look.color,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Icon(
                        Icons.arrow_forward_rounded,
                        size: 14,
                        color: look.color,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Needs your attention
// ---------------------------------------------------------------------------

void _openAttention(BuildContext context, AttentionItem item) {
  final waiting = item.count > 0;
  showDashboardDetail(
    context,
    title: item.title,
    goTo: item.goTo,
    icon: waiting ? Icons.warning_amber_rounded : Icons.check_circle_outline,
    accent: waiting ? _red : _green,
    headline: '${item.count}',
    caption: waiting ? 'Needs your attention' : 'Nothing waiting',
  );
}

class _AttentionPanel extends StatelessWidget {
  const _AttentionPanel({required this.items});

  final List<AttentionItem> items;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    final waiting = items.where((i) => i.count > 0).toList();
    final clear = items.where((i) => i.count == 0).toList();

    return _Panel(
      title: 'Needs your attention',
      trailing: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: _tint(waiting.isEmpty ? _green : _red, 0.12),
          borderRadius: BorderRadius.circular(99),
        ),
        child: Text(
          waiting.isEmpty ? 'All clear' : '${waiting.length} waiting',
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w800,
            color: waiting.isEmpty ? _green : _red,
          ),
        ),
      ),
      child: items.isEmpty
          ? const _EmptyNote('Nothing to show.')
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (waiting.isNotEmpty)
                  LayoutBuilder(
                    builder: (context, box) {
                      final columns = box.maxWidth >= 700 ? 2 : 1;
                      const gap = 10.0;
                      final w = (box.maxWidth - (columns - 1) * gap) / columns;
                      return Wrap(
                        spacing: gap,
                        runSpacing: gap,
                        children: <Widget>[
                          for (final item in waiting)
                            SizedBox(
                              width: w,
                              child: _AttentionTile(item: item),
                            ),
                        ],
                      );
                    },
                  ),
                if (waiting.isNotEmpty && clear.isNotEmpty)
                  const SizedBox(height: 14),
                if (clear.isNotEmpty) ...<Widget>[
                  Text(
                    waiting.isEmpty
                        ? 'Nothing is waiting right now.'
                        : 'Nothing waiting',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: tone.muted,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: <Widget>[
                      for (final item in clear) _ClearChip(item: item),
                    ],
                  ),
                ],
              ],
            ),
    );
  }
}

class _AttentionTile extends StatelessWidget {
  const _AttentionTile({required this.item});

  final AttentionItem item;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    return Material(
      color: _tint(_red, tone.isDark ? 0.14 : 0.07),
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        key: Key('attention-${item.key}'),
        borderRadius: BorderRadius.circular(12),
        onTap: () => _openAttention(context, item),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: <Widget>[
              Container(
                constraints: const BoxConstraints(minWidth: 32),
                height: 32,
                padding: const EdgeInsets.symmetric(horizontal: 8),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: _red,
                  borderRadius: BorderRadius.circular(99),
                ),
                child: Text(
                  '${item.count}',
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  item.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: tone.title,
                  ),
                ),
              ),
              Icon(Icons.chevron_right, color: tone.muted),
            ],
          ),
        ),
      ),
    );
  }
}

class _ClearChip extends StatelessWidget {
  const _ClearChip({required this.item});

  final AttentionItem item;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    return Material(
      color: tone.surfaceAlt,
      shape: StadiumBorder(side: BorderSide(color: tone.border)),
      child: InkWell(
        key: Key('attention-${item.key}'),
        customBorder: const StadiumBorder(),
        onTap: () => _openAttention(context, item),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              const Icon(Icons.check_circle, size: 15, color: _green),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  item.title,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, color: tone.body),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

/// One bar per day. [inner] draws a second, darker part at the foot of each
/// bar (commission inside revenue). Every bar has its exact value as tooltip.
class _BarChart extends StatelessWidget {
  const _BarChart({
    required this.points,
    required this.value,
    required this.topLabel,
    required this.tooltip,
    required this.color,
    this.inner,
    this.innerColor,
    this.legend,
  });

  final List<DayPoint> points;
  final num Function(DayPoint) value;
  final num Function(DayPoint)? inner;
  final String Function(DayPoint) topLabel;
  final String Function(DayPoint) tooltip;
  final Color color;
  final Color? innerColor;
  final List<(String, Color)>? legend;

  static const double _height = 170;

  @override
  Widget build(BuildContext context) {
    if (points.isEmpty || points.every((p) => value(p) == 0)) {
      return const _EmptyNote('No bookings in this period.');
    }
    final tone = _Tone.of(context);
    final top = points.map(value).reduce((a, b) => a > b ? a : b);
    final showValues = points.length <= 8;
    final labelEvery = points.length <= 7 ? 1 : (points.length / 7).ceil();
    final barMax = _height - (showValues ? 22 : 4);
    final duration = MediaQuery.of(context).disableAnimations
        ? Duration.zero
        : const Duration(milliseconds: 450);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (legend != null) ...<Widget>[
          Wrap(
            spacing: 16,
            children: <Widget>[
              for (final entry in legend!)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Container(
                      width: 10,
                      height: 10,
                      decoration: BoxDecoration(
                        color: entry.$2,
                        borderRadius: BorderRadius.circular(3),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      entry.$1,
                      style: TextStyle(fontSize: 12, color: tone.muted),
                    ),
                  ],
                ),
            ],
          ),
          const SizedBox(height: 10),
        ],
        SizedBox(
          height: _height,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: <Widget>[
              for (final p in points)
                Expanded(
                  child: Tooltip(
                    message: tooltip(p),
                    child: TweenAnimationBuilder<double>(
                      tween: Tween<double>(
                        begin: 0,
                        end: top == 0 ? 0 : (value(p) / top).toDouble(),
                      ),
                      duration: duration,
                      curve: Curves.easeOutCubic,
                      builder: (context, t, _) {
                        final barHeight = value(p) == 0 ? 3.0 : 3 + (barMax - 3) * t;
                        final innerFraction = inner == null || value(p) == 0
                            ? 0.0
                            : (inner!(p) / value(p)).clamp(0.0, 1.0).toDouble();
                        return Column(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: <Widget>[
                            if (showValues)
                              SizedBox(
                                height: 18,
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Text(
                                    topLabel(p),
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: tone.muted,
                                    ),
                                  ),
                                ),
                              ),
                            Container(
                              height: barHeight,
                              margin: EdgeInsets.symmetric(
                                horizontal: points.length > 20 ? 1 : 4,
                              ),
                              clipBehavior: Clip.antiAlias,
                              decoration: BoxDecoration(
                                gradient: value(p) == 0
                                    ? null
                                    : LinearGradient(
                                        begin: Alignment.topCenter,
                                        end: Alignment.bottomCenter,
                                        colors: <Color>[
                                          color,
                                          _tint(color, 0.55),
                                        ],
                                      ),
                                color: value(p) == 0 ? tone.border : null,
                                borderRadius: const BorderRadius.vertical(
                                  top: Radius.circular(6),
                                ),
                              ),
                              alignment: Alignment.bottomCenter,
                              child: innerFraction > 0
                                  ? FractionallySizedBox(
                                      heightFactor: innerFraction,
                                      widthFactor: 1,
                                      child: ColoredBox(
                                        color: innerColor ?? color,
                                      ),
                                    )
                                  : null,
                            ),
                          ],
                        );
                      },
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 6),
        SizedBox(
          height: 16,
          child: Row(
            children: <Widget>[
              for (final (i, p) in points.indexed)
                Expanded(
                  child: i % labelEvery == 0
                      ? OverflowBox(
                          minWidth: 0,
                          maxWidth: 56,
                          child: Text(
                            _dayLabel(p.day),
                            maxLines: 1,
                            softWrap: false,
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 10, color: tone.muted),
                          ),
                        )
                      : const SizedBox.shrink(),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({required this.label, required this.count});

  final String label;
  final String count;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    final color = _statusColor(label);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: _tint(color, tone.isDark ? 0.18 : 0.10),
        borderRadius: BorderRadius.circular(99),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
          Text(label, style: TextStyle(fontSize: 13, color: tone.body)),
          const SizedBox(width: 8),
          Text(
            count,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w800,
              color: tone.title,
            ),
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

class _RankedList extends StatelessWidget {
  const _RankedList({
    required this.rows,
    required this.nameKey,
    required this.onTap,
  });

  final List<JsonMap> rows;
  final String nameKey;
  final void Function(JsonMap) onTap;

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) {
      return const _EmptyNote('Nothing yet.');
    }
    final tone = _Tone.of(context);
    return Column(
      children: <Widget>[
        for (final (i, row) in rows.indexed) ...<Widget>[
          InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: () => onTap(row),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
              child: Row(
                children: <Widget>[
                  Container(
                    width: 28,
                    height: 28,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: _tint(i == 0 ? _amber : AbraColors.blue, 0.15),
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      '${i + 1}',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: i == 0 ? _amber : AbraColors.blue,
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          '${row[nameKey]}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: tone.title,
                          ),
                        ),
                        Text(
                          '${row['bookings']} bookings',
                          style: TextStyle(fontSize: 12, color: tone.muted),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    rupeesText(row['grossPaise'] as num? ?? 0),
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: tone.title,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (i < rows.length - 1) Divider(height: 1, color: tone.border),
        ],
      ],
    );
  }
}

class _ActivityList extends StatelessWidget {
  const _ActivityList({required this.rows});

  final List<JsonMap> rows;

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) {
      return const _EmptyNote('Nothing yet.');
    }
    final tone = _Tone.of(context);
    return Column(
      children: <Widget>[
        for (final (i, row) in rows.indexed) ...<Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: _tint(AbraColors.blue, 0.12),
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(
                    Icons.history,
                    size: 16,
                    color: AbraColors.blue,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        '${row['label']}',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: tone.title,
                        ),
                      ),
                      Text(
                        '${row['actor']}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12, color: tone.muted),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  _when('${row['at']}'),
                  style: TextStyle(fontSize: 12, color: tone.muted),
                ),
              ],
            ),
          ),
          if (i < rows.length - 1) Divider(height: 1, color: tone.border),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

class _EmptyNote extends StatelessWidget {
  const _EmptyNote(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(
        children: <Widget>[
          Icon(Icons.inbox_outlined, size: 18, color: tone.muted),
          const SizedBox(width: 8),
          Expanded(
            child: Text(text, style: TextStyle(color: tone.muted)),
          ),
        ],
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    return Column(
      children: <Widget>[
        Icon(icon, size: 32, color: tone.muted),
        const SizedBox(height: 10),
        Text(
          text,
          textAlign: TextAlign.center,
          style: TextStyle(color: tone.body),
        ),
      ],
    );
  }
}

/// Grey placeholders shown while the numbers load.
class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    Widget block(double height) => Container(
      height: height,
      decoration: BoxDecoration(
        color: tone.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: tone.border),
      ),
    );
    return LayoutBuilder(
      builder: (context, box) {
        final columns = box.maxWidth < 520 ? 1 : (box.maxWidth < 860 ? 2 : 4);
        final w = (box.maxWidth - (columns - 1) * 14) / columns;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Wrap(
              spacing: 14,
              runSpacing: 14,
              children: <Widget>[
                for (var i = 0; i < 4; i++) SizedBox(width: w, child: block(150)),
              ],
            ),
            const SizedBox(height: 16),
            block(180),
            const SizedBox(height: 16),
            block(220),
          ],
        );
      },
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child, this.title, this.trailing});

  final Widget child;
  final String? title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final tone = _Tone.of(context);
    return Container(
      decoration: BoxDecoration(
        color: tone.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: tone.border),
      ),
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (title != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      title!,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: tone.title,
                      ),
                    ),
                  ),
                  ?trailing,
                ],
              ),
            ),
          child,
        ],
      ),
    );
  }
}