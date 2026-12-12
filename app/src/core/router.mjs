function normalizePath(path) {
  const trimmed = String(path || "/").split("?")[0].replace(/\/+$/, "");
  return trimmed || "/";
}

function compilePattern(pattern) {
  const names = [];
  const escaped = normalizePath(pattern).split("/").map(segment => {
    if (segment.startsWith(":")) {
      names.push(segment.slice(1));
      return "([^/]+)";
    }
    return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("/");
  return { regex: new RegExp(`^${escaped}$`), names };
}

export function matchRoute(path, routes) {
  const normalized = normalizePath(path);
  for (const route of routes) {
    const { regex, names } = compilePattern(route.path);
    const match = normalized.match(regex);
    if (!match) continue;
    const params = {};
    names.forEach((name, index) => {
      try {
        params[name] = decodeURIComponent(match[index + 1]);
      } catch {
        params[name] = match[index + 1];
      }
    });
    return { ...route, params };
  }
  return { path: "*", name: "not-found", params: {} };
}

export function createHashRouter({ routes, onRoute, windowRef = globalThis.window }) {
  if (!windowRef?.location || !windowRef?.addEventListener) {
    throw new TypeError("Hash router требует объект window.");
  }

  const resolve = () => {
    const raw = windowRef.location.hash.replace(/^#/, "") || "/";
    const route = matchRoute(raw, routes);
    onRoute(route);
    return route;
  };

  const onHashChange = () => resolve();
  windowRef.addEventListener("hashchange", onHashChange);

  return Object.freeze({
    navigate(path) {
      const target = normalizePath(path);
      if (windowRef.location.hash === `#${target}`) resolve();
      else windowRef.location.hash = target;
    },
    current: resolve,
    destroy() {
      windowRef.removeEventListener("hashchange", onHashChange);
    }
  });
}
