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

  const userPrompt = `You will read a transcript of someone speaking about a personal conflict or upset. Then, from a fixed list of character-defect statements (grouped by category), identify which statements the speaker is most likely describing or implying.

Rules:
- Only include statements with clear support in the transcript.
- It is fine to return an empty list.
- Use the EXACT statement text, verbatim, character-for-character.
- Output ONLY a JSON object on a single line: {"matched": ["statement A", "statement B"]}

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
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.matched)) matched = parsed.matched;
      } catch {}
    }
    return res.status(200).json({ matched, raw: text });
  } catch (e) {
    return res.status(500).json({ error: String(e) });
  }
}
