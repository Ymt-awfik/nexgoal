import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:football_analytics/config/theme.dart';

void main() {
  testWidgets('Aurora dark theme builds a MaterialApp', (tester) async {
    AppTheme.applySkin(AppSkin.aurora);
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.dark,
      home: const Scaffold(body: Center(child: Text('NexGoal'))),
    ));
    expect(find.text('NexGoal'), findsOneWidget);
  });
}
