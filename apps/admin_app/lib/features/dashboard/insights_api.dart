import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';

import '../../app/providers.dart';
import '../../core/async_value_view.dart';

/// Dashboard, reports and popular routes (master plan D.1, D.32, D.28): models and calls.
/// Every number comes from the backend; nothing is computed or invented on the device.

num _num(Object? value) => value is num ? value : 0;
int _int(Object? value) => _num(value).toInt();
String _str(Object? value) => value == null ? '' : '$value';

/// "₹1,234.56" from integer paise (Indian grouping).
String rupeesText(num paise) {
  final whole = (paise ~/ 100).abs();
  final cents = (paise.abs() % 100).toInt().toString().padLeft(2, '0');
  final digits = whole.toString();
  String grouped;
  if (digits.length <= 3) {
    grouped = digits;
  } else {
    final last3 = digits.substring(digits.length - 3);
    var rest = digits.substring(0, digits.length - 3);
    final parts = <String>[];
    while (rest.length > 2) {
      parts.insert(0, rest.substring(rest.length - 2));
      rest = rest.substring(0, rest.length - 2);
    }
    if (rest.isNotEmpty) parts.insert(0, rest);
    grouped = '${parts.join(',')},$last3';
  }
  return '${paise < 0 ? '-' : ''}₹$grouped${cents == '00' ? '' : '.$cents'}';
}

class NumberCard {
  const NumberCard({
    required this.key,
    required this.label,
    required this.value,
    required this.unit,
    required this.changePercent,
    required this.note,
    required this.goTo,
  });

  factory NumberCard.fromJson(JsonMap json) => NumberCard(
    key: _str(json['key']),
    label: _str(json['label']),
    value: json['value'] is num ? json['value']! as num : null,
    unit: _str(json['unit']),
    changePercent: json['changePercent'] is num
        ? json['changePercent']! as num
        : null,
    note: _str(json['note']),
    goTo: _str(json['goTo']),
  );

  final String key;
  final String label;
  final num? value;

  /// count, paise, percent or rating.
  final String unit;
  final num? changePercent;
  final String note;
  final String goTo;

  String get valueText {
    final v = value;
    if (v == null) return '—';
    return switch (unit) {
      'paise' => rupeesText(v),
      'percent' => '$v%',
      'rating' => '${v.toStringAsFixed(1)} / 5',
      _ => '$v',
    };
  }
}

class AttentionItem {
  const AttentionItem({
    required this.key,
    required this.title,
    required this.count,
    required this.goTo,
  });

  factory AttentionItem.fromJson(JsonMap json) => AttentionItem(
    key: _str(json['key']),
    title: _str(json['title']),
    count: _int(json['count']),
    goTo: _str(json['goTo']),
  );

  final String key;
  final String title;
  final int count;
  final String goTo;
}

class DayPoint {
  const DayPoint({
    required this.day,
    required this.bookings,
    required this.grossPaise,
    required this.commissionPaise,
  });

  factory DayPoint.fromJson(JsonMap json) => DayPoint(
    day: _str(json['day']),
    bookings: _int(json['bookings']),
    grossPaise: _int(json['grossPaise']),
    commissionPaise: _int(json['commissionPaise']),
  );

  final String day;
  final int bookings;
  final int grossPaise;
  final int commissionPaise;
}

class DashboardData {
  const DashboardData({
    required this.cards,
    required this.attention,
    required this.byDay,
    required this.status,
    required this.topRoutes,
    required this.topOperators,
    required this.activity,
  });

  factory DashboardData.fromJson(JsonMap json) {
    List<JsonMap> list(String key) => <JsonMap>[
      for (final item
          in json[key] is List ? json[key]! as List : const <Object?>[])
        if (item is Map) asJsonMap(item),
    ];
    return DashboardData(
      cards: list('cards').map(NumberCard.fromJson).toList(),
      attention: list('attention').map(AttentionItem.fromJson).toList(),
      byDay: list('bookingsByDay').map(DayPoint.fromJson).toList(),
      status: list('bookingStatus'),
      topRoutes: list('topRoutes'),
      topOperators: list('topOperators'),
      activity: list('latestActivity'),
    );
  }

  final List<NumberCard> cards;
  final List<AttentionItem> attention;
  final List<DayPoint> byDay;
  final List<JsonMap> status;
  final List<JsonMap> topRoutes;
  final List<JsonMap> topOperators;
  final List<JsonMap> activity;
}

class ReportData {
  const ReportData({
    required this.type,
    required this.rows,
    required this.byDay,
    required this.totals,
  });

  factory ReportData.fromJson(JsonMap json) => ReportData(
    type: _str(json['type']),
    rows: <JsonMap>[
      for (final item
          in json['rows'] is List ? json['rows']! as List : const <Object?>[])
        if (item is Map) asJsonMap(item),
    ],
    byDay: <DayPoint>[
      for (final item
          in json['byDay'] is List ? json['byDay']! as List : const <Object?>[])
        if (item is Map) DayPoint.fromJson(asJsonMap(item)),
    ],
    totals: json['totals'] is Map
        ? asJsonMap(json['totals']! as Map)
        : const <String, Object?>{},
  );

  final String type;
  final List<JsonMap> rows;
  final List<DayPoint> byDay;
  final JsonMap totals;
}

class PopularRouteItem {
  const PopularRouteItem({
    required this.id,
    required this.order,
    required this.route,
    required this.shown,
    required this.bookings30d,
    required this.busesThisWeek,
    required this.minFarePaise,
  });

  factory PopularRouteItem.fromJson(JsonMap json) {
    final live = json['live'] is Map
        ? asJsonMap(json['live']! as Map)
        : const <String, Object?>{};
    return PopularRouteItem(
      id: _str(json['id']),
      order: _int(json['order']),
      route: _str(json['route']),
      shown: json['shown'] == true,
      bookings30d: _int(json['bookings30d']),
      busesThisWeek: _int(live['busesThisWeek']),
      minFarePaise: live['minFarePaise'] is num
          ? (live['minFarePaise']! as num).toInt()
          : null,
    );
  }

  final String id;
  final int order;
  final String route;
  final bool shown;
  final int bookings30d;
  final int busesThisWeek;
  final int? minFarePaise;
}

class InsightsApi {
  InsightsApi(this._client);

  final ApiClient _client;

  Future<DashboardData> dashboard(String range) async {
    final res = await _client.get(
      'admin/dashboard',
      query: <String, Object?>{'range': range},
    );
    return res.decodeObject(DashboardData.fromJson);
  }

  Future<Uint8List> dashboardCsv(String range) =>
      _client.getBytes('admin/dashboard/export?range=$range');

  Future<ReportData> report(String type, String range, String search) async {
    final res = await _client.get(
      'admin/reports/$type',
      query: <String, Object?>{
        'range': range,
        if (search.trim().isNotEmpty) 'search': search.trim(),
      },
    );
    return res.decodeObject(ReportData.fromJson);
  }

  Future<List<JsonMap>> reportRows(
    String type,
    String range,
    String key,
  ) async {
    final res = await _client.get(
      'admin/reports/$type/rows',
      query: <String, Object?>{'range': range, 'key': key},
    );
    return res.decodeList((json) => json);
  }

  Future<Uint8List> reportCsv(
    String type,
    String range,
    String search, {
    String format = 'csv',
  }) => _client.getBytes(
    'admin/reports/export?${Uri(queryParameters: <String, String>{'type': type, 'range': range, 'format': format, if (search.trim().isNotEmpty) 'search': search.trim()}).query}',
  );

  Future<Uint8List> reportRowsCsv(
    String type,
    String range,
    String key,
  ) => _client.getBytes(
    'admin/reports/$type/export?${Uri(queryParameters: <String, String>{'range': range, 'key': key}).query}',
  );

  Future<List<PopularRouteItem>> popularRoutes() async => (await _client.get(
    'admin/popular-routes',
  )).decodeList(PopularRouteItem.fromJson);

  Future<List<JsonMap>> popularCandidates() async => (await _client.get(
    'admin/popular-routes/candidates',
  )).decodeList((json) => json);

  Future<void> addPopular(String slug) async => _client.post(
    'admin/popular-routes',
    body: <String, Object?>{'slug': slug},
  );

  Future<void> togglePopular(String id) async =>
      _client.patch('admin/popular-routes/$id/active');

  Future<void> reorderPopular(List<String> ids) async => _client.patch(
    'admin/popular-routes/order',
    body: <String, Object?>{'ids': ids},
  );

  Future<void> deletePopular(String id) async =>
      _client.delete('admin/popular-routes/$id');

  Future<void> restorePopular(String id) async =>
      _client.post('admin/popular-routes/$id/restore');

  Future<Uint8List> popularCsv() =>
      _client.getBytes('admin/popular-routes/export');
}

final insightsApiProvider = Provider<InsightsApi>(
  (ref) => InsightsApi(ref.watch(appDependenciesProvider).apiClient),
);

/// The server's plain message for a failed call.
String problemText(Object error) {
  final failure = failureOf(error);
  if (failure is ApiFailure) {
    if (failure.isForbidden) return 'You do not have permission to do this.';
    final issues = failure.details['issues'];
    if (issues is List && issues.isNotEmpty && issues.first is Map) {
      final text = (issues.first as Map)['message'];
      if (text is String && text.isNotEmpty) return text;
    }
    if (failure.message.isNotEmpty) return failure.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}
