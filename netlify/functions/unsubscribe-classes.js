// netlify/functions/unsubscribe-classes.js
// One-click unsubscribe from new-class emails. Does NOT affect membership.
// GET shows a confirmation page; POST (RFC 8058 one-click from mail apps) just records it.

const { createClient } = require('@supabase/supabase-js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  const token = (event.queryStringParameters && event.queryStringParameters.t) || '';
  const resubscribe = event.queryStringParameters && event.queryStringParameters.resubscribe === '1';

  if (!UUID.test(token)) return page(400, 'That link doesn\'t look right', 'Please use the link from your email, or reply to any RW Move email and I\'ll sort it for you.');

  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await sb
    .from('profiles')
    .update({ class_emails_opt_out: !resubscribe })
    .eq('unsubscribe_token', token)
    .select('id');

  if (error || !data || data.length === 0) {
    if (error) console.error('Unsubscribe failed:', error.message);
    return page(404, 'We couldn\'t find that link', 'Please reply to any RW Move email and I\'ll sort it for you.');
  }

  if (event.httpMethod === 'POST') return { statusCode: 200, body: 'ok' };

  if (resubscribe) {
    return page(200, 'You\'re back on the list', 'You\'ll get an email whenever a new class lands. See you in the library!');
  }
  return page(
    200,
    'You\'re unsubscribed',
    `You won't get new class emails any more. Your membership and library access are exactly the same.<br /><br /><a href="?t=${token}&resubscribe=1" style="color:#c7756d;">Changed your mind? Turn them back on</a>`
  );
};

function page(statusCode, heading, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
    body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>RW Move On Demand</title></head>
<body style="margin:0;background:#faf8f4;font-family:Helvetica,Arial,sans-serif;color:#2e2820;">
<div style="max-width:480px;margin:12vh auto;padding:32px;background:#fff;border-radius:16px;border:1px solid #eee6dc;">
<p style="margin:0 0 10px;font-size:11px;letter-spacing:3px;color:#7a9171;">RW MOVE ON DEMAND</p>
<h1 style="margin:0 0 14px;font-size:24px;color:#3f5e4f;">${heading}</h1>
<p style="margin:0 0 24px;line-height:1.6;">${body}</p>
<a href="https://rhiannonsway.com/on-demand/library/" style="display:inline-block;background:#3f5e4f;color:#fff;text-decoration:none;padding:11px 24px;border-radius:30px;font-size:14px;">Go to the class library</a>
</div></body></html>`,
  };
}
