import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';

import '../../../app/providers.dart';
import '../../discovery/controllers/trip_selection_controller.dart';
import '../models/ticket_models.dart';
import '../repositories/ticket_repository.dart';
import 'booking_draft_controller.dart';

/// The ticket of a booking.
final ticketProvider = FutureProvider.autoDispose.family<Ticket, String>(
  (ref, bookingId) => ref.watch(ticketRepositoryProvider).ticket(bookingId),
);

/// Shares [text] through the system share sheet. A provider, so a test can
/// replace it and see what would have been shared.
final shareTextProvider = Provider<Future<void> Function(String text)>(
  (ref) => (text) async {
    await Share.share(text);
  },
);

/// Copies [text] to the clipboard.
final copyTextProvider = Provider<Future<void> Function(String text)>(
  (ref) =>
      (text) => Clipboard.setData(ClipboardData(text: text)),
);

/// The ticket PDF the server makes (`GET /bookings/:id/ticket/pdf`, owner only,
/// after payment). Needs a connection. Throws when the download fails or when
/// what arrives is not a PDF, so a broken file is never saved.
final ticketPdfDownloadProvider =
    Provider<Future<Uint8List> Function(String bookingId)>(
      (ref) => (bookingId) async {
        final bytes = await ref
            .read(appDependenciesProvider)
            .apiClient
            .getBytes('bookings/${Uri.encodeComponent(bookingId)}/ticket/pdf');
        if (bytes.length < 5 || String.fromCharCodes(bytes, 0, 5) != '%PDF-') {
          throw const FormatException('The ticket download is not a PDF');
        }
        return bytes;
      },
    );

/// Hands a PDF to the system to save or share (a download in the browser).
final pdfSaverProvider =
    Provider<Future<void> Function(Uint8List bytes, String filename)>(
      (ref) => (bytes, filename) async {
        await Printing.sharePdf(bytes: bytes, filename: filename);
      },
    );

/// Clears what the customer chose for [tripId] once the booking is paid, so
/// a new booking starts empty.
void finishBooking(WidgetRef ref, String tripId) {
  ref.read(tripSelectionProvider(tripId).notifier).setSeats(const <String>[]);
  ref.read(bookingDraftProvider(tripId).notifier).reset();
}
