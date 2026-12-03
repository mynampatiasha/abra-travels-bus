import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_core/shared_core.dart';

enum SocialSignInProvider { google, apple }

/// Firebase proves the Google identity; the app callback exchanges only its ID
/// token for the existing Abra session. Firebase sessions are cleared afterwards.
class GoogleSignInButton extends StatefulWidget {
  const GoogleSignInButton({
    required this.exchange,
    this.enabled = true,
    this.obtainIdToken,
    this.provider = SocialSignInProvider.google,
    this.showTerms = true,
    this.termsAccepted = false,
    this.iconOnly = false,
    this.errorTitle = 'Unable to sign in',
    this.okLabel = 'OK',
    this.translateError,
    this.firebaseOptions,
    super.key,
  });

  /// The app's own Firebase web project, used in a browser when the build was
  /// started without the ABRA_FIREBASE_* values (a plain `flutter run`).
  /// Values passed with --dart-define always win, so a staging or production
  /// build can point sign-in at another project. Phones use their own
  /// Firebase files instead (see `_startFirebase`).
  final FirebaseOptions? firebaseOptions;

  /// The title and button of the popup shown when sign-in fails, and the app's
  /// wording for an error message (return the message itself when there is none).
  final String errorTitle;
  final String okLabel;
  final String Function(String message)? translateError;
  final Future<void> Function(String idToken, String? linkPassword) exchange;
  final bool enabled;
  final SocialSignInProvider provider;
  final bool showTerms;
  final bool termsAccepted;
  final bool iconOnly;

  /// Injectable provider for platform integrations and deterministic popup tests.
  final Future<String?> Function()? obtainIdToken;
  @override
  State<GoogleSignInButton> createState() => _GoogleSignInButtonState();
}

class _GoogleSignInButtonState extends State<GoogleSignInButton> {
  bool _busy = false;
  bool _terms = false;
  String? _error;

  Future<void> _signIn() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    FirebaseAuth? auth;
    GoogleSignIn? native;
    try {
      Future<String?> firebaseToken() async {
        await _startFirebase();
        final firebaseAuth = FirebaseAuth.instance;
        auth = firebaseAuth;
        UserCredential credential;
        if (widget.provider == SocialSignInProvider.apple) {
          final provider = AppleAuthProvider()
            ..addScope('email')
            ..addScope('name');
          credential = kIsWeb
              ? await firebaseAuth.signInWithPopup(provider)
              : await firebaseAuth.signInWithProvider(provider);
        } else if (kIsWeb) {
          final provider = GoogleAuthProvider()
            ..setCustomParameters({'prompt': 'select_account'});
          credential = await firebaseAuth.signInWithPopup(provider);
        } else {
          final google = GoogleSignIn(
            // The Firebase project's Web client ID (public, not a secret):
            // the server checks the sign-in against it. A --dart-define wins.
            serverClientId: const String.fromEnvironment(
              'ABRA_GOOGLE_SERVER_CLIENT_ID',
              defaultValue:
                  '626328346112-bur4e8d9flbaas7lgpj4it35io3vn8hm.apps.googleusercontent.com',
            ),
          );
          native = google;
          final account = await google.signIn();
          if (account == null) return null;
          final tokens = await account.authentication;
          credential = await firebaseAuth.signInWithCredential(
            GoogleAuthProvider.credential(
              idToken: tokens.idToken,
              accessToken: tokens.accessToken,
            ),
          );
        }
        return credential.user?.getIdToken(true);
      }

      final token = await (widget.obtainIdToken ?? firebaseToken)();
      if (token == null) {
        throw StateError('Google sign-in was cancelled.');
      }
      try {
        await widget.exchange(token, null);
      } on AppException catch (e) {
        if (e.failure is! ApiFailure ||
            (e.failure as ApiFailure).details['googleLinkRequired'] != true) {
          rethrow;
        }
        if (!mounted) return;
        final password = await _linkPassword();
        if (password == null) rethrow;
        await widget.exchange(token, password);
      }
    } on FirebaseAuthException catch (e) {
      if (mounted) {
        setState(() {
          // Written for Google; an Apple button shows "Apple" instead.
          _error = switch (e.code) {
            'popup-closed-by-user' ||
            'cancelled-popup-request' ||
            'web-context-canceled' ||
            'canceled' => 'Google sign-in was cancelled.',
            'popup-blocked' => 'Allow pop-ups for this site and try again.',
            'network-request-failed' => 'Check your connection and try again.',
            'user-disabled' => 'This Google account is disabled.',
            // The provider is not switched on in Firebase yet.
            'operation-not-allowed' =>
              'Google sign-in is not switched on yet. Use your mobile number for now.',
            // This website is not in Firebase's authorised domains.
            'unauthorized-domain' =>
              'Google sign-in is not allowed on this website yet. Use your mobile number for now.',
            _ => 'Google sign-in failed. Please try again.',
          };
        });
      }
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _error = e is StateError
              ? e.message
              : e is AppException && e.failure is ApiFailure
              ? (e.failure as ApiFailure).message
              : 'Sign-in failed. Please try again.';
        });
      }
    } finally {
      try {
        await auth?.signOut();
        await native?.signOut();
      } on Object {
        /* Abra owns the session. */
      }
      if (mounted) {
        setState(() => _busy = false);
        if (widget.iconOnly && _error != null) {
          final shown = widget.translateError?.call(_error!) ?? _error!;
          final message = widget.provider == SocialSignInProvider.apple
              ? shown.replaceAll('Google', 'Apple')
              : shown;
          await showDialog<void>(
            context: context,
            builder: (context) => AlertDialog(
              title: Text(widget.errorTitle),
              content: Text(message),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(context),
                  child: Text(widget.okLabel),
                ),
              ],
            ),
          );
          if (mounted) setState(() => _error = null);
        }
      }
    }
  }

  /// Starts Firebase the same way push notifications do. In a browser: the
  /// ABRA_FIREBASE_* values given with --dart-define, or else the app's own
  /// [GoogleSignInButton.firebaseOptions]. On a phone: the phone's own
  /// Firebase files (google-services.json on Android, GoogleService-Info.plist
  /// on iPhone), because Apple and Google sign-in there need the phone app
  /// registered in Firebase, not the web app.
  Future<void> _startFirebase() async {
    if (Firebase.apps.isNotEmpty) return;
    const notConfigured = 'Google sign-in is not configured. Contact support.';
    if (kIsWeb) {
      const apiKey = String.fromEnvironment('ABRA_FIREBASE_API_KEY');
      const project = String.fromEnvironment('ABRA_FIREBASE_PROJECT_ID');
      final options = apiKey.isNotEmpty && project.isNotEmpty
          ? const FirebaseOptions(
              apiKey: apiKey,
              projectId: project,
              appId: String.fromEnvironment('ABRA_FIREBASE_APP_ID'),
              messagingSenderId: String.fromEnvironment(
                'ABRA_FIREBASE_MESSAGING_SENDER_ID',
              ),
              authDomain: String.fromEnvironment('ABRA_FIREBASE_AUTH_DOMAIN'),
              storageBucket: String.fromEnvironment(
                'ABRA_FIREBASE_STORAGE_BUCKET',
              ),
            )
          : widget.firebaseOptions;
      if (options == null) throw StateError(notConfigured);
      await Firebase.initializeApp(options: options);
      return;
    }
    try {
      await Firebase.initializeApp();
    } on Object {
      // No google-services.json / GoogleService-Info.plist in this build.
      throw StateError(notConfigured);
    }
  }

  Future<String?> _linkPassword() async {
    final controller = TextEditingController();
    final value = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Link your existing account'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'If you already have an Abra account with this email, confirm its current password. Accounts are never merged without this check.',
            ),
            TextField(
              controller: controller,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Current password'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, controller.text),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    controller.dispose();
    return value;
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (widget.showTerms)
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          value: _terms,
          onChanged: _busy
              ? null
              : (value) => setState(() => _terms = value ?? false),
          title: const Text('I agree to the terms and privacy policy'),
          controlAffinity: ListTileControlAffinity.leading,
        ),
      if (widget.iconOnly)
        Tooltip(
          message: widget.provider == SocialSignInProvider.apple
              ? 'Continue with Apple'
              : 'Continue with Google',
          child: SizedBox(
            width: 48,
            height: 48,
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(
                padding: EdgeInsets.zero,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              onPressed:
                  widget.enabled && (_terms || widget.termsAccepted) && !_busy
                  ? _signIn
                  : null,
              child: _busy
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : widget.provider == SocialSignInProvider.apple
                  ? const Icon(
                      Icons.apple,
                      size: 24,
                      color: Colors.black,
                      semanticLabel: 'Continue with Apple',
                    )
                  : Semantics(
                      label: 'Continue with Google',
                      child: const CustomPaint(
                        size: Size(22, 22),
                        painter: _GoogleIconPainter(),
                      ),
                    ),
            ),
          ),
        )
      else
        OutlinedButton.icon(
          onPressed:
              widget.enabled && (_terms || widget.termsAccepted) && !_busy
              ? _signIn
              : null,
          icon: _busy
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : widget.provider == SocialSignInProvider.apple
              ? const Icon(Icons.apple)
              : const Text(
                  'G',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 20),
                ),
          label: Text(
            widget.provider == SocialSignInProvider.apple
                ? 'Continue with Apple'
                : 'Continue with Google',
          ),
        ),
      if (_error != null && !widget.iconOnly)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(
            widget.provider == SocialSignInProvider.apple
                ? _error!.replaceAll('Google', 'Apple')
                : _error!,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
        ),
    ],
  );
}

class _GoogleIconPainter extends CustomPainter {
  const _GoogleIconPainter();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 24, size.height / 24);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4.5;
    const ring = Rect.fromLTWH(3, 3, 18, 18);
    paint.color = const Color(0xFF4285F4);
    canvas.drawArc(ring, 0, 0.85, false, paint);
    paint.color = const Color(0xFF34A853);
    canvas.drawArc(ring, 0.85, 1.8, false, paint);
    paint.color = const Color(0xFFFBBC05);
    canvas.drawArc(ring, 2.65, 0.95, false, paint);
    paint.color = const Color(0xFFEA4335);
    canvas.drawArc(ring, 3.6, 1.95, false, paint);
    paint.color = const Color(0xFF4285F4);
    canvas.drawLine(const Offset(12, 12), const Offset(21, 12), paint);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_GoogleIconPainter oldDelegate) => false;
}
