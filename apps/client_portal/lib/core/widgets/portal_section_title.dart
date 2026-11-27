import 'package:flutter/material.dart';
import 'package:shared_theme/shared_theme.dart';

/// Page header with title + subtitle + action buttons — matches demo .ph.
class PortalSectionTitle extends StatelessWidget {
  const PortalSectionTitle({
    required this.title,
    this.subtitle,
    this.actions,
    this.breadcrumbs,
    super.key,
  });

  final String title;
  final String? subtitle;
  final List<Widget>? actions;
  final List<String>? breadcrumbs;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final hasActions = actions != null && actions!.isNotEmpty;

    // Suppress redundant second big titles that duplicate the shell header
    final isDuplicatePageTitle = const <String>{
      'bookings',
      'trips',
      'buses',
      'fleet',
      'fares',
      'schedules',
      'crew',
      'drivers and crew',
      'routes',
      'routes and stops',
      'earnings',
      'commission',
      'offers',
      'places',
      'notifications',
      'staff and roles',
      'dashboard',
      'kyc verification',
      'company details',
    }.contains(title.trim().toLowerCase());

    if (isDuplicatePageTitle && subtitle == null && !hasActions) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: AbraSpacing.sm),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (!isDuplicatePageTitle)
                  Text(
                    title,
                    style: theme.textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w800,
                      color: AbraColors.textPrimary,
                    ),
                  ),
                if (subtitle != null) ...[
                  if (!isDuplicatePageTitle) const SizedBox(height: 4),
                  Text(
                    subtitle!,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: AbraColors.textSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (hasActions) ...[
            const SizedBox(width: AbraSpacing.md),
            ...actions!,
          ],
        ],
      ),
    );
  }
}
