process.env.BODY_SIZE_LIMIT ??= '128M';

await import('./build/index.js');
