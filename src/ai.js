// Analyse IA de la photo : fonction Edge Supabase (Claude) ou simulation en mode démo.
import { supabase, DEMO } from './store.js';

// Redimensionne et compresse la photo (moins de données mobiles, analyse plus rapide).
export async function compressImage(file, maxSide = 1024, quality = 0.75) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  const img = bitmap || (await loadImg(file));
  const w = img.width, h = img.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  return { blob, canvas };
}

function loadImg(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
}

export async function analyzePhoto(blob, canvas) {
  if (!DEMO) {
    const fn = import.meta.env.VITE_AI_FUNCTION || 'analyze-report';
    const { data, error } = await supabase.functions.invoke(fn, {
      body: { image_base64: await blobToBase64(blob), media_type: 'image/jpeg' },
    });
    if (error) throw error;
    return { ...data, simulated: false };
  }
  return simulate(canvas);
}

// Mode démo : pas d'appel IA. Une heuristique très simple sur les couleurs
// propose une catégorie que l'utilisateur peut corriger.
async function simulate(canvas) {
  await new Promise((r) => setTimeout(r, 1200));
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let r = 0, g = 0, b = 0, n = 0, dark = 0;
  for (let i = 0; i < data.length; i += 4 * 16) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    if (data[i] + data[i + 1] + data[i + 2] < 150) dark++;
  }
  r /= n; g /= n; b /= n;
  let category = 'dechets';
  if (dark / n > 0.55) category = 'eclairage';
  else if (b > r + 15 && b > g) category = 'eau';
  else if (r > 150 && g > 130 && b < 120) category = 'voirie';
  const templates = {
    dechets: 'Accumulation de déchets visible sur la voie publique.',
    eclairage: 'Zone peu ou pas éclairée, lampadaire probablement hors service.',
    eau: 'Présence d’eau sur la voie publique, possible fuite ou eaux stagnantes.',
    voirie: 'Chaussée dégradée ou ensablée gênant la circulation.',
  };
  return { category, severity: 3, description: templates[category], is_urban_issue: true, simulated: true };
}
