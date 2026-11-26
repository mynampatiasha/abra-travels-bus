import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/admin_strings.dart';
import '../../routing/admin_routes.dart';

/// What a staff member who is not signed in sees before sign-in: the
/// welcome page and a five-step tour of the management app, built from the
/// shared `AbraWelcomeFlow`. Every way out leads to sign-in, keeping the
/// section the person was heading to ([from]).
class AdminWelcomeScreen extends StatelessWidget {
  const AdminWelcomeScreen({this.from, super.key});

  final String? from;

  /// Approvals → bookings → commission → safety → staff. Each entry is the
  /// key prefix of its texts (`<prefix>Title`, `Tagline`, `Body`,
  /// `Point1..3`).
  static const List<(String, IconData)> steps = <(String, IconData)>[
    ('welcomeApprove', Icons.verified_user_rounded),
    ('welcomeBookings', Icons.receipt_long_rounded),
    ('welcomeCommission', Icons.payments_rounded),
    ('welcomeSafety', Icons.health_and_safety_rounded),
    ('welcomeStaff', Icons.admin_panel_settings_rounded),
  ];

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final signIn = from == null
        ? AdminRoutes.signIn
        : Uri(
            path: AdminRoutes.signIn,
            queryParameters: <String, String>{AdminRoutes.fromParameter: from!},
          ).toString();
    return AbraWelcomeFlow(
      appName: l10n.text(AdminStrings.brandName),
      caption: l10n.text(AdminStrings.welcomeCaption),
      headline: <String>[
        l10n.text(AdminStrings.welcomeHeroLine1),
        l10n.text(AdminStrings.welcomeHeroLine2),
        l10n.text(AdminStrings.welcomeHeroLine3),
      ],
      supporting: l10n.text(AdminStrings.welcomeHeroSupporting),
      steps: <AbraTourStep>[
        for (var i = 0; i < steps.length; i++)
          AbraTourStep(
            icon: steps[i].$2,
            imageAsset: const <String>[
              'assets/slide1_animated_emblem.gif',
              'assets/slide2_pentagon_bookings.gif',
              'assets/slide3_star_commission.gif',
              'assets/slide4_hexagon_safety.gif',
              'assets/slide5_diamond_staff.gif',
            ][i],
            imagePackage: 'shared_ui',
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
