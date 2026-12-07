// POST /api/passages  { text, translation }  ->  { verses: [{ref, note, text, copyright, fumsId}] }
const BASE = process.env.API_BIBLE_BASE || "https://api.scripture.api.bible/v1";
const ALLOWED = ["KJV", "NKJV", "CSB", "NIV"];

const BOOKS = "genesis:GEN,exodus:EXO,leviticus:LEV,numbers:NUM,deuteronomy:DEU,joshua:JOS,judges:JDG,ruth:RUT,1 samuel:1SA,2 samuel:2SA,1 kings:1KI,2 kings:2KI,1 chronicles:1CH,2 chronicles:2CH,ezra:EZR,nehemiah:NEH,esther:EST,job:JOB,psalm:PSA,psalms:PSA,proverbs:PRO,ecclesiastes:ECC,song of solomon:SNG,isaiah:ISA,jeremiah:JER,lamentations:LAM,ezekiel:EZK,daniel:DAN,hosea:HOS,joel:JOL,amos:AMO,obadiah:OBA,jonah:JON,micah:MIC,nahum:NAM,habakkuk:HAB,zephaniah:ZEP,haggai:HAG,zechariah:ZEC,malachi:MAL,matthew:MAT,mark:MRK,luke:LUK,john:JHN,acts:ACT,romans:ROM,1 corinthians:1CO,2 corinthians:2CO,galatians:GAL,ephesians:EPH,philippians:PHP,colossians:COL,1 thessalonians:1TH,2 thessalonians:2TH,1 timothy:1TI,2 timothy:2TI,titus:TIT,philemon:PHM,hebrews:HEB,james:JAS,1 peter:1PE,2 peter:2PE,1 john:1JN,2 john:2JN,3 john:3JN,jude:JUD,revelation:REV"
  .split(",").reduce((o, s) => { const [k, v] = s.split(":"); o[k] = v; return o; }, {});

function passageId(ref) {
  const m = String(ref).trim().replace(/\./g, "").match(/^((?:[123] )?[A-Za-z ]+?) (\d+):(\d+)(?:-(?:(\d+):)?(\d+))?$/);
  if (!m) return null;
  const b = BOOKS[m[1].toLowerCase()];
  if (!b) return null;
  const [c, v] = [m[2], m[3]], c2 = m[4] || c, v2 = m[5] || v;
  return c === c2 && v === v2 ? `${b}.${c}.${v}` : `${b}.${c}.${v}-${b}.${c2}.${v2}`;
}

// Fallback when no AI key is set: keyword -> references
const FB = {
  anxi: ["Philippians 4:6-7", "Anxious? Bring it to God and let his peace guard you."],
  worr: ["Matthew 6:34", "One day at a time."],
  fear: ["Isaiah 41:10", "The command not to fear rests on a promise: he is with you."],
  scar: ["Psalm 56:3", "Fear and trust can sit in the same heart."],
  griev: ["Psalm 34:18", "God draws close to the brokenhearted."],
  sad: ["Psalm 34:18", "God draws close to the brokenhearted."],
  tired: ["Matthew 11:28", "An invitation, not a demand."],
  burn: ["Isaiah 40:31", "Strength is renewed by waiting on him."],
  lost: ["Proverbs 3:5-6", "Direction follows trust, one step at a time."],
  doubt: ["Mark 9:24", "Honest doubt can still ask for help."],
  ang: ["James 1:19-20", "Slow down before you speak."],
  guilt: ["1 John 1:9", "Forgiveness rests on his faithfulness."],
  shame: ["Romans 8:1", "No condemnation for those in Christ."],
  lonel: ["Deuteronomy 31:6", "You are not walking alone."],
  thank: ["Psalm 107:1", "Gratitude is the right response to a good God."],
  forgiv: ["Colossians 3:13", "Forgiving others flows from having been forgiven."],
  resent: ["Ephesians 4:31-32", "Let go of bitterness; kindness and forgiveness follow."],
  bitter: ["Hebrews 12:15", "Don't let a root of bitterness take hold."],
};
function fallbackPick(text) {
  const s = text.toLowerCase(), out = [];
  for (const k in FB) if (s.includes(k) && !out.find((o) => o.ref === FB[k][0])) out.push({ ref: FB[k][0], note: FB[k][1] });
  return out.length ? out.slice(0, 3) : [{ ref: "Psalm 46:1", note: "A steady word for any hard moment." }, { ref: "Proverbs 3:5-6", note: "Trust him with the next step." }];
}

async function pick(text) {
  const useGroq = !!process.env.GROQ_API_KEY;
  if (!useGroq && !process.env.ANTHROPIC_API_KEY) return fallbackPick(text);
  const prompt = `A person shares what they are going through: "${text.replace(/"/g, "'")}"\n\nChoose 3 Bible passages that speak directly to the specific situation, not generic comfort verses, with each passage addressing a different aspect of what they shared. Be pastorally compassionate and never shaming, and match passages to the actual issue (for example, struggling to forgive someone calls for passages about forgiving others, not about being forgiven). Give references only, each within one chapter and at most 6 verses, in the form "Philippians 4:6-7" or "Psalm 23:4". Add one gentle sentence ("note") tying each to their situation. Return ONLY a JSON array like [{"ref":"Psalm 23:4","note":"..."}].`;
  try {
    let raw;
    if (useGroq) {
      // Free tier. Override the model with GROQ_MODEL if Groq retires this one.
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: JSON.stringify({ model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile", max_tokens: 2000, temperature: 0.4, reasoning_effort: "low", messages: [{ role: "user", content: prompt }] }),
      });
      const d = await r.json();
      if (!d.choices) throw new Error("Groq: " + JSON.stringify(d.error || d).slice(0, 200));
      raw = d.choices[0].message.content;
    } else {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 500, messages: [{ role: "user", content: prompt }] }),
      });
      const d = await r.json();
      if (!d.content) throw new Error("Anthropic: " + JSON.stringify(d.error || d).slice(0, 200));
      raw = d.content[0].text;
    }
    const json = raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1);
    const ok = JSON.parse(json).filter((v) => v && passageId(v.ref)).slice(0, 3);
    return ok.length ? ok : fallbackPick(text);
  } catch (e) {
    console.error("AI pick failed, using fallback:", e && e.message);
    return fallbackPick(text);
  }
}

let bibleIds; // abbreviation -> id, looked up from your key's enabled Bibles
async function getBibleId(abbr) {
  if (!bibleIds) {
    const r = await fetch(`${BASE}/bibles?language=eng`, { headers: { "api-key": process.env.API_BIBLE_KEY } });
    const d = await r.json();
    bibleIds = {};
    for (const b of d.data || []) {
      for (const k of [b.abbreviation, b.abbreviationLocal]) {
        const key = String(k || "").toUpperCase();
        if (ALLOWED.includes(key) && !bibleIds[key]) bibleIds[key] = b.id;
      }
    }
  }
  return bibleIds[abbr];
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { text, translation } = req.body || {};
  if (typeof text !== "string" || !text.trim() || text.length > 500) return res.status(400).json({ error: "Tell me what's on your heart (under 500 characters)." });
  if (!ALLOWED.includes(translation)) return res.status(400).json({ error: "Unknown translation." });
  if (!process.env.API_BIBLE_KEY) return res.status(500).json({ error: "Server is missing API_BIBLE_KEY." });

  const bibleId = await getBibleId(translation);
  if (!bibleId) return res.status(404).json({ error: `${translation} isn't enabled for your API.Bible key yet. Add it in your dashboard.` });

  const refs = await pick(text.trim());
  const verses = [];
  for (const v of refs) {
    try {
      const url = `${BASE}/bibles/${bibleId}/passages/${passageId(v.ref)}?content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=false`;
      const r = await fetch(url, { headers: { "api-key": process.env.API_BIBLE_KEY } });
      const d = await r.json();
      if (!d.data) continue;
      verses.push({ ref: d.data.reference || v.ref, note: v.note, text: String(d.data.content || "").replace(/\s+/g, " ").trim(), copyright: d.data.copyright || "", fumsId: d.meta && d.meta.fumsId });
    } catch (e) {}
  }
  res.status(200).json({ translation, verses });
};
