import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_localization/shared_localization.dart';
import 'package:shared_theme/shared_theme.dart';
import 'package:shared_ui/shared_ui.dart';

import '../../core/ui/gradient_header.dart';
import '../../l10n/customer_strings.dart';
import 'rating_repository.dart';

/// Trip rating form for a completed customer booking (1-5 stars, tags, optional comment).
class RatingFormScreen extends ConsumerWidget {
  const RatingFormScreen({super.key, required this.bookingId});

  final String bookingId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AbraLocalizations.of(context);
    final state = ref.watch(bookingRatingStateProvider(bookingId));

    return Scaffold(
      appBar: GradientAppBar(title: l10n.text(CustomerStrings.ratingTitle)),
      body: state.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(AbraSpacing.lg),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(
                  Icons.error_outline_rounded,
                  size: 48,
                  color: AbraColors.danger,
                ),
                const SizedBox(height: AbraSpacing.md),
                Text(
                  err.toString(),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: AbraSpacing.md),
                ElevatedButton(
                  onPressed: () =>
                      ref.invalidate(bookingRatingStateProvider(bookingId)),
                  child: Text(l10n.text(AbraStrings.commonRetry)),
                ),
              ],
            ),
          ),
        ),
        data: (data) => RatingFormBody(bookingId: bookingId, state: data),
      ),
    );
  }
}

/// Interactive body exported for direct widget tests and screen rendering.
class RatingFormBody extends ConsumerStatefulWidget {
  const RatingFormBody({
    super.key,
    required this.bookingId,
    required this.state,
  });

  final String bookingId;
  final CustomerBookingRatingState state;

  @override
  ConsumerState<RatingFormBody> createState() => _RatingFormBodyState();
}

class _RatingFormBodyState extends ConsumerState<RatingFormBody> {
  late int _stars;
  late Set<String> _tags;
  late final TextEditingController _comment;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final existing = widget.state.rating;
    _stars = existing?.stars ?? 0;
    _tags = Set<String>.from(existing?.tags ?? const <String>[]);
    _comment = TextEditingController(text: existing?.comment ?? '');
  }

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  String _tagLabel(BuildContext context, String tag) {
    final l10n = AbraLocalizations.of(context);
    return switch (tag) {
      RatingTags.cleanliness => l10n.text(CustomerStrings.ratingTagCleanliness),
      RatingTags.punctuality => l10n.text(CustomerStrings.ratingTagPunctuality),
      RatingTags.staffBehaviour =>
        l10n.text(CustomerStrings.ratingTagStaffBehaviour),
      RatingTags.overallExperience =>
        l10n.text(CustomerStrings.ratingTagOverallExperience),
      _ => tag,
    };
  }

  Future<void> _submit() async {
    final l10n = AbraLocalizations.of(context);
    if (_stars < 1 || _stars > 5) {
      setState(() => _error = l10n.text(CustomerStrings.ratingStarsRequired));
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(ratingRepositoryProvider).submitOrUpdate(
            bookingId: widget.bookingId,
            isUpdate: widget.state.rating != null,
            stars: _stars,
            tags: _tags.toList(growable: false),
            comment: _comment.text,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.text(CustomerStrings.ratingSavedToast))),
        );
      if (Navigator.of(context).canPop()) {
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AbraLocalizations.of(context);
    final state = widget.state;
    final existing = state.rating;
    final editable = state.canRate || state.canEdit;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(AbraSpacing.md),
      child: AbraPageContainer(
        maxWidth: AbraSizes.maxFormWidth,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AbraCard(
              child: Padding(
                padding: const EdgeInsets.all(AbraSpacing.sm),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      state.routeName.isNotEmpty
                          ? state.routeName
                          : l10n.text(CustomerStrings.ratingTitle),
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                    ),
                    if (state.operatorName.isNotEmpty) ...[
                      const SizedBox(height: AbraSpacing.xs),
                      Text(
                        state.operatorName,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                              color: AbraColors.textSecondary,
                            ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: AbraSpacing.md),
            if (!editable && existing == null) ...[
              AbraCard(
                child: Padding(
                  padding: const EdgeInsets.all(AbraSpacing.md),
                  child: Text(l10n.text(CustomerStrings.ratingNotReady)),
                ),
              ),
            ] else ...[
              AbraCard(
                child: Padding(
                  padding: const EdgeInsets.all(AbraSpacing.sm),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.text(CustomerStrings.ratingStarsPrompt),
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                      const SizedBox(height: AbraSpacing.sm),
                      Wrap(
                        spacing: AbraSpacing.xs,
                        children: [
                          for (var i = 1; i <= 5; i++)
                            Semantics(
                              button: true,
                              selected: _stars == i,
                              label: l10n.text(
                                CustomerStrings.ratingStarSemantics,
                                <String, Object?>{'count': i},
                              ),
                              child: IconButton(
                                key: Key('rating-star-$i'),
                                constraints: const BoxConstraints(
                                  minWidth: 48,
                                  minHeight: 48,
                                ),
                                onPressed: editable && !_saving
                                    ? () => setState(() {
                                          _stars = i;
                                          _error = null;
                                        })
                                    : null,
                                icon: Icon(
                                  i <= _stars
                                      ? Icons.star_rounded
                                      : Icons.star_border_rounded,
                                  size: 36,
                                  color: i <= _stars
                                      ? AbraColors.orange
                                      : AbraColors.textSecondary,
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: AbraSpacing.md),
                      Text(
                        l10n.text(CustomerStrings.ratingTagsPrompt),
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                      const SizedBox(height: AbraSpacing.sm),
                      Wrap(
                        spacing: AbraSpacing.xs,
                        runSpacing: AbraSpacing.xs,
                        children: [
                          for (final tag in RatingTags.ordered)
                            FilterChip(
                              key: Key('rating-tag-$tag'),
                              materialTapTargetSize:
                                  MaterialTapTargetSize.padded,
                              label: Text(_tagLabel(context, tag)),
                              selected: _tags.contains(tag),
                              selectedColor: AbraColors.lightBlue,
                              checkmarkColor: AbraColors.blueDark,
                              onSelected: editable && !_saving
                                  ? (selected) => setState(() {
                                        if (selected) {
                                          _tags.add(tag);
                                        } else {
                                          _tags.remove(tag);
                                        }
                                      })
                                  : null,
                            ),
                        ],
                      ),
                      const SizedBox(height: AbraSpacing.md),
                      TextField(
                        key: const Key('rating-comment-field'),
                        controller: _comment,
                        enabled: editable && !_saving,
                        maxLines: 3,
                        maxLength: 1000,
                        decoration: InputDecoration(
                          labelText: l10n.text(CustomerStrings.ratingCommentLabel),
                          hintText: l10n.text(CustomerStrings.ratingCommentHint),
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      if (existing != null) ...[
                        const SizedBox(height: AbraSpacing.xs),
                        Text(
                          editable
                              ? l10n.text(CustomerStrings.ratingEditHint)
                              : l10n.text(CustomerStrings.ratingEditClosed),
                          style:
                              Theme.of(context).textTheme.bodySmall?.copyWith(
                                    color: AbraColors.textSecondary,
                                  ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: AbraSpacing.sm),
                Text(
                  _error!,
                  style: const TextStyle(color: AbraColors.danger),
                ),
              ],
              if (editable) ...[
                const SizedBox(height: AbraSpacing.md),
                ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: ElevatedButton(
                    key: const Key('rating-submit-button'),
                    onPressed: _saving ? null : _submit,
                    child: _saving
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Text(
                            existing != null
                                ? l10n.text(CustomerStrings.ratingUpdateButton)
                                : l10n.text(CustomerStrings.ratingSubmitButton),
                          ),
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
