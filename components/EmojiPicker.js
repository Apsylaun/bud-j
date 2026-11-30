'use client';
import { useEffect, useRef } from 'react';

// Sélecteur de tous les emoji Unicode (composant web emoji-picker-element, recherche en français).
export default function EmojiPicker({ onPick }) {
  const ref = useRef(null);
  const cb = useRef(onPick);
  cb.current = onPick;

  useEffect(() => {
    let off = false, el = null;
    const handler = (e) => cb.current(e.detail.unicode);
    import('emoji-picker-element').then(() => {
      if (off || !ref.current) return;
      el = ref.current;
      el.addEventListener('emoji-click', handler);
    });
    return () => { off = true; if (el) el.removeEventListener('emoji-click', handler); };
  }, []);

  return (
    <emoji-picker
      ref={ref}
      locale="fr"
      data-source="https://cdn.jsdelivr.net/npm/emoji-picker-element-data@^1/fr/emojibase/data.json"
      style={{ width: '100%', height: 320 }}
    />
  );
}
