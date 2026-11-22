import 'dart:io' show Platform;

bool get runsOnPhone => Platform.isAndroid || Platform.isIOS;
