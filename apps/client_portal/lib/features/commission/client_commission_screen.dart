import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';
import 'package:shared_theme/shared_theme.dart';

import '../../app/providers.dart';
import '../../core/async_value_view.dart';
import '../../core/widgets/portal_section_title.dart';

/// Commission (master plan E.17): the rules that apply to you (read-only, set by Abra) and a price
/// calculator: your fare in, what the customer pays and what you receive out. Everything is
/// worked out by the backend (GET /client/commission, POST /client/commission/calculate).
final clientCommissionProvider = FutureProvider.autoDispose<JsonMap>((
  ref,
) async {
  final response = await ref
      .watch(appDependenciesProvider)
      .apiClient
      .get('client/commission');
  return response.decodeObject((JsonMap json) => json);
});

String _rupees(num paise) =>
    '₹${(paise / 100).toStringAsFixed(paise % 100 == 0 ? 0 : 2)}';

class ClientCommissionScreen extends ConsumerWidget {
  const ClientCommissionScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(clientCommissionProvider);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(AbraSpacing.xxl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const PortalSectionTitle(
            title: 'Commission rules',
            subtitle: 'Rules agreed with Abra Travels for platform ticketing',
            breadcrumbs: <String>['Money', 'Commission'],
          ),
          const SizedBox(height: AbraSpacing.xl),
          async.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (error, _) => Column(
              children: <Widget>[
                const Text('The commission rules could not be loaded.'),
                TextButton(
                  onPressed: () => ref.invalidate(clientCommissionProvider),
                  child: const Text('Try again'),
                ),
              ],
            ),
            data: (data) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _RulesCard(data: data),
                const SizedBox(height: AbraSpacing.xl),
                _Calculator(data: data),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

BoxDecoration get _box => BoxDecoration(
  color: Colors.white,
  borderRadius: BorderRadius.circular(AbraRadius.lg),
  border: Border.all(color: AbraColors.border),
  boxShadow: AbraShadows.soft,
);

class _RulesCard extends StatelessWidget {
  const _RulesCard({required this.data});

  final JsonMap data;

  @override
  Widget build(BuildContext context) {
    final rules = <JsonMap>[
      for (final r
          in data['rules'] is List ? data['rules']! as List : const <Object?>[])
        if (r is Map) asJsonMap(r),
    ];
    final def = data['default'] is Map
        ? asJsonMap(data['default']! as Map)
        : const <String, Object?>{};
    const scopeWords = <String, String>{
      'OPERATOR': 'Your company',
      'ROUTE': 'Route',
      'BUS_TYPE': 'Bus type',
    };
    return Container(
      decoration: _box,
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Text(
            'Rules that apply to you',
            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
          ),
          const SizedBox(height: 4),
          const Text(
            'Set by Abra. The most specific rule wins: route, then bus type, then your company, then the default.',
            style: TextStyle(color: AbraColors.textSecondary, fontSize: 13),
          ),
          const SizedBox(height: 12),
          if (rules.isEmpty)
            const Text('No special rule: the default applies.'),
          for (final r in rules)
            ListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: Text(
                '${scopeWords[r['scope']] ?? r['scope']}: ${r['targetName']}',
              ),
              subtitle: Text(
                'Since ${'${r['effectiveFrom']}'.split('T').first}',
              ),
              trailing: Text(
                '${r['commission']}',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          if (def.isNotEmpty)
            ListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: const Text('Default'),
              trailing: Text(
                '${def['commission'] ?? ''}',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
        ],
      ),
    );
  }
}

class _Calculator extends ConsumerStatefulWidget {
  const _Calculator({required this.data});

  final JsonMap data;

  @override
  ConsumerState<_Calculator> createState() => _CalculatorState();
}

class _CalculatorState extends ConsumerState<_Calculator> {
  final TextEditingController _fare = TextEditingController();
  String? _routeId;
  String? _busTypeId;
  int _seats = 1;
  JsonMap? _result;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _fare.dispose();
    super.dispose();
  }

  Future<void> _calculate() async {
    final rupees = double.tryParse(_fare.text.trim());
    if (rupees == null || rupees < 0) {
      setState(() => _error = 'Enter your fare per seat in rupees.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final response = await ref
          .read(appDependenciesProvider)
          .apiClient
          .post(
            'client/commission/calculate',
            body: <String, Object?>{
              'farePerSeatPaise': (rupees * 100).round(),
              'seats': _seats,
              'routeId': ?_routeId,
              'busTypeId': ?_busTypeId,
            },
          );
      setState(() => _result = response.decodeObject((JsonMap json) => json));
    } on Object catch (error) {
      final failure = failureOf(error);
      setState(
        () => _error = failure is ApiFailure && failure.message.isNotEmpty
            ? failure.message
            : 'The price could not be worked out. Try again.',
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final routes = <JsonMap>[
      for (final r
          in widget.data['routes'] is List
              ? widget.data['routes']! as List
              : const <Object?>[])
        if (r is Map) asJsonMap(r),
    ];
    final busTypes = <JsonMap>[
      for (final b
          in widget.data['busTypes'] is List
              ? widget.data['busTypes']! as List
              : const <Object?>[])
        if (b is Map) asJsonMap(b),
    ];
    final amounts = _result?['amounts'] is Map
        ? asJsonMap(_result!['amounts']! as Map)
        : null;
    final rule = _result?['rule'] is Map
        ? asJsonMap(_result!['rule']! as Map)
        : null;
    return Container(
      decoration: _box,
      padding: const EdgeInsets.all(AbraSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const Text(
            'Price calculator',
            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              SizedBox(
                width: 200,
                child: TextField(
                  key: const Key('fare'),
                  controller: _fare,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Your fare per seat (Rs)',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              SizedBox(
                width: 260,
                child: DropdownButtonFormField<String?>(
                  key: const Key('route'),
                  initialValue: _routeId,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Route',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: <DropdownMenuItem<String?>>[
                    const DropdownMenuItem<String?>(child: Text('Any route')),
                    for (final r in routes)
                      DropdownMenuItem<String?>(
                        value: '${r['id']}',
                        child: Text('${r['name']}'),
                      ),
                  ],
                  onChanged: (v) => setState(() => _routeId = v),
                ),
              ),
              SizedBox(
                width: 220,
                child: DropdownButtonFormField<String?>(
                  initialValue: _busTypeId,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Bus type',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: <DropdownMenuItem<String?>>[
                    const DropdownMenuItem<String?>(
                      child: Text('Any bus type'),
                    ),
                    for (final b in busTypes)
                      DropdownMenuItem<String?>(
                        value: '${b['id']}',
                        child: Text('${b['name']}'),
                      ),
                  ],
                  onChanged: (v) => setState(() => _busTypeId = v),
                ),
              ),
              DropdownButton<int>(
                value: _seats,
                items: <DropdownMenuItem<int>>[
                  for (var s = 1; s <= 6; s++)
                    DropdownMenuItem<int>(
                      value: s,
                      child: Text('$s seat${s == 1 ? '' : 's'}'),
                    ),
                ],
                onChanged: (v) => setState(() => _seats = v ?? 1),
              ),
              FilledButton(
                key: const Key('calculate'),
                onPressed: _busy ? null : _calculate,
                child: const Text('Calculate'),
              ),
            ],
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(
                _error!,
                style: const TextStyle(color: AbraColors.danger),
              ),
            ),
          if (amounts != null) ...<Widget>[
            const SizedBox(height: 16),
            Text(
              'Rule used: ${rule?['commission'] ?? ''}',
              style: const TextStyle(color: AbraColors.textSecondary),
            ),
            const SizedBox(height: 8),
            for (final row in <(String, String)>[
              ('Your fare', 'operatorFare'),
              ('Abra commission', 'commission'),
              ('Fare shown to the customer', 'fareShown'),
              ('GST', 'gst'),
              ('Convenience fee', 'convenienceFee'),
              ('Customer pays', 'customerPays'),
              ('You receive', 'operatorReceives'),
            ])
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: <Widget>[
                    Expanded(child: Text(row.$1)),
                    Text(
                      _rupees((amounts[row.$2] as num?) ?? 0),
                      key: Key('amount-${row.$2}'),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}
