const String apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://blood-donation-backend-082i.onrender.com',
);

Uri apiUri(String path) => Uri.parse('$apiBaseUrl$path');
