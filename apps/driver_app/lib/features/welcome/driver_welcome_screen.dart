import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../core/l10n/driver_strings.dart';
import '../../routing/driver_routes.dart';

/// What a driver who is not signed in sees first: the welcome page and a
/// five-step tour of the app, built from the shared `AbraWelcomeFlow` in
/// its phone layout. Every way out leads to sign-in.
class DriverWelcomeScreen extends StatelessWidget {
  const DriverWelcomeScreen({super.key});

  /// Trips → passengers → checklist → live → SOS. Each entry is the key
  /// prefix of its texts (`<prefix>Title`, `Tagline`, `Body`, `Point1..3`)
  /// and the local image asset path.
  static const List<(String, IconData, String)> steps =
      <(String, IconData, String)>[
    ('driverWelcomeTrips', Icons.today_rounded,
     'assets/images/driver_slide1_trips.gif'),
    ('driverWelcomePassengers', Icons.how_to_reg_rounded,
     'assets/images/driver_slide2_passengers.gif'),
    ('driverWelcomeChecklist', Icons.fact_check_rounded,
     'assets/images/driver_slide3_checklist.gif'),
    ('driverWelcomeLive', Icons.my_location_rounded,
     'assets/images/driver_slide4_live.gif'),
    ('driverWelcomeSos', Icons.sos_rounded,
     'assets/images/driver_slide5_sos.gif'),
  ];

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    return AbraWelcomeFlow(
      appName: l10n.text(DriverStrings.welcomeBrandName),
      caption: l10n.text(DriverStrings.welcomeCaption),
      phoneFirst: true,
      headline: <String>[
        l10n.text(DriverStrings.welcomeHeroLine1),
        l10n.text(DriverStrings.welcomeHeroLine2),
        l10n.text(DriverStrings.welcomeHeroLine3),
      ],
      supporting: l10n.text(DriverStrings.welcomeHeroSupporting),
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
      onSignIn: () => context.go(DriverRoutes.signIn),
    );
  }
}
