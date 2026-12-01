import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../routing/driver_routes.dart';

/// Welcome + tour for the Driver app, shown from driver_welcome.html.
/// "Sign in" and "Skip" both lead to sign-in.
class DriverWelcomeScreen extends StatelessWidget {
  const DriverWelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) => AbraHtmlWelcome(
    asset: 'assets/images/driver_welcome.html',
    onSignIn: () => context.go(DriverRoutes.signIn),
  );
}
