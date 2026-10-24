import 'package:flutter_test/flutter_test.dart';
import 'package:donor_mate/main.dart';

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
}
