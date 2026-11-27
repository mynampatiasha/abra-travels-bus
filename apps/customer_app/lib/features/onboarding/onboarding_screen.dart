import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/customer_strings.dart';
import '../../routing/app_routes.dart';

/// The first-launch welcome of the customer app: the welcome page ("Take
/// the tour", "Sign in", "Look around first") and the five-step tour,
/// built from the shared `AbraWelcomeFlow`.
///
/// Every way out leads to the language step, the last step of the first
/// launch, which then marks the welcome as seen: "Sign in" (here and on the
/// last step of the tour) continues to sign-in, Skip and "Look around
/// first" continue to Home as a guest.
class OnboardingScreen extends StatelessWidget {
  const OnboardingScreen({super.key});

  /// The tour: search → seat → pay → track → safety. Each entry is the key
  /// prefix of its texts (`<prefix>Title`, `Tagline`, `Body`, `Point1..3`)
  /// and the local image asset path.
  static const List<(String, IconData, String)> steps =
      <(String, IconData, String)>[
    ('welcomeSearch', Icons.search_rounded,
     'assets/images/customer_slide1_search.gif'),
    ('welcomeSeat', Icons.event_seat_rounded,
     'assets/images/customer_slide2_seat.gif'),
    ('welcomePay', Icons.verified_user_rounded,
     'assets/images/customer_slide3_pay.gif'),
    ('welcomeTrack', Icons.near_me_rounded,
     'assets/images/customer_slide4_track.gif'),
    ('welcomeSafety', Icons.health_and_safety_rounded,
     'assets/images/customer_slide5_safety.gif'),
  ];

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    return AbraWelcomeFlow(
      appName: l10n.text(CustomerStrings.appName),
      headline: <String>[
        l10n.text(CustomerStrings.welcomeHeroLine1),
        l10n.text(CustomerStrings.welcomeHeroLine2),
        l10n.text(CustomerStrings.welcomeHeroLine3),
      ],
      supporting: l10n.text(CustomerStrings.welcomeHeroSupporting),
      steps: <AbraTourStep>[
        for (var i = 0; i < steps.length; i++)
          AbraTourStep(
            icon: steps[i].$2,
            imageAsset: steps[i].$3,
            accent: AbraTourAccents.sequence[i],
            title: l10n.text('${steps[i].$1}Title'),
            tagline: l10n.text('${steps[i].$1}Tagline'),
            description: l10n.text('${steps[i].$1}Body'),
            points: <String>[
              for (var p = 1; p <= 3; p++) l10n.text('${steps[i].$1}Point$p'),
            ],
          ),
      ],
      onSignIn: () => context.go(AppRoutes.languageFirstLaunchThenSignIn),
      onSkip: () => context.go(AppRoutes.languageFirstLaunch),
      browseLabel: l10n.text(CustomerStrings.welcomeBrowse),
      onBrowse: () => context.go(AppRoutes.languageFirstLaunch),
    );
  }
}
