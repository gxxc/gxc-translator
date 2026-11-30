const SKIP_KEY = /^000\*\*\*/;

export function sampleKeys(keys, count = 8) {
  const usable = (Array.isArray(keys) ? keys : []).filter((key) => /[a-z]/i.test(key) && !SKIP_KEY.test(key));
  if (!usable.length) return [];

  const picked = new Set();
  for (const ratio of [0, 0.25, 0.5, 0.75, 0.95]) {
    picked.add(usable[Math.min(usable.length - 1, Math.floor(ratio * usable.length))]);
  }
  for (const key of usable) {
    if (picked.size >= count) break;
    picked.add(key);
  }
  return [...picked].slice(0, count);
}

export function detectFormatFromSamples(samples) {
  let longman = 0;
  let cambridge = 0;
  let seen = 0;

  for (const sample of samples) {
    const html = String(sample || "");
    if (!html || html.startsWith("@@@LINK")) continue;
    seen += 1;
    if (/ldoceEntry/.test(html) || (/class="[^"]*\bEntry\b/.test(html) && /class="[^"]*\bDEF\b/.test(html))) {
      longman += 1;
    }
    if (/<font size="\+1"/.test(html) && /color:darkred/.test(html) && /sound:\/\//.test(html)) {
      cambridge += 1;
    }
  }

  if (!seen) return "generic";
  if (longman > 0 && longman >= cambridge) return "longman";
  if (cambridge > 0) return "cambridge";
  return "generic";
}

export async function detectDictionaryFormat(reader) {
  const samples = [];
  for (const key of sampleKeys(reader.keys())) {
    try {
      samples.push(await reader.record(key));
    } catch {
      samples.push("");
    }
  }
  return detectFormatFromSamples(samples);
}
