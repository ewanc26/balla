// Verifies the APKs the F-Droid index lists against their GitHub
// release. The APKs themselves are not copied into the built site:
// each is about 50 MB, over the Worker asset limit, and the index
// lists every release. The Worker streams them from the release at
// the repository URL instead (see cloudflare/worker.js), so the
// F-Droid client still gets the file itself with no redirect.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { repositoryApks } from './distribution.mjs';

/**
 * Returns false, having removed both listings, when a release is not published
 * yet: a listing must never point at a missing file. A file that does not match
 * its index stops the build. Verified bytes are discarded, not written out.
 */
export async function addReleaseFiles(outDir, download = fetch) {
  const repo = join(outDir, 'fdroid/repo');
  const indexPath = join(repo, 'index-v2.json');
  if (!existsSync(indexPath)) return true;
  for (const apk of repositoryApks(JSON.parse(readFileSync(indexPath, 'utf8')))) {
    const response = await download(apk.url);
    if (response.status === 404) {
      rmSync(join(outDir, 'fdroid'), { recursive: true, force: true });
      rmSync(join(outDir, 'altstore.json'), { force: true });
      console.warn(
        `WARNING: ${apk.url} is not published. The AltStore and F-Droid ` +
          'listings are left out of this build; publish the release and redeploy.',
      );
      return false;
    }
    if (!response.ok) throw new Error(`${apk.url} answered ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== apk.size || digest !== apk.sha256) {
      throw new Error(`${apk.name} does not match the repository index`);
    }
  }
  return true;
}
