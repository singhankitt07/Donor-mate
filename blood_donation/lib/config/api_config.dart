const String apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://donor-mate.vercel.app',
);

Uri apiUri(String path) => Uri.parse('$apiBaseUrl$path');
