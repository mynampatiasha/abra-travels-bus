import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_ui/shared_ui.dart';

import 'shared_ui_test.dart' show pumpUi;

void main() {
  test('before a choice the width decides; a choice wins at every width', () {
    expect(AbraViewSwitch.resolve(null, 400), AbraView.list);
    expect(AbraViewSwitch.resolve(null, 699), AbraView.list);
    expect(AbraViewSwitch.resolve(null, 700), AbraView.table);
    expect(AbraViewSwitch.resolve(AbraView.table, 400), AbraView.table);
    expect(AbraViewSwitch.resolve(AbraView.list, 1600), AbraView.list);
  });

  testWidgets('shows Table and List, highlights the view, reports the other one', (
    tester,
  ) async {
    var view = AbraView.table;
    final picked = <AbraView>[];
    await pumpUi(
      tester,
      StatefulBuilder(
        builder: (context, setState) => AbraViewSwitch(
          view: view,
          onChanged: (v) => setState(() {
            picked.add(v);
            view = v;
          }),
        ),
      ),
    );
    expect(find.text('Table'), findsOneWidget);
    expect(find.text('List'), findsOneWidget);
    SegmentedButton<AbraView> button() =>
        tester.widget<SegmentedButton<AbraView>>(find.byType(SegmentedButton<AbraView>));
    expect(button().selected, {AbraView.table});

    await tester.tap(find.text('List'));
    await tester.pumpAndSettle();
    expect(button().selected, {AbraView.list});
    await tester.tap(find.text('Table'));
    await tester.pumpAndSettle();
    expect(button().selected, {AbraView.table});
    // Tapping the view already shown changes nothing
    await tester.tap(find.text('Table'));
    await tester.pumpAndSettle();
    expect(picked, [AbraView.list, AbraView.table]);
  });
}
