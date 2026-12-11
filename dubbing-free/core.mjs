export function toIraqiArabic(text) {
  const phrases = [
    [/ماذا تفعل الآن\u061f?/g, 'شنو دا تسوي هسه؟'],
    [/كيف حالك\u061f?/g, 'شلونك؟'],
    [/لماذا(\u061f)?/g, (_, mark) => mark ? 'ليش؟' : 'ليش'],
    [/ماذا(\u061f)?/g, (_, mark) => mark ? 'شنو؟' : 'شنو'],
  ];
  let result = String(text ?? '').trim();
  for (const [pattern, replacement] of phrases) result = result.replace(pattern, replacement);
  const words = [
    [/(?<![\p{L}\p{N}])أين(?![\p{L}\p{N}])/gu, 'وين'], [/(?<![\p{L}\p{N}])الآن(?![\p{L}\p{N}])/gu, 'هسه'], [/(?<![\p{L}\p{N}])جداً(?![\p{L}\p{N}])/gu, 'كلش'],
    [/(?<![\p{L}\p{N}])لكن(?![\p{L}\p{N}])/gu, 'بس'], [/(?<![\p{L}\p{N}])لماذا(?![\p{L}\p{N}])/gu, 'ليش'], [/(?<![\p{L}\p{N}])ماذا(?![\p{L}\p{N}])/gu, 'شنو'],
    [/(?<![\p{L}\p{N}])نعم(?![\p{L}\p{N}])/gu, 'إي'], [/(?<![\p{L}\p{N}])أنا(?![\p{L}\p{N}])/gu, 'أني'], [/(?<![\p{L}\p{N}])سوف(?![\p{L}\p{N}])/gu, 'راح'],
    [/(?<![\p{L}\p{N}])كيف(?![\p{L}\p{N}])/gu, 'شلون'], [/(?<![\p{L}\p{N}])أريد(?![\p{L}\p{N}])/gu, 'أريد'], [/(?<![\p{L}\p{N}])أنت(?![\p{L}\p{N}])/gu, 'إنت'],
  ];
  for (const [pattern, replacement] of words) result = result.replace(pattern, replacement);
  return result;
}

export function srtTimestamp(seconds) {
  const ms = Math.max(0, Math.round(Number(seconds || 0) * 1000));
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const secs = Math.floor((ms % 60_000) / 1000);
  const fraction = ms % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(fraction).padStart(3, '0')}`;
}

export function cuesToSrt(cues) {
  return cues.map((cue, index) => `${index + 1}\n${srtTimestamp(cue.start)} --> ${srtTimestamp(cue.end)}\n${cue.arabic || cue.text || ''}`).join('\n\n');
}

export function parseAsrResult(result, offset = 0, defaultDuration = 3) {
  const chunks = Array.isArray(result?.chunks) && result.chunks.length
    ? result.chunks
    : [{ text: result?.text || '', timestamp: [0, defaultDuration] }];
  return chunks.map((chunk, index) => {
    const stamp = Array.isArray(chunk.timestamp) ? chunk.timestamp : [index * defaultDuration, (index + 1) * defaultDuration];
    const start = Number.isFinite(stamp[0]) ? stamp[0] : index * defaultDuration;
    const end = Number.isFinite(stamp[1]) ? stamp[1] : start + defaultDuration;
    return { start: Math.max(0, start + offset), end: Math.max(start + 0.2, end + offset), turkish: String(chunk.text || '').trim(), arabic: '', gender: 'female', tone: 'هادئ' };
  }).filter(cue => cue.turkish);
}

export function findCueIndex(cues, seconds) {
  return cues.findIndex(cue => seconds >= cue.start && seconds < cue.end);
}
