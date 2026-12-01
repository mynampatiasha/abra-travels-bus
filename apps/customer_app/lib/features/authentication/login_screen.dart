import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../l10n/customer_strings.dart';
import '../../routing/app_routes.dart';
import 'auth_brand_banner.dart';
import 'gate/sign_in_flow.dart';
import 'welcome_offer_banner.dart';

/// Sign-in as a page, for links to `/login` (and old `/otp` links). Inside
/// the app sign-in opens as a sheet over the current screen instead
/// (`requireSignIn`). Both use the same flow. After sign-in the router opens
/// the location in `from`, or Home.
///
/// Layout: on phones and narrow windows the form sits in one centred card.
/// From [_splitBreakpoint] wide, the page splits: a brand panel on the left
/// and the sign-in card on the right. The sign-in logic is unchanged.
class LoginScreen extends StatelessWidget {
  const LoginScreen({super.key});

  /// Window width from which the brand panel appears beside the form.
  static const double _splitBreakpoint = 900;

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final isSplit = MediaQuery.sizeOf(context).width >= _splitBreakpoint;

    return SignInFlow(
      builder: (context, step, content, onBackToPhone) => Scaffold(
        backgroundColor: Theme.of(context).colorScheme.surfaceContainerLow,
        appBar: AbraTopBar(
          title: l10n.text(
            step == SignInStepView.phone
                ? CustomerStrings.authLoginTitle
                : CustomerStrings.routeOtpTitle,
          ),
          leading: step == SignInStepView.code
              ? BackButton(onPressed: onBackToPhone)
              : GoRouter.of(context).canPop()
              ? null
              : IconButton(
                  icon: const Icon(Icons.home_outlined),
                  tooltip: l10n.text(CustomerStrings.navHome),
                  onPressed: () => context.go(AppRoutes.home),
                ),
          actions: <Widget>[
            IconButton(
              icon: const Icon(Icons.language),
              tooltip: l10n.text(CustomerStrings.languageChangeAction),
              onPressed: () => context.push(AppRoutes.language),
            ),
          ],
        ),
        body: SafeArea(
          top: false,
          child: isSplit
              ? Row(
                  children: <Widget>[
                    const Expanded(flex: 5, child: _BrandPanel()),
                    Expanded(
                      flex: 6,
                      child: _FormColumn(step: step, content: content),
                    ),
                  ],
                )
              : _FormColumn(step: step, content: content),
        ),
      ),
    );
  }
}

/// Scrolling column with the offer, the brand banner and the sign-in card.
class _FormColumn extends StatelessWidget {
  const _FormColumn({required this.step, required this.content});

  final SignInStepView step;
  final Widget content;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;

    return AbraPageContainer(
      maxWidth: AbraSizes.maxFormWidth,
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(
          horizontal: AbraSpacing.sm,
          vertical: AbraSpacing.lg,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            const WelcomeOfferBanner(),
            const SizedBox(height: AbraSpacing.md),
            if (step == SignInStepView.phone) ...<Widget>[
              const AuthBrandBanner(),
              const SizedBox(height: AbraSpacing.md),
            ],
            // The form sits on its own raised surface so it is the clear focus.
            DecoratedBox(
              decoration: BoxDecoration(
                color: scheme.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: scheme.outlineVariant),
                boxShadow: AbraShadows.soft,
              ),
              // Its own transparent Material so the tap ripples and highlights of
              // the tiles inside are drawn above the white card, not hidden under it.
              child: Material(
                type: MaterialType.transparency,
                child: Padding(
                  padding: const EdgeInsets.all(AbraSpacing.md),
                  // A short fade when moving between the phone and code steps.
                  child: AnimatedSwitcher(
                    duration: const Duration(milliseconds: 220),
                    switchInCurve: Curves.easeOut,
                    child: KeyedSubtree(
                      key: ValueKey<SignInStepView>(step),
                      child: content,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Left side on wide windows: brand colour, logo and app name.
class _BrandPanel extends StatelessWidget {
  const _BrandPanel();

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final theme = Theme.of(context);

    return DecoratedBox(
      decoration: const BoxDecoration(gradient: AbraGradients.brandDeep),
      child: Stack(
        children: <Widget>[
          // Soft circles for depth; purely decorative.
          Positioned(
            top: -90,
            right: -70,
            child: ExcludeSemantics(child: _Circle(size: 280, opacity: 0.08)),
          ),
          Positioned(
            bottom: -120,
            left: -80,
            child: ExcludeSemantics(child: _Circle(size: 340, opacity: 0.06)),
          ),
          LayoutBuilder(
            builder: (context, constraints) => SingleChildScrollView(
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight),
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.all(AbraSpacing.lg),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        DecoratedBox(
                          decoration: const BoxDecoration(
                            color: AbraColors.white,
                            borderRadius: AbraRadius.medium,
                            boxShadow: AbraShadows.soft,
                          ),
                          child: const SizedBox.square(
                            dimension: 88,
                            child: Padding(
                              padding: EdgeInsets.all(AbraSpacing.sm),
                              child: Image(
                                image: AssetImage(
                                  AbraLogo.assetName,
                                  package: 'shared_ui',
                                ),
                                fit: BoxFit.contain,
                                filterQuality: FilterQuality.medium,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: AbraSpacing.md),
                        Text(
                          l10n.text(CustomerStrings.appName),
                          textAlign: TextAlign.center,
                          style: theme.textTheme.headlineMedium?.copyWith(
                            color: AbraColors.white,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Circle extends StatelessWidget {
  const _Circle({required this.size, required this.opacity});

  final double size;
  final double opacity;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: AbraColors.white.withValues(alpha: opacity),
    ),
  );
}
