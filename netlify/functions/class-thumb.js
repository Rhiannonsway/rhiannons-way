// netlify/functions/class-thumb.js
// Serves a class thumbnail for emails. Bunny's CDN only allows requests from rhiannonsway.com,
// so email apps (Gmail's image proxy etc.) get blocked. This fetches the image on the site's
// behalf. It only serves thumbnails of published classes, looked up by video id, so it can't
// be used to fetch anything else.

const { createClient } = require('@supabase/supabase-js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  const id = (event.queryStringParameters && event.queryStringParameters.v) || '';
  if (!UUID.test(id)) return { statusCode: 400, body: 'Bad request' };

  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: video } = await sb
    .from('videos')
    .select('thumbnail_url')
    .eq('id', id)
    .eq('is_published', true)
    .maybeSingle();
  if (!video || !video.thumbnail_url || !/^https:\/\/[a-z0-9-]+\.b-cdn\.net\//i.test(video.thumbnail_url)) {
    return { statusCode: 404, body: 'Not found' };
  }

  const res = await fetch(video.thumbnail_url, {
    headers: { Referer: 'https://rhiannonsway.com/', Origin: 'https://rhiannonsway.com' },
  });
  if (!res.ok) {
    console.error(`Thumbnail fetch failed (${res.status}) for video ${id}`);
    return { statusCode: 502, body: 'Thumbnail unavailable' };
  }

  const buf = Buffer.from(await res.arrayBuffer());
  return {
    statusCode: 200,
    headers: {
      'Content-Type': res.headers.get('content-type') || 'image/jpeg',
      'Cache-Control': 'public, max-age=604800',
    },
    body: buf.toString('base64'),
    isBase64Encoded: true,
  };
};
