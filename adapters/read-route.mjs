const redirects = new Set([301, 302, 303, 307, 308]);
const hopLimit = 8;

// Intercept each hop. Playwright's automatic redirects can leave the route handler.
export async function readRoute(page, start, timeout, warnings, readResponses = []) {
  const context = page.context();
  const origin = new URL(start).origin;
  const statuses = new Map();
  if (!Array.isArray(readResponses)) throw new Error('Expected an array of readResponses');
  for (const { path, status } of readResponses) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') ||
        new URL(path, origin).pathname !== path || !Number.isInteger(status) || status < 400 || status > 599)
      throw new Error('Expected an exact pathname and a 400–599 status in readResponses');
    if (statuses.has(path)) throw new Error('Duplicate readResponses path: ' + path);
    statuses.set(path, status);
  }
  let current = new URL(start);
  let next;
  let navigationError;
  await context.routeWebSocket('**/*', socket => {
    warnings.add('Blocked WebSocket connection to ' + socket.url());
    return socket.close();
  });
  await context.route('**/*', async handler => {
    const request = handler.request();
    let url = new URL(request.url());
    const navigation = request.isNavigationRequest();
    try {
      if (!['GET', 'HEAD'].includes(request.method())) throw new Error('Blocked ' + request.method() + ' request to ' + url.href);
      if (navigation && (request.frame() !== page.mainFrame() || url.pathname !== current.pathname || url.search !== current.search))
        throw new Error('Blocked unconfigured navigation to ' + url.href);
      for (let hop = 0; hop <= hopLimit; hop++) {
        if (url.origin !== origin || url.username || url.password) throw new Error('Blocked destination ' + url.href);
        if (request.method() === 'GET' && ['fetch', 'xhr'].includes(request.resourceType()) && statuses.has(url.pathname))
          return await handler.fulfill({ status: statuses.get(url.pathname), body: '' });
        const response = await handler.fetch({ url: url.href, maxRedirects: 0, timeout });
        try {
          const location = response.headers().location;
          if (!redirects.has(response.status()) || !location) return await handler.fulfill({ response });
          const destination = new URL(location, url);
          if (destination.origin !== origin || destination.username || destination.password)
            throw new Error('Blocked redirect from ' + url.href + ' to ' + destination.href);
          if (navigation) {
            next = destination;
            // Navigate the browser to the final URL so relative links, scripts and scope IDs resolve there.
            return await handler.fulfill({ status: 200, contentType: 'text/html', body: '' });
          }
          url = destination;
        } finally { await response.dispose(); }
      }
      throw new Error('Redirect limit exceeded at ' + url.href);
    } catch (error) {
      warnings.add(error.message);
      if (navigation) navigationError = error;
      await handler.abort();
    }
  });
  const seen = new Set();
  const deadline = Date.now() + timeout;
  while (seen.size <= hopLimit && !seen.has(current.href)) {
    seen.add(current.href);
    next = undefined;
    const response = await page.goto(current.href, { timeout: Math.max(1, deadline - Date.now()) })
      .catch(error => { throw navigationError ?? error; });
    if (!next) return response;
    current = next;
  }
  throw new Error('Redirect loop or hop limit reached at ' + current.href);
}
