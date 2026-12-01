/// Shows one of the HTML welcome tours (assets/images/<app>_welcome.html).
/// Mobile/desktop use a WebView, Flutter web uses an iframe. Both report
/// "signin" or "skip" through the same JSON message the page sends.
export 'abra_html_welcome_mobile.dart'
    if (dart.library.js_interop) 'abra_html_welcome_web.dart';
