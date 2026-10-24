import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:donor_mate/main.dart';
import 'package:donor_mate/loginscreen.dart';
import 'package:donor_mate/signupscreen.dart';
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

  testWidgets('login form is centered and constrained on desktop',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      const MaterialApp(home: LoginScreen()),
    );

    expect(find.text('Welcome to Blood Donation App'), findsOneWidget);
    expect(tester.getSize(find.byType(Form)).width, lessThanOrEqualTo(480));
    await tester.tap(find.byType(ElevatedButton));
    await tester.pumpAndSettle();
    expect(find.text('Please enter your email'), findsOneWidget);
    expect(find.text('Please enter a password'), findsOneWidget);

    tester.view.physicalSize = const Size(390, 844);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('signup form is centered and constrained on desktop',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({'Donor': 'Donor'});

    await tester.pumpWidget(
      const MaterialApp(home: SignupPage()),
    );
    await tester.pump();

    expect(find.text('Create your account'), findsOneWidget);
    expect(tester.getSize(find.byType(Form)).width, lessThanOrEqualTo(600));

    tester.view.physicalSize = const Size(390, 844);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
}
