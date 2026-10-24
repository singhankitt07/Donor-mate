import 'package:flutter_test/flutter_test.dart';
import 'package:donor_mate/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('onboarding displays and advances to donor information',
      (WidgetTester tester) async {
    await tester.pumpWidget(const MyApp());
    await tester.pumpAndSettle();

    expect(find.text('Donate Blood'), findsOneWidget);

    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();

    expect(find.text('Find Donors'), findsOneWidget);
  });

  testWidgets('skipping onboarding opens user type selection',
      (WidgetTester tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(const MyApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Skip'));
    await tester.pumpAndSettle();

    expect(find.text('I am a'), findsOneWidget);
  });
}
