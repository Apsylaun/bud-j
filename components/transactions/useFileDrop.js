'use client';
import { useEffect, useRef, useState } from 'react';

// Glisser un fichier n'importe où sur la page : renvoie true tant qu'un fichier survole la fenêtre (pour afficher le voile),
// et appelle onFile(fichier) au dépôt. Un dépôt dans la zone « .dropzone » d'une fenêtre est laissé à cette zone.
export default function useFileDrop(onFile) {
  const [over, setOver] = useState(false);
  const cb = useRef(onFile);
  cb.current = onFile;
  useEffect(() => {
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    let depth = 0;
    const reset = () => { depth = 0; setOver(false); };
    const enter = (e) => { if (hasFiles(e)) { depth += 1; setOver(true); } };
    const leave = (e) => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) setOver(false); } };
    const dragOver = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); reset();
      if (e.target && e.target.closest && e.target.closest('.dropzone')) return;
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) cb.current(f);
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', dragOver); window.addEventListener('dragend', reset);
    window.addEventListener('drop', drop, true); // capture : la zone d'import arrête la propagation de l'événement
    return () => {
      window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', dragOver); window.removeEventListener('dragend', reset);
      window.removeEventListener('drop', drop, true);
    };
  }, []);
  return over;
}
