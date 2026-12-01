import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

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

  /// Signs in when not given.
  final VoidCallback? onSkip;

  @override
  State<AbraHtmlWelcome> createState() => _AbraHtmlWelcomeState();
}

class _AbraHtmlWelcomeState extends State<AbraHtmlWelcome> {
  WebViewController? _controller;

  @override
  void initState() {
    super.initState();
    try {
      if (WebViewPlatform.instance != null) {
        _controller = WebViewController()
          ..setJavaScriptMode(JavaScriptMode.unrestricted)
          ..setBackgroundColor(const Color(0xFF071A3F))
          ..addJavaScriptChannel('AbraBridge', onMessageReceived: _onMessage)
          ..loadFlutterAsset(widget.asset);
      }
    } catch (_) {}
  }

  void _onMessage(JavaScriptMessage message) {
    try {
      final data = jsonDecode(message.message) as Map<String, dynamic>;
      if (data['type'] != 'abra_welcome') return;
      if (data['action'] == 'signin') widget.onSignIn();
      if (data['action'] == 'skip') (widget.onSkip ?? widget.onSignIn)();
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: const Color(0xFF071A3F),
    body: _controller != null
        ? WebViewWidget(controller: _controller!)
        : const SizedBox.shrink(),
  );
}
