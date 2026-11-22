import 'dart:async';
import 'dart:convert';
import 'dart:ui';

import 'package:flutter/foundation.dart';
import 'package:shared_core/shared_core.dart';

import 'locale_tags.dart';
import 'translation_source.dart';

/// Asks the server for the texts changed since a version:
/// `GET /translations?namespace=&language=&since=` with [query] as the
/// query parameters. Returns the `data` of the answer:
/// `{version: int, changes: [{key, text}]}` where a `null` text means the
/// administrator removed the override and the bundled text applies again.
typedef TranslationFetcher = Future<Object?> Function(Map<String, Object?> query);

/// Wording that administrators changed at runtime (admin app, page
/// Translations), layered over the bundled ARB files.
///
/// - [current] is what the app shows: the cached overrides, available at
///   once, with no network call. Pass it as `AbraLocalizationsDelegate.overrides`.
/// - [refresh] asks the server for what changed since the cached version of
///   each namespace and language, stores the result and, when something
///   changed, replaces [current] and notifies listeners, so the app reloads
///   its texts. Without a connection the cached texts stay in use.
///
/// [namespaces] are listed most important first: for a key in more than
/// one, the first wins (`['driver', 'shared']`). Overrides never add keys
/// that the app does not know; a key that exists in no bundled file is
/// simply never asked for.
class ServerTranslationOverrides extends ChangeNotifier {
  ServerTranslationOverrides({
    required List<String> namespaces,
    required TranslationFetcher fetch,
    required PreferencesStore cache,
    this.timeout = const Duration(seconds: 5),
    AppLogger? logger,
  }) : assert(namespaces.isNotEmpty, 'at least one namespace is required'),
       namespaces = List<String>.unmodifiable(namespaces),
       _fetch = fetch,
       _cache = cache,
       _logger = logger {
    _current = MemoryTranslationSource(_mergedFromCache());
  }

  final List<String> namespaces;
  final TranslationFetcher _fetch;
  final PreferencesStore _cache;
  final AppLogger? _logger;

  /// How long one request may take before the cached texts are used.
  final Duration timeout;

  late MemoryTranslationSource _current;

  /// The languages read from the cache or the server, for [_mergedFromCache].
  final Set<String> _languages = <String>{};

  /// A new object after every change, so `AbraLocalizationsDelegate`
  /// reloads (it compares its sources by identity).
  TranslationSource get current => _current;

  static String cacheKeyOf(String namespace, String language) =>
      'abra.translations.$namespace.$language';

  /// The cached version of one namespace and language (0 when nothing is cached).
  int cachedVersion(String namespace, String language) =>
      _read(namespace, language).version;

  /// Fetches the changes for [locale] and for English (the fallback every
  /// text ends in). Returns true when a text changed. Never throws: a
  /// failed request leaves the cached texts in place.
  Future<bool> refresh(Locale locale) async {
    final languages = <String>{LocaleTags.of(locale), 'en'};
    var changed = false;
    for (final language in languages) {
      _languages.add(language);
      for (final namespace in namespaces) {
        try {
          if (await _refreshOne(namespace, language)) changed = true;
        } on Object catch (error) {
          _logger?.warning(
            'translations: kept the cached $namespace/$language texts',
            context: <String, Object?>{'error': error.runtimeType.toString()},
          );
        }
      }
    }
    if (changed) {
      _current = MemoryTranslationSource(_mergedFromCache());
      notifyListeners();
    }
    return changed;
  }

  Future<bool> _refreshOne(String namespace, String language) async {
    final cached = _read(namespace, language);
    final data = await _fetch(<String, Object?>{
      'namespace': namespace,
      'language': language,
      'since': cached.version,
    }).timeout(timeout);
    if (data is! Map) throw const FormatException('translations: not an object');
    final version = data['version'];
    final changes = data['changes'];
    if (version is! int || changes is! List) {
      throw const FormatException('translations: version or changes missing');
    }
    final messages = <String, String>{...cached.messages};
    var changed = false;
    for (final change in changes) {
      if (change is! Map || change['key'] is! String) continue;
      final key = change['key'] as String;
      final text = change['text'];
      if (text is String) {
        changed = messages[key] != text || changed;
        messages[key] = text;
      } else if (messages.remove(key) != null) {
        changed = true;
      }
    }
    if (version != cached.version || changed) {
      await _cache.setString(
        cacheKeyOf(namespace, language),
        jsonEncode(<String, Object?>{'version': version, 'messages': messages}),
      );
    }
    return changed;
  }

  ({int version, Map<String, String> messages}) _read(
    String namespace,
    String language,
  ) {
    final raw = _cache.getString(cacheKeyOf(namespace, language));
    if (raw == null) return (version: 0, messages: const <String, String>{});
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map &&
          decoded['version'] is int &&
          decoded['messages'] is Map) {
        return (
          version: decoded['version'] as int,
          messages: <String, String>{
            for (final entry in (decoded['messages'] as Map).entries)
              if (entry.key is String && entry.value is String)
                entry.key as String: entry.value as String,
          },
        );
      }
    } on FormatException {
      // A damaged cache entry is ignored; the next refresh starts from 0.
    }
    return (version: 0, messages: const <String, String>{});
  }

  /// Every cached language, its namespaces merged (the first namespace wins).
  Map<String, Map<String, String>> _mergedFromCache() {
    // Languages seen in this run plus the launch languages, so a cache
    // written by an earlier run is used before the first refresh.
    final languages = <String>{
      ..._languages,
      'en', 'hi', 'te', 'kn', 'ta', 'ml', 'mr', 'bn',
    };
    final result = <String, Map<String, String>>{};
    for (final language in languages) {
      final merged = <String, String>{};
      for (final namespace in namespaces.reversed) {
        merged.addAll(_read(namespace, language).messages);
      }
      if (merged.isNotEmpty) result[language] = merged;
    }
    return result;
  }
}
