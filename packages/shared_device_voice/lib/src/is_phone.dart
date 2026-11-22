import 'is_phone_other.dart' if (dart.library.io) 'is_phone_io.dart' as os;

/// Whether this runs on an Android phone or an iPhone (the operating system
/// itself, not the look the app imitates: a widget test on a desktop is not a
/// phone even though it looks like Android).
bool get runsOnPhone => os.runsOnPhone;
