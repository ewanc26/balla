// Static-assets fallback matching the live balla-site Worker, plus
// the /app deep-link rewrite vercel.json used to provide: unknown
// /app/* paths serve the Expo web client's index so shared post and
// profile links work, and /oauth-callback lands on /app.
//
// The F-Droid repository APKs are streamed from their GitHub release
// instead of shipped as Worker assets: each APK is about 50 MB, over
// the per-asset limit, and the index lists every release. Proxying
// keeps the repository URL serving the file itself with a 200, which
// the F-Droid client requires (it refuses redirects).
const APK_PATH = /^\/fdroid\/repo\/(balla-(\d+\.\d+\.\d+)\.apk)$/;

async function serveApk(request, name, version) {
	const upstream = `https://github.com/ewanc26/balla/releases/download/v${version}/${name}`;
	const headers = new Headers();
	const range = request.headers.get('range');
	if (range) headers.set('range', range);
	const res = await fetch(upstream, { method: request.method, headers });
	if (!res.ok && res.status !== 206) {
		return new Response('Not found', { status: 404 });
	}
	const out = new Headers();
	out.set('content-type', 'application/vnd.android.package-archive');
	out.set('content-disposition', `attachment; filename="${name}"`);
	out.set('cache-control', 'public, max-age=31536000, immutable');
	for (const key of ['content-length', 'content-range', 'accept-ranges', 'etag']) {
		const value = res.headers.get(key);
		if (value) out.set(key, value);
	}
	return new Response(request.method === 'HEAD' ? null : res.body, {
		status: res.status,
		headers: out,
	});
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === '/oauth-callback') {
			url.pathname = '/app';
			return Response.redirect(url.toString(), 308);
		}
		const apk = APK_PATH.exec(url.pathname);
		if (apk && (request.method === 'GET' || request.method === 'HEAD')) {
			return serveApk(request, apk[1], apk[2]);
		}
		const res = await env.ASSETS.fetch(request);
		if (res.status !== 404) return res;
		if (url.pathname.startsWith('/api/')) return res;
		url.pathname = url.pathname.startsWith('/app/') ? '/app/index.html' : '/index.html';
		const fallback = await env.ASSETS.fetch(new Request(url, request));
		return new Response(fallback.body, { status: 200, headers: fallback.headers });
	}
};
