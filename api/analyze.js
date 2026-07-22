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
    .map((c) => {
      const lines = c.items
        .map((it) => `- [${it.id}] ${it.text}`)
        .join('\n');
      return `${c.name}:\n${lines}`;
    })
    .join('\n\n');

  const userPrompt = `You will read a transcript of someone speaking a 10th-step reflection. The speaker structures their talk with spoken section headers such as "Disturbed:" (or "I am disturbed"), then later "Prayer:" (or "my prayer is").

Do THREE things:

1) "disturbed": Return the speaker's VERBATIM words that come after the "disturbed" header and BEFORE any next section (such as when they start listing their own character defects, or before the "prayer" section). Do NOT summarize, do NOT paraphrase, do NOT add anything they did not say, do NOT include any character-defect list content. Only allowed cleanup: remove filler words (um, uh, like), fix obvious ASR/spelling mistakes, and add basic punctuation and capitalization. If the speaker never announces a "disturbed" section, return an empty string.

2) "matched": From the fixed list of character-defect statements below (grouped by category), pick the ones the speaker most likely describes about THEMSELVES. Return the item IDs (the bracketed slug at the start of each line, like "selfish-1" or "frightened-of-0"). Return an ARRAY OF ID STRINGS. It is OK to return an empty list.

3) "prayer": Return the speaker's VERBATIM words in the prayer section (announced by "prayer", "my prayer is", "I pray that", or clearly a closing prayer). Same cleanup rules as (1): remove fillers, fix ASR errors, add punctuation — but do NOT rephrase or invent. Empty string if no prayer.

Output ONLY a single JSON object, no prose, no code fences:
{"disturbed": "...", "matched": ["selfish-1", "frightened-of-0"], "prayer": "..."}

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
    let disturbed = '';
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.matched)) matched = parsed.matched;
        if (typeof parsed.prayer === 'string') prayer = parsed.prayer.trim();
        if (typeof parsed.disturbed === 'string') disturbed = parsed.disturbed.trim();
      } catch {}
    }
    return res.status(200).json({ matched, prayer, disturbed, raw: text });
  } catch (e) {
    return res.status(500).json({ error: String(e) });
  }
}
