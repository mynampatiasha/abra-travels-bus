import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_models/shared_models.dart';
import 'package:shared_network/shared_network.dart';

import '../../app/providers.dart';

/// Partners, their wallet, API keys and webhooks (backend /admin/partners). Every figure and
/// every secret comes from the server; a secret is shown only in the answer that made it.
class PartnersApi {
  PartnersApi(this._client);

  final ApiClient _client;

  Future<List<JsonMap>> partners({
    String search = '',
    String status = 'ALL',
  }) async => (await _client.get(
    'admin/partners',
    query: <String, Object?>{
      if (search.trim().isNotEmpty) 'search': search.trim(),
      'status': status,
    },
  )).decodeList((json) => json);

  Future<JsonMap> create(JsonMap body) async => (await _client.post(
    'admin/partners',
    body: body,
  )).decodeObject((json) => json);

  Future<void> setStatus(String id, String status, String reason) =>
      _client.post(
        'admin/partners/$id/status',
        body: <String, Object?>{'status': status, 'reason': reason},
      );

  Future<void> credit(String id, int amountPaise, String reference) =>
      _client.post(
        'admin/partners/$id/wallet/credit',
        body: <String, Object?>{
          'amountPaise': amountPaise,
          'reference': reference,
        },
      );

  Future<List<JsonMap>> wallet(String id) async => (await _client.get(
    'admin/partners/$id/wallet',
  )).decodeList((json) => json);

  Future<List<JsonMap>> keys(String id) async => (await _client.get(
    'admin/partners/$id/api-clients',
  )).decodeList((json) => json);

  Future<JsonMap> issueKey(String id, String name, List<String> scopes) async =>
      (await _client.post(
        'admin/partners/$id/api-clients',
        body: <String, Object?>{'name': name, 'scopes': scopes},
      )).decodeObject((json) => json);

  Future<JsonMap> rotateKey(String keyId) async => (await _client.post(
    'admin/api-clients/$keyId/rotate',
  )).decodeObject((json) => json);

  Future<void> revokeKey(String keyId, String reason) => _client.post(
    'admin/api-clients/$keyId/revoke',
    body: <String, Object?>{'reason': reason},
  );

  Future<List<JsonMap>> webhooks(String id) async => (await _client.get(
    'admin/partners/$id/webhooks',
  )).decodeList((json) => json);

  Future<JsonMap> addWebhook(
    String id,
    String url,
    List<String> events,
  ) async => (await _client.post(
    'admin/partners/$id/webhooks',
    body: <String, Object?>{'url': url, 'events': events},
  )).decodeObject((json) => json);

  Future<void> removeWebhook(String webhookId) =>
      _client.post('admin/partner-webhooks/$webhookId/remove');

  Future<List<JsonMap>> deliveries(String partnerId) async =>
      (await _client.get(
        'admin/webhook-deliveries',
        query: <String, Object?>{'partnerId': partnerId, 'pageSize': 20},
      )).decodeList((json) => json);

  Future<void> retryDelivery(String deliveryId) =>
      _client.post('admin/webhook-deliveries/$deliveryId/retry');

  Future<JsonMap> monitoring(String partnerId) async => (await _client.get(
    'admin/api-monitoring',
    query: <String, Object?>{'partnerId': partnerId},
  )).decodeObject((json) => json);
}

final partnersApiProvider = Provider<PartnersApi>(
  (ref) => PartnersApi(ref.watch(appDependenciesProvider).apiClient),
);

const apiScopes = <String>[
  'trip:read',
  'booking:create',
  'booking:read',
  'booking:cancel',
  'refund:read',
  'webhook:manage',
];

const webhookEvents = <String>[
  'booking.confirmed',
  'booking.cancelled',
  'refund.updated',
  'trip.delayed',
  'trip.cancelled',
  'trip.departed',
  'trip.arrived',
];
