import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../routing/portal_routes.dart';

/// Welcome + tour for the Portal app, shown from client_welcome.html.
/// "Sign in" and "Skip" both lead to sign-in.
class PortalWelcomeScreen extends StatelessWidget {
  const PortalWelcomeScreen({this.from, super.key});

  /// The page the person was heading to; kept through sign-in.
  final String? from;

  @override
  Widget build(BuildContext context) {
    final signIn = from == null
        ? PortalRoutes.signIn
        : Uri(
            path: PortalRoutes.signIn,
            queryParameters: <String, String>{PortalRoutes.fromParameter: from!},
          ).toString();
    return AbraHtmlWelcome(
      asset: 'assets/images/client_welcome.html',
      onSignIn: () => context.go(signIn),
    );
  }
}
