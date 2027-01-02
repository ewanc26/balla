// Static-assets fallback matching the live balla-site Worker, plus
// the /app deep-link rewrite vercel.json used to provide: unknown
// /app/* paths serve the Expo web client's index so shared post and
// profile links work, and /oauth-callback lands on /app.
export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === '/oauth-callback') {
			url.pathname = '/app';
			return Response.redirect(url.toString(), 308);
		}
		const res = await env.ASSETS.fetch(request);
		if (res.status !== 404) return res;
		if (url.pathname.startsWith('/api/')) return res;
		url.pathname = url.pathname.startsWith('/app/') ? '/app/index.html' : '/index.html';
		const fallback = await env.ASSETS.fetch(new Request(url, request));
		return new Response(fallback.body, { status: 200, headers: fallback.headers });
	}
};
