export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY not configured' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const transcript = (body.transcript || '').toString().trim();
  const categories = Array.isArray(body.categories) ? body.categories : [];

  if (!transcript) return res.status(400).json({ error: 'transcript is required' });
  if (categories.length === 0) return res.status(400).json({ error: 'categories is required' });

  const listing = categories
    .map((c) => `[${c.name}]\n${c.items.map((s) => `- ${s}`).join('\n')}`)
    .join('\n\n');

  const userPrompt = `You will read a transcript of someone speaking a 10th-step reflection. Do TWO things:

1) From the fixed list of character-defect statements below (grouped by category), pick the ones the speaker most likely describes or implies. Use the EXACT statement text, verbatim. It is OK to return an empty list.

2) If the speaker states a prayer (e.g. "my prayer is...", "I pray that...", or a clear closing prayer/intention), extract just that prayer text, cleaned up lightly (remove filler like "um", fix obvious ASR errors, keep the speaker's own words). If there is no prayer, return an empty string.

Output ONLY a single JSON object, no prose, no code fences:
{"matched": ["statement A", "statement B"], "prayer": "..."}

Transcript:
"""
${transcript}
"""

Statements:

${listing}`;

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      return res.status(r.status).json({ error: data });
    }
    const text = data?.content?.[0]?.text || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    let matched = [];
    let prayer = '';
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.matched)) matched = parsed.matched;
        if (typeof parsed.prayer === 'string') prayer = parsed.prayer.trim();
      } catch {}
    }
    return res.status(200).json({ matched, prayer, raw: text });
  } catch (e) {
    return res.status(500).json({ error: String(e) });
  }
}
