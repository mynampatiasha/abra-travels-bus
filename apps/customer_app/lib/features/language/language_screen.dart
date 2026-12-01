import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_authentication/shared_authentication.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../app/providers.dart';
import '../../core/ui/sticky_action_bar.dart';
import '../../l10n/customer_strings.dart';
import '../../routing/app_routes.dart';

import '../onboarding/first_launch.dart';
import '../profile/profile_repository.dart';

/// Lets the user pick the app language, or follow the device. The choice
/// applies immediately and is remembered on the device. Also the last step
/// of the first launch ([isFirstLaunch]), with "Continue" to Home.
///
/// Layout: one column on phones, two columns once the content area is wide
/// enough (tablets, web, landscape). Tiles grow with the text scale, so large
/// system fonts never clip.
class LanguageScreen extends ConsumerWidget {
  const LanguageScreen({this.isFirstLaunch = false, super.key});

  final bool isFirstLaunch;

  /// Content width at which the list switches to two columns.
  static const double _twoColumnBreakpoint = 600;

  /// Widest the screen is allowed to grow when it shows two columns.
  static const double _wideMaxWidth = 840;

  /// Applies the choice on this device and, for a signed-in customer, keeps it on the account so
  /// that messages and a new phone use the same language. A failure here changes nothing on screen.
  Future<void> _choose(WidgetRef ref, Locale? locale) async {
    await ref
        .read(appDependenciesProvider)
        .localeController
        .selectLocale(locale);
    if (locale == null || ref.read(authStateProvider) is! AuthSignedIn) return;
    try {
      await ref
          .read(profileRepositoryProvider)
          .update(language: locale.languageCode);
    } on Object {
      // The device already uses the language; the account catches up on the next choice
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final controller = ref.watch(appDependenciesProvider).localeController;
    final isWide = MediaQuery.sizeOf(context).width >= _twoColumnBreakpoint;

    return Scaffold(
      appBar: AbraTopBar(
        title: l10n.text(CustomerStrings.languageTitle),
        automaticallyImplyLeading: !isFirstLaunch,
      ),
      bottomNavigationBar: isFirstLaunch
          ? StickyActionBar(
              actionLabel: l10n.text(AbraStrings.commonContinue),
              actionIcon: Icons.arrow_forward,
              onAction: () {
                ref.read(welcomeSeenProvider.notifier).markSeen();
                context.go(AppRoutes.home);
              },
            )
          : null,
      body: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final languages = controller.config.languages;
          // The language the app is shown in right now.
          final current = languages
              .where(
                (language) =>
                    language.locale.languageCode ==
                    controller.locale.languageCode,
              )
              .firstOrNull;
          // English names help someone reading English find their language;
          // in any other language the names stay in their own script only.
          final showEnglishNames = controller.locale.languageCode == 'en';
          return ListView(
            padding: EdgeInsets.zero,
            children: <Widget>[
              _Intro(
                headline: l10n.text(CustomerStrings.languageHeadline),
                supporting: l10n.text(CustomerStrings.languageSupporting),
                maxWidth: isWide ? _wideMaxWidth : AbraSizes.maxFormWidth,
              ),
              AbraPageContainer(
                maxWidth: isWide ? _wideMaxWidth : AbraSizes.maxFormWidth,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AbraSpacing.sm,
                    AbraSpacing.sm * 2,
                    AbraSpacing.sm,
                    AbraSpacing.sm * 3,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      // "Follow device" is a mode, not a language, so it gets its own
                      // full-width row with a device icon instead of a language code.
                      _LanguageOption(
                        label: l10n.text(AbraStrings.languageFollowDevice),
                        // Which language "device" means here and now.
                        subtitle: controller.followsDevice && current != null
                            ? l10n.text(
                                CustomerStrings.languageDeviceNow,
                                <String, Object?>{
                                  'language': current.nativeName,
                                },
                              )
                            : null,
                        isSelected: controller.followsDevice,
                        onTap: () => unawaited(_choose(ref, null)),
                        leading: const _LeadingBadge.icon(
                          Icons.smartphone_outlined,
                        ),
                      ),
                      const SizedBox(height: AbraSpacing.sm * 2),
                      LayoutBuilder(
                        builder: (context, constraints) {
                          final columns =
                              constraints.maxWidth >=
                                  _twoColumnBreakpoint - 2 * AbraSpacing.sm
                              ? 2
                              : 1;
                          const gap = AbraSpacing.sm * 1.25;
                          final tileWidth =
                              (constraints.maxWidth - gap * (columns - 1)) /
                              columns;
                          return Wrap(
                            spacing: gap,
                            runSpacing: gap,
                            children: <Widget>[
                              for (final language in languages)
                                SizedBox(
                                  width: tileWidth,
                                  child: _LanguageOption(
                                    // A language is always listed under its own name.
                                    label: language.nativeName,
                                    subtitle: showEnglishNames
                                        ? _englishName(language)
                                        : null,
                                    locale: language.locale,
                                    isSelected:
                                        controller.userSelected ==
                                        language.locale,
                                    onTap: () => unawaited(
                                      _choose(ref, language.locale),
                                    ),
                                    leading: _LeadingBadge.code(
                                      language.locale.languageCode,
                                    ),
                                  ),
                                ),
                            ],
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  /// The English name of [language], when it differs from its own name.
  static String? _englishName(SupportedLanguage language) {
    final name = _englishNames[language.locale.languageCode];
    return name == null || name == language.nativeName ? null : name;
  }

  static const Map<String, String> _englishNames = <String, String>{
    'en': 'English',
    'hi': 'Hindi',
    'te': 'Telugu',
    'kn': 'Kannada',
    'ta': 'Tamil',
    'ml': 'Malayalam',
    'mr': 'Marathi',
    'bn': 'Bengali',
  };
}

/// The top of the page: a translate icon on the brand colour, a headline and
/// one line on where the choice can be changed later.
class _Intro extends StatelessWidget {
  const _Intro({
    required this.headline,
    required this.supporting,
    required this.maxWidth,
  });

  final String headline;
  final String supporting;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    // A rounded card in the page width, with clear space under the top bar.
    return Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AbraSpacing.sm,
            AbraSpacing.md,
            AbraSpacing.sm,
            0,
          ),
          child: DecoratedBox(
            decoration: const BoxDecoration(
              gradient: AbraGradients.brandDeep,
              borderRadius: BorderRadius.all(Radius.circular(20)),
              boxShadow: AbraShadows.soft,
            ),
            child: Padding(
              padding: const EdgeInsets.all(AbraSpacing.md),
              child: Row(
                children: <Widget>[
                  ExcludeSemantics(
                    child: Container(
                      width: 52,
                      height: 52,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: AbraColors.white.withValues(alpha: 0.14),
                      ),
                      child: const Icon(
                        Icons.translate_rounded,
                        color: AbraColors.white,
                        size: 26,
                      ),
                    ),
                  ),
                  const SizedBox(width: AbraSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Semantics(
                          header: true,
                          child: Text(
                            headline,
                            style: theme.textTheme.titleLarge?.copyWith(
                              color: AbraColors.white,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          supporting,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: AbraColors.white.withValues(alpha: 0.85),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One selectable row. The selected row is tinted, outlined in the primary
/// colour and shows a check mark, so the choice never depends on colour alone.
class _LanguageOption extends StatelessWidget {
  const _LanguageOption({
    required this.label,
    required this.isSelected,
    required this.onTap,
    required this.leading,
    this.locale,
    this.subtitle,
  });

  final String label;

  /// A short second line: the English name, or which language "device" means.
  final String? subtitle;
  final bool isSelected;
  final VoidCallback onTap;
  final Widget leading;
  final Locale? locale;

  static const double _radius = 16;
  static const double _borderWidth =
      1.5; // constant, so selecting never shifts layout
  static const double _checkSize = 24;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final selectedLabel = AbraLocalizations.of(
      context,
    ).text(CustomerStrings.languageSelected);
    final borderRadius = BorderRadius.circular(_radius);

    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: isSelected,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOut,
        decoration: BoxDecoration(
          color: isSelected
              ? scheme.primaryContainer
              : scheme.surfaceContainerLow,
          borderRadius: borderRadius,
          border: Border.all(
            color: isSelected ? scheme.primary : scheme.outlineVariant,
            width: _borderWidth,
          ),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            borderRadius: borderRadius,
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(
                minHeight: AbraSizes.minTouchTarget + 16,
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AbraSpacing.sm * 2,
                  vertical: AbraSpacing.sm * 1.25,
                ),
                child: Row(
                  children: <Widget>[
                    _SelectionScope(isSelected: isSelected, child: leading),
                    const SizedBox(width: AbraSpacing.sm * 2),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            label,
                            locale: locale,
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: isSelected
                                  ? FontWeight.w700
                                  : FontWeight.w500,
                              color: isSelected
                                  ? scheme.onPrimaryContainer
                                  : scheme.onSurface,
                            ),
                          ),
                          if (subtitle != null)
                            Text(
                              subtitle!,
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: isSelected
                                    ? scheme.onPrimaryContainer.withValues(
                                        alpha: 0.8,
                                      )
                                    : scheme.onSurfaceVariant,
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: AbraSpacing.sm),
                    // Reserve the check's space so text never jumps on select.
                    SizedBox(
                      width: _checkSize,
                      height: _checkSize,
                      child: AnimatedScale(
                        scale: isSelected ? 1 : 0.4,
                        duration: const Duration(milliseconds: 180),
                        curve: Curves.easeOutBack,
                        child: AnimatedOpacity(
                          opacity: isSelected ? 1 : 0,
                          duration: const Duration(milliseconds: 120),
                          child: isSelected
                              ? Icon(
                                  Icons.check_circle,
                                  size: _checkSize,
                                  color: scheme.primary,
                                  semanticLabel: selectedLabel,
                                )
                              : const SizedBox.shrink(),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Passes the selected state down to the leading badge.
class _SelectionScope extends InheritedWidget {
  const _SelectionScope({required this.isSelected, required super.child});

  final bool isSelected;

  static bool of(BuildContext context) =>
      context
          .dependOnInheritedWidgetOfExactType<_SelectionScope>()
          ?.isSelected ??
      false;

  @override
  bool updateShouldNotify(_SelectionScope oldWidget) =>
      oldWidget.isSelected != isSelected;
}

/// Round badge at the start of a row: a short language code ("EN", "HI") or an icon.
class _LeadingBadge extends StatelessWidget {
  const _LeadingBadge.code(String this.code) : icon = null;
  const _LeadingBadge.icon(IconData this.icon) : code = null;

  final String? code;
  final IconData? icon;

  static const double _size = 44;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final selected = _SelectionScope.of(context);
    final foreground = selected ? scheme.onPrimary : scheme.onSurfaceVariant;

    return ExcludeSemantics(
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOut,
        width: _size,
        height: _size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: selected ? scheme.primary : scheme.surfaceContainerHighest,
        ),
        child: icon != null
            ? Icon(icon, size: 22, color: foreground)
            : Text(
                code!.toUpperCase(),
                maxLines: 1,
                style: theme.textTheme.labelLarge?.copyWith(
                  color: foreground,
                  fontWeight: FontWeight.w700,
                ),
              ),
      ),
    );
  }
}
