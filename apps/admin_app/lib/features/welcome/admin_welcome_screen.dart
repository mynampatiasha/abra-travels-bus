import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../routing/admin_routes.dart';

/// Welcome + tour for the Admin app, shown from admin_welcome.html.
/// "Sign in" and "Skip" both lead to sign-in.
class AdminWelcomeScreen extends StatelessWidget {
  const AdminWelcomeScreen({this.from, super.key});

  /// The page the person was heading to; kept through sign-in.
  final String? from;

  @override
  Widget build(BuildContext context) {
    final signIn = from == null
        ? AdminRoutes.signIn
        : Uri(
            path: AdminRoutes.signIn,
            queryParameters: <String, String>{AdminRoutes.fromParameter: from!},
          ).toString();
    return AbraHtmlWelcome(
      asset: 'assets/images/admin_welcome.html',
      onSignIn: () => context.go(signIn),
    );
  }
}
