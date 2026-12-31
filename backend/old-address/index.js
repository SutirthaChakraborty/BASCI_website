// The site moved to the club's own Cloudflare account. This keeps the first address working:
// every page and shared link is sent on to the same place at the new address.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    return Response.redirect(env.TARGET + url.pathname + url.search, request.method === 'GET' || request.method === 'HEAD' ? 302 : 307);
  },
};
