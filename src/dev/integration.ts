import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AstroIntegration } from 'astro';

const POSTER_DIR = 'public/images';
const POSTER_NAME = /^hero-scene(-mobile)?-\d+\.webp$/;

/**
 * Dev-only tools for the hero 3D scene. Adds the `/dev/scene` page (never part of the
 * production build) and an endpoint it posts captured poster images to, which saves them
 * into public/images/.
 */
export function devScene(): AstroIntegration {
  return {
    name: 'dev-scene',
    hooks: {
      'astro:config:setup': ({ command, injectRoute }) => {
        if (command !== 'dev') return;
        injectRoute({ pattern: '/dev/scene', entrypoint: './src/dev/scene.astro' });
      },
      'astro:server:setup': ({ server, logger }) => {
        server.middlewares.use('/__dev/poster', async (request, response) => {
          const name =
            new URL(request.url ?? '', 'http://localhost').searchParams.get('name') ?? '';
          if (request.method !== 'POST' || !POSTER_NAME.test(name)) {
            response.statusCode = 400;
            response.end();
            return;
          }
          const chunks: Buffer[] = [];
          for await (const chunk of request) chunks.push(chunk);
          await mkdir(POSTER_DIR, { recursive: true });
          await writeFile(resolve(POSTER_DIR, name), Buffer.concat(chunks));
          logger.info(`saved ${POSTER_DIR}/${name}`);
          response.end();
        });
      },
    },
  };
}
