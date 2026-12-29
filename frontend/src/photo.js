// Reduce una foto en el navegador antes de subirla: una de celular pesa de 4 a
// 12 MB y así queda en decenas de KB, que es lo que se guarda en la base.
export const MAX_PHOTO_MB = 25;

export const shrinkPhoto = (file, { maxDim = 1600, type = 'image/webp', quality = 0.82 } = {}) => new Promise((resolve, reject) => {
  if (!file) { reject(new Error('Elige una foto.')); return; }
  if (file.size > MAX_PHOTO_MB * 1024 * 1024) { reject(new Error(`La foto pesa más de ${MAX_PHOTO_MB} MB.`)); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL(type, quality);
    // Un navegador que no sabe WebP devuelve PNG, que pesa mucho más.
    resolve(type === 'image/webp' && !data.startsWith('data:image/webp') ? canvas.toDataURL('image/jpeg', quality) : data);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la foto. Usa JPG, PNG o WEBP.')); };
  img.src = url;
});
