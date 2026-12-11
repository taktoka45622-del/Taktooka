import { cuesToSrt, findCueIndex, parseAsrResult, toIraqiArabic } from './core.mjs';

const $ = id => document.getElementById(id);
const els = {
  input: $('videoFile'), drop: $('dropzone'), row: $('fileRow'), fileName: $('fileName'), fileMeta: $('fileMeta'), fileState: $('fileState'),
  start: $('startBtn'), remove: $('removeFile'), progressCard: $('progressCard'), progressHeading: $('progressHeading'), progressText: $('progressText'),
  progressPercent: $('progressPercent'), progressBar: $('progressBar'), progressDetail: $('progressDetail'), spinner: $('spinner'), cancel: $('cancelBtn'),
  results: $('results'), editor: $('editorList'), player: $('player'), download: $('downloadSrt'), watch: $('watchBtn'), stop: $('stopVoiceBtn'),
  gender: $('voiceGender'), voice: $('voiceName'), toast: $('toast'),
};

let selectedFile = null;
let videoUrl = '';
let cues = [];
let cancelRequested = false;
let ffmpeg = null;
let activeSpeechIndex = -2;
let dubbingOn = false;

function toast(message, ms = 3800) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => els.toast.classList.add('hidden'), ms);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function setProgress(title, text, percent, detail = '') {
  els.progressHeading.textContent = title;
  els.progressText.textContent = text;
  els.progressPercent.textContent = `${Math.round(percent)}%`;
  els.progressBar.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  els.progressDetail.textContent = detail;
}

function setFile(file) {
  if (!file) return;
  if (!file.type.startsWith('video/')) return toast('اختار ملف فيديو بصيغة مدعومة.');
  if (file.size > 320 * 1024 * 1024) return toast('النسخة المجانية على المتصفح محدودة بملف 320 ميغابايت لتقليل احتمال توقف الجهاز.');
  selectedFile = file;
  els.fileName.textContent = file.name;
  els.fileMeta.textContent = `${formatBytes(file.size)} • ${file.type || 'فيديو'}`;
  els.row.classList.remove('hidden');
  els.drop.classList.add('hidden');
  els.fileState.textContent = 'تم اختيار الفيديو';
  els.start.disabled = false;
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoUrl = URL.createObjectURL(file);
  els.player.src = videoUrl;
  els.player.classList.remove('hidden');
  els.results.classList.add('hidden');
}

function resetFile() {
  stopDub();
  selectedFile = null;
  els.input.value = '';
  els.row.classList.add('hidden');
  els.drop.classList.remove('hidden');
  els.fileState.textContent = 'بانتظار ملف';
  els.start.disabled = true;
  els.player.pause();
  els.player.removeAttribute('src');
  els.player.load();
  els.player.classList.add('hidden');
  els.results.classList.add('hidden');
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoUrl = '';
  cues = [];
}

function loadVoiceChoices() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const arabic = voices.filter(voice => voice.lang.toLowerCase().startsWith('ar'));
  const previous = els.voice.value;
  els.voice.replaceChildren(new Option(arabic.length ? 'تلقائي حسب الاختيار' : 'ماكو صوت عربي مثبت بالجهاز', ''));
  for (const voice of arabic) els.voice.add(new Option(`${voice.name} (${voice.lang})`, voice.voiceURI));
  els.voice.value = arabic.some(voice => voice.voiceURI === previous) ? previous : '';
  els.voice.disabled = arabic.length === 0;
}

window.speechSynthesis?.addEventListener?.('voiceschanged', loadVoiceChoices);
loadVoiceChoices();

els.input.addEventListener('change', event => setFile(event.target.files?.[0]));
els.remove.addEventListener('click', resetFile);
els.drop.addEventListener('dragover', event => { event.preventDefault(); els.drop.classList.add('drag'); });
els.drop.addEventListener('dragleave', () => els.drop.classList.remove('drag'));
els.drop.addEventListener('drop', event => { event.preventDefault(); els.drop.classList.remove('drag'); setFile(event.dataTransfer.files?.[0]); });

async function loadFfmpeg() {
  if (ffmpeg) return ffmpeg;
  const [{ FFmpeg }, { toBlobURL, fetchFile }] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js'),
    import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js'),
  ]);
  ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({ message }) => {
    const match = message.match(/time=(\d+):(\d+):(\d+\.\d+)/);
    if (match && selectedFile) {
      const sec = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      const duration = Number.isFinite(els.player.duration) ? els.player.duration : 0;
      if (duration) setProgress('نستخرج صوت الحلقة', 'نجهّز الصوت للتعرّف على الكلام.', 6 + Math.min(18, sec / duration * 18), 'استخراج محلي');
    }
  });
  const core = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd';
  await ffmpeg.load({
    coreURL: await toBlobURL(`${core}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${core}/ffmpeg-core.wasm`, 'application/wasm'),
  });
  return { ffmpeg, fetchFile };
}

async function makeAudioChunks(file) {
  const loaded = await loadFfmpeg();
  const engine = loaded.ffmpeg || ffmpeg;
  const fetchFile = loaded.fetchFile;
  const inputName = `episode-${Date.now()}.mp4`;
  await engine.writeFile(inputName, await fetchFile(file));
  const result = await engine.exec([
    '-i', inputName, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le',
    '-f', 'segment', '-segment_time', '45', '-reset_timestamps', '1', '-y', 'audio-%03d.wav',
  ]);
  await engine.deleteFile(inputName).catch(() => {});
  if (result !== 0) throw new Error('تعذر استخراج الصوت من الفيديو. جرّب MP4 أو WebM بحجم أصغر.');
  const entries = await engine.listDir('.');
  const names = entries.map(entry => entry.name).filter(name => /^audio-\d+\.wav$/.test(name)).sort();
  if (!names.length) throw new Error('ما لقينا مساراً صوتياً داخل الفيديو.');
  const chunks = [];
  for (const name of names) {
    const bytes = await engine.readFile(name);
    chunks.push({ name, blob: new Blob([bytes], { type: 'audio/wav' }) });
  }
  return chunks;
}

async function loadModels() {
  const { pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0');
  const device = navigator.gpu ? 'webgpu' : 'wasm';
  setProgress('ننزل نموذج التعرّف', 'قد يأخذ تنزيل أول مرة وقتاً ومساحة من جهازك.', 8, device === 'webgpu' ? 'تسريع WebGPU' : 'وضع CPU');
  let asr;
  try {
    asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
      device,
      dtype: 'q8',
      progress_callback: event => showModelProgress(event, 'تحميل نموذج الصوت'),
    });
  } catch {
    asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
      device: 'wasm',
      progress_callback: event => showModelProgress(event, 'تحميل نموذج الصوت'),
    });
  }
  setProgress('ننزل نموذج الترجمة', 'النموذج متعدد اللغات وقد يكون كبيراً على الهاتف.', 28, 'تحميل أول مرة فقط');
  let translator;
  try {
    translator = await pipeline('translation', 'Xenova/nllb-200-distilled-600M', {
      device,
      dtype: 'q8',
      progress_callback: event => showModelProgress(event, 'تحميل نموذج الترجمة'),
    });
  } catch {
    translator = await pipeline('translation', 'Xenova/nllb-200-distilled-600M', {
      device: 'wasm',
      progress_callback: event => showModelProgress(event, 'تحميل نموذج الترجمة'),
    });
  }
  return { asr, translator };
}

function showModelProgress(event, label) {
  if (event?.status === 'progress' && Number.isFinite(event.progress)) {
    const progress = Math.min(100, Math.max(0, event.progress));
    els.progressText.textContent = `${label} — ${Math.round(progress)}%`;
  }
}

async function transcribeChunks(chunks, asr) {
  const results = [];
  for (let i = 0; i < chunks.length; i++) {
    if (cancelRequested) throw new Error('أوقفت المعالجة.');
    const url = URL.createObjectURL(chunks[i].blob);
    try {
      setProgress('نفرّغ الحوار التركي', `المقطع ${i + 1} من ${chunks.length}`, 35 + (i / chunks.length) * 35, `مقطع ${i + 1}/${chunks.length}`);
      const result = await asr(url, { language: 'turkish', task: 'transcribe', return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
      results.push(...parseAsrResult(result, i * 45, 3));
    } finally {
      URL.revokeObjectURL(url);
      await ffmpeg.deleteFile(chunks[i].name).catch(() => {});
    }
  }
  return results;
}

async function translateCues(items, translator) {
  const translated = [];
  const batchSize = 8;
  for (let offset = 0; offset < items.length; offset += batchSize) {
    if (cancelRequested) throw new Error('أوقفت المعالجة.');
    const batch = items.slice(offset, offset + batchSize);
    setProgress('نترجم الحوار للعربية', `الجمل ${Math.min(offset + batch.length, items.length)} من ${items.length}`, 70 + offset / Math.max(items.length, 1) * 25, 'ترجمة محلية');
    const output = await translator(batch.map(item => item.turkish), { src_lang: 'tur_Latn', tgt_lang: 'arb_Arab' });
    const rows = Array.isArray(output) ? output : [output];
    for (let i = 0; i < batch.length; i++) {
      const arabic = rows[i]?.translation_text || rows[i]?.generated_text || '';
      translated.push({ ...batch[i], arabic: toIraqiArabic(arabic) });
    }
  }
  return translated;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function timestampLabel(seconds) {
  const min = Math.floor(seconds / 60);
  const sec = Math.floor(seconds % 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function renderCues() {
  els.editor.replaceChildren();
  const availableVoices = window.speechSynthesis?.getVoices?.().filter(v => v.lang.toLowerCase().startsWith('ar')) || [];
  for (const [index, cue] of cues.entries()) {
    const article = document.createElement('article');
    article.className = 'cue';
    article.dataset.index = index;
    const voiceOptions = availableVoices.map(voice => `<option value="${escapeHtml(voice.voiceURI)}">${escapeHtml(voice.name)}</option>`).join('');
    article.innerHTML = `<div class="cue-time">${timestampLabel(cue.start)}–${timestampLabel(cue.end)}</div>
      <div class="cue-fields"><div class="cue-original" dir="auto">${escapeHtml(cue.turkish)}</div>
      <textarea aria-label="الترجمة العراقية رقم ${index + 1}" dir="rtl">${escapeHtml(cue.arabic)}</textarea>
      <div class="speaker-row"><label>صوت <select class="cue-gender"><option value="female">امرأة</option><option value="male">رجل</option></select></label>
      <label>النبرة <select class="cue-tone"><option value="هادئ">هادئ</option><option value="حزين">حزين</option><option value="غاضب">غاضب</option><option value="متحمس">متحمس</option></select></label>
      ${availableVoices.length ? `<label>الصوت <select class="cue-voice"><option value="">تلقائي</option>${voiceOptions}</select></label>` : ''}</div></div>`;
    article.querySelector('textarea').addEventListener('input', event => { cue.arabic = event.target.value; });
    article.querySelector('.cue-gender').value = cue.gender || els.gender.value;
    article.querySelector('.cue-gender').addEventListener('change', event => { cue.gender = event.target.value; });
    article.querySelector('.cue-tone').value = cue.tone || 'هادئ';
    article.querySelector('.cue-tone').addEventListener('change', event => { cue.tone = event.target.value; });
    const voiceChoice = article.querySelector('.cue-voice');
    if (voiceChoice) voiceChoice.addEventListener('change', event => { cue.voiceURI = event.target.value; });
    els.editor.append(article);
  }
  els.results.classList.remove('hidden');
  els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function makeTestData() {
  return [
    { start: 0, end: 2.5, turkish: 'Merhaba, nasılsın?', arabic: 'هلا، شلونك؟', gender: 'female', tone: 'هادئ' },
    { start: 2.8, end: 5.6, turkish: 'Seni bekliyordum.', arabic: 'جنت أنتظرك.', gender: 'male', tone: 'هادئ' },
  ];
}

els.start.addEventListener('click', async () => {
  if (!selectedFile) return;
  els.start.disabled = true;
  cancelRequested = false;
  els.progressCard.classList.remove('hidden');
  els.spinner.classList.remove('done');
  els.results.classList.add('hidden');
  try {
    const [{ asr, translator }, chunks] = await Promise.all([loadModels(), makeAudioChunks(selectedFile)]);
    if (cancelRequested) throw new Error('أوقفت المعالجة.');
    const recognized = await transcribeChunks(chunks, asr);
    if (!recognized.length) throw new Error('ما تعرّفنا على كلام واضح. تأكد أن صوت الحلقة مسموع.');
    cues = await translateCues(recognized, translator);
    for (const cue of cues) cue.gender = els.gender.value;
    renderCues();
    setProgress('خلص التفريغ والترجمة', 'راجع الجمل، عدّلها، وبعدها شاهد بالدبلجة.', 100, `${cues.length} مقطع حوار`);
    els.spinner.classList.add('done');
    els.cancel.classList.add('hidden');
  } catch (error) {
    const message = error?.message || 'صار خطأ أثناء المعالجة.';
    setProgress('ما اكتملت المعالجة', message, 0, 'جرّب فيديو أقصر أو استخدم متصفحاً أحدث');
    toast(message, 6000);
  } finally {
    els.start.disabled = false;
    els.cancel.classList.remove('hidden');
  }
});

els.cancel.addEventListener('click', () => {
  cancelRequested = true;
  stopDub();
  toast('راح نوقف بعد انتهاء المقطع الحالي.');
});

els.download.addEventListener('click', () => {
  const blob = new Blob([cuesToSrt(cues)], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${selectedFile?.name.replace(/\.[^.]+$/, '') || 'subtitles'}-iraqi.srt`;
  link.click();
  URL.revokeObjectURL(link.href);
});

function chooseVoice(gender, voiceURI = '') {
  const voices = window.speechSynthesis?.getVoices?.().filter(v => v.lang.toLowerCase().startsWith('ar')) || [];
  if (voiceURI) return voices.find(voice => voice.voiceURI === voiceURI);
  const explicit = els.voice.value && voices.find(voice => voice.voiceURI === els.voice.value);
  if (explicit && gender === els.gender.value) return explicit;
  const hints = gender === 'male' ? ['male', 'man', 'maged', 'majid', 'naayf', 'hamed'] : ['female', 'woman', 'hoda', 'salma', 'zira', 'aria'];
  return voices.find(voice => hints.some(hint => voice.name.toLowerCase().includes(hint))) || voices[0];
}

function speakCue(index) {
  if (!dubbingOn || !cues[index]?.arabic) return;
  const cue = cues[index];
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(cue.arabic);
  utterance.lang = 'ar';
  utterance.rate = cue.tone === 'غاضب' || cue.tone === 'متحمس' ? 1.08 : cue.tone === 'حزين' ? 0.88 : 0.97;
  utterance.pitch = cue.gender === 'male' ? 0.82 : 1.08;
  const voice = chooseVoice(cue.gender, cue.voiceURI);
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}

function stopDub() {
  dubbingOn = false;
  activeSpeechIndex = -2;
  window.speechSynthesis?.cancel?.();
  els.player.muted = false;
  els.watch.textContent = 'شاهد بالدبلجة';
}

els.watch.addEventListener('click', async () => {
  if (!cues.length) return;
  if (!window.speechSynthesis) return toast('متصفحك ما يدعم قراءة النص بالصوت. جرّب Chrome أو Edge.');
  if (!window.speechSynthesis.getVoices().some(v => v.lang.toLowerCase().startsWith('ar'))) {
    return toast('جهازك ما بيه صوت عربي. نزّل صوتاً عربياً من إعدادات النظام ثم حدّث الصفحة.', 6000);
  }
  if (dubbingOn) { stopDub(); return; }
  dubbingOn = true;
  activeSpeechIndex = -2;
  els.player.muted = true;
  els.watch.textContent = 'إيقاف الدبلجة';
  try { await els.player.play(); } catch { dubbingOn = false; els.player.muted = false; return toast('اضغط تشغيل الفيديو أولاً حتى يبدأ الصوت.'); }
});

els.stop.addEventListener('click', stopDub);
els.player.addEventListener('timeupdate', () => {
  if (!dubbingOn) return;
  const index = findCueIndex(cues, els.player.currentTime);
  if (index !== activeSpeechIndex) {
    activeSpeechIndex = index;
    if (index >= 0) speakCue(index);
    else window.speechSynthesis.cancel();
  }
});
els.player.addEventListener('pause', () => { if (dubbingOn) window.speechSynthesis.cancel(); });
els.player.addEventListener('play', () => { if (dubbingOn) activeSpeechIndex = -2; });
els.player.addEventListener('ended', stopDub);

window.dubbingFree = { makeTestData, getCueCount: () => cues.length };
