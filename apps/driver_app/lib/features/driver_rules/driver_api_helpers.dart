import 'package:dio/dio.dart' show FormData, MultipartFile;
import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_core/shared_core.dart';
import '../../app/providers.dart';

/// The plain sentence to show the driver for a failed call (the server's own words when it gave one).
String plainError(Object error) {
  if (error is AppException) {
    final failure = error.failure;
    if (failure is ApiFailure) return failure.message;
    if (failure is NetworkFailure || failure is TimeoutFailure) {
      return 'No connection. Check your internet and try again.';
    }
    if (failure is SessionExpiredFailure) return 'Please sign in again.';
  }
  return 'Something went wrong. Please try again.';
}

/// Lets the driver pick a photo or PDF. Tests replace it.
Future<List<PlatformFile>> pickProofFiles() async {
  final result = await FilePicker.pickFiles(allowMultiple: true, withData: true);
  return result?.files ?? const <PlatformFile>[];
}

final proofPickerProvider = Provider<Future<List<PlatformFile>> Function()>((ref) => pickProofFiles);

/// Uploads one proof file (`POST /files/proofs`) and returns its id.
Future<String> uploadProof(WidgetRef ref, PlatformFile file) async {
  final bytes = file.bytes;
  if (bytes == null) {
    throw const AppException(UnexpectedFailure('File could not be read'));
  }
  final response = await ref.read(driverApiClientProvider).postForm(
        '/files/proofs',
        FormData.fromMap(<String, Object?>{
          'file': MultipartFile.fromBytes(bytes, filename: file.name),
        }),
      );
  final data = response.data;
  return data is Map ? '${data['id'] ?? data['_id']}' : '';
}
