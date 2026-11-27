import 'package:flutter/material.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';

import 'abra_brand.dart';

/// The plain top bar for every normal screen across Abra Travels apps.
///
/// Features:
/// - Single theme rule: background navy (or navy -> deep blue gradient),
///   white title and icons, title size 20, weight w600, same height,
///   no centred title.
/// - Shows [title] once (with optional [subtitle]).
/// - Optional [onRefresh] callback: shows a small white refresh icon
///   (Icons.refresh, size 22) on the right with a translated tooltip "Refresh".
class AbraTopBar extends StatelessWidget implements PreferredSizeWidget {
  const AbraTopBar({
    required this.title,
    this.subtitle,
    this.actions,
    this.leading,
    this.automaticallyImplyLeading = true,
    this.bottom,
    this.onRefresh,
    super.key,
  });

  final String title;
  final String? subtitle;
  final List<Widget>? actions;
  final Widget? leading;
  final bool automaticallyImplyLeading;
  final PreferredSizeWidget? bottom;
  final VoidCallback? onRefresh;

  @override
  Size get preferredSize => Size.fromHeight(
    (subtitle == null ? kToolbarHeight : kToolbarHeight + AbraSpacing.md) +
        (bottom?.preferredSize.height ?? 0),
  );

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    final l10n = AbraLocalizations.of(context);

    final actionList = <Widget>[
      ...?actions,
      if (onRefresh != null)
        IconButton(
          tooltip: l10n.text(AbraStrings.commonRefresh),
          icon: const Icon(Icons.refresh, size: 22, color: AbraColors.white),
          onPressed: onRefresh,
        ),
      const SizedBox(width: AbraSpacing.xs),
    ];

    return AppBar(
      leading: leading,
      automaticallyImplyLeading: automaticallyImplyLeading,
      backgroundColor: AbraColors.navy,
      foregroundColor: AbraColors.white,
      centerTitle: false,
      toolbarHeight: subtitle == null
          ? kToolbarHeight
          : kToolbarHeight + AbraSpacing.md,
      flexibleSpace: const DecoratedBox(
        decoration: BoxDecoration(gradient: AbraGradients.brandDeep),
      ),
      titleSpacing: leading == null && !automaticallyImplyLeading
          ? AbraResponsive.gutter(context)
          : null,
      title: Semantics(
        header: true,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: textTheme.titleLarge?.copyWith(
                color: AbraColors.white,
                fontSize: 20,
                fontWeight: FontWeight.w600,
              ),
            ),
            if (subtitle != null)
              Text(
                subtitle!,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: textTheme.bodySmall?.copyWith(
                  color: AbraColors.softTextOnNavy,
                ),
              ),
          ],
        ),
      ),
      actions: actionList,
      bottom: bottom,
    );
  }
}

/// The branded bar for Home screens only across Abra Travels apps.
///
/// Features:
/// - Branded bar: the Abra logo in a soft white rounded box.
/// - App name in bold white.
/// - Actions on the right (e.g. notifications bell).
class AbraHomeTopBar extends StatelessWidget implements PreferredSizeWidget {
  const AbraHomeTopBar({
    required this.appName,
    this.logo,
    this.actions,
    this.bottom,
    super.key,
  });

  final String appName;
  final Widget? logo;
  final List<Widget>? actions;
  final PreferredSizeWidget? bottom;

  @override
  Size get preferredSize => Size.fromHeight(
    kToolbarHeight + (bottom?.preferredSize.height ?? 0),
  );

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    final gutter = AbraResponsive.gutter(context);

    final logoWidget = logo ??
        DecoratedBox(
          decoration: const BoxDecoration(
            color: AbraColors.white,
            borderRadius: AbraRadius.medium,
            boxShadow: AbraShadows.soft,
          ),
          child: SizedBox.square(
            dimension: 36,
            child: Padding(
              padding: const EdgeInsets.all(AbraSpacing.xs),
              child: Image.asset(
                AbraLogo.assetName,
                package: 'shared_ui',
                fit: BoxFit.contain,
                filterQuality: FilterQuality.medium,
                errorBuilder: (context, _, _) => const Icon(
                  Icons.directions_bus_filled_rounded,
                  color: AbraColors.blue,
                  size: 20,
                ),
              ),
            ),
          ),
        );

    return AppBar(
      automaticallyImplyLeading: false,
      backgroundColor: AbraColors.navy,
      foregroundColor: AbraColors.white,
      centerTitle: false,
      toolbarHeight: kToolbarHeight,
      flexibleSpace: const DecoratedBox(
        decoration: BoxDecoration(gradient: AbraGradients.brandDeep),
      ),
      titleSpacing: gutter,
      title: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          logoWidget,
          const SizedBox(width: AbraSpacing.md),
          Flexible(
            child: Text(
              appName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: textTheme.titleLarge?.copyWith(
                color: AbraColors.white,
                fontWeight: FontWeight.bold,
              ),
            ),
          ),
        ],
      ),
      actions: <Widget>[
        ...?actions,
        const SizedBox(width: AbraSpacing.xs),
      ],
      bottom: bottom,
    );
  }
}
