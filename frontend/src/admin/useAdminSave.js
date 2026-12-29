import { useState } from 'react';
import { apiRequest } from '../apiClient';
import { useOutbox } from '../OutboxProvider';
import { useToast } from '../ui/toastContext';

// Guarda un cambio de Admin y avisa el resultado. Sin conexión lo deja en cola.
// Devuelve la respuesta, `{ queued: true }` o null si falló.
export default function useAdminSave(token) {
  const { enqueueWrite } = useOutbox();
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const save = async ({ path, method = 'PATCH', body, label, done, queue = true }) => {
    if (saving) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (!queue) { toast.error('Sin conexión: esto necesita internet.'); return null; }
      enqueueWrite({ label, path, options: { method, body, retries: 0 } });
      toast.info('Sin conexión: se guardará al volver el internet.');
      return { queued: true };
    }
    setSaving(true);
    try {
      const res = await apiRequest(path, { method, token, body });
      if (done) toast.success(done);
      return res || {};
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar');
      return null;
    } finally {
      setSaving(false);
    }
  };
  return { save, saving, toast };
}
