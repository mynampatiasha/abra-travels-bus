import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/portal_strings.dart';
import '../../routing/portal_routes.dart';

/// What a bus operator who is not signed in sees before sign-in: the
/// welcome page and a five-step tour of the portal, built from the shared
/// `AbraWelcomeFlow`. Every way out leads to sign-in, keeping the page the
/// person was heading to ([from]).
class PortalWelcomeScreen extends StatelessWidget {
  const PortalWelcomeScreen({this.from, super.key});

  final String? from;

  /// KYC → fleet → trips → crew → earnings. Each entry is the key prefix of
  /// its texts (`<prefix>Title`, `Tagline`, `Body`, `Point1..3`)
  /// and the local image asset path.
  static const List<(String, IconData, String)> steps =
      <(String, IconData, String)>[
    ('welcomeKyc', Icons.verified_rounded,
     'assets/images/client_slide1_kyc.gif'),
    ('welcomeFleet', Icons.directions_bus_rounded,
     'assets/images/client_slide2_fleet.gif'),
    ('welcomeTrips', Icons.event_available_rounded,
     'assets/images/client_slide3_trips.gif'),
    ('welcomeCrew', Icons.share_location_rounded,
     'assets/images/client_slide4_crew.gif'),
    ('welcomeEarnings', Icons.account_balance_wallet_rounded,
     'assets/images/client_slide5_earnings.gif'),
  ];

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final signIn = from == null
        ? PortalRoutes.signIn
        : Uri(
            path: PortalRoutes.signIn,
            queryParameters: <String, String>{PortalRoutes.fromParameter: from!},
          ).toString();
    return AbraWelcomeFlow(
      appName: l10n.text(PortalStrings.brandName),
      caption: l10n.text(PortalStrings.welcomeCaption),
      headline: <String>[
        l10n.text(PortalStrings.welcomeHeroLine1),
        l10n.text(PortalStrings.welcomeHeroLine2),
        l10n.text(PortalStrings.welcomeHeroLine3),
      ],
      supporting: l10n.text(PortalStrings.welcomeHeroSupporting),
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
      onSignIn: () => context.go(signIn),
    );
  }
}
