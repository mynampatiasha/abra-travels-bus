import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_theme/shared_theme.dart';

/// 6 single-digit OTP input boxes with auto-advance, backspace navigation, and paste support.
class OtpCodeBoxes extends StatefulWidget {
  const OtpCodeBoxes({
    super.key,
    this.length = 6,
    this.enabled = true,
    this.hasError = false,
    required this.onChanged,
    this.onCompleted,
  });

  final int length;
  final bool enabled;
  final bool hasError;
  final ValueChanged<String> onChanged;
  final ValueChanged<String>? onCompleted;

  @override
  State<OtpCodeBoxes> createState() => OtpCodeBoxesState();
}

class OtpCodeBoxesState extends State<OtpCodeBoxes> {
  late final List<TextEditingController> _controllers;
  late final List<FocusNode> _focusNodes;
  bool _syncing = false;

  @override
  void initState() {
    super.initState();
    _controllers = List.generate(widget.length, (_) => TextEditingController());
    _focusNodes = List.generate(
      widget.length,
      (i) => FocusNode(
        debugLabel: 'otp-focus-$i',
        onKeyEvent: (node, event) => _onKey(i, event),
      ),
    );
  }

  @override
  void dispose() {
    for (final c in _controllers) {
      c.dispose();
    }
    for (final f in _focusNodes) {
      f.dispose();
    }
    super.dispose();
  }

  /// Clears all boxes and focuses the first digit.
  void clear({bool notify = false}) {
    _syncing = true;
    for (final c in _controllers) {
      c.clear();
    }
    _syncing = false;
    if (notify) widget.onChanged('');
    if (mounted && _focusNodes.isNotEmpty) {
      _focusNodes.first.requestFocus();
    }
  }

  String get currentCode => _controllers.map((c) => c.text).join();

  KeyEventResult _onKey(int index, KeyEvent event) {
    if (event is KeyDownEvent &&
        event.logicalKey == LogicalKeyboardKey.backspace &&
        _controllers[index].text.isEmpty &&
        index > 0) {
      _syncing = true;
      _controllers[index - 1].clear();
      _syncing = false;
      _focusNodes[index - 1].requestFocus();
      widget.onChanged(currentCode);
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  void _handleTextChange(int index, String raw) {
    if (_syncing) return;
    final digits = raw.replaceAll(RegExp(r'\D'), '');

    if (digits.length > 1) {
      _applyPaste(index, digits);
      return;
    }

    if (raw != digits) {
      _syncing = true;
      _controllers[index].value = TextEditingValue(
        text: digits,
        selection: TextSelection.collapsed(offset: digits.length),
      );
      _syncing = false;
    }

    if (digits.isNotEmpty && index + 1 < widget.length) {
      _focusNodes[index + 1].requestFocus();
    }

    final code = currentCode;
    widget.onChanged(code);
    if (code.length == widget.length && !code.contains(RegExp(r'\D'))) {
      widget.onCompleted?.call(code);
    }
  }

  void _applyPaste(int startIndex, String digits) {
    _syncing = true;
    final fromStart = digits.length >= widget.length ? 0 : startIndex;
    var cursor = fromStart;
    for (var k = 0; k < digits.length && cursor < widget.length; k++) {
      _controllers[cursor].text = digits[k];
      _controllers[cursor].selection = const TextSelection.collapsed(offset: 1);
      cursor++;
    }
    _syncing = false;

    if (cursor < widget.length) {
      _focusNodes[cursor].requestFocus();
    } else {
      _focusNodes.last.unfocus();
    }

    final code = currentCode;
    widget.onChanged(code);
    if (code.length == widget.length &&
        _controllers.every((c) => c.text.length == 1)) {
      widget.onCompleted?.call(code);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        for (var i = 0; i < widget.length; i++) ...[
          if (i > 0) const SizedBox(width: AbraSpacing.xs),
          Expanded(
            child: Semantics(
              label: 'OTP digit ${i + 1} of ${widget.length}',
              textField: true,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 52, minWidth: 40),
                child: TextField(
                  key: Key('otp-digit-$i'),
                  controller: _controllers[i],
                  focusNode: _focusNodes[i],
                  enabled: widget.enabled,
                  autofocus: i == 0,
                  textAlign: TextAlign.center,
                  keyboardType: TextInputType.number,
                  textInputAction: i == widget.length - 1
                      ? TextInputAction.done
                      : TextInputAction.next,
                  autofillHints: i == 0 ? const [AutofillHints.oneTimeCode] : null,
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                  inputFormatters: [
                    FilteringTextInputFormatter.digitsOnly,
                  ],
                  decoration: InputDecoration(
                    counterText: '',
                    contentPadding: const EdgeInsets.symmetric(vertical: 14),
                    filled: true,
                    fillColor: widget.enabled
                        ? AbraColors.white
                        : AbraColors.lightGray,
                    enabledBorder: OutlineInputBorder(
                      borderRadius: AbraRadius.small,
                      borderSide: BorderSide(
                        color: widget.hasError
                            ? AbraColors.danger
                            : AbraColors.border,
                        width: 1.2,
                      ),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: AbraRadius.small,
                      borderSide: BorderSide(
                        color: widget.hasError
                            ? AbraColors.danger
                            : AbraColors.blue,
                        width: 2,
                      ),
                    ),
                  ),
                  onChanged: (value) => _handleTextChange(i, value),
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
