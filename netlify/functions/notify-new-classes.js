// netlify/functions/notify-new-classes.js
// Scheduled (hourly, see netlify.toml). Emails members about newly published classes.
// A class is announced once, at least GRACE_MINUTES after it was published, and only if
// videos.notify_members is true. Members who unsubscribed (class_emails_opt_out) are skipped.
// Secrets (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY) live ONLY in Netlify env vars.

const { createClient } = require('@supabase/supabase-js');

const GRACE_MINUTES = 30;
const FROM = 'RW Move <move@rhiannonsway.com>';
const REPLY_TO = 'move@rhiannonsway.com';
const SITE = 'https://rhiannonsway.com';

exports.handler = async () => {
  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY not set; skipping class notifications');
    return { statusCode: 200, body: 'skipped' };
  }

  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const cutoff = new Date(Date.now() - GRACE_MINUTES * 60 * 1000).toISOString();
  const { data: videos, error } = await sb
    .from('videos')
    .select('id, title, description, category, duration_seconds, thumbnail_url, published_at')
    .eq('is_published', true)
    .eq('notify_members', true)
    .is('members_notified_at', null)
    .lte('published_at', cutoff)
    .order('published_at', { ascending: true });
  if (error) throw new Error(`Could not load videos: ${error.message}`);
  if (!videos || videos.length === 0) return { statusCode: 200, body: 'nothing new' };

  const { data: members, error: mErr } = await sb
    .from('profiles')
    .select('id, email, unsubscribe_token')
    .eq('is_member', true)
    .eq('class_emails_opt_out', false)
    .not('email', 'is', null);
  if (mErr) throw new Error(`Could not load members: ${mErr.message}`);

  for (const video of videos) {
    // Atomically claim this video so it is only ever announced once
    const { data: claimed } = await sb
      .from('videos')
      .update({ members_notified_at: new Date().toISOString() })
      .eq('id', video.id)
      .is('members_notified_at', null)
      .select('id');
    if (!claimed || claimed.length === 0) continue;

    let sent = 0;
    try {
      // Resend batch endpoint: up to 100 individual emails per call
      for (let i = 0; i < members.length; i += 100) {
        const chunk = members.slice(i, i + 100);
        const res = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `new-class-${video.id}-${i}`,
          },
          body: JSON.stringify(chunk.map((m) => buildEmail(video, m))),
        });
        if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
        sent += chunk.length;
      }
      console.log(`Announced "${video.title}" to ${sent} member(s)`);
    } catch (err) {
      console.error(`Announcing "${video.title}" failed after ${sent} sent:`, err.message);
      // Nothing sent yet: release the claim so the next hourly run retries
      if (sent === 0) {
        await sb.from('videos').update({ members_notified_at: null }).eq('id', video.id);
      }
    }
  }

  return { statusCode: 200, body: 'done' };
};

function buildEmail(video, member) {
  const unsubUrl = `${SITE}/.netlify/functions/unsubscribe-classes?t=${member.unsubscribe_token}`;
  return {
    from: FROM,
    to: [member.email],
    reply_to: REPLY_TO,
    subject: `New class just dropped: ${video.title}`,
    html: html(video, unsubUrl),
    text: text(video, unsubUrl),
    headers: {
      'List-Unsubscribe': `<${unsubUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

function minutes(sec) {
  return sec ? `${Math.max(1, Math.round(sec / 60))} min` : '';
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function text(v, unsubUrl) {
  const meta = [v.category, minutes(v.duration_seconds)].filter(Boolean).join(' | ');
  return [
    'A new class has just landed in your RW Move On Demand library!',
    '',
    v.title,
    meta,
    v.description ? `\n${v.description}` : '',
    '',
    `Watch it now: ${SITE}/on-demand/library/`,
    '',
    "Give it a go and let me know what you think, just reply to this email or tag @rhiannons_way.",
    '',
    'Rhi x',
    '',
    `Don't want new class emails? Unsubscribe: ${unsubUrl}`,
  ].join('\n');
}

function html(v, unsubUrl) {
  const meta = [esc(v.category), minutes(v.duration_seconds)].filter(Boolean).join(' &middot; ');
  const thumb = v.thumbnail_url
    ? `<tr><td style="padding:0 32px;"><a href="${SITE}/on-demand/library/"><img src="${SITE}/.netlify/functions/class-thumb?v=${encodeURIComponent(v.id)}" alt="${esc(v.title)}" width="496" style="display:block;width:100%;max-width:496px;height:auto;border-radius:12px;border:0;" /></a></td></tr>`
    : '';
  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#faf8f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf8f4;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;color:#2e2820;">
  <tr><td style="background:#3f5e4f;padding:28px 32px 24px;">
    <p style="margin:0 0 10px;font-size:11px;letter-spacing:3px;color:#cfdccf;">RW MOVE ON DEMAND</p>
    <h1 style="margin:0;font-size:28px;line-height:1.15;color:#ffffff;">New class just dropped.</h1>
  </td></tr>
  <tr><td style="padding:24px 32px 16px;font-size:15px;line-height:1.6;">
    <p style="margin:0;">A new class has just landed in your library. Here's what's waiting for you:</p>
  </td></tr>
  ${thumb}
  <tr><td style="padding:18px 32px 8px;font-size:15px;line-height:1.6;">
    <p style="margin:0 0 2px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#c7756d;">${meta}</p>
    <h2 style="margin:0 0 10px;font-size:22px;color:#3f5e4f;">${esc(v.title)}</h2>
    ${v.description ? `<p style="margin:0 0 18px;">${esc(v.description)}</p>` : ''}
    <p style="margin:8px 0 26px;"><a href="${SITE}/on-demand/library/" style="display:inline-block;background:#c7756d;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:30px;font-size:14px;">Watch it now</a></p>
    <p style="margin:0 0 16px;">Give it a go and let me know what you think, just reply to this email or tag <a href="https://instagram.com/rhiannons_way" style="color:#c7756d;">@rhiannons_way</a>.</p>
    <p style="margin:0 0 24px;font-family:Georgia,serif;font-style:italic;font-size:20px;color:#3f5e4f;">Rhi x</p>
  </td></tr>
  <tr><td style="padding:16px 32px;border-top:1px solid #eee6dc;font-size:12px;line-height:1.6;color:#6b6259;">
    RW Move On Demand | <a href="${SITE}/on-demand/" style="color:#6b6259;">rhiannonsway.com/on-demand</a> | @rhiannons_way<br />
    You're getting this because you're an RW Move On Demand member. <a href="${unsubUrl}" style="color:#6b6259;">Stop new class emails</a> (your membership isn't affected).
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}
