import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';

/// Allowed rating tag keys matching the backend enum in `rating.schema.ts`.
abstract final class RatingTags {
  static const cleanliness = 'CLEANLINESS';
  static const punctuality = 'PUNCTUALITY';
  static const staffBehaviour = 'STAFF_BEHAVIOUR';
  static const overallExperience = 'OVERALL_EXPERIENCE';

  static const ordered = <String>[
    cleanliness,
    punctuality,
    staffBehaviour,
    overallExperience,
  ];
}

class BookingRating {
  const BookingRating({
    required this.id,
    required this.bookingId,
    required this.pnr,
    required this.routeName,
    required this.operatorName,
    required this.stars,
    required this.tags,
    this.comment,
    required this.canEdit,
    required this.editableUntil,
    required this.createdAt,
  });

  factory BookingRating.fromJson(Map<String, Object?> json) => BookingRating(
        id: '${json['id'] ?? ''}',
        bookingId: '${json['bookingId'] ?? ''}',
        pnr: '${json['pnr'] ?? ''}',
        routeName: '${json['routeName'] ?? ''}',
        operatorName: '${json['operatorName'] ?? ''}',
        stars: (json['stars'] as num?)?.toInt() ?? 0,
        tags: ((json['tags'] as List?) ?? const <Object?>[])
            .map((e) => '$e')
            .toList(growable: false),
        comment: json['comment'] as String?,
        canEdit: json['canEdit'] as bool? ?? false,
        editableUntil: DateTime.tryParse('${json['editableUntil'] ?? ''}'),
        createdAt: DateTime.tryParse('${json['createdAt'] ?? ''}'),
      );

  final String id;
  final String bookingId;
  final String pnr;
  final String routeName;
  final String operatorName;
  final int stars;
  final List<String> tags;
  final String? comment;
  final bool canEdit;
  final DateTime? editableUntil;
  final DateTime? createdAt;
}

class CustomerBookingRatingState {
  const CustomerBookingRatingState({
    this.rating,
    required this.canRate,
    required this.canEdit,
    required this.routeName,
    required this.operatorName,
    this.departureAt,
  });

  factory CustomerBookingRatingState.fromJson(Map<String, Object?> json) {
    final rawRating = json['rating'];
    return CustomerBookingRatingState(
      rating: rawRating is Map
          ? BookingRating.fromJson(Map<String, Object?>.from(rawRating))
          : null,
      canRate: json['canRate'] as bool? ?? false,
      canEdit: json['canEdit'] as bool? ?? false,
      routeName: '${json['routeName'] ?? ''}',
      operatorName: '${json['operatorName'] ?? ''}',
      departureAt: DateTime.tryParse('${json['departureAt'] ?? ''}'),
    );
  }

  final BookingRating? rating;
  final bool canRate;
  final bool canEdit;
  final String routeName;
  final String operatorName;
  final DateTime? departureAt;
}

final bookingRatingStateProvider = FutureProvider.autoDispose
    .family<CustomerBookingRatingState, String>((ref, bookingId) async {
  final client = ref.watch(appDependenciesProvider).apiClient;
  final response = await client.get('bookings/$bookingId/rating');
  return CustomerBookingRatingState.fromJson(
    Map<String, Object?>.from(response.data as Map),
  );
});

class RatingRepository {
  RatingRepository(this._ref);
  final Ref _ref;

  Future<BookingRating> submitOrUpdate({
    required String bookingId,
    required bool isUpdate,
    required int stars,
    required List<String> tags,
    String? comment,
  }) async {
    final client = _ref.read(appDependenciesProvider).apiClient;
    final trimmed = comment?.trim() ?? '';
    final body = <String, Object?>{
      'stars': stars,
      'tags': tags,
      if (trimmed.isNotEmpty) 'comment': trimmed,
    };
    final response = isUpdate
        ? await client.patch('bookings/$bookingId/rating', body: body)
        : await client.post('bookings/$bookingId/rating', body: body);
    _ref.invalidate(bookingRatingStateProvider(bookingId));
    return BookingRating.fromJson(
      Map<String, Object?>.from(response.data as Map),
    );
  }
}

final ratingRepositoryProvider = Provider<RatingRepository>(
  (ref) => RatingRepository(ref),
);
