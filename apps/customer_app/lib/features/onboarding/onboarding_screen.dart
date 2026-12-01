import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../routing/app_routes.dart';

/// The first-launch welcome of the customer app: the customer HTML welcome
/// page and its tour (assets/images/customer_welcome.html), the same kind of
/// page the driver, admin and client portal apps show. A web view on phones,
/// an iframe in the browser.
///
/// "Sign in" and "Skip" on the page both lead to the language step, the last
/// step of the first launch, which marks the welcome as seen and opens Home.
/// From Home the customer signs in whenever they choose to.
class OnboardingScreen extends StatelessWidget {
  const OnboardingScreen({super.key});

  /// The HTML page shown.
  static const asset = 'assets/images/customer_welcome.html';

  @override
  Widget build(BuildContext context) => AbraHtmlWelcome(
    asset: asset,
    onSignIn: () => context.go(AppRoutes.languageFirstLaunch),
    onSkip: () => context.go(AppRoutes.languageFirstLaunch),
  );
}
