import handler from "../vercel-handler.js";

export default function apiDispatcher(req, res) {
  const route = req.query.__dispatch_path;
  if (typeof route !== "string" || !route) {
    res.statusCode = 404;
    return res.end();
  }

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) {
    if (key === "__dispatch_path") continue;
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (typeof item === "string") query.append(key, item);
    }
  }

  const encodedRoute = route
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  req.url = `/api/${encodedRoute}${query.size ? `?${query.toString()}` : ""}`;
  return handler(req, res);
}
