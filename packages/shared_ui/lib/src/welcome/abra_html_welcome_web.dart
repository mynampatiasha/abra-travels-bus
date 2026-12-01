import 'dart:convert';
import 'dart:js_interop';
import 'dart:ui_web' as ui_web;

import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;

class AbraHtmlWelcome extends StatefulWidget {
  const AbraHtmlWelcome({
    required this.asset,
    required this.onSignIn,
    this.onSkip,
    super.key,
  });

  /// Flutter asset key, e.g. 'assets/images/admin_welcome.html'.
  final String asset;
  final VoidCallback onSignIn;
  final VoidCallback? onSkip;

  @override
  State<AbraHtmlWelcome> createState() => _AbraHtmlWelcomeState();
}

class _AbraHtmlWelcomeState extends State<AbraHtmlWelcome> {
  static final Set<String> _registered = <String>{};
  late final String _viewType = 'abra-welcome-${widget.asset}';
  late final JSFunction _listener = _onMessage.toJS;

  @override
  void initState() {
    super.initState();
    if (_registered.add(_viewType)) {
      ui_web.platformViewRegistry.registerViewFactory(_viewType, (int _) {
        return web.HTMLIFrameElement()
          ..src = ui_web.assetManager.getAssetUrl(widget.asset)
          ..style.border = '0'
          ..style.width = '100%'
          ..style.height = '100%';
      });
    }
    web.window.addEventListener('message', _listener);
  }

  void _onMessage(web.MessageEvent event) {
    try {
      final raw = event.data;
      if (raw == null || !raw.isA<JSString>()) return;
      final data = jsonDecode((raw as JSString).toDart) as Map<String, dynamic>;
      if (data['type'] != 'abra_welcome') return;
      if (data['action'] == 'signin') widget.onSignIn();
      if (data['action'] == 'skip') (widget.onSkip ?? widget.onSignIn)();
    } catch (_) {}
  }

  @override
  void dispose() {
    web.window.removeEventListener('message', _listener);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFF071A3F),
    body: HtmlElementView(viewType: _viewType),
  );
}
