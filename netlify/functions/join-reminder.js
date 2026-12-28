// netlify/functions/join-reminder.js
// Scheduled (hourly, see netlify.toml). Sends ONE "still want to join?" email to people who
// created an account but never finished paying, 24 hours after they signed up.
// Skips anyone who has since paid (stripe_customer_id set), past members, and anyone who
// signed up more than 7 days ago. Secrets live ONLY in Netlify env vars.

const { createClient } = require('@supabase/supabase-js');

const FROM = 'RW Move <move@rhiannonsway.com>';
const REPLY_TO = 'move@rhiannonsway.com';
const CHECKOUT_URL = 'https://buy.stripe.com/3cI7sL5LT1D5flA7Jp6oo09';

exports.handler = async () => {
  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY not set; skipping join reminders');
    return { statusCode: 200, body: 'skipped' };
  }

  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const now = Date.now();
  const after24h = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const within7d = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: people, error } = await sb
    .from('profiles')
    .select('id, email')
    .eq('is_member', false)
    .is('stripe_customer_id', null)
    .is('join_reminder_sent_at', null)
    .eq('class_emails_opt_out', false)
    .lte('created_at', after24h)
    .gte('created_at', within7d)
    .not('email', 'is', null);
  if (error) throw new Error(`Could not load sign-ups: ${error.message}`);

  for (const person of people || []) {
    // Claim first so nobody ever gets this twice
    const { data: claimed } = await sb
      .from('profiles')
      .update({ join_reminder_sent_at: new Date().toISOString() })
      .eq('id', person.id)
      .is('join_reminder_sent_at', null)
      .select('id');
    if (!claimed || claimed.length === 0) continue;

    const link = `${CHECKOUT_URL}?prefilled_email=${encodeURIComponent(person.email)}&client_reference_id=${encodeURIComponent(person.id)}`;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `join-reminder-${person.id}`,
      },
      body: JSON.stringify({
        from: FROM,
        to: [person.email],
        reply_to: REPLY_TO,
        subject: 'Still want to join RW Move On Demand?',
        html: html(link),
        text: text(link),
      }),
    });

    if (!res.ok) {
      console.error(`Join reminder failed for ${person.id}: ${res.status} ${await res.text()}`);
      await sb.from('profiles').update({ join_reminder_sent_at: null }).eq('id', person.id);
    } else {
      console.log(`Join reminder sent to profile ${person.id}`);
    }
  }

  return { statusCode: 200, body: 'done' };
};

function text(link) {
  return [
    'Hi there,',
    '',
    "I noticed you started joining RW Move On Demand but didn't quite get to the end, so I wanted to check in!",
    '',
    "Your account's all set up, you just need to finish your membership to unlock the class library. For £4.99 a month you get:",
    '',
    '- Dance, Step, Box2theBeat and Workout classes to do whenever suits you',
    "- 2 to 3 new classes every month, so there's always something fresh",
    '- Classes you can play on your phone, laptop or TV',
    '- Cancel any time, no catch',
    '',
    `Finish joining here: ${link}`,
    '',
    "If something went wrong or you've got a question, just reply to this email and I'll help you out.",
    '',
    "Not for you right now? No worries at all, this is the only reminder I'll send.",
    '',
    'Rhi x',
    '',
    'RW Move On Demand | rhiannonsway.com/on-demand',
  ].join('\n');
}

function html(link) {
  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#faf8f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf8f4;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Helvetica,Arial,sans-serif;color:#2e2820;">
  <tr><td style="background:#3f5e4f;padding:28px 32px 24px;">
    <p style="margin:0 0 10px;font-size:11px;letter-spacing:3px;color:#cfdccf;">RW MOVE ON DEMAND</p>
    <h1 style="margin:0;font-size:28px;line-height:1.15;color:#ffffff;">Still want to join?</h1>
    <p style="margin:8px 0 0;font-size:18px;color:#e6efe6;">Move more. <em style="font-family:Georgia,serif;">Your way.</em></p>
  </td></tr>
  <tr><td style="padding:28px 32px 8px;font-size:15px;line-height:1.6;">
    <p style="margin:0 0 16px;">Hi there,</p>
    <p style="margin:0 0 16px;">I noticed you started joining RW Move On Demand but didn't quite get to the end, so I wanted to check in!</p>
    <p style="margin:0 0 12px;">Your account's all set up, you just need to finish your membership to unlock the class library. For <strong>£4.99 a month</strong> you get:</p>
    <ul style="margin:0 0 22px;padding-left:20px;">
      <li style="margin-bottom:6px;">Dance, Step, Box2theBeat and Workout classes to do whenever suits you</li>
      <li style="margin-bottom:6px;">2 to 3 new classes every month, so there's always something fresh</li>
      <li style="margin-bottom:6px;">Classes you can play on your phone, laptop or TV</li>
      <li>Cancel any time, no catch</li>
    </ul>
    <p style="margin:0 0 26px;"><a href="${link}" style="display:inline-block;background:#c7756d;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:30px;font-size:14px;">Finish joining</a></p>
    <p style="margin:0 0 16px;">If something went wrong or you've got a question, just reply to this email and I'll help you out.</p>
    <p style="margin:0 0 16px;">Not for you right now? No worries at all, this is the only reminder I'll send.</p>
    <p style="margin:0 0 24px;font-family:Georgia,serif;font-style:italic;font-size:20px;color:#3f5e4f;">Rhi x</p>
  </td></tr>
  <tr><td style="padding:16px 32px;border-top:1px solid #eee6dc;font-size:12px;color:#6b6259;">
    RW Move On Demand | <a href="https://rhiannonsway.com/on-demand/" style="color:#6b6259;">rhiannonsway.com/on-demand</a> | @rhiannons_way
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}
