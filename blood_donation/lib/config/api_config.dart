const String apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://donor-mate.vercel.app',
);

Uri apiUri(String path) {
  final baseUri = Uri.parse(apiBaseUrl);
  final normalizedPath = path.startsWith('/') ? path.substring(1) : path;
  return baseUri.resolve(normalizedPath);
}
