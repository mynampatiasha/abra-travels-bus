import 'package:customer_app/core/ui/responsive.dart';
import 'package:customer_app/routing/customer_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/test_app.dart';

/// How far below the bottom of the screen's top bar its first visible
/// content starts (text, a picture, a card or a coloured box), ignoring the
/// page background, the navigation rail and hidden tab sections. Null when
/// nothing is shown under the bar.
double? firstContentGap(WidgetTester tester) {
  final bars = find.byType(AppBar).evaluate().toList();
  if (bars.isEmpty) return null;
  // The innermost bar is the one of the page on top.
  final bar = bars.last;
  final barBox = bar.renderObject! as RenderBox;
  final barBottom = barBox.localToGlobal(Offset(0, barBox.size.height)).dy;
  final scaffold = bar.findAncestorWidgetOfExactType<Scaffold>()!;
  final scaffoldElement = find.byWidget(scaffold).evaluate().first;
  final skipped = <RenderObject?>{
    for (final rail in find.byType(NavigationRail).evaluate()) rail.renderObject,
    for (final other in bars) other.renderObject,
  };
  double? top;
  void visit(RenderObject object) {
    if (skipped.contains(object)) return;
    if (object is RenderOffstage && object.offstage) return;
    if (object is RenderIndexedStack) {
      // Only the tab section on screen.
      final children = <RenderObject>[];
      object.visitChildren(children.add);
      final index = object.index;
      if (index != null && index < children.length) visit(children[index]);
      return;
    }
    if (object is RenderBox && object.hasSize) {
      final painted =
          object is RenderParagraph ||
          object is RenderDecoratedBox ||
          object is RenderImage ||
          object is RenderPhysicalShape;
      // Dividers (a pixel wide) are lines, not content.
      if (painted && object.size.width > 2 && object.size.height > 0) {
        final y = object.localToGlobal(Offset.zero).dy;
        if (y >= barBottom - 0.5 && (top == null || y < top!)) top = y;
      }
    }
    object.visitChildren(visit);
  }

  scaffoldElement.renderObject!.visitChildren(visit);
  return top == null ? null : top! - barBottom;
}

const _locations = <String>[
  '/home',
  '/search',
  '/my-trips',
  '/support',
  '/profile',
  '/offers',
  '/notifications',
  '/language',
  '/terms',
  '/about',
  '/profile/edit',
  '/profile/notifications',
  '/profile/messages',
  '/account-delete',
  '/search/results?origin=a&destination=b&date=2026-12-09',
  '/trip/66f0c0ffee0000000000abcd',
  '/my-trips/bk-1',
  '/ticket/tkt-1',
  '/no-such-page',
];

void main() {
  for (final size in const <Size>[
    Size(400, 800),
    Size(800, 1000),
    Size(1280, 900),
  ]) {
    testWidgets('every screen leaves clear space under the top bar '
        '(${size.width.toInt()} wide)', (tester) async {
      final app = TestApp(stored: storedSession);
      await app.pump(tester, size: size);
      final router = ProviderScope.containerOf(
        tester.element(find.byType(MaterialApp)),
      ).read(customerRouterProvider);
      for (final location in _locations) {
        router.go(location);
        await tester.pumpAndSettle();
        final gap = firstContentGap(tester);
        if (gap == null) continue;
        expect(
          gap,
          greaterThanOrEqualTo(CustomerLayout.topBarGap - 0.5),
          reason: '$location at $size',
        );
      }
    });

    testWidgets('Home: the blue search section sits exactly the gap below '
        'the bar (${size.width.toInt()} wide)', (tester) async {
      final app = TestApp(stored: storedSession);
      await app.pump(tester, size: size);
      expect(firstContentGap(tester), CustomerLayout.topBarGap);
    });
  }
}
