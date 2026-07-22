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
  const questions = Array.isArray(body.questions) ? body.questions : [];

  if (!transcript) return res.status(400).json({ error: 'transcript is required' });
  if (questions.length === 0) return res.status(400).json({ error: 'questions is required' });

  const listing = questions.map((q) => `[${q.id}] ${q.text}`).join('\n');

  const userPrompt = `You will read a transcript of someone speaking their 11th-step nightly check-in aloud. For each numbered question below, extract the speaker's VERBATIM answer from the transcript.

Rules:
- Do NOT summarize, paraphrase, or invent content. Only use words the speaker actually said.
- Allowed cleanup: remove filler (um, uh, like), fix obvious ASR/spelling mistakes, add basic punctuation and capitalization.
- The speaker may or may not announce question numbers. Match by topic when they don't.
- If the speaker did not address a question, return an empty string for that answer.

Output ONLY a single JSON object, no prose, no code fences:
{"answers": [{"id": "q1", "text": "..."}, {"id": "q2", "text": "..."}]}

Questions:
${listing}

Transcript:
"""
${transcript}
"""`;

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
        max_tokens: 2048,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data });

    const text = data?.content?.[0]?.text || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    let answers = [];
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.answers)) {
          answers = parsed.answers
            .filter((a) => a && typeof a.id === 'string' && typeof a.text === 'string')
            .map((a) => ({ id: a.id.trim(), text: a.text.trim() }));
        }
      } catch {}
    }
    return res.status(200).json({ answers, raw: text });
  } catch (e) {
    return res.status(500).json({ error: String(e) });
  }
}
